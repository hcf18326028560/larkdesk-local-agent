"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CreateTaskForm } from "../components/create-task-form";
import { ProviderUsageCard } from "../components/provider-usage-card";
import { TaskList } from "../components/task-list";
import { api } from "../lib/api";
import { usePolling } from "../lib/polling";
import type { MvpSkillConfig } from "../lib/types";

const COPILOT_BILLING_URL =
  "https://github.com/settings/billing/premium_requests_usage?period=3&group=7&customer=82998004&chart_selection=2";
const HOME_LEFT_SIDEBAR_STORAGE_KEY = "mvp.home.leftSidebarHidden";
const HOME_RIGHT_SIDEBAR_STORAGE_KEY = "mvp.home.rightSidebarHidden";
const MAX_AUTO_SELECTED_SKILLS = 20;

export default function HomePage() {
  const router = useRouter();
  const [leftSidebarHidden, setLeftSidebarHidden] = useState(false);
  const [rightSidebarHidden, setRightSidebarHidden] = useState(true);
  const [skillsEntryPulse, setSkillsEntryPulse] = useState(false);
  const [selectedSkills, setSelectedSkills] = useState<MvpSkillConfig[]>([]);
  const [skillsRefreshTick, setSkillsRefreshTick] = useState(0);

  const { data, loading, error } = usePolling(() => api.listTasks(), [], 3000);
  const { data: modelData } = usePolling(() => api.getModelCatalog(), [], 10000);
  const { data: presetData } = usePolling(() => api.getPresets(), [], 10000);
  const { data: usageData } = usePolling(() => api.usageOverview(), [], 15000);
  const { data: skillsData } = usePolling(() => api.listSkills(), [skillsRefreshTick], 15000);

  const tasks = useMemo(
    () => [...(data?.tasks ?? [])].sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()),
    [data?.tasks],
  );
  const latestTask = tasks[0];
  const availableSkills = useMemo(
    () => (skillsData?.skills ?? []).filter((skill) => skill.status === "active" && skill.enabled),
    [skillsData?.skills],
  );
  const autoSelectedSkills = useMemo<MvpSkillConfig[]>(
    () =>
      availableSkills.slice(0, MAX_AUTO_SELECTED_SKILLS).map((skill) => ({
        id: skill.id,
        label: skill.name,
        description: skill.description,
      })),
    [availableSkills],
  );

  const providersWithRemaining = useMemo(
    () =>
      (usageData?.overview?.providers ?? []).filter(
        (provider) => Boolean(provider.externalMetrics && Object.keys(provider.externalMetrics).length > 0),
      ),
    [usageData?.overview?.providers],
  );
  const latestUpdatedLabel = latestTask ? new Date(latestTask.updatedAt).toLocaleString() : "暂无";

  useEffect(() => {
    try {
      const left = window.localStorage.getItem(HOME_LEFT_SIDEBAR_STORAGE_KEY);
      const right = window.localStorage.getItem(HOME_RIGHT_SIDEBAR_STORAGE_KEY);
      if (left === "true" || left === "false") {
        setLeftSidebarHidden(left === "true");
      }
      if (right === "true" || right === "false") {
        setRightSidebarHidden(right === "true");
      }
    } catch {
      // localStorage is optional; keep default layout when unavailable.
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(HOME_LEFT_SIDEBAR_STORAGE_KEY, String(leftSidebarHidden));
    } catch {
      // Ignore storage failures.
    }
  }, [leftSidebarHidden]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HOME_RIGHT_SIDEBAR_STORAGE_KEY, String(rightSidebarHidden));
    } catch {
      // Ignore storage failures.
    }
  }, [rightSidebarHidden]);

  useEffect(() => {
    if (autoSelectedSkills.length === 0) {
      return;
    }
    setSelectedSkills((current) => (current.length === 0 ? autoSelectedSkills : current));
  }, [autoSelectedSkills]);

  useEffect(() => {
    if (selectedSkills.length > 0) {
      setSkillsEntryPulse(true);
    }
  }, [selectedSkills.length]);

  return (
    <div
      className={`grid workspace-home-layout studio-home-layout ${leftSidebarHidden ? "left-sidebar-hidden" : ""} ${
        rightSidebarHidden ? "right-sidebar-hidden" : ""
      }`}
    >
      {leftSidebarHidden ? (
        <button className="home-edge-toggle home-edge-toggle-left" type="button" onClick={() => setLeftSidebarHidden(false)}>
          任务
        </button>
      ) : null}
      {rightSidebarHidden ? (
        <button className="home-edge-toggle home-edge-toggle-right" type="button" onClick={() => setRightSidebarHidden(false)}>
          状态
        </button>
      ) : null}

      {!leftSidebarHidden ? (
        <aside className="stack workspace-home-left workspace-sidebar studio-sidebar-surface home-sidebar-panel">
          <div className="home-sidebar-top">
            <div className="home-connection-pill">Connected</div>
            <div className="home-rail-menu">
              <Link
                className={`home-rail-link home-rail-link-skills ${skillsEntryPulse ? "active" : ""}`}
                href="/skills"
              >
                <span>Skills</span>
                <strong>{selectedSkills.length}</strong>
              </Link>
            </div>
          </div>

          <div className="workspace-sidebar-header">
            <div>
              <div className="section-kicker">任务工作区</div>
              <h2 className="section-title">历史会话</h2>
            </div>
            <button className="nav-link" type="button" onClick={() => setLeftSidebarHidden(true)}>
              收起
            </button>
          </div>

          {loading ? <div className="card panel-elevated">加载任务中...</div> : null}
          {error ? <div className="card error-note">加载失败：{error}</div> : null}
          <TaskList tasks={tasks} />

          <button className="home-settings-link" type="button" onClick={() => setRightSidebarHidden(false)}>
            Settings
          </button>
        </aside>
      ) : null}

      <main className="stack workspace-home-main workspace-main-column home-main-column">
        <section className="studio-center-stage home-launch-shell home-launch-shell-simplified">
          <div className="home-launch-header">
            <div>
              <div className="section-kicker">任务创建</div>
              <h1 className="section-title home-launch-heading">直接发起新任务</h1>
            </div>
            <Link className="button ghost home-skills-entry" href="/skills">
              打开 Skills 管理
            </Link>
          </div>

          <div className="muted home-launch-caption">
            首页主区仅保留真正需要的创建入口；历史任务和系统状态分别放在左右侧栏。
          </div>

          <div className="home-composer-dock home-composer-dock-simplified">
            <CreateTaskForm
              modelCatalog={modelData?.models ?? []}
              presets={presetData?.presets ?? []}
              selectedSkills={selectedSkills}
              forceAdvancedOpen={false}
              placeholder="Message IAI..."
              onCreate={async (payload, onProgress) => {
                onProgress("正在创建任务...");
                const response = await api.createTask({
                  title: payload.title,
                  requirementText: payload.requirementText,
                  stageModelConfig: payload.stageModelConfig,
                  fallbackEnabled: payload.fallbackEnabled,
                  criticEnabled: payload.criticEnabled,
                  modelPresetKey: payload.modelPresetKey,
                  permissionMode: payload.permissionMode,
                  skills: payload.skills,
                  runtimeMode: payload.debugMode ? "mock" : "cli",
                  executorMode: payload.debugMode ? "report_only" : "workspace_write",
                });
                onProgress("任务已启动，正在打开详情...");
                router.push(`/tasks/${response.task.id}`);
              }}
            />
          </div>
        </section>
      </main>

      {!rightSidebarHidden ? (
        <aside className="stack workspace-home-right workspace-sidebar workspace-status-sidebar studio-sidebar-surface home-sidebar-panel">
          <div className="workspace-sidebar-header">
            <div>
              <div className="section-kicker">状态看板</div>
              <h2 className="section-title">状态</h2>
            </div>
            <button className="nav-link" type="button" onClick={() => setRightSidebarHidden(true)}>
              收起
            </button>
          </div>

          <div className="card stack status-stack-card right-sidebar-panel status-overview-card">
            <div className="row-between">
              <strong>系统概览</strong>
              <span className="pill pill-neutral">实时</span>
            </div>
            <div className="status-data-list status-data-list-dense">
              <div className="status-data-row">
                <span className="muted">最新任务</span>
                <strong>{latestTask ? latestTask.id.slice(0, 8) : "暂无"}</strong>
              </div>
              <div className="status-data-row">
                <span className="muted">最近更新</span>
                <strong>{latestUpdatedLabel}</strong>
              </div>
              <div className="status-data-row">
                <span className="muted">真实额度源</span>
                <strong>{providersWithRemaining.length}</strong>
              </div>
            </div>
          </div>

          <div className="card stack status-stack-card right-sidebar-panel status-observe-card">
            <div className="row-between">
              <strong>观测与用量</strong>
              <span className="pill pill-neutral">观测</span>
            </div>
            <div className="muted">只展示真实可观测状态、真实 provider 额度与官方入口。</div>
            <a className="button ghost sidebar-link-button" href={COPILOT_BILLING_URL} target="_blank" rel="noreferrer">
              打开 GitHub Billing ↗
            </a>
          </div>

          <div className="stack home-provider-stack">
            {providersWithRemaining.length > 0 ? (
              providersWithRemaining.map((provider) => (
                <ProviderUsageCard key={provider.provider} provider={provider} compact />
              ))
            ) : (
              <div className="card stack status-stack-card">
                <strong>Provider 用量</strong>
                <div className="muted">当前没有可显示的真实余额信息，系统不会伪造或主动探测。</div>
              </div>
            )}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
