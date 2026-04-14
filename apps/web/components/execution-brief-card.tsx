import type { ExecutionBrief } from "../lib/types";

export function ExecutionBriefCard({ brief }: { brief?: ExecutionBrief | null }) {
  return (
    <div className="card stack">
      <h2 className="section-title">Execution Brief</h2>
      {!brief ? <div className="muted">尚未生成执行 brief。</div> : null}
      {brief ? <pre className="mono brief-pre">{brief.markdown}</pre> : null}
    </div>
  );
}
