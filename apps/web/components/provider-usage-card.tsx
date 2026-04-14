"use client";

import type { MvpUsageProviderMetrics } from "../lib/types";

const STATUS_LABELS: Record<string, string> = {
  remaining: "剩余额度",
  used: "已使用",
  resetAt: "重置时间",
  status: "状态",
};

export function ProviderUsageCard(
  { provider, compact = false }: { provider: MvpUsageProviderMetrics; compact?: boolean },
) {
  const externalEntries = Object.entries(provider.externalMetrics ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (externalEntries.length === 0) {
    return null;
  }
  return (
    <div className={`card stack usage-provider-card ${compact ? "usage-provider-card-compact" : ""}`}>
      <div className="row-between">
        <div>
          <h3 className="section-subtitle" style={{ margin: 0 }}>{provider.label}</h3>
          <div className="muted">{provider.provider}</div>
        </div>
        <span className="pill pill-neutral">{provider.models.length || 0} models</span>
      </div>
      {provider.lastUsedAt && !compact ? <div className="muted">最近成功读取：{new Date(provider.lastUsedAt).toLocaleString()}</div> : null}
      <div className="usage-metric-grid">
        {externalEntries.map(([key, value]) => (
          <div key={key} className="usage-metric-card">
            <span className="muted">{STATUS_LABELS[key] || key}</span>
            <strong>{String(value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
