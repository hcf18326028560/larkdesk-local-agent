import type { MvpTask } from "../lib/types";

const ITEMS: Array<{ key: keyof MvpTask["stageModelConfig"]; label: string }> = [
  { key: "planning", label: "Planning" },
  { key: "secretary", label: "Secretary" },
  { key: "critic", label: "Critic" },
  { key: "finalizer", label: "Finalizer" },
  { key: "executor", label: "Executor" },
  { key: "fallbackExecutor", label: "Fallback Executor" },
];

export function StageModelConfigCard({ task }: { task: MvpTask }) {
  return (
    <div className="card stack">
      <h2 className="section-title">Stage Model Config</h2>
      {ITEMS.map((item) => (
        <div key={item.key} className="message-card">
          <strong>{item.label}</strong>
          <div>{task.stageModelConfig[item.key]?.label ?? task.stageModelConfig[item.key]?.modelKey ?? "none"}</div>
          <div className="muted">
            {[
              task.stageModelConfig[item.key]?.reasoningLevel ? `strength=${task.stageModelConfig[item.key]?.reasoningLevel}` : null,
              task.stageModelConfig[item.key]?.operatingMode ? `mode=${task.stageModelConfig[item.key]?.operatingMode}` : null,
            ].filter(Boolean).join(" | ") || "无额外参数"}
          </div>
        </div>
      ))}
      <div className="pill-row">
        <span className="pill">critic: {task.criticEnabled ? "on" : "off"}</span>
        <span className="pill">fallback: {task.fallbackEnabled ? "on" : "off"}</span>
      </div>
    </div>
  );
}
