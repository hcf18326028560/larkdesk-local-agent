"use client";

import type { MvpChatMessage } from "../lib/types";

function groupBySession(messages: MvpChatMessage[]) {
  const groups = new Map<string, MvpChatMessage[]>();
  for (const message of messages) {
    const sessionId = message.sessionId || "unknown";
    const bucket = groups.get(sessionId);
    if (bucket) {
      bucket.push(message);
    } else {
      groups.set(sessionId, [message]);
    }
  }
  return [...groups.entries()];
}

export function SessionInfoCard({ messages }: { messages: MvpChatMessage[] }) {
  const sessions = groupBySession(messages);

  return (
    <div className="card stack">
      <div className="row-between">
        <h2 className="section-title">会话信息</h2>
        <span className="pill pill-neutral">{sessions.length} sessions</span>
      </div>
      {sessions.length === 0 ? <div className="muted">当前线程还没有会话消息。</div> : null}
      {sessions.map(([sessionId, items]) => {
        const latest = items[items.length - 1];
        return (
          <div key={sessionId} className="message-card">
            <strong>{sessionId}</strong>
            <div className="muted">消息数：{items.length}</div>
            <div className="muted">
              最近更新：{latest?.createdAt ? new Date(latest.createdAt).toLocaleString() : "暂无"}
            </div>
          </div>
        );
      })}
    </div>
  );
}
