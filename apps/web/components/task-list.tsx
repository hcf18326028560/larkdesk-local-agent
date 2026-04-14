"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { MvpTaskListItem } from "../lib/types";

const HIDDEN_TASKS_STORAGE_KEY = "mvp.taskList.hiddenTaskIds";
const LIST_COMPACT_STORAGE_KEY = "mvp.taskList.compact";

const STAGE_LABELS: Record<string, string> = {
  created: "已创建",
  planning: "规划中",
  awaiting_plan_confirmation: "待确认计划",
  plan_confirmed: "计划已确认",
  discussion: "讨论中",
  awaiting_discussion_approval: "待讨论定稿",
  finalized: "已定稿",
  executing: "执行中",
  validating: "验证中",
  awaiting_result_review: "待审核",
  completed: "已完成",
  failed: "失败",
};

const STATUS_BRIEF_LABELS: Record<string, string> = {
  created: "等待启动",
  planning: "正在规划",
  awaiting_plan_confirmation: "等待确认计划",
  plan_confirmed: "准备讨论",
  discussion: "讨论中",
  awaiting_discussion_approval: "等待定稿",
  finalized: "等待执行",
  executing: "执行中",
  validating: "验证中",
  awaiting_result_review: "等待审核",
  completed: "已完成",
  failed: "执行失败",
};

interface TaskListProps {
  tasks: MvpTaskListItem[];
  searchQuery?: string;
}

