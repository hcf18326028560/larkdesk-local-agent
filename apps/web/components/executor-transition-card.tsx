import type { MvpExecutionRun, MvpTask } from "../lib/types";

export function ExecutorTransitionCard({ task, runs }: { task: MvpTask; runs: MvpExecutionRun[] }) {
  const switchedRuns = runs.filter((run) => run.switchFrom || run.switchReason || run.executorRole === "fallback_executor");
  return (
    <div className="card stack">
      <h2 className="section-title">Executor Transition</h2>
      <div className="message-card">
        <strong>当前执行器</strong>
        <div>{task.currentExecutorModel || task.selectedExecutorModel}</div>
      </div>
      <div className="message-card">
        <strong>切换原因</strong>
        <div>{task.executorSwitchReason || "尚未切换"}</div>
      </div>
      {switchedRuns.length === 0 ? <div className="muted">尚未发生执行器切换。</div> : null}
      {switchedRuns.map((run) => (
        <div key={run.id} className="message-card">
          <strong>
            {run.switchFrom || "unknown"} → {run.executorModel}
          </strong>
          <div className="muted">{run.switchReason || "未记录原因"}</div>
          <div className="muted">attempt #{run.attemptNumber}</div>
        </div>
      ))}
    </div>
  );
}
