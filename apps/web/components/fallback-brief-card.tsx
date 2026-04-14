import type { FallbackBrief } from "../lib/types";

export function FallbackBriefCard({ brief }: { brief?: FallbackBrief | null }) {
  return (
    <div className="card stack">
      <h2 className="section-title">Fallback Brief</h2>
      {!brief ? <div className="muted">当前还没有 fallback brief。</div> : null}
      {brief ? <pre className="mono brief-pre">{brief.markdown}</pre> : null}
    </div>
  );
}
