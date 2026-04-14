// @ts-nocheck
import { z } from "zod";
const stageModelSelectionSchema = z.object({
    modelKey: z.string().min(1),
    label: z.string().min(1).optional(),
    reasoningLevel: z.enum(["low", "medium", "high"]).optional().nullable(),
    operatingMode: z.enum(["plan", "agent"]).optional().nullable(),
    fallbackModelKeys: z.array(z.string().min(1)).optional(),
});
const stageModelConfigSchema = z.object({
    planning: stageModelSelectionSchema,
    secretary: stageModelSelectionSchema,
    critic: stageModelSelectionSchema.optional().nullable(),
    finalizer: stageModelSelectionSchema,
    reviewer: stageModelSelectionSchema.optional().nullable(),
    executor: stageModelSelectionSchema,
    fallbackExecutor: stageModelSelectionSchema.optional().nullable(),
});
const skillConfigSchema = z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string().min(1).optional().nullable(),
});
export const createSkillCatalogSchema = z.object({
    id: z.string().min(1).optional(),
    name: z.string().min(1),
    description: z.string().min(1),
    enabled: z.boolean().optional(),
    scope: z.enum(["global", "task"]).optional(),
    adoptionStatus: z.enum(["pending_confirmation", "adopted"]).optional(),
    packId: z.string().min(1).nullable().optional(),
    packName: z.string().min(1).nullable().optional(),
    toolHints: z.array(z.string().min(1)).optional(),
    promptHints: z.array(z.string().min(1)).optional(),
    memoryLayers: z.array(z.string().min(1)).optional(),
});
export const updateSkillCatalogSchema = createSkillCatalogSchema.partial();
export const skillIdParamsSchema = z.object({
    id: z.string().min(1),
});
export const createMvpTaskSchema = z.object({
    title: z.string().min(1).optional(),
    requirementText: z.string().min(1),
    participantModels: z.array(z.string().min(1)).optional(),
    runtimeMode: z.enum(["mock", "cli"]).optional(),
    executorMode: z.enum(["report_only", "workspace_write"]).optional(),
    permissionMode: z.enum(["default", "read_only", "workspace_write", "full_access"]).optional(),
    skills: z.array(skillConfigSchema).optional(),
    stageModelConfig: stageModelConfigSchema.optional(),
    fallbackEnabled: z.boolean().optional(),
    criticEnabled: z.boolean().optional(),
    modelPresetKey: z.string().min(1).optional(),
    workspaceRoot: z.string().min(1).optional(),
});
export const taskIdParamsSchema = z.object({
    id: z.string().min(1),
});
export const threadIdParamsSchema = z.object({
    threadId: z.string().min(1),
});
export const taskThreadParamsSchema = z.object({
    id: z.string().min(1),
    threadId: z.string().min(1),
});
export const artifactParamsSchema = z.object({
    id: z.string().min(1),
    artifactName: z.enum([
        "secretary-summary.json",
        "execution-brief.md",
        "fallback-brief.md",
        "document.md",
        "document.docx",
        "document_outline.md",
    ]),
});
export const messageIdParamsSchema = z.object({
    id: z.string().min(1),
    messageId: z.string().min(1),
});
export const importPlanSchema = z.object({
    rawPlanText: z.string().min(1),
    plan: z
        .object({
        goal: z.string().min(1),
        summary: z.string().min(1),
        risks: z.array(z.string()).default([]),
        acceptanceCriteria: z.array(z.string()).default([]),
        rawText: z.string().default(""),
        steps: z.array(z.object({
            id: z.string().optional(),
            title: z.string().min(1),
            description: z.string().min(1),
            risks: z.array(z.string()).default([]),
            acceptanceCriteria: z.array(z.string()).default([]),
            requiresHumanConfirmation: z.boolean().default(false),
            stepOrder: z.coerce.number().int().min(1),
        })),
    })
        .optional(),
});
export const updateTaskConfigSchema = z.object({
    runtimeMode: z.enum(["mock", "cli"]).optional(),
    executorMode: z.enum(["report_only", "workspace_write"]).optional(),
    permissionMode: z.enum(["default", "read_only", "workspace_write", "full_access"]).optional(),
    skills: z.array(skillConfigSchema).optional(),
    stageModelConfig: stageModelConfigSchema.optional(),
    fallbackEnabled: z.boolean().optional(),
    criticEnabled: z.boolean().optional(),
    modelPresetKey: z.string().min(1).nullable().optional(),
    workspaceRoot: z.string().min(1).nullable().optional(),
});
export const switchExecutorSchema = z.object({
    reason: z.string().min(1),
    targetModel: z.string().min(1).optional(),
});
export const startFallbackSchema = z.object({
    reason: z.string().min(1).optional(),
});
export const executionReviewSchema = z.object({
    note: z.string().min(1).optional(),
});
export const updateDiscussionPlanSchema = z.object({
    summary: z.string().min(1),
    adoptedChanges: z.array(z.string()).default([]),
    rejectedChanges: z.array(z.string()).default([]),
    finalOrder: z.array(z.string()).default([]),
    validationChecklist: z.array(z.string()).default([]),
    rollbackNotes: z.array(z.string()).default([]),
    planMarkdown: z.string().min(1),
});
export const createThreadSchema = z.object({
    title: z.string().min(1).optional(),
    stageRole: z.enum(["planner", "secretary", "critic", "finalizer", "executor", "fallback_executor", "user"]).optional(),
    contentText: z.string().min(1).optional(),
});
export const threadListQuerySchema = z.object({
    includeArchived: z.coerce.boolean().optional(),
    includeDeleted: z.coerce.boolean().optional(),
});
//# sourceMappingURL=schemas.js.map