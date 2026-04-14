"use client";

import type { MvpChatThread } from "../lib/types";

function formatThreadTime(value?: string | null) {
  if (!value) {
    return "尚无消息";
  }
  return new Date(value).toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatThreadTitle(thread: MvpChatThread) {
  return thread.title?.trim() || `线程 ${thread.id.slice(0, 6)}`;
}

export function ChatThreadListCard({
  threads,
  selectedThreadId,
  showArchived,
  onSelect,
  onToggleArchived,
  onArchive,
  onDelete,
  onContinue,
}: {
  threads: MvpChatThread[];
  selectedThreadId?: string | null;
  showArchived: boolean;
  onSelect: (threadId: string) => void;
  onToggleArchived: () => void;
  onArchive: (threadId: string) => void;
  onDelete: (threadId: string) => void;
  onContinue: (threadId: string) => void;
}) {
  return (
    <div className="card stack thread-list-card">
      <div className="row-between thread-list-header">
        <div>
          <h2 className="section-title">历史会话</h2>
          <div className="muted thread-list-subtitle">改为横条式列表，便于快速浏览、切换与继续对话。</div>
        </div>
        <button className="button ghost thread-list-toggle" type="button" onClick={onToggleArchived}>
          {showArchived ? "隐藏归档" : "显示归档"}
        </button>
      </div>
      <div className="thread-list thread-list-compact-rail">
        {threads.length === 0 ? <div className="muted">暂无线程。</div> : null}
        {threads.map((thread) => {
          const isSelected = thread.id === selectedThreadId;
          const isRecoverable = Boolean(thread.isArchived || thread.isDeleted);
          return (
            <article key={thread.id} className={`thread-item thread-item-rail ${isSelected ? "selected" : ""}`}>
              <button className="thread-main thread-main-rail" type="button" onClick={() => onSelect(thread.id)}>
                <div className="thread-main-row">
                  <div className="thread-main-copy">
                    <strong>{formatThreadTitle(thread)}</strong>
                    <div className="thread-main-meta muted">
                      <span>{thread.stageRole || "user"}</span>
                      <span className="thread-meta-separator">·</span>
                      <span>{formatThreadTime(thread.lastMessageAt)}</span>
                      <span className="thread-meta-separator">·</span>
                      <span className="thread-id-inline">#{thread.id.slice(0, 8)}</span>
                    </div>
                  </div>
                  <span className={`status-pill ${thread.status === "completed" ? "completed" : thread.status === "deleted" ? "failed" : ""}`}>
                    {thread.status}
                  </span>
                </div>
              </button>
              <div className="button-row thread-item-actions-inline">
                <button className="button ghost thread-inline-action" type="button" onClick={() => void navigator.clipboard.writeText(thread.id)}>
                  复制 ID
                </button>
                {!thread.isArchived && !thread.isDeleted ? (
                  <button className="button ghost thread-inline-action" type="button" onClick={() => onArchive(thread.id)}>
                    归档
                  </button>
                ) : null}
                {isRecoverable ? (
                  <button className="button secondary thread-inline-action" type="button" onClick={() => onContinue(thread.id)}>
                    继续
                  </button>
                ) : null}
                {!thread.isDeleted ? (
                  <button className="button ghost thread-inline-action" type="button" onClick={() => onDelete(thread.id)}>
                    删除
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
