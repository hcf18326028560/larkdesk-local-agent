import type {
  AutomationJob,
  MemoryEntry,
  MvpArtifactFile,
  MvpChatMessage,
  MvpChatThread,
  ModelCatalogItem,
  ModelPreset,
  MvpDiscussionRound,
  MvpEvent,
  MvpExecutionRun,
  MvpSkillCatalogItem,
  MvpTask,
  MvpTaskListItem,
  SubtaskRecord,
  MvpUsageOverview,
  StageModelConfig,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_MVP_API_BASE_URL ?? "/api";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const api = {
  listTasks: () => request<{ tasks: MvpTaskListItem[] }>("/mvp/tasks"),
  listSkills: () => request<{ skills: MvpSkillCatalogItem[] }>("/mvp/skills"),
  createSkill: (payload: {
    id?: string;
    name: string;
    description: string;
    enabled?: boolean;
    scope?: "global" | "task";
    adoptionStatus?: "pending_confirmation" | "adopted";
    packId?: string | null;
    packName?: string | null;
    toolHints?: string[];
    promptHints?: string[];
    memoryLayers?: string[];
  }) =>
    request<{ skill: MvpSkillCatalogItem }>("/mvp/skills", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateSkill: (
    id: string,
    payload: Partial<{
      id: string;
      name: string;
      description: string;
      enabled: boolean;
      scope: "global" | "task";
      adoptionStatus: "pending_confirmation" | "adopted";
      packId: string | null;
      packName: string | null;
      toolHints: string[];
      promptHints: string[];
      memoryLayers: string[];
    }>,
  ) =>
    request<{ skill: MvpSkillCatalogItem }>(`/mvp/skills/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  quarantineSkill: (id: string) => request<{ skill: MvpSkillCatalogItem }>(`/mvp/skills/${id}/quarantine`, { method: "POST" }),
  restoreSkill: (id: string) => request<{ skill: MvpSkillCatalogItem }>(`/mvp/skills/${id}/restore`, { method: "POST" }),
  adoptSkill: (id: string) => request<{ skill: MvpSkillCatalogItem }>(`/mvp/skills/${id}/adopt`, { method: "POST" }),
  archiveSkill: (id: string) => request<{ skill: MvpSkillCatalogItem }>(`/mvp/skills/${id}`, { method: "DELETE" }),
  getModelCatalog: () => request<{ models: ModelCatalogItem[] }>("/mvp/model-catalog"),
  getPresets: () => request<{ presets: ModelPreset[] }>("/mvp/presets"),
  usageOverview: () => request<{ overview: MvpUsageOverview }>("/mvp/usage/overview"),
  usageProviders: () => request<{ providers: MvpUsageOverview["providers"] }>("/mvp/usage/providers"),
  createTask: (payload: {
    title?: string;
    requirementText: string;
    participantModels?: string[];
    runtimeMode?: "mock" | "cli";
    executorMode?: "report_only" | "workspace_write";
    permissionMode?: "default" | "read_only" | "workspace_write" | "full_access";
    skills?: Array<{ id: string; label: string; description?: string | null }>;
    stageModelConfig: StageModelConfig;
    fallbackEnabled?: boolean;
    criticEnabled?: boolean;
    modelPresetKey?: string;
    workspaceRoot?: string;
  }) =>
    request<{ task: MvpTask }>("/mvp/tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getTask: (id: string) => request<{ task: MvpTask }>(`/mvp/tasks/${id}`),
  hideTask: (id: string) => request<{ task: MvpTask }>(`/mvp/tasks/${id}/hide`, { method: "POST" }),
  unhideTask: (id: string) => request<{ task: MvpTask }>(`/mvp/tasks/${id}/unhide`, { method: "POST" }),
  clearTaskList: () => request<{ tasks: MvpTaskListItem[] }>("/mvp/tasks/clear-hidden", { method: "POST" }),
  saveProgressSummary: (id: string) => request<{ task: MvpTask }>(`/mvp/tasks/${id}/progress-summary`, { method: "POST" }),
  generatePlan: (id: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/plan/generate`, {
      method: "POST",
    }),
  updateTaskConfig: (
    id: string,
    payload: {
      runtimeMode?: "mock" | "cli";
      executorMode?: "report_only" | "workspace_write";
      permissionMode?: "default" | "read_only" | "workspace_write" | "full_access";
      skills?: Array<{ id: string; label: string; description?: string | null }>;
      stageModelConfig?: StageModelConfig;
      fallbackEnabled?: boolean;
      criticEnabled?: boolean;
      modelPresetKey?: string | null;
      workspaceRoot?: string | null;
    },
  ) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/config`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  importPlan: (id: string, rawPlanText: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/plan/import`, {
      method: "POST",
      body: JSON.stringify({ rawPlanText }),
    }),
  confirmPlan: (id: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/plan/confirm`, {
      method: "POST",
    }),
  startDiscussion: (id: string) =>
    request<{ task: MvpTask; discussion: MvpDiscussionRound[] }>(`/mvp/tasks/${id}/discussion/start`, {
      method: "POST",
    }),
  adoptMessage: (id: string, messageId: string) =>
    request(`/mvp/tasks/${id}/discussion/messages/${messageId}/adopt`, { method: "POST" }),
  rejectMessage: (id: string, messageId: string) =>
    request(`/mvp/tasks/${id}/discussion/messages/${messageId}/reject`, { method: "POST" }),
  mergeMessage: (id: string, messageId: string) =>
    request(`/mvp/tasks/${id}/discussion/messages/${messageId}/merge`, { method: "POST" }),
  adoptAllDiscussion: (id: string) =>
    request<{ count: number }>(`/mvp/tasks/${id}/discussion/adopt-all`, { method: "POST" }),
  updateDiscussionPlanDraft: (
    id: string,
    payload: {
      summary: string;
      adoptedChanges: string[];
      rejectedChanges: string[];
      finalOrder: string[];
      validationChecklist: string[];
      rollbackNotes: string[];
      planMarkdown: string;
    },
  ) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/discussion/plan-draft`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  finalizeDiscussion: (id: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/discussion/finalize`, { method: "POST" }),
  startExecution: (id: string) =>
    request<{ task: MvpTask; execution: MvpExecutionRun[] }>(`/mvp/tasks/${id}/execution/start`, {
      method: "POST",
    }),
  approveExecutionReview: (id: string, payload?: { note?: string }) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/execution/review/approve`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
  rejectExecutionReview: (id: string, payload?: { note?: string }) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/execution/review/reject`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
  switchExecutor: (id: string, payload: { reason: string; targetModel?: string }) =>
    request<{ task: MvpTask; execution: MvpExecutionRun[] }>(`/mvp/tasks/${id}/execution/switch`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  startFallback: (id: string, payload?: { reason?: string }) =>
    request<{ task: MvpTask; execution: MvpExecutionRun[] }>(`/mvp/tasks/${id}/fallback/start`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
  rollbackTask: (id: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/rollback`, { method: "POST" }),
  retryTask: (id: string) =>
    request<{ task: MvpTask }>(`/mvp/tasks/${id}/retry`, { method: "POST" }),
  timeline: (id: string) => request<{ events: MvpEvent[] }>(`/mvp/tasks/${id}/timeline`),
  discussion: (id: string) => request<{ rounds: MvpDiscussionRound[] }>(`/mvp/tasks/${id}/discussion`),
  execution: (id: string) => request<{ runs: MvpExecutionRun[] }>(`/mvp/tasks/${id}/execution`),
  listThreads: (id: string, options?: { includeArchived?: boolean; includeDeleted?: boolean }) => {
    const search = new URLSearchParams();
    if (options?.includeArchived) {
      search.set("includeArchived", "true");
    }
    if (options?.includeDeleted) {
      search.set("includeDeleted", "true");
    }
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<{ threads: MvpChatThread[] }>(`/mvp/tasks/${id}/threads${suffix}`);
  },
  createThread: (id: string, payload: { title?: string; stageRole?: MvpChatThread["stageRole"]; contentText?: string }) =>
    request<{ thread: MvpChatThread }>(`/mvp/tasks/${id}/threads`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getThread: (threadId: string) => request<{ thread: MvpChatThread }>(`/mvp/threads/${threadId}`),
  getThreadMessages: (threadId: string) => request<{ messages: MvpChatMessage[] }>(`/mvp/threads/${threadId}/messages`),
  archiveThread: (threadId: string) => request<{ thread: MvpChatThread }>(`/mvp/threads/${threadId}/archive`, { method: "POST" }),
  deleteThread: (threadId: string) => request<{ thread: MvpChatThread }>(`/mvp/threads/${threadId}/delete`, { method: "POST" }),
  continueThread: (threadId: string) => request<{ thread: MvpChatThread }>(`/mvp/threads/${threadId}/continue`, { method: "POST" }),
  listArtifacts: (id: string) => request<{ artifacts: MvpArtifactFile[] }>(`/mvp/tasks/${id}/artifacts`),
  artifactDownloadUrl: (id: string, artifactName: MvpArtifactFile["name"]) => `${API_BASE}/mvp/tasks/${id}/artifacts/${artifactName}`,
  listMemoryEntries: (taskId: string) => request<{ entries: MemoryEntry[] }>(`/mvp/tasks/${taskId}`).then((response: any) => ({ entries: response.task.memoryEntries ?? [] })),
  listAutomationJobs: () => request<{ jobs: AutomationJob[] }>("/mvp/automation/jobs"),
  listSubtasks: (taskId: string) => request<{ subtasks: SubtaskRecord[] }>(`/mvp/tasks/${taskId}`).then((response: any) => ({ subtasks: response.task.subtasks ?? [] })),
};
