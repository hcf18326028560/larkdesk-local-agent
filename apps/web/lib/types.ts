export type ReasoningLevel = "low" | "medium" | "high";
export type OperatingMode = "plan" | "agent";

export type MvpPermissionMode = "default" | "read_only" | "workspace_write" | "full_access";
export type MvpTaskStatus =
  | "created"
  | "planning"
  | "awaiting_plan_confirmation"
  | "plan_confirmed"
  | "discussion"
  | "awaiting_discussion_approval"
  | "finalized"
  | "executing"
  | "validating"
  | "awaiting_result_review"
  | "completed"
  | "failed";

export interface StageModelSelection {
  modelKey: string;
  label?: string | null;
  reasoningLevel?: ReasoningLevel | null;
  operatingMode?: OperatingMode | null;
}

export interface StageModelConfig {
  planning: StageModelSelection;
  secretary: StageModelSelection;
  critic?: StageModelSelection | null;
  finalizer: StageModelSelection;
  reviewer?: StageModelSelection | null;
  executor: StageModelSelection;
  fallbackExecutor?: StageModelSelection | null;
}

export interface MvpSkillConfig {
  id: string;
  label: string;
  description?: string | null;
}

export interface MvpSkillHealth {
  incidentCount?: number;
  negativeSignalCount?: number;
  lastSignalType?: string | null;
  lastIncidentAt?: string | null;
  lastRemediationStatus?: string | null;
  lastRemediationAt?: string | null;
  lastRemediationNote?: string | null;
}

export interface MvpSkillIncident {
  id: string;
  skillId: string;
  taskId?: string | null;
  signalType: string;
  severity?: string | null;
  summary?: string | null;
  createdAt: string;
}

export interface MvpSkillCatalogItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  status: "active" | "quarantined" | "archived";
  source: "system" | "user";
  scope: "global" | "task";
  packId?: string | null;
  packName?: string | null;
  adoptionStatus?: "pending_confirmation" | "adopted";
  toolHints?: string[];
  promptHints?: string[];
  memoryLayers?: string[];
  usageCount?: number;
  health?: MvpSkillHealth | null;
  recentIncidents?: MvpSkillIncident[];
}

export interface ModelCatalogItem {
  key: string;
  label: string;
  provider?: string | null;
  availability?: "real" | "mock";
  providerFamily?: string | null;
  providerModel?: string | null;
  defaultReasoningLevel?: ReasoningLevel | null;
  defaultOperatingMode?: OperatingMode | null;
  reasoningOptions?: ReasoningLevel[];
  operatingModeOptions?: OperatingMode[];
  supportedRoles: Array<"planning" | "secretary" | "critic" | "finalizer" | "reviewer" | "executor" | "fallback_executor">;
}

export interface ModelPreset {
  key: string;
  label: string;
  description?: string | null;
  criticEnabled: boolean;
  fallbackEnabled: boolean;
  stageModelConfig: StageModelConfig;
}

export interface MvpExecutionRun {
  id: string;
  taskId?: string;
  attempt: number;
  attemptNumber?: number;
  status: "queued" | "running" | "completed" | "failed" | "timed_out" | "superseded";
  executorRole?: string | null;
  executorModel?: string | null;
  commands?: string[] | null;
  logs?: string[] | null;
  changedFiles?: string[] | null;
  changeSummary?: string | null;
  validationSummary?: string | null;
  errorDetail?: string | null;
  switchFrom?: string | null;
  switchReason?: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt?: string | null;
  presentationKind?: string | null;
  outcomeLabel?: string | null;
  outcomeSummary?: string | null;
  meta?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
}

export interface MvpDiscussionMessage {
  id: string;
  role?: string | null;
  modelKey?: string | null;
  contentText?: string | null;
  status?: string | null;
  createdAt: string;
}

export interface MvpDiscussionRound {
  id: string;
  roundIndex?: number;
  stageRole?: string | null;
  summary?: string | null;
  createdAt: string;
  messages?: MvpDiscussionMessage[];
}

export interface MvpEvent {
  id?: string;
  type: string;
  title?: string | null;
  detail?: string | null;
  createdAt: string;
  stage?: string | null;
  modelKey?: string | null;
  presentationKind?: string | null;
  taskId?: string | null;
  skillIds?: string[] | null;
  negativeOutcome?: boolean | null;
}

export interface MvpChatThread {
  id: string;
  taskId?: string;
  title?: string | null;
  stageRole?: string | null;
  status?: string | null;
  lastMessageAt?: string | null;
  isArchived?: boolean;
  isDeleted?: boolean;
  archivedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MvpChatMessage {
  id: string;
  threadId: string;
  role: string;
  contentText: string;
  sessionId?: string | null;
  createdAt: string;
}

export interface MvpArtifactFile {
  name: string;
  size?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  exists?: boolean;
}

export interface SecretarySummary {
  mustDo: string[];
  risks: string[];
  optional: string[];
  conflicts: string[];
  relevantFiles: string[];
  decisionNotes: string[];
  rawSummary?: string | null;
}

export interface ExecutionBrief {
  markdown?: string | null;
  goal?: string | null;
  tasks?: string[];
}

export interface FallbackBrief {
  markdown?: string | null;
  failureReason?: string | null;
  remainingTasks?: string[];
}

export interface FinalPlan {
  markdown?: string | null;
  summary?: string | null;
  adoptedChanges?: string[];
}

export interface MemoryEntry {
  id: string;
  scope: string;
  layer?: string | null;
  key?: string | null;
  content?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface AutomationJob {
  id: string;
  taskId?: string | null;
  status: string;
  kind?: string | null;
  title?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubtaskRecord {
  id: string;
  title?: string | null;
  status?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface MvpUsageProviderMetrics {
  provider: string;
  label: string;
  models: string[];
  lastUsedAt?: string | null;
  externalMetrics?: Record<string, string | number | boolean | null>;
}

export interface MvpUsageOverview {
  providers: MvpUsageProviderMetrics[];
}

export interface MvpTaskListItem {
  id: string;
  title?: string | null;
  status: string;
  currentStage: string;
  requirementText?: string | null;
  planGoal?: string | null;
  executionSummary?: string | null;
  selectedExecutorModel?: string | null;
  updatedAt: string;
}

export interface MvpTask extends MvpTaskListItem {
  createdAt: string;
  currentExecutorModel?: string | null;
  error?: string | null;
  result?: Record<string, unknown> | null;
  stageModelConfig?: StageModelConfig | null;
  criticEnabled?: boolean;
  fallbackEnabled?: boolean;
  executorSwitchReason?: string | null;
  skills?: MvpSkillConfig[];
  discussionRounds?: MvpDiscussionRound[];
  discussion?: MvpDiscussionRound[];
  discussionMessages?: Array<Record<string, unknown>>;
  executionRuns?: MvpExecutionRun[];
  events?: MvpEvent[];
  timeline?: MvpEvent[];
  approvals?: Array<Record<string, unknown>>;
  memoryEntries?: MemoryEntry[];
  subtasks?: SubtaskRecord[];
  threads?: MvpChatThread[];
  chatThreads?: MvpChatThread[];
  artifacts?: MvpArtifactFile[];
  artifactFiles?: MvpArtifactFile[];
  secretarySummary?: SecretarySummary | null;
  finalExecutionBrief?: ExecutionBrief | null;
  fallbackBrief?: FallbackBrief | null;
  finalPlan?: FinalPlan | null;
  validationSummary?: string | null;
  planMarkdown?: string | null;
  discussionPlanDraft?: string | null;
  executionBadge?: string | null;
  executionLabel?: string | null;
  executionNarrative?: string | null;
}
