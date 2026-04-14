import type { SecretarySummary } from "../lib/types";

export function SecretarySummaryCard({ summary }: { summary?: SecretarySummary | null }) {
  return (
    <div className="card stack">
      <h2 className="section-title">Secretary Summary</h2>
      {!summary ? <div className="muted">尚未生成结构化秘书摘要。</div> : null}
      {summary ? (
        <>
          <Section title="Must Do" items={summary.mustDo} />
          <Section title="Risks" items={summary.risks} />
          <Section title="Optional" items={summary.optional} />
          <Section title="Conflicts" items={summary.conflicts} />
          <Section title="Relevant Files" items={summary.relevantFiles} mono />
          <Section title="Decision Notes" items={summary.decisionNotes} />
        </>
      ) : null}
    </div>
  );
}

function Section({ title, items, mono = false }: { title: string; items: string[]; mono?: boolean }) {
  return (
    <div className="message-card">
      <strong>{title}</strong>
      {items.length ? (
        <div className={mono ? "mono" : undefined}>{items.map((item) => `• ${item}`).join("\n")}</div>
      ) : (
        <div className="muted">无</div>
      )}
    </div>
  );
}
