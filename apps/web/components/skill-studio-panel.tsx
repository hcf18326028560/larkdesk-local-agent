"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { MvpSkillCatalogItem, MvpSkillConfig } from "../lib/types";

const MAX_VISIBLE_SKILLS = 20;

interface SkillStudioPanelProps {
  open: boolean;
  availableSkills: MvpSkillCatalogItem[];
  selectedSkills: MvpSkillConfig[];
  loading?: boolean;
  error?: string | null;
  onChange: (skills: MvpSkillConfig[]) => void;
  onRefresh?: () => Promise<void> | void;
}

interface SkillDraftState {
  id?: string;
  name: string;
  description: string;
  scope: "global" | "task";
  toolHintsText: string;
  promptHintsText: string;
  memoryLayersText: string;
}

function toCsv(values?: string[]) {
  return (values ?? []).join(", ");
}

function fromCsv(input: string) {
  return input.split(",").map((item) => item.trim()).filter(Boolean);
}

function createEmptyDraft(): SkillDraftState {
  return {
    name: "",
    description: "",
    scope: "global",
    toolHintsText: "",
    promptHintsText: "",
    memoryLayersText: "",
  };
}

function draftFromSkill(skill: MvpSkillCatalogItem): SkillDraftState {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    scope: skill.scope,
    toolHintsText: toCsv(skill.toolHints),
    promptHintsText: toCsv(skill.promptHints),
    memoryLayersText: toCsv(skill.memoryLayers),
  };
}

