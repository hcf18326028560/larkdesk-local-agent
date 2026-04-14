import type { MvpEvent } from "../lib/types";

export function EventStream({ events }: { events: MvpEvent[] }) {
  return (
    <div className="card">
      <h2 className="section-title">事件 / 日志流</h2>
      <div className="stack">
        {events.map((event) => (
          <div key={event.id} className="event-card">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <strong>{event.title}</strong>
              <span className="muted">{new Date(event.createdAt).toLocaleString()}</span>
            </div>
            <div className="muted">{event.stage || event.type}</div>
            {event.detail ? <p>{event.detail}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
