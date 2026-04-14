"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ModelCatalogItem, ModelPreset, MvpPermissionMode, MvpSkillConfig, StageModelConfig } from "../lib/types";


interface AttachmentPreviewItem {
  id: string;
  name: string;
  size: number;
  type: string;
  isImage: boolean;
}

interface CreateTaskFormProps {
  modelCatalog: ModelCatalogItem[];
  presets: ModelPreset[];
  onCreate: (
    payload: {
      title?: string;
      requirementText: string;
      permissionMode: MvpPermissionMode;
      skills: MvpSkillConfig[];
      stageModelConfig: StageModelConfig;
      modelPresetKey?: string;
      criticEnabled: boolean;
      fallbackEnabled: boolean;
      debugMode: boolean;
      workspaceRoot?: string | null;
    },
    onProgress: (message: string) => void,
  ) => Promise<void>;
  resetCounter?: number;
  selectedSkills?: MvpSkillConfig[];
  forceAdvancedOpen?: boolean;
  variant?: string;
  placeholder?: string;
}

const ROLES: Array<{ key: keyof StageModelConfig; label: string; role: ModelCatalogItem["supportedRoles"][number] }> = [
  { key: "planning", label: "Planning", role: "planning" },
  { key: "secretary", label: "Secretary", role: "secretary" },
  { key: "critic", label: "Critic", role: "critic" },
  { key: "finalizer", label: "Finalizer", role: "finalizer" },
  { key: "reviewer", label: "Reviewer", role: "reviewer" },
  { key: "executor", label: "Executor", role: "executor" },
  { key: "fallbackExecutor", label: "Fallback", role: "fallback_executor" },
];

function isModelSelectable(model: ModelCatalogItem) {
  return model.key === "none" || model.availability !== "mock";
}

const STAGE_CONFIG_EXPANDED_STORAGE_KEY = "mvp.createTask.showStageConfig";
const DEFAULT_SKILLS: MvpSkillConfig[] = [
  { id: "filesystem-inspector", label: "文件系统检视" },
  { id: "repo-context-reader", label: "仓库上下文读取" },
];
const PERMISSION_MODE_OPTIONS: Array<{ value: MvpPermissionMode; label: string; description: string }> = [
  { value: "default", label: "默认", description: "沿用系统默认权限策略。" },
  { value: "read_only", label: "只读", description: "仅用于分析/查看，不写入工作区。" },
  { value: "workspace_write", label: "工作区写入", description: "允许在当前工作区内修改文件。" },
  { value: "full_access", label: "完全访问", description: "预留模式；当前仅展示，不承诺额外执行效果。" },
];

