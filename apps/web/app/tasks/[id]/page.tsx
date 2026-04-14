"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArtifactFilesCard } from "../../../components/artifact-files-card";
import { ChatThreadListCard } from "../../../components/chat-thread-list-card";
import { EventStream } from "../../../components/event-stream";
import { ExecutionBriefCard } from "../../../components/execution-brief-card";
import { ExecutorTransitionCard } from "../../../components/executor-transition-card";
import { FallbackBriefCard } from "../../../components/fallback-brief-card";
import { SecretarySummaryCard } from "../../../components/secretary-summary-card";
import { SessionInfoCard } from "../../../components/session-info-card";
import { StageModelConfigCard } from "../../../components/stage-model-config-card";
import { StageTimeline } from "../../../components/stage-timeline";
import { api } from "../../../lib/api";
import { usePolling } from "../../../lib/polling";

export default function TaskDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [showArchivedThreads, setShowArchivedThreads] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadRefreshKey, setThreadRefreshKey] = useState(0);
  const [leftSidebarHidden, setLeftSidebarHidden] = useState(false);
  const [rightSidebarHidden, setRightSidebarHidden] = useState(false);
  const [confirmingPlan, setConfirmingPlan] = useState(false);
  const [planActionError, setPlanActionError] = useState<string | null>(null);
  const [progressingDiscussion, setProgressingDiscussion] = useState(false);
  const [discussionActionError, setDiscussionActionError] = useState<string | null>(null);

  const { data, loading, error } = usePolling(() => api.getTask(params.id), [params.id], 3000);
  const { data: timelineData } = usePolling(() => api.timeline(params.id), [params.id], 3000);
  const { data: executionData } = usePolling(() => api.execution(params.id), [params.id], 3000);
  const { data: threadData } = usePolling(
    () => api.listThreads(params.id, { includeArchived: showArchivedThreads }),
    [params.id, showArchivedThreads, threadRefreshKey],
    3000,
  );
  const { data: artifactData } = usePolling(() => api.listArtifacts(params.id), [params.id, threadRefreshKey], 5000);

  const task = data?.task;
  const threads = threadData?.threads ?? task?.chatThreads ?? [];

  useEffect(() => {
    if (!selectedThreadId && threads.length > 0) {
      setSelectedThreadId(threads[0].id);
    }
    if (selectedThreadId && threads.every((thread) => thread.id !== selectedThreadId) && threads.length > 0) {
      setSelectedThreadId(threads[0].id);
    }
  }, [threads, selectedThreadId]);

  const { data: threadMessagesData } = usePolling(
    () => selectedThreadId ? api.getThreadMessages(selectedThreadId) : Promise.resolve({ messages: [] }),
    [selectedThreadId, threadRefreshKey],
    3000,
  );

  const executionRuns = executionData?.runs ?? task?.executionRuns ?? [];
  const hasActiveExecution = executionRuns.some((run) => run.status === "running");
  const discussionMessages = useMemo(
    () => ([...((task?.discussionMessages ?? []) as Array<Record<string, unknown>>)].reverse()),
    [task?.discussionMessages],
  );
  const currentThread = threads.find((thread) => thread.id === selectedThreadId) ?? null;
  const currentMessages = threadMessagesData?.messages ?? [];

  if (loading || !task) {
    return <div className="card">加载任务详情中...</div>;
  }

  if (error) {
    return <div className="card">加载失败：{error}</div>;
  }

  return (
    <div className={`grid task-workspace-layout ${leftSidebarHidden ? "left-sidebar-hidden" : ""} ${rightSidebarHidden ? "right-sidebar-hidden" : ""}`}>
      {!leftSidebarHidden ? <div className="stack">
        <StageTimeline currentStage={task.currentStage as import("../../../lib/types").MvpTaskStatus} />
        <ChatThreadListCard
          threads={threads}
          selectedThreadId={selectedThreadId}
          showArchived={showArchivedThreads}
          onSelect={setSelectedThreadId}
          onToggleArchived={() => setShowArchivedThreads((value) => !value)}
          onArchive={async (threadId) => {
            await api.archiveThread(threadId);
            setThreadRefreshKey((value) => value + 1);
          }}
          onDelete={async (threadId) => {
            if (!window.confirm("确认软删除这个线程吗？后续仍可通过继续操作恢复。")) {
              return;
            }
            await api.deleteThread(threadId);
            setThreadRefreshKey((value) => value + 1);
          }}
          onContinue={async (threadId) => {
            await api.continueThread(threadId);
            setSelectedThreadId(threadId);
            setThreadRefreshKey((value) => value + 1);
          }}
        />
        <div className="card stack">
          <div className="row-between">
            <h2 className="section-title">当前状态</h2>
            <button
              className="button secondary"
              type="button"
              onClick={async () => {
                const title = window.prompt("新线程标题");
                if (!title) {
                  return;
                }
                const response = await api.createThread(task.id, { title, stageRole: "user" });
                setSelectedThreadId(response.thread.id);
                setThreadRefreshKey((value) => value + 1);
              }}
            >
              新建线程
            </button>
          </div>
          <div className="pill-row">
            <span className="pill">当前阶段: {task.currentStage}</span>
            <span className="pill">当前执行器: {task.currentExecutorModel || task.selectedExecutorModel}</span>
            <span className="pill">{task.fallbackEnabled ? "fallback enabled" : "fallback disabled"}</span>
          </div>
          <div className="button-row">
            <button className="button ghost" type="button" onClick={() => void navigator.clipboard.writeText(task.id)}>
              复制任务 ID
            </button>
            {currentThread ? (
              <button className="button ghost" type="button" onClick={() => void navigator.clipboard.writeText(currentThread.id)}>
                复制线程 ID
              </button>
            ) : null}
          </div>
        </div>
      </div> : null}

      <div className="stack">
        <div className="card stack hero-card">
          <div className="nav-row">
            <button className="nav-link" type="button" onClick={() => setLeftSidebarHidden((value) => !value)}>
              {leftSidebarHidden ? "展开左侧栏" : "收起左侧栏"}
            </button>
            <button className="nav-link" type="button" onClick={() => setRightSidebarHidden((value) => !value)}>
              {rightSidebarHidden ? "展开右侧栏" : "收起右侧栏"}
            </button>
            <Link className="nav-link" href={`/tasks/${task.id}`}>
              详情
            </Link>
            <Link className="nav-link" href={`/tasks/${task.id}/discussion`}>
              讨论
            </Link>
            <Link className="nav-link" href={`/tasks/${task.id}/execution`}>
              执行
            </Link>
            <Link className="nav-link" href={`/tasks/${task.id}/result`}>
              结果
            </Link>
          </div>
          <div>
            <h2 className="section-title">{task.title || task.planGoal || "任务详情"}</h2>
            <div className="muted">{task.requirementText}</div>
          </div>
          {task.status === "awaiting_plan_confirmation" || task.status === "plan_confirmed" ? (
            <div className="primary-action-card">
              <div className="stack">
                <div className="section-subtitle">
                  {task.status === "awaiting_plan_confirmation" ? "等待确认计划" : "准备进入讨论阶段"}
                </div>
                <div className="muted">
                  {task.status === "awaiting_plan_confirmation"
                    ? "Planning 已完成。确认后会继续进入 Secretary / Critic / Finalizer / Executor。"
                    : "计划已经确认完成，继续后会进入 Discussion 阶段。"}
                </div>
                {task.planGoal ? (
                  <div className="message-card">
                    <strong>当前计划目标</strong>
                    <div style={{ marginTop: 8 }}>{task.planGoal}</div>
                  </div>
                ) : null}
                {planActionError ? <div className="error-note">{planActionError}</div> : null}
                <div className="button-row">
                  <button
                    className="button warn primary-cta"
                    type="button"
                    disabled={confirmingPlan}
                    onClick={async () => {
                      try {
                        setConfirmingPlan(true);
                        setPlanActionError(null);
                        if (task.status === "awaiting_plan_confirmation") {
                          await api.confirmPlan(task.id);
                        }
                        await api.startDiscussion(task.id);
                        router.push(`/tasks/${task.id}/discussion`);
                      } catch (actionError) {
                        setPlanActionError(actionError instanceof Error ? actionError.message : "进入讨论阶段失败");
                      } finally {
                        setConfirmingPlan(false);
                      }
                    }}
                  >
                    {confirmingPlan ? "处理中..." : "确认并继续"}
                  </button>
                  <Link className="button secondary" href={`/tasks/${task.id}/plan`}>
                    查看计划详情
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
          {(task.status === "awaiting_discussion_approval" || task.status === "finalized") && !hasActiveExecution ? (
            <div className="primary-action-card">
              <div className="stack">
                <div className="section-subtitle">
                  {task.status === "awaiting_discussion_approval" ? "等待讨论定稿" : "已定稿，准备执行"}
                </div>
                <div className="muted">
                  {task.status === "awaiting_discussion_approval"
                    ? "Secretary / Critic / Finalizer 已完成，下一步是采纳讨论结果、生成最终执行稿并启动 Executor。"
                    : "最终执行稿已生成完成，现在可以直接启动 Executor。"}
                </div>
                {task.finalExecutionBrief?.goal ? (
                  <div className="message-card">
                    <strong>执行目标</strong>
                    <div style={{ marginTop: 8 }}>{task.finalExecutionBrief.goal}</div>
                  </div>
                ) : null}
                {discussionActionError ? <div className="error-note">{discussionActionError}</div> : null}
                <div className="button-row">
                  <button
                    className="button warn primary-cta"
                    type="button"
                    disabled={progressingDiscussion}
                    onClick={async () => {
                      try {
                        setProgressingDiscussion(true);
                        setDiscussionActionError(null);
                        if (task.status === "awaiting_discussion_approval") {
                          await api.adoptAllDiscussion(task.id);
                          await api.finalizeDiscussion(task.id);
                        }
                        await api.startExecution(task.id);
                        router.push(`/tasks/${task.id}/execution`);
                      } catch (actionError) {
                        setDiscussionActionError(actionError instanceof Error ? actionError.message : "进入执行阶段失败");
                      } finally {
                        setProgressingDiscussion(false);
                      }
                    }}
                  >
                    {progressingDiscussion ? "处理中..." : "采纳并定稿，进入执行"}
                  </button>
                  <Link className="button secondary" href={`/tasks/${task.id}/discussion`}>
                    查看讨论详情
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
          {hasActiveExecution ? (
            <div className="primary-action-card">
              <div className="stack">
                <div className="section-subtitle">执行器正在运行</div>
                <div className="muted">当前已有执行器在运行，已隐藏再次定稿/再次启动执行入口，避免重复触发。</div>
                <div className="button-row">
                  <Link className="button warn primary-cta" href={`/tasks/${task.id}/execution`}>
                    查看执行进度
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
          <div className="message-card">
            <strong>当前线程</strong>
            <div className="muted">
              {currentThread ? `${currentThread.title} / ${currentThread.stageRole}` : "尚未选中线程"}
            </div>
            <div className="muted">任务 ID: {task.id}</div>
            {currentThread ? <div className="muted">线程 ID: {currentThread.id}</div> : null}
          </div>
          <div className="thread-message-panel">
            {currentMessages.length === 0 ? <div className="muted">当前线程暂无消息。</div> : null}
            {currentMessages.map((message) => (
              <div key={message.id} className={`chat-bubble ${message.role === "user" ? "user" : "agent"}`}>
                <div className="row-between">
                  <strong>{message.role}</strong>
                  <span className="muted">{new Date(message.createdAt).toLocaleString()}</span>
                </div>
                {message.provider || message.modelKey ? (
                  <div className="muted">
                    {[message.provider, message.modelKey].filter(Boolean).join(" / ")}
                  </div>
                ) : null}
                <div className="thread-message-text">{message.contentText}</div>
                {message.summaryJson ? (
                  <details>
                    <summary>查看结构化摘要</summary>
                    <pre className="mono brief-pre">{JSON.stringify(message.summaryJson, null, 2)}</pre>
                  </details>
                ) : null}
                {message.contentJson ? (
                  <details>
                    <summary>查看结构化内容</summary>
                    <pre className="mono brief-pre">{JSON.stringify(message.contentJson, null, 2)}</pre>
                  </details>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <SecretarySummaryCard summary={task.secretarySummary} />
        <ExecutionBriefCard brief={task.finalExecutionBrief} />
        <FallbackBriefCard brief={task.fallbackBrief} />
      </div>

      {!rightSidebarHidden ? <div className="stack">
        <StageModelConfigCard task={task} />
        <ExecutorTransitionCard task={task} runs={executionRuns} />
        <ArtifactFilesCard taskId={task.id} artifacts={artifactData?.artifacts ?? task.artifactFiles ?? []} getDownloadUrl={api.artifactDownloadUrl} />
        <SessionInfoCard messages={currentMessages} />
        <EventStream events={timelineData?.events ?? task.events} />
        <div className="card stack">
          <h2 className="section-title">执行日志</h2>
          {executionRuns.length === 0 ? <div className="muted">尚未产生执行日志。</div> : null}
          {executionRuns.map((run) => (
            <div key={run.id} className="execution-card">
              <strong>
                {run.executorModel} / {run.executorRole} / attempt #{run.attemptNumber}
              </strong>
              <div className="muted">
                status={run.status}
                {run.switchReason ? ` | switch=${run.switchReason}` : ""}
              </div>
              <details>
                <summary>查看命令与日志</summary>
                <pre className="mono brief-pre">{[...run.commands, ...run.logs].join("\n")}</pre>
              </details>
            </div>
          ))}
        </div>
        <div className="card stack">
          <h2 className="section-title">讨论摘要</h2>
          {discussionMessages.length === 0 ? <div className="muted">暂无讨论记录。</div> : null}
          {discussionMessages.map((message) => (
            <div key={String(message.id ?? `${message.round ?? "round"}-${message.role ?? "role"}`)} className="message-card">
              <strong>
                Round {String(message.round ?? "-")} / {String(message.role ?? "-")} / {String(message.providerLabel ?? "-")}
              </strong>
              {message.summary ? <div>{String(message.summary)}</div> : null}
              <details>
                <summary>查看原始内容</summary>
                <pre className="mono brief-pre">{String(message.content ?? "")}</pre>
              </details>
            </div>
          ))}
        </div>
      </div> : null}
    </div>
  );
}
