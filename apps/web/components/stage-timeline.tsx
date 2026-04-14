import type { MvpTaskStatus } from "../lib/types";

const STAGES: Array<{ key: MvpTaskStatus; label: string; hint: string }> = [
  { key: "created", label: "已创建", hint: "任务记录已建立" },
  { key: "planning", label: "规划中", hint: "Planner 正在生成计划" },
  { key: "awaiting_plan_confirmation", label: "待确认计划", hint: "等待人工确认计划" },
  { key: "plan_confirmed", label: "计划已确认", hint: "准备进入讨论环节" },
  { key: "discussion", label: "讨论中", hint: "Secretary / Critic / Finalizer 处理中" },
  { key: "awaiting_discussion_approval", label: "待讨论定稿", hint: "等待采纳与定稿" },
  { key: "finalized", label: "已定稿", hint: "可进入执行" },
  { key: "executing", label: "执行中", hint: "Executor / Fallback 正在执行" },
  { key: "validating", label: "验证中", hint: "正在整理验证结果" },
  { key: "awaiting_result_review", label: "审核中", hint: "Reviewer 模型正在核对代码与效果" },
  { key: "completed", label: "已完成", hint: "任务已闭环" },
  { key: "failed", label: "失败", hint: "等待回滚或切换执行器" },
];

export function StageTimeline({ currentStage }: { currentStage: MvpTaskStatus }) {
  const currentIndex = STAGES.findIndex((stage) => stage.key === currentStage);

  return (
    <div className="card stack panel-elevated">
      <div className="row-between">
        <div>
          <h2 className="section-title">阶段进度</h2>
          <div className="muted">从规划、讨论到执行与验证的完整链路。</div>
        </div>
        <span className="pill pill-neutral">{currentIndex >= 0 ? `${currentIndex + 1}/${STAGES.length}` : "unknown"}</span>
      </div>
      <div className="timeline timeline-modern">
        {STAGES.map((stage, index) => {
          const isActive = currentStage === stage.key;
          const isDone = currentIndex > index;
          return (
            <div key={stage.key} className={`timeline-item timeline-item-modern ${isActive ? "active" : ""} ${isDone ? "done" : ""}`}>
              <div className="timeline-marker">{index + 1}</div>
              <div className="stack" style={{ gap: 4 }}>
                <strong>{stage.label}</strong>
                <div className="muted">{stage.key}</div>
                <div className="muted">{stage.hint}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