export function CreateTaskForm({
  modelCatalog,
  presets,
  onCreate,
  selectedSkills,
  forceAdvancedOpen,
  placeholder,
  resetCounter,
}: CreateTaskFormProps) {
  const defaultPreset = presets[0];
  const [title, setTitle] = useState("");
  const [requirementText, setRequirementText] = useState("");
  const [selectedPresetKey, setSelectedPresetKey] = useState(defaultPreset?.key ?? "custom");
  const [stageModelConfig, setStageModelConfig] = useState<StageModelConfig>(
    defaultPreset?.stageModelConfig ?? {
      planning: { modelKey: "copilot_opus46", reasoningLevel: "high", operatingMode: "plan" },
      secretary: { modelKey: "claude_gpt54" },
      critic: { modelKey: "gemini_25_api" },
      finalizer: { modelKey: "claude_gpt54" },
      reviewer: { modelKey: "claude_gpt54", operatingMode: "plan" },
      executor: { modelKey: "codex_gpt54", reasoningLevel: "medium", operatingMode: "agent" },
      fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
    },
  );
  const [criticEnabled, setCriticEnabled] = useState(defaultPreset?.criticEnabled ?? true);
  const [fallbackEnabled, setFallbackEnabled] = useState(defaultPreset?.fallbackEnabled ?? true);
  const [debugMode, setDebugMode] = useState(false);
  const [permissionMode, setPermissionMode] = useState<MvpPermissionMode>("workspace_write");
  const [skills, setSkills] = useState<MvpSkillConfig[]>(selectedSkills?.length ? selectedSkills : DEFAULT_SKILLS);
  const [submitting, setSubmitting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [attachmentItems, setAttachmentItems] = useState<AttachmentPreviewItem[]>([]);
  const initializedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const customPresetKey = presets.find((item) => item.key === "custom")?.key ?? "custom";
  const [showStageConfig, setShowStageConfig] = useState(false);
  const selectedPreset = presets.find((item) => item.key === selectedPresetKey);
  const roleCoverageCount = useMemo(
    () => ROLES.filter((item) => Boolean(stageModelConfig[item.key]?.modelKey) && stageModelConfig[item.key]?.modelKey !== "none").length,
    [stageModelConfig],
  );

  useEffect(() => {
    if (initializedRef.current || presets.length === 0) {
      return;
    }
    initializedRef.current = true;
    const preset = defaultPreset ?? presets[0];
    if (!preset) {
      return;
    }
    setSelectedPresetKey(preset.key);
    setStageModelConfig(cloneStageModelConfig(preset.stageModelConfig));
    setCriticEnabled(preset.criticEnabled);
    setFallbackEnabled(preset.fallbackEnabled);
  }, [defaultPreset, presets]);

  useEffect(() => {
    try {
      const storedValue = window.localStorage.getItem(STAGE_CONFIG_EXPANDED_STORAGE_KEY);
      if (storedValue === "true" || storedValue === "false") {
        setShowStageConfig(storedValue === "true");
      }
    } catch {
      // localStorage is optional; keep the default collapsed state when unavailable.
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STAGE_CONFIG_EXPANDED_STORAGE_KEY, String(showStageConfig));
    } catch {
      // Ignore storage failures; form interaction should still work.
    }
  }, [showStageConfig]);

  useEffect(() => {
    if (selectedSkills) {
      setSkills(selectedSkills.length > 0 ? selectedSkills : []);
    }
  }, [selectedSkills]);

  useEffect(() => {
    if (typeof forceAdvancedOpen === "boolean") {
      setShowStageConfig(forceAdvancedOpen);
    }
  }, [forceAdvancedOpen]);

  useEffect(() => {
    if (resetCounter === undefined) {
      return;
    }
    setTitle("");
    setRequirementText("");
    setAttachmentItems([]);
    setErrorText(null);
    setProgressText(null);
  }, [resetCounter]);

  const optionsByRole = useMemo(() => {
    const output = new Map<string, ModelCatalogItem[]>();
    ROLES.forEach((item) => {
      output.set(
        item.role,
        modelCatalog.filter((model) => model.supportedRoles.includes(item.role)),
      );
    });
    return output;
  }, [modelCatalog]);

  function updateStageSelection(key: keyof StageModelConfig, modelKey: string) {
    const selectedModel = modelCatalog.find((item) => item.key === modelKey);
    setSelectedPresetKey(customPresetKey);
    setStageModelConfig((current) => ({
      ...current,
      [key]: {
        modelKey,
        label: selectedModel?.label ?? null,
        reasoningLevel: selectedModel?.defaultReasoningLevel ?? null,
        operatingMode: selectedModel?.defaultOperatingMode ?? null,
      },
    }));
  }

  function applyPreset(presetKey: string) {
    setSelectedPresetKey(presetKey);
    const preset = presets.find((item) => item.key === presetKey);
    if (!preset) {
      return;
    }
    setStageModelConfig(cloneStageModelConfig(preset.stageModelConfig));
    setCriticEnabled(preset.criticEnabled);
    setFallbackEnabled(preset.fallbackEnabled);
  }

  async function handleSubmit() {
    if (!requirementText.trim()) {
      return;
    }
    setSubmitting(true);
    setErrorText(null);
    setProgressText(debugMode ? "正在以调试模式创建任务并自动启动阶段式编排..." : "正在创建任务并自动启动阶段式编排...");
    try {
      await onCreate(
        {
          title: title.trim() || undefined,
          requirementText: requirementText.trim(),
          permissionMode,
          skills,
          stageModelConfig,
          fallbackEnabled,
          criticEnabled,
          modelPresetKey: selectedPresetKey,
          debugMode,
        },
        setProgressText,
      );
      setTitle("");
      setRequirementText("");
      setAttachmentItems([]);
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
      setProgressText(null);
    } finally {
      setSubmitting(false);
    }
  }

  function handleAttachmentChange(files: FileList | null) {
    if (!files?.length) {
      return;
    }
    const nextItems = Array.from(files).map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}`,
      name: file.name,
      size: file.size,
      type: file.type || "unknown",
      isImage: file.type.startsWith("image/"),
    }));
    setAttachmentItems((current) => [...current, ...nextItems]);
  }

  function openFilePicker(target: "file" | "image") {
    const input = target === "image" ? imageInputRef.current : fileInputRef.current;
    input?.click();
  }

  return (
    <div className="card stack create-task-shell studio-input-shell">
      <div className="create-task-input-frame">
        <div className="create-task-composer-surface studio-composer-surface">
          <div className="create-task-context-bar">
            <label className="create-task-title-field">
              <span className="muted">任务标题</span>
              <input
                className="input"
                placeholder="给这次架构收敛起一个清晰标题"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <div className="create-task-context-hints">
              <span className="pill pill-neutral">工作区写入</span>
              <span className="pill pill-neutral">Harness 执行链</span>
            </div>
          </div>

          <textarea
            className="input studio-composer-textarea"
            placeholder={placeholder ?? "输入任务，让模型继续完成..."}
            value={requirementText}
            onChange={(event) => setRequirementText(event.target.value)}
          />

          {attachmentItems.length > 0 ? (
            <div className="attachment-preview-list">
              {attachmentItems.map((item) => (
                <div key={item.id} className="attachment-preview-item">
                  <span className="pill">{item.isImage ? "图片" : "文件"}</span>
                  <div>
                    <strong>{item.name}</strong>
                    <div className="muted">{formatBytes(item.size)} · {item.type}</div>
                  </div>
                  <button
                    className="button ghost task-list-action"
                    type="button"
                    onClick={() => setAttachmentItems((current) => current.filter((candidate) => candidate.id !== item.id))}
                  >
                    移除
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="composer-toolbar create-task-composer-toolbar studio-composer-toolbar">
            <div className="pill-row studio-composer-meta">
              <span className="pill pill-neutral">{selectedPreset?.label ?? selectedPresetKey}</span>
              <span className="pill pill-neutral">{roleCoverageCount}/{ROLES.length}</span>
            </div>
            <div className="button-row studio-composer-actions">
              <input
                ref={fileInputRef}
                className="file-picker-input"
                type="file"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => handleAttachmentChange(event.target.files)}
              />
              <input
                ref={imageInputRef}
                className="file-picker-input"
                type="file"
                accept="image/*"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => handleAttachmentChange(event.target.files)}
              />
              <button className="button ghost attachment-picker studio-plus-button" type="button" onClick={() => openFilePicker("file")}>
                +
              </button>
              <button className="button ghost attachment-picker studio-plus-button" type="button" onClick={() => openFilePicker("image")}>
                图片
              </button>
              <button className="button ghost advanced-toggle-button studio-plus-button" type="button" onClick={() => setShowStageConfig((value) => !value)}>
                {showStageConfig ? "收起" : "+ 高级配置"}
              </button>
              <button className="button studio-submit-button" type="button" disabled={submitting} onClick={() => void handleSubmit()}>
                {submitting ? "运行中..." : "发送"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {showStageConfig ? (
        <div className="stage-config-accordion stack studio-stage-panel">
          <div className="studio-config-head">
            <div>
              <strong>高级配置</strong>
              <span>选择模型、强度和执行方式</span>
            </div>
            <span className="compact-config-count">{roleCoverageCount}/{ROLES.length}</span>
          </div>

          <div className="compact-config-strip">
            <label className="compact-config-field">
              <span>预设</span>
              <select className="input compact-select" aria-label="选择模型预设" value={selectedPresetKey} onChange={(event) => applyPreset(event.target.value)}>
                {presets.map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="compact-config-field">
              <span>模式</span>
              <div className="segmented-buttons">
                <button
                  className={`segment-button ${!debugMode ? "active" : ""}`}
                  type="button"
                  onClick={() => setDebugMode(false)}
                >
                  标准
                </button>
                <button
                  className={`segment-button ${debugMode ? "active" : ""}`}
                  type="button"
                  onClick={() => setDebugMode(true)}
                >
                  调试
                </button>
              </div>
            </div>

            <label className="compact-config-field">
              <span>权限模式</span>
              <select
                className="input compact-select"
                aria-label="选择权限模式"
                value={permissionMode}
                onChange={(event) => setPermissionMode(event.target.value as MvpPermissionMode)}
              >
                {PERMISSION_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="muted">{PERMISSION_MODE_OPTIONS.find((option) => option.value === permissionMode)?.description}</span>
            </label>

            <div className="compact-config-field compact-config-toggles">
              <span>阶段</span>
              <label className="compact-toggle">
                <input
                  type="checkbox"
                  checked={criticEnabled}
                  onChange={(event) => {
                    setSelectedPresetKey(customPresetKey);
                    setCriticEnabled(event.target.checked);
                  }}
                />
                <span>Critic</span>
              </label>
              <label className="compact-toggle">
                <input
                  type="checkbox"
                  checked={fallbackEnabled}
                  onChange={(event) => {
                    setSelectedPresetKey(customPresetKey);
                    setFallbackEnabled(event.target.checked);
                  }}
                />
                <span>Fallback</span>
              </label>
            </div>

            <div className="compact-config-field">
              <span>Skills / 能力</span>
              <div className="stack" style={{ gap: 8 }}>
                <div className="pill-row">
                  {skills.map((skill) => (
                    <span key={skill.id} className="pill pill-neutral">{skill.label}</span>
                  ))}
                </div>
                <div className="muted">已装配 / 占位展示，不伪造额外执行效果；当前仅持久化并在详情页可见。</div>
                <button
                  className="button ghost"
                  type="button"
                  onClick={() => setSkills((current) => current.length > 0 ? [] : DEFAULT_SKILLS)}
                >
                  {skills.length > 0 ? "清空 Skills" : "恢复默认 Skills"}
                </button>
              </div>
            </div>
          </div>

          <div className="compact-stage-grid">
            {ROLES.map((item) => {
              const roleModels = optionsByRole.get(item.role) ?? [];
              const selectedModel = roleModels.find((option) => option.key === stageModelConfig[item.key]?.modelKey);
              const isSkipped = (item.key === "critic" && !criticEnabled) || (item.key === "fallbackExecutor" && !fallbackEnabled);
              const hasRealChoice = roleModels.some((option) => option.availability === "real");
              return (
                <div key={item.key} className={`compact-stage-row ${isSkipped ? "is-muted" : ""}`}>
                  <div className="compact-stage-label">
                    <strong>{item.label}</strong>
                    <span>{isSkipped ? "off" : selectedModel?.defaultOperatingMode ?? "auto"}</span>
                  </div>
                  <div className="compact-stage-controls">
                    <select
                      className="input compact-select compact-stage-model"
                      aria-label={`选择 ${item.label} 的模型`}
                      value={stageModelConfig[item.key]?.modelKey ?? ""}
                      onChange={(event) => updateStageSelection(item.key, event.target.value)}
                    >
                      {roleModels.map((option) => (
                        <option key={option.key} value={option.key} disabled={!isModelSelectable(option)}>
                          {option.label}{option.availability === "mock" ? "（不可用）" : ""}
                        </option>
                      ))}
                    </select>
                    {!isSkipped && !hasRealChoice ? (
                      <span className="compact-stage-placeholder">当前仅有占位模型</span>
                    ) : null}
                    {selectedModel?.reasoningOptions?.length ? (
                      <select
                        className="input compact-select compact-stage-mini"
                        aria-label={`设置 ${item.label} 的推理强度`}
                        value={stageModelConfig[item.key]?.reasoningLevel ?? selectedModel.defaultReasoningLevel ?? ""}
                        onChange={(event) => {
                          setSelectedPresetKey(customPresetKey);
                          setStageModelConfig((current) => ({
                            ...current,
                            [item.key]: {
                              ...current[item.key],
                              reasoningLevel: event.target.value ? (event.target.value as "low" | "medium" | "high") : null,
                            },
                          }));
                        }}
                      >
                        {selectedModel.reasoningOptions.map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="compact-stage-placeholder">默认</span>
                    )}
                    {selectedModel?.operatingModeOptions?.length ? (
                      <select
                        className="input compact-select compact-stage-mini"
                        aria-label={`设置 ${item.label} 的运行模式`}
                        value={stageModelConfig[item.key]?.operatingMode ?? selectedModel.defaultOperatingMode ?? ""}
                        onChange={(event) => {
                          setSelectedPresetKey(customPresetKey);
                          setStageModelConfig((current) => ({
                            ...current,
                            [item.key]: {
                              ...current[item.key],
                              operatingMode: event.target.value ? (event.target.value as "plan" | "agent") : null,
                            },
                          }));
                        }}
                      >
                        {selectedModel.operatingModeOptions.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="compact-stage-placeholder">自动</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {progressText ? <div className="spotlight-note">{progressText}</div> : null}
      {errorText ? <div className="error-note">{errorText}</div> : null}
    </div>
  );
}

function cloneStageModelConfig(input: StageModelConfig): StageModelConfig {
  return {
    planning: { ...input.planning },
    secretary: { ...input.secretary },
    critic: input.critic ? { ...input.critic } : input.critic ?? null,
    finalizer: { ...input.finalizer },
    reviewer: input.reviewer ? { ...input.reviewer } : input.reviewer ?? null,
    executor: { ...input.executor },
    fallbackExecutor: input.fallbackExecutor ? { ...input.fallbackExecutor } : input.fallbackExecutor ?? null,
  };
}

function formatBytes(value: number) {
  if (value < 1024) {
    return `${value} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