export function SkillStudioPanel({
  open,
  availableSkills,
  selectedSkills,
  loading = false,
  error = null,
  onChange,
  onRefresh,
}: SkillStudioPanelProps) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<SkillDraftState>(createEmptyDraft());
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [busySkillId, setBusySkillId] = useState<string | null>(null);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const [draftOpen, setDraftOpen] = useState(false);
  const selectedSkillIds = useMemo(() => new Set(selectedSkills.map((skill) => skill.id)), [selectedSkills]);
  const selectedCount = selectedSkills.length;
  const activeCount = useMemo(() => availableSkills.filter((skill) => skill.status === "active").length, [availableSkills]);
  const userSkillCount = useMemo(() => availableSkills.filter((skill) => skill.source === "user").length, [availableSkills]);
  const pendingAdoptionCount = useMemo(
    () => availableSkills.filter((skill) => skill.source === "user" && skill.adoptionStatus === "pending_confirmation" && skill.status === "active").length,
    [availableSkills],
  );

  const visibleCatalog = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const sorted = [...availableSkills].sort((left, right) => {
      if (left.source !== right.source) {
        return left.source === "system" ? -1 : 1;
      }
      if (left.status !== right.status) {
        return left.status === "active" ? -1 : 1;
      }
      return left.name.localeCompare(right.name, "zh-CN");
    });
    const filtered = !normalizedQuery
      ? sorted
      : sorted.filter((skill) =>
          [skill.name, skill.description, skill.packName, skill.source, skill.status]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(normalizedQuery)),
        );
    return filtered.slice(0, MAX_VISIBLE_SKILLS);
  }, [availableSkills, query]);
  const hiddenCount = Math.max(availableSkills.length - visibleCatalog.length, 0);

  useEffect(() => {
    if (!open) {
      setFeedback(null);
      setEditingSkillId(null);
      setDraft(createEmptyDraft());
      setDraftOpen(false);
    }
  }, [open]);

  if (!open) {
    return null;
  }
  if (collapsed) {
    return (
      <section className="skills-studio-panel skills-studio-collapsed">
        <button className="skills-collapsed-summary" type="button" onClick={() => setCollapsed(false)} aria-expanded="false">
          <span className="skills-collapsed-copy">
            <strong>Skills</strong>
            <span className="skills-collapsed-note">已选 {selectedSkills.length} / 可见 {Math.min(activeCount, MAX_VISIBLE_SKILLS)}</span>
          </span>
          <span className="skills-collapsed-action">展开</span>
        </button>
        <div className="skills-selected-chips skills-selected-chips-inline">
          {selectedSkills.length > 0 ? (
            <>
              {selectedSkills.slice(0, 5).map((skill) => <span key={skill.id} className="pill pill-neutral">{skill.label}</span>)}
              {selectedSkills.length > 5 ? <span className="skills-inline-more">+{selectedSkills.length - 5}</span> : null}
            </>
          ) : (
            <span className="muted">未选择技能</span>
          )}
        </div>
      </section>
    );
  }

  function resetDraft() {
    setEditingSkillId(null);
    setDraft(createEmptyDraft());
    setDraftOpen(false);
  }

  function upsertSelectedSkill(nextSkill: MvpSkillConfig) {
    const next = [...selectedSkills];
    const index = next.findIndex((skill) => skill.id === nextSkill.id);
    if (index >= 0) {
      next[index] = nextSkill;
    } else {
      next.push(nextSkill);
    }
    onChange(next);
  }

  function removeSelectedSkill(skillId: string) {
    onChange(selectedSkills.filter((skill) => skill.id !== skillId));
  }

  async function refreshCatalog() {
    await onRefresh?.();
  }

  async function handleDraftSubmit() {
    if (!draft.name.trim() || !draft.description.trim()) {
      setFeedback("名称和说明都需要填写。");
      return;
    }
    try {
      setSubmittingDraft(true);
      setFeedback(null);
      if (editingSkillId) {
        await api.updateSkill(editingSkillId, {
          name: draft.name.trim(),
          description: draft.description.trim(),
          scope: draft.scope,
          toolHints: fromCsv(draft.toolHintsText),
          promptHints: fromCsv(draft.promptHintsText),
          memoryLayers: fromCsv(draft.memoryLayersText),
        });
        setFeedback("技能已更新。");
      } else {
        await api.createSkill({
          name: draft.name.trim(),
          description: draft.description.trim(),
          scope: draft.scope,
          toolHints: fromCsv(draft.toolHintsText),
          promptHints: fromCsv(draft.promptHintsText),
          memoryLayers: fromCsv(draft.memoryLayersText),
        });
        setFeedback("用户技能已创建。");
      }
      resetDraft();
      await refreshCatalog();
    } catch (submitError) {
      setFeedback(submitError instanceof Error ? submitError.message : "技能保存失败。");
    } finally {
      setSubmittingDraft(false);
    }
  }

  async function runSkillMutation(skillId: string, action: () => Promise<unknown>, successMessage: string) {
    try {
      setBusySkillId(skillId);
      setFeedback(null);
      await action();
      setFeedback(successMessage);
      await refreshCatalog();
    } catch (mutationError) {
      setFeedback(mutationError instanceof Error ? mutationError.message : "技能操作失败。");
    } finally {
      setBusySkillId(null);
    }
  }

  return (
    <section className="skills-studio-panel">
      <div className="skills-studio-header skills-studio-header-light">
        <div className="skills-studio-heading">
          <span className="skills-studio-eyebrow">Skills workspace</span>
          <strong>技能工作台</strong>
          <p>聚焦当前主工作集，保留前 20 个技能的宽松卡片视图，方便筛选、启停与纳入任务。</p>
        </div>
        <div className="skills-header-actions">
          <span className="pill pill-neutral">已选 {selectedSkills.length}</span>
          <span className="pill pill-neutral">展示 {visibleCatalog.length} / {availableSkills.length}</span>
          <button className="button ghost skills-collapse-toggle" type="button" onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}>
            轻收起
          </button>
        </div>
      </div>

      <div className="skills-overview-grid">
        <div className="skills-stats-strip skills-stats-strip-compact">
          <div className="skills-stat-card skills-stat-chip">
            <span>可用技能</span>
            <strong>{activeCount}</strong>
          </div>
          <div className="skills-stat-card skills-stat-chip">
            <span>用户技能</span>
            <strong>{userSkillCount}</strong>
          </div>
          <div className="skills-stat-card skills-stat-chip">
            <span>当前任务已选</span>
            <strong>{selectedCount}</strong>
          </div>
          <div className="skills-stat-card skills-stat-chip">
            <span>待确认自动技能</span>
            <strong>{pendingAdoptionCount}</strong>
          </div>
        </div>

        <div className="skills-selection-panel" aria-label="已选技能快捷入口">
          <div className="skills-selection-header">
            <strong>已选技能</strong>
            <span>{selectedSkills.length > 0 ? `${selectedSkills.length} 个` : "未选择"}</span>
          </div>
          <div className="skills-quick-strip">
            {selectedSkills.length > 0 ? (
              <>
                {selectedSkills.map((skill) => (
                  <button key={skill.id} className="skills-quick-chip" type="button" onClick={() => removeSelectedSkill(skill.id)}>
                    <span>{skill.label}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </>
            ) : (
              <span className="skills-quick-empty">还没有加入技能，可从下方轻量选择。</span>
            )}
          </div>
        </div>
      </div>

      <div className="skills-creation-panel">
        <div className="skills-creation-copy">
          <strong>{editingSkillId ? "编辑用户技能" : "新建用户技能"}</strong>
          <span>{draftOpen ? "表单已展开，可直接编辑字段。" : "默认收起，避免压缩左侧工作台内容。"}</span>
        </div>
        <div className="skills-toolbar">
          <input
            className="input"
            placeholder="搜索技能名称、说明、来源或状态"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            className={`button secondary skills-draft-toggle ${draftOpen ? "is-open" : ""}`}
            type="button"
            onClick={() => {
              if (draftOpen) {
                resetDraft();
                return;
              }
              setEditingSkillId(null);
              setDraft(createEmptyDraft());
              setDraftOpen(true);
            }}
            aria-expanded={draftOpen}
          >
            {draftOpen ? "收起新建" : "新建"}
          </button>
        </div>
      </div>

      <div className="skills-library-header">
        <div>
          <strong>技能目录</strong>
          <p>默认展示主工作集前 {MAX_VISIBLE_SKILLS} 个技能，支持搜索、纳入任务与状态管理。</p>
        </div>
        <span className="skills-library-caption">{hiddenCount > 0 ? `其余 ${hiddenCount} 个技能保持折叠` : "已展示全部技能"}</span>
      </div>

      <div className={`skills-draft-card ${draftOpen ? "is-open" : "is-collapsed"}`}>
        <button
          className="skills-draft-header"
          type="button"
          onClick={() => {
            if (draftOpen) {
              resetDraft();
            } else {
              setDraftOpen(true);
            }
          }}
          aria-expanded={draftOpen}
        >
          <span className="skills-draft-header-copy">
            <strong>{editingSkillId ? "编辑用户技能" : "新建用户技能"}</strong>
            <span className="skills-draft-header-note">展开后再填写，减少侧栏压迫感。</span>
          </span>
          <span className="skills-draft-header-action">{draftOpen ? "收起" : "展开"}</span>
        </button>
        {draftOpen ? (
          <div className="skills-draft-grid">
            <input
              className="input"
              placeholder="技能名称"
              value={draft.name}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            />
            <select
              className="input"
              value={draft.scope}
              onChange={(event) => setDraft((current) => ({ ...current, scope: event.target.value as "global" | "task" }))}
            >
              <option value="global">全局</option>
              <option value="task">任务级</option>
            </select>
            <input
              className="input skills-draft-wide"
              placeholder="技能说明"
              value={draft.description}
              onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
            />
            <input
              className="input"
              placeholder="tool hints，逗号分隔"
              value={draft.toolHintsText}
              onChange={(event) => setDraft((current) => ({ ...current, toolHintsText: event.target.value }))}
            />
            <input
              className="input"
              placeholder="prompt hints，逗号分隔"
              value={draft.promptHintsText}
              onChange={(event) => setDraft((current) => ({ ...current, promptHintsText: event.target.value }))}
            />
            <input
              className="input"
              placeholder="memory layers，逗号分隔"
              value={draft.memoryLayersText}
              onChange={(event) => setDraft((current) => ({ ...current, memoryLayersText: event.target.value }))}
            />
            <div className="skills-draft-actions">
              <button className="button studio-submit-button" type="button" onClick={() => void handleDraftSubmit()} disabled={submittingDraft}>
                {submittingDraft ? "保存中..." : editingSkillId ? "保存编辑" : "创建技能"}
              </button>
              <button className="button ghost" type="button" onClick={resetDraft}>
                取消
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {feedback ? <div className="spotlight-note">{feedback}</div> : null}
      {loading ? <div className="muted">正在加载技能目录...</div> : null}
      {error ? <div className="error-note">{error}</div> : null}

      <div className="skills-library-list skills-library-rail">
        {visibleCatalog.map((skill) => {
          const selected = selectedSkillIds.has(skill.id);
          const archived = skill.status === "archived";
          const quarantined = skill.status === "quarantined";
          const pendingAdoption = skill.adoptionStatus === "pending_confirmation";
          return (
            <article key={skill.id} className={`skills-library-item skills-library-item-dense skills-library-item-rail ${selected ? "is-selected" : ""} ${archived ? "is-archived" : ""}`}>
              <div className="skills-library-meta skills-library-meta-rail">
                <div className="skills-library-title-row skills-library-title-row-rail">
                  <strong>{skill.name}</strong>
                  <div className="skills-library-badges">
                    {selected ? <span className="skills-selected-chip">当前任务中</span> : null}
                    {pendingAdoption ? <span className="skills-selected-chip skills-pending-chip">待确认</span> : null}
                    <span className={`skills-library-status ${quarantined ? "is-warning" : archived ? "is-danger" : skill.enabled ? "" : "is-muted"}`}>
                      {skill.status === "active" ? (skill.enabled ? "启用中" : "已停用") : skill.status === "quarantined" ? "已隔离" : "已归档"}
                    </span>
                  </div>
                </div>
                <div className="skills-library-description">{skill.description}</div>
                <div className="skills-library-inline-meta skills-library-inline-meta-rail">
                  <span>来源：{skill.packName ?? (skill.source === "system" ? "skills.yaml" : "Web 用户库")}</span>
                  <span>{skill.source === "system" ? "系统技能" : "用户技能"}</span>
                  <span>{skill.scope === "global" ? "全局" : "任务级"}</span>
                  <span className={`skills-library-status ${pendingAdoption ? "is-pending" : ""}`}>
                    {pendingAdoption ? "待确认" : "已采纳"}
                  </span>
                </div>
                {(skill.toolHints?.length || skill.promptHints?.length || skill.memoryLayers?.length) ? (
                  <div className="skills-library-tags skills-library-tags-rail">
                    {(skill.toolHints ?? []).slice(0, 3).map((hint) => (
                      <span key={`${skill.id}-tool-${hint}`} className="pill pill-neutral">{hint}</span>
                    ))}
                    {(skill.memoryLayers ?? []).slice(0, 3).map((layer) => (
                      <span key={`${skill.id}-memory-${layer}`} className="pill pill-neutral">{layer}</span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="skills-item-actions skills-item-actions-rail">
                <button
                  className="button ghost"
                  type="button"
                  onClick={() => {
                    if (selected) {
                      removeSelectedSkill(skill.id);
                    } else {
                      upsertSelectedSkill({ id: skill.id, label: skill.name, description: skill.description });
                    }
                  }}
                  disabled={archived}
                >
                  {selected ? "移出当前任务" : "加入当前任务"}
                </button>
                <button
                  className="button ghost"
                  type="button"
                  onClick={() =>
                    void runSkillMutation(
                      skill.id,
                      () => api.updateSkill(skill.id, { enabled: !skill.enabled }),
                      skill.enabled ? "技能已停用。" : "技能已启用。",
                    )
                  }
                  disabled={busySkillId === skill.id || archived}
                >
                  {skill.enabled ? "停用" : "启用"}
                </button>
                {skill.source === "user" ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => {
                      setEditingSkillId(skill.id);
                      setDraft(draftFromSkill(skill));
                      setDraftOpen(true);
                    }}
                    disabled={busySkillId === skill.id}
                  >
                    编辑
                  </button>
                ) : null}
                {skill.source === "user" && pendingAdoption ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void runSkillMutation(skill.id, () => api.adoptSkill(skill.id), "技能已采纳。")}
                    disabled={busySkillId === skill.id}
                  >
                    采纳
                  </button>
                ) : null}
                {skill.source === "user" && skill.status === "active" ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void runSkillMutation(skill.id, () => api.quarantineSkill(skill.id), "技能已移入隔离区。")}
                    disabled={busySkillId === skill.id}
                  >
                    隔离
                  </button>
                ) : null}
                {skill.source === "user" && skill.status !== "active" ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void runSkillMutation(skill.id, () => api.restoreSkill(skill.id), "技能已恢复。")}
                    disabled={busySkillId === skill.id}
                  >
                    恢复
                  </button>
                ) : null}
                {skill.source === "user" ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void runSkillMutation(skill.id, () => api.archiveSkill(skill.id), "技能已归档。")}
                    disabled={busySkillId === skill.id || archived}
                  >
                    删除/归档
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
