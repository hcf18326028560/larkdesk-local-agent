"use client";

import { useState } from "react";
import type { MvpTask } from "../lib/types";

export function ResultSummary({
  task,
  onApproveAndExecute,
  onApproveReview,
  onRejectReview,
  hasActiveExecution = false,
}: {
  task: MvpTask;
  onApproveAndExecute?: () => Promise<void>;
  onApproveReview?: (note?: string) => Promise<void>;
  onRejectReview?: (note?: string) => Promise<void>;
  hasActiveExecution?: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const isAwaitingExecutionReview = task.status === "awaiting_result_review";
  const isPlanApproval = task.status === "finalized";
  const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
  const evidenceGate = evaluateExecutionEvidenceGate(task);
  const gateItems = [
    { key: "changeSummary", label: "是否有 changeSummary", passed: evidenceGate.hasChangeSummary },
    { key: "validationSummary", label: "是否有 validationSummary", passed: evidenceGate.hasValidationSummary },
    { key: "commands", label: "是否有真实命令", passed: evidenceGate.hasRealCommands },
    { key: "changedFiles", label: "是否有 changedFiles", passed: evidenceGate.hasChangedFiles },
  ];

  return (
    <div className="card stack">
      <div>
        <h2 className="section-title">{isPlanApproval ? "最终计划审核" : isAwaitingExecutionReview ? "执行结果验收" : "最终结果"}</h2>
        <div className="muted">
          {isPlanApproval
            ? "这里是人工审核点。确认后才会把最终计划交给当前选定的执行器真正执行代码修改。"
            : isAwaitingExecutionReview
              ? "这里是执行后的人工验收点。请核对代码改动、页面效果和验证结果，再决定闭环还是打回继续修改。"
            : "展示定稿后的执行计划、改动摘要和验证结果。"}
        </div>
      </div>
      <div>
        <strong>最终计划</strong>
        <div className="mono">{task.finalPlan?.markdown || "尚未生成最终计划。"}</div>
      </div>
      <div className="message-card summary-card-section">
        <div className="section-title" style={{ fontSize: "1rem", marginBottom: 8 }}>通过门槛</div>
        <div className="muted" style={{ marginBottom: 12 }}>
          没有明确的 <code>changedFiles + changeSummary + validationSummary + 真实命令</code>，这轮执行就不算成功。
        </div>
        <div className="button-row" style={{ flexWrap: "wrap", marginBottom: 8 }}>
          {gateItems.map((item) => (
            <span
              key={item.key}
              className={`tag ${item.passed ? "success" : "warn"}`}
              title={item.label}
            >
              {item.passed ? "通过" : "未通过"} · {item.label}
            </span>
          ))}
        </div>
        <div className="muted" style={{ marginBottom: evidenceGate.findings.length > 0 ? 8 : 0 }}>
          {evidenceGate.passed
            ? "这轮执行的最小结构证据完整。"
            : "这轮执行的最小结构证据不完整，不能仅凭 completed/summary 文案判断为真实完成。"}
        </div>
        {evidenceGate.findings.length > 0 ? (
          <div className="stack">
            {evidenceGate.findings.map((item, index) => (
              <div key={`${index}-${item}`} className="message-card">
                {item}
              </div>
            ))}
          </div>
        ) : null}
        {latestRun ? (
          <div className="muted" style={{ marginTop: 8 }}>
            当前核对 run：{latestRun.executorModel} / {latestRun.executorRole} / attempt #{latestRun.attemptNumber}
          </div>
        ) : null}
      </div>
      {task.finalPlan?.adoptedChanges?.length ? (
        <div>
          <strong>已采纳的讨论建议</strong>
          <div className="stack">
            {task.finalPlan.adoptedChanges.map((item, index) => (
              <div key={`${index}-${item}`} className="message-card">
                {item}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div>
        <strong>执行摘要</strong>
        <p>{task.executionSummary || "尚未执行。"}</p>
      </div>
      <div>
        <strong>验证结果</strong>
        <p>{task.validationSummary || "尚未验证。"}</p>
      </div>
      {isAwaitingExecutionReview && (onApproveReview || onRejectReview) ? (
        <label className="stack" style={{ gap: 6 }}>
          <strong>验收备注</strong>
          <textarea
            className="input"
            rows={4}
            value={reviewNote}
            onChange={(event) => setReviewNote(event.target.value)}
            placeholder="这里记录你核对到的代码改动、页面效果、还需要补的点。"
          />
        </label>
      ) : null}
      {isPlanApproval && !hasActiveExecution && onApproveAndExecute ? (
        <div className="button-row">
          <button
            className="button warn"
            type="button"
            disabled={submitting}
            aria-busy={submitting}
            onClick={async () => {
              setSubmitting(true);
              setFeedback("正在提交执行请求，稍后会自动进入执行页...");
              try {
                await onApproveAndExecute();
              } catch (error) {
                setFeedback(error instanceof Error ? error.message : String(error));
                setSubmitting(false);
              }
            }}
          >
            {submitting ? "正在提交执行..." : "审核通过，交给当前执行器执行"}
          </button>
        </div>
      ) : null}
      {isAwaitingExecutionReview && !hasActiveExecution && (onApproveReview || onRejectReview) ? (
        <div className="button-row">
          <button
            className="button warn"
            type="button"
            disabled={submitting || !onApproveReview}
            onClick={async () => {
              if (!onApproveReview) {
                return;
              }
              setSubmitting(true);
              setFeedback("正在提交验收结果...");
              try {
                await onApproveReview(reviewNote.trim() || undefined);
                setFeedback("验收通过，任务已闭环。");
              } catch (error) {
                setFeedback(error instanceof Error ? error.message : String(error));
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {submitting ? "正在提交验收..." : "验收通过，关闭任务"}
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={submitting || !onRejectReview}
            onClick={async () => {
              if (!onRejectReview) {
                return;
              }
              setSubmitting(true);
              setFeedback("正在打回任务...");
              try {
                await onRejectReview(reviewNote.trim() || undefined);
                setFeedback("已打回到 finalized，可继续调整后再执行。");
              } catch (error) {
                setFeedback(error instanceof Error ? error.message : String(error));
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {submitting ? "处理中..." : "验收不通过，打回继续修改"}
          </button>
        </div>
      ) : null}
      {isAwaitingExecutionReview && !onApproveReview && !onRejectReview ? (
        <div className="spotlight-note">当前正在由你配置的 Reviewer 模型自动审核代码改动与效果，审核通过后会自动闭环，不通过会自动退回到 finalized。</div>
      ) : null}
      {hasActiveExecution ? <div className="spotlight-note">当前已经有执行器在运行，结果页已隐藏再次审核/启动执行入口。</div> : null}
      {feedback ? <div className="spotlight-note">{feedback}</div> : null}
      {task.error ? (
        <div>
          <strong>失败原因</strong>
          <p>{task.error}</p>
        </div>
      ) : null}
    </div>
  );
}

function evaluateExecutionEvidenceGate(task: MvpTask) {
  const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
  const changeSummary = normalizeSummary(latestRun?.changeSummary ?? task.executionSummary ?? null);
  const validationSummary = normalizeSummary(latestRun?.validationSummary ?? task.validationSummary ?? null);
  const commands = (latestRun?.commands ?? []).map((item) => item.trim()).filter((item) => item.length > 0);
  const changedFiles = extractChangedFiles(latestRun?.result ?? null);
  const findings: string[] = [];

  if (!changeSummary) {
    findings.push("缺少明确的 changeSummary。");
  }
  if (!validationSummary) {
    findings.push("缺少明确的 validationSummary。");
  }
  if (commands.length === 0) {
    findings.push("缺少真实执行命令记录。");
  }
  if (changedFiles.length === 0) {
    findings.push("缺少 changedFiles 记录。");
  }

  return {
    hasChangeSummary: Boolean(changeSummary),
    hasValidationSummary: Boolean(validationSummary),
    hasRealCommands: commands.length > 0,
    hasChangedFiles: changedFiles.length > 0,
    passed: findings.length === 0,
    findings,
  };
}

function normalizeSummary(summary?: string | null) {
  const normalized = summary?.trim() ?? "";
  if (!normalized) {
    return "";
  }
  if (normalized === "暂无" || normalized === "Executor returned no explicit validation summary.") {
    return "";
  }
  return normalized;
}

function extractChangedFiles(result?: Record<string, unknown> | null) {
  if (!result || typeof result !== "object") {
    return [];
  }
  const value = result.changedFiles;
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}