export function TaskList({ tasks }: TaskListProps) {
  const [hiddenTaskIds, setHiddenTaskIds] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [copiedTaskId, setCopiedTaskId] = useState<string | null>(null);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [compact, setCompact] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const hiddenTaskIdSet = useMemo(() => new Set(hiddenTaskIds), [hiddenTaskIds]);
  const visibleTasks = useMemo(
    () => tasks.filter((task) => showHidden || !hiddenTaskIdSet.has(task.id)),
    [hiddenTaskIdSet, showHidden, tasks],
  );
  const hasHiddenVisibleMismatch = tasks.length > 0 && visibleTasks.length === 0 && hiddenTaskIds.length > 0 && !showHidden;

  useEffect(() => {
    try {
      const storedValue = window.localStorage.getItem(HIDDEN_TASKS_STORAGE_KEY);
      if (storedValue) {
        const parsed = JSON.parse(storedValue);
        if (Array.isArray(parsed)) {
          setHiddenTaskIds(parsed.filter((item): item is string => typeof item === "string"));
        }
      }
    } catch {
      // Local deletion is optional; ignore storage failures.
    }
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LIST_COMPACT_STORAGE_KEY);
      if (stored === "true" || stored === "false") {
        setCompact(stored === "true");
      }
    } catch {
      // optional
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LIST_COMPACT_STORAGE_KEY, String(compact));
    } catch {
      // ignore
    }
  }, [compact]);

  useEffect(() => {
    if (tasks.length === 0) {
      return;
    }
    const currentTaskIds = new Set(tasks.map((task) => task.id));
    setHiddenTaskIds((current) => {
      const next = current.filter((taskId) => currentTaskIds.has(taskId));
      return next.length === current.length ? current : next;
    });
  }, [tasks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDDEN_TASKS_STORAGE_KEY, JSON.stringify(hiddenTaskIds));
    } catch {
      // Keep the task list usable even if localStorage is unavailable.
    }
  }, [hiddenTaskIds]);

  function hideTask(taskId: string) {
    if (!window.confirm("确认仅从当前浏览器的任务列表里删除这条记录吗？这不会删除后端数据，之后可通过“显示已删除任务”恢复。")) {
      return;
    }
    setHiddenTaskIds((current) => (current.includes(taskId) ? current : [...current, taskId]));
  }

  function restoreTask(taskId: string) {
    setHiddenTaskIds((current) => current.filter((item) => item !== taskId));
  }

  async function clearTaskList() {
    if (tasks.length === 0) {
      return;
    }
    if (!window.confirm("确认将当前任务列表中的任务全部隐藏吗？这不会删除后端数据，之后可在“显示已删除任务”中逐条恢复。")) {
      return;
    }
    try {
      setClearing(true);
      setFeedback(null);
      const response = await api.clearTaskList();
      const hiddenIds = response.tasks.map((task) => task.id);
      setHiddenTaskIds((current) => Array.from(new Set([...current, ...hiddenIds])));
      setShowHidden(false);
      setFeedback(hiddenIds.length > 0 ? `已隐藏 ${hiddenIds.length} 条任务。` : "当前没有需要隐藏的任务。");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "一键清空失败，请稍后重试。");
    } finally {
      setClearing(false);
    }
  }

  async function copyTaskId(taskId: string) {
    try {
      await navigator.clipboard.writeText(taskId);
      setCopiedTaskId(taskId);
      window.setTimeout(() => setCopiedTaskId((current) => (current === taskId ? null : current)), 1400);
    } catch {
      setCopiedTaskId(null);
    }
  }

  return (
    <div className="card stack panel-elevated task-list-shell studio-task-list-shell">
      <div className="row-between task-list-header">
        <div>
          <h2 className="section-title">任务</h2>
          <div className="muted task-list-subtitle">横条式历史会话布局，支持 hover 快捷操作、复制 ID、本地删除与恢复。</div>
        </div>
        <div className="pill-row">
          <span className="pill pill-neutral">可见 {visibleTasks.length}</span>
          {hiddenTaskIds.length > 0 ? <span className="pill pill-neutral">已删除 {hiddenTaskIds.length}</span> : null}
        </div>
      </div>

      <div className="button-row task-list-toolbar">
        <button className="button secondary" type="button" onClick={() => setCompact((value) => !value)}>
          {compact ? "展开列表" : "紧凑列表"}
        </button>
        <button className="button secondary" type="button" onClick={() => void clearTaskList()} disabled={clearing || tasks.length === 0}>
          {clearing ? "正在清空..." : "一键清空"}
        </button>
        {hiddenTaskIds.length > 0 ? (
          <>
            <button className="button ghost" type="button" onClick={() => setShowHidden((value) => !value)}>
              {showHidden ? "隐藏已删除任务" : "显示已删除任务"}
            </button>
            <button className="button ghost" type="button" onClick={() => setHiddenTaskIds([])}>
              清空本地删除
            </button>
          </>
        ) : null}
      </div>
      {feedback ? <div className="spotlight-note">{feedback}</div> : null}

      <div className={`task-list ${compact ? "task-list-compact" : ""}`}>
        {visibleTasks.length === 0 ? (
          <div className="empty-state">
            {tasks.length === 0
              ? "还没有任务。"
              : hasHiddenVisibleMismatch
                ? "当前任务都被本地隐藏了，可点“显示已删除任务”或“清空本地删除”恢复。"
                : "当前任务都已从本地列表删除。"}
          </div>
        ) : null}
        {visibleTasks.map((task) => {
          const isHidden = hiddenTaskIdSet.has(task.id);
          const isHovered = hoveredTaskId === task.id;
          const stageLabel = STAGE_LABELS[task.currentStage] ?? task.currentStage;
          return (
            <article
              key={task.id}
              className={`task-item task-list-item-card studio-task-item ${isHidden ? "task-item-hidden" : ""} ${isHovered ? "task-item-active" : ""}`}
              onMouseEnter={() => setHoveredTaskId(task.id)}
              onMouseLeave={() => setHoveredTaskId((current) => (current === task.id ? null : current))}
            >
              <Link className="task-item-body task-item-body-rail" href={`/tasks/${task.id}`}>
                <div className="row-between task-item-title-row task-item-title-row-rail">
                  <div className="stack task-item-title-stack task-item-title-stack-rail">
                    <strong>{summarizeTitle(task.title || task.planGoal || task.requirementText)}</strong>
                    <div className="muted task-item-id-label">{formatTaskTime(task.updatedAt)}</div>
                  </div>
                  <span className={`status-pill task-stage-pill ${task.status === "failed" ? "failed" : task.status === "completed" ? "completed" : ""}`}>
                    {stageLabel}
                  </span>
                </div>
                <div className="task-item-summary task-item-spotlight">
                  {summarizeTaskContext(task)}
                </div>
                <div className="task-item-meta-inline">
                  <div className="task-item-status-row task-item-status-row-rail">
                    <div className="task-item-status-pill">
                      <span className="muted">当前状态</span>
                      <strong>{STATUS_BRIEF_LABELS[task.currentStage] ?? stageLabel}</strong>
                    </div>
                    <div className="task-item-status-pill">
                      <span className="muted">执行器</span>
                      <strong>{summarizeExecutor(task.selectedExecutorModel)}</strong>
                    </div>
                  </div>
                  <div className="task-item-hover-meta">
                    <span className="task-id-inline">#{task.id.slice(0, 8)}</span>
                    <span className="task-hover-separator">·</span>
                    <span>{task.status}</span>
                    <span className="task-hover-separator">·</span>
                    <span>{isHovered ? "操作已展开" : "hover 查看快捷操作"}</span>
                  </div>
                </div>
              </Link>
              <div className={`task-item-actions studio-task-actions ${isHovered ? "task-item-actions-visible" : ""}`}>
                <button className="button ghost task-list-action" type="button" onClick={() => void copyTaskId(task.id)}>
                  {copiedTaskId === task.id ? "已复制" : "复制 ID"}
                </button>
                {isHidden ? (
                  <button className="button ghost task-list-action" type="button" onClick={() => restoreTask(task.id)}>
                    恢复
                  </button>
                ) : (
                  <button className="button ghost task-list-action" type="button" onClick={() => hideTask(task.id)}>
                    删除
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function summarizeTitle(text?: string | null) {
  if (!text) {
    return "未命名任务";
  }
  return text.length > 28 ? `${text.slice(0, 28)}...` : text;
}

function summarizeTaskContext(task: MvpTaskListItem) {
  if (task.executionSummary?.trim()) {
    return task.executionSummary.trim();
  }
  if (task.planGoal?.trim()) {
    return `围绕“${task.planGoal.trim()}”持续推进。`;
  }
  return summarizeTitle(task.requirementText);
}

function summarizeExecutor(value?: string | null) {
  if (!value) {
    return "未设置";
  }
  return value.length > 16 ? `${value.slice(0, 16)}…` : value;
}

function formatTaskTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
