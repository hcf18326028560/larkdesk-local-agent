// @ts-nocheck
import { safeJsonParse } from "@office-agent/core";
const DEFAULT_STAGE_MODEL_CONFIG = {
    planning: { modelKey: "copilot_opus46", reasoningLevel: "high", operatingMode: "plan" },
    secretary: { modelKey: "claude_gpt54" },
    critic: { modelKey: "gemini_25_api" },
    finalizer: { modelKey: "claude_gpt54" },
    reviewer: { modelKey: "claude_gpt54", operatingMode: "plan" },
    executor: { modelKey: "codex_gpt54", reasoningLevel: "medium", operatingMode: "agent" },
    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
};
function parseTask(record) {
    const stageModelConfig = safeJsonParse(record.stageModelConfigJson, DEFAULT_STAGE_MODEL_CONFIG);
    const result = safeJsonParse(record.resultJson, null);
    return {
        id: record.id,
        title: record.title,
        requirementText: record.requirementText,
        status: record.status,
        currentStage: record.currentStage,
        runtimeMode: record.runtimeMode,
        executorMode: record.executorMode,
        permissionMode: (result?.permissionMode ?? "default"),
        skills: Array.isArray(result?.skills) ? result?.skills : [],
        participantModels: safeJsonParse(record.participantModelsJson, []),
        stageModelConfig,
        selectedPlannerModel: record.selectedPlannerModel ?? stageModelConfig.planning.modelKey,
        selectedSecretaryModel: record.selectedSecretaryModel ?? stageModelConfig.secretary.modelKey,
        selectedCriticModel: record.selectedCriticModel ?? stageModelConfig.critic?.modelKey ?? null,
        selectedFinalizerModel: record.selectedFinalizerModel ?? stageModelConfig.finalizer.modelKey,
        selectedReviewerModel: stageModelConfig.reviewer?.modelKey ?? null,
        selectedExecutorModel: record.selectedExecutorModel ?? stageModelConfig.executor.modelKey,
        selectedFallbackExecutorModel: record.selectedFallbackExecutorModel ?? stageModelConfig.fallbackExecutor?.modelKey ?? null,
        currentExecutorModel: record.currentExecutorModel,
        fallbackEnabled: record.fallbackEnabled,
        criticEnabled: record.criticEnabled,
        plannerMode: record.plannerMode,
        planSource: record.planSource,
        planRawText: record.planRawText,
        planGoal: record.planGoal,
        planSummary: record.planSummary,
        secretarySummary: safeJsonParse(record.secretarySummaryJson, null),
        compactedContextSummary: record.compactedContextSummary,
        finalExecutionBrief: safeJsonParse(record.finalExecutionBriefJson, null),
        fallbackBrief: safeJsonParse(record.fallbackBriefJson, null),
        finalPlan: safeJsonParse(record.finalPlanJson, null),
        secretarySummaryPath: record.secretarySummaryPath,
        executionBriefPath: record.executionBriefPath,
        fallbackBriefPath: record.fallbackBriefPath,
        secretarySummaryUpdatedAt: record.secretarySummaryUpdatedAt,
        executionBriefUpdatedAt: record.executionBriefUpdatedAt,
        fallbackBriefUpdatedAt: record.fallbackBriefUpdatedAt,
        executionSummary: record.executionSummary,
        validationSummary: record.validationSummary,
        result: safeJsonParse(record.resultJson, null),
        error: record.error,
        rollbackTarget: record.rollbackTarget,
        executorSwitchReason: record.executorSwitchReason,
        retryCount: record.retryCount ?? 0,
        modelPresetKey: record.modelPresetKey,
        artifactsDir: record.artifactsDir,
        workspaceRoot: record.workspaceRoot,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        completedAt: record.completedAt,
    };
}
function parsePlanStep(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        title: record.title,
        description: record.description,
        risks: safeJsonParse(record.risksJson, []),
        acceptanceCriteria: safeJsonParse(record.acceptanceCriteriaJson, []),
        requiresHumanConfirmation: record.requiresHumanConfirmation,
        stepOrder: record.stepOrder,
        source: record.source,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
function parseDiscussionMessage(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        threadId: record.threadId,
        round: record.round,
        role: record.role,
        providerKey: record.providerKey,
        providerLabel: record.providerLabel,
        messageType: record.messageType,
        stance: record.stance,
        content: record.content,
        summary: record.summary,
        structuredData: safeJsonParse(record.structuredDataJson, null),
        responseToMessageId: record.responseToMessageId,
        decision: record.decision,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
function parseEvent(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        threadId: record.threadId,
        type: record.type,
        stage: record.stage,
        title: record.title,
        detail: record.detail,
        meta: safeJsonParse(record.metaJson, null),
        createdAt: record.createdAt,
    };
}
function parseApproval(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        kind: record.kind,
        targetType: record.targetType,
        targetId: record.targetId,
        status: record.status,
        note: record.note,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        decidedAt: record.decidedAt,
    };
}
function parseExecutionRun(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        threadId: record.threadId,
        executorKey: record.executorKey,
        executorModel: record.executorModel,
        executorRole: record.executorRole,
        status: record.status,
        switchFrom: record.switchFrom,
        switchReason: record.switchReason,
        attemptNumber: record.attemptNumber,
        commands: safeJsonParse(record.commandsJson, []),
        logs: safeJsonParse(record.logsJson, []),
        stdoutTail: record.stdoutTail,
        stderrTail: record.stderrTail,
        lastActivityAt: record.lastActivityAt,
        changeSummary: record.changeSummary,
        validationSummary: record.validationSummary,
        result: safeJsonParse(record.resultJson, null),
        startedAt: record.startedAt,
        updatedAt: record.updatedAt,
        completedAt: record.completedAt,
    };
}
function parseChatThread(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        title: record.title,
        stageRole: record.stageRole,
        status: record.status,
        isArchived: record.isArchived,
        isDeleted: record.isDeleted,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        lastMessageAt: record.lastMessageAt,
    };
}
function parseChatMessage(record) {
    return {
        id: record.id,
        threadId: record.threadId,
        taskId: record.taskId,
        role: record.role,
        provider: record.provider,
        modelKey: record.modelKey,
        contentText: record.contentText,
        contentJson: safeJsonParse(record.contentJson, null),
        summaryJson: safeJsonParse(record.summaryJson, null),
        rawPayloadJson: safeJsonParse(record.rawPayloadJson, null),
        providerSessionId: record.providerSessionId,
        createdAt: record.createdAt,
    };
}
function parseSkill(record) {
    return {
        id: record.id,
        name: record.name,
        description: record.description,
        enabled: record.enabled,
        source: record.source,
        scope: record.scope,
        status: record.status,
        adoptionStatus: record.adoptionStatus ?? "adopted",
        packId: record.packId ?? null,
        packName: record.packName ?? null,
        toolHints: safeJsonParse(record.toolHintsJson, []),
        promptHints: safeJsonParse(record.promptHintsJson, []),
        memoryLayers: safeJsonParse(record.memoryLayersJson, []),
        createdAt: record.createdAt ?? null,
        updatedAt: record.updatedAt ?? null,
    };
}
function parseMemoryEntry(record) {
    return {
        id: record.id,
        taskId: record.taskId ?? null,
        scope: record.scope,
        kind: record.kind,
        title: record.title,
        content: record.content,
        summary: record.summary ?? null,
        tags: safeJsonParse(record.tagsJson, []),
        source: record.source,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
function parseAutomationJob(record) {
    return {
        id: record.id,
        title: record.title,
        prompt: record.prompt,
        mode: record.mode,
        scheduleType: record.scheduleType,
        cronExpr: record.cronExpr ?? null,
        intervalMinutes: record.intervalMinutes ?? null,
        skillId: record.skillId ?? null,
        status: record.status,
        lastRunAt: record.lastRunAt ?? null,
        nextRunAt: record.nextRunAt ?? null,
        lastError: record.lastError ?? null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
function parseSubtask(record) {
    return {
        id: record.id,
        taskId: record.taskId,
        title: record.title,
        goal: record.goal,
        status: record.status,
        assignedSkills: safeJsonParse(record.assignedSkillsJson, []),
        resultSummary: record.resultSummary ?? null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
export class PrismaMvpStore {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async createTask(input) {
        const stageModelConfig = input.stageModelConfig ?? DEFAULT_STAGE_MODEL_CONFIG;
        const task = await this.prisma.mvpTask.create({
            data: {
                title: input.title ?? null,
                requirementText: input.requirementText,
                status: "created",
                currentStage: "created",
                runtimeMode: input.runtimeMode ?? "cli",
                executorMode: input.executorMode ?? "workspace_write",
                resultJson: JSON.stringify({
                    permissionMode: input.permissionMode ?? "default",
                    skills: input.skills ?? [],
                }),
                participantModelsJson: JSON.stringify(input.participantModels ?? []),
                stageModelConfigJson: JSON.stringify(stageModelConfig),
                selectedPlannerModel: stageModelConfig.planning.modelKey,
                selectedSecretaryModel: stageModelConfig.secretary.modelKey,
                selectedCriticModel: stageModelConfig.critic?.modelKey ?? null,
                selectedFinalizerModel: stageModelConfig.finalizer.modelKey,
                selectedExecutorModel: stageModelConfig.executor.modelKey,
                selectedFallbackExecutorModel: stageModelConfig.fallbackExecutor?.modelKey ?? null,
                currentExecutorModel: null,
                fallbackEnabled: input.fallbackEnabled ?? true,
                criticEnabled: input.criticEnabled ?? true,
                modelPresetKey: input.modelPresetKey ?? "custom",
                workspaceRoot: input.workspaceRoot ?? null,
            },
        });
        return parseTask(task);
    }
    async updateTask(taskId, patch) {
        const existingResultRecord = patch.result === undefined && (patch.permissionMode !== undefined || patch.skills !== undefined)
            ? await this.prisma.mvpTask.findUnique({ where: { id: taskId }, select: { resultJson: true } })
            : null;
        const mergedResult = patch.result === undefined && (patch.permissionMode !== undefined || patch.skills !== undefined)
            ? {
                ...(safeJsonParse(existingResultRecord?.resultJson, null) ?? {}),
                ...(patch.permissionMode !== undefined ? { permissionMode: patch.permissionMode } : {}),
                ...(patch.skills !== undefined ? { skills: patch.skills } : {}),
            }
            : undefined;
        const task = await this.prisma.mvpTask.update({
            where: { id: taskId },
            data: {
                title: patch.title,
                status: patch.status,
                currentStage: patch.currentStage,
                runtimeMode: patch.runtimeMode,
                executorMode: patch.executorMode,
                participantModelsJson: patch.participantModels ? JSON.stringify(patch.participantModels) : undefined,
                stageModelConfigJson: patch.stageModelConfig ? JSON.stringify(patch.stageModelConfig) : undefined,
                selectedPlannerModel: patch.selectedPlannerModel,
                selectedSecretaryModel: patch.selectedSecretaryModel,
                selectedCriticModel: patch.selectedCriticModel,
                selectedFinalizerModel: patch.selectedFinalizerModel,
                selectedExecutorModel: patch.selectedExecutorModel,
                selectedFallbackExecutorModel: patch.selectedFallbackExecutorModel,
                currentExecutorModel: patch.currentExecutorModel,
                fallbackEnabled: patch.fallbackEnabled,
                criticEnabled: patch.criticEnabled,
                plannerMode: patch.plannerMode,
                planSource: patch.planSource,
                planRawText: patch.planRawText,
                planGoal: patch.planGoal,
                planSummary: patch.planSummary,
                secretarySummaryJson: patch.secretarySummary ? JSON.stringify(patch.secretarySummary) : patch.secretarySummary === null ? null : undefined,
                compactedContextSummary: patch.compactedContextSummary,
                finalExecutionBriefJson: patch.finalExecutionBrief ? JSON.stringify(patch.finalExecutionBrief) : patch.finalExecutionBrief === null ? null : undefined,
                fallbackBriefJson: patch.fallbackBrief ? JSON.stringify(patch.fallbackBrief) : patch.fallbackBrief === null ? null : undefined,
                finalPlanJson: patch.finalPlan ? JSON.stringify(patch.finalPlan) : patch.finalPlan === null ? null : undefined,
                secretarySummaryPath: patch.secretarySummaryPath,
                executionBriefPath: patch.executionBriefPath,
                fallbackBriefPath: patch.fallbackBriefPath,
                secretarySummaryUpdatedAt: patch.secretarySummaryUpdatedAt,
                executionBriefUpdatedAt: patch.executionBriefUpdatedAt,
                fallbackBriefUpdatedAt: patch.fallbackBriefUpdatedAt,
                executionSummary: patch.executionSummary,
                validationSummary: patch.validationSummary,
                resultJson: patch.result !== undefined
                    ? patch.result ? JSON.stringify(patch.result) : null
                    : mergedResult !== undefined
                        ? JSON.stringify(mergedResult)
                        : undefined,
                error: patch.error,
                rollbackTarget: patch.rollbackTarget,
                executorSwitchReason: patch.executorSwitchReason,
                retryCount: patch.retryCount,
                modelPresetKey: patch.modelPresetKey,
                artifactsDir: patch.artifactsDir,
                workspaceRoot: patch.workspaceRoot,
                completedAt: patch.completedAt,
            },
        });
        return parseTask(task);
    }
    async getTask(taskId) {
        const task = await this.prisma.mvpTask.findUnique({
            where: { id: taskId },
            include: {
                planSteps: { orderBy: { stepOrder: "asc" } },
                discussionMessages: { orderBy: [{ round: "asc" }, { createdAt: "asc" }] },
                chatThreads: { orderBy: [{ isDeleted: "asc" }, { isArchived: "asc" }, { lastMessageAt: "desc" }, { updatedAt: "desc" }] },
                events: { orderBy: { createdAt: "asc" } },
                approvals: { orderBy: { createdAt: "asc" } },
                executionRuns: { orderBy: { startedAt: "asc" } },
            },
        });
        if (!task) {
            return null;
        }
        return {
            ...parseTask(task),
            planSteps: task.planSteps.map(parsePlanStep),
            discussionMessages: task.discussionMessages.map(parseDiscussionMessage),
            chatThreads: task.chatThreads.map(parseChatThread),
            events: task.events.map(parseEvent),
            approvals: task.approvals.map(parseApproval),
            executionRuns: task.executionRuns.map(parseExecutionRun),
            artifactFiles: [],
        };
    }
    async listTasks(limit = 20) {
        const tasks = await this.prisma.mvpTask.findMany({
            orderBy: { createdAt: "desc" },
            take: limit,
        });
        return tasks.map((task) => {
            const parsed = parseTask(task);
            return {
                id: parsed.id,
                title: parsed.title,
                requirementText: parsed.requirementText,
                status: parsed.status,
                currentStage: parsed.currentStage,
                runtimeMode: parsed.runtimeMode,
                executorMode: parsed.executorMode,
                participantModels: parsed.participantModels,
                stageModelConfig: parsed.stageModelConfig,
                selectedPlannerModel: parsed.selectedPlannerModel,
                selectedSecretaryModel: parsed.selectedSecretaryModel,
                selectedCriticModel: parsed.selectedCriticModel,
                selectedFinalizerModel: parsed.selectedFinalizerModel,
                selectedReviewerModel: parsed.selectedReviewerModel,
                selectedExecutorModel: parsed.selectedExecutorModel,
                selectedFallbackExecutorModel: parsed.selectedFallbackExecutorModel,
                currentExecutorModel: parsed.currentExecutorModel,
                fallbackEnabled: parsed.fallbackEnabled,
                criticEnabled: parsed.criticEnabled,
                permissionMode: parsed.permissionMode,
                skills: parsed.skills,
                planGoal: parsed.planGoal,
                executionSummary: parsed.executionSummary,
                retryCount: parsed.retryCount,
                modelPresetKey: parsed.modelPresetKey,
                updatedAt: parsed.updatedAt,
                createdAt: parsed.createdAt,
            };
        });
    }
    async listSkills() {
        const skills = await this.prisma.mvpSkill.findMany({
            orderBy: [{ source: "asc" }, { updatedAt: "desc" }, { name: "asc" }],
        });
        return skills.map(parseSkill);
    }
    async createSkill(input) {
        const record = await this.prisma.mvpSkill.create({
            data: {
                id: input.id ?? `user-skill-${Date.now()}`,
                name: input.name,
                description: input.description,
                enabled: input.enabled ?? true,
                source: "user",
                scope: input.scope ?? "global",
                status: "active",
                adoptionStatus: input.adoptionStatus === "pending_confirmation" || input.adoptionStatus === "adopted"
                ? input.adoptionStatus
                : "adopted",
                packId: input.packId ?? null,
                packName: input.packName ?? null,
                toolHintsJson: JSON.stringify(input.toolHints ?? []),
                promptHintsJson: JSON.stringify(input.promptHints ?? []),
                memoryLayersJson: JSON.stringify(input.memoryLayers ?? []),
            },
        });
        return parseSkill(record);
    }
    async updateSkill(skillId, patch) {
        const record = await this.prisma.mvpSkill.update({
            where: { id: skillId },
            data: {
                id: patch.id,
                name: patch.name,
                description: patch.description,
                enabled: patch.enabled,
                scope: patch.scope,
                status: patch.status,
                adoptionStatus: (patch.adoptionStatus === "pending_confirmation" || patch.adoptionStatus === "adopted") ? patch.adoptionStatus : undefined,
                packId: patch.packId,
                packName: patch.packName,
                toolHintsJson: patch.toolHints ? JSON.stringify(patch.toolHints) : undefined,
                promptHintsJson: patch.promptHints ? JSON.stringify(patch.promptHints) : undefined,
                memoryLayersJson: patch.memoryLayers ? JSON.stringify(patch.memoryLayers) : undefined,
            },
        });
        return parseSkill(record);
    }
    async upsertMemoryEntry(input) {
        const record = await this.prisma.mvpMemoryEntry.create({
            data: {
                taskId: input.taskId ?? null,
                scope: input.scope,
                kind: input.kind,
                title: input.title,
                content: input.content,
                summary: input.summary ?? null,
                tagsJson: JSON.stringify(input.tags ?? []),
                source: input.source ?? "system",
            },
        });
        return parseMemoryEntry(record);
    }
    async listMemoryEntries(options) {
        const records = await this.prisma.mvpMemoryEntry.findMany({
            where: {
                ...(options?.scope ? { scope: options.scope } : {}),
                ...(options?.taskId ? { taskId: options.taskId } : {}),
            },
            orderBy: { updatedAt: "desc" },
            take: options?.limit ?? 50,
        });
        return records.map(parseMemoryEntry);
    }
    async createAutomationJob(input) {
        const record = await this.prisma.mvpAutomationJob.create({
            data: {
                title: input.title,
                prompt: input.prompt,
                mode: input.mode,
                scheduleType: input.scheduleType,
                cronExpr: input.cronExpr ?? null,
                intervalMinutes: input.intervalMinutes ?? null,
                skillId: input.skillId ?? null,
                status: input.status ?? "active",
                nextRunAt: input.nextRunAt ?? null,
            },
        });
        return parseAutomationJob(record);
    }
    async updateAutomationJob(jobId, patch) {
        const record = await this.prisma.mvpAutomationJob.update({
            where: { id: jobId },
            data: {
                title: patch.title,
                prompt: patch.prompt,
                mode: patch.mode,
                scheduleType: patch.scheduleType,
                cronExpr: patch.cronExpr,
                intervalMinutes: patch.intervalMinutes,
                skillId: patch.skillId,
                status: patch.status,
                lastRunAt: patch.lastRunAt,
                nextRunAt: patch.nextRunAt,
                lastError: patch.lastError,
            },
        });
        return parseAutomationJob(record);
    }
    async listAutomationJobs(limit = 50) {
        const records = await this.prisma.mvpAutomationJob.findMany({
            orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
            take: limit,
        });
        return records.map(parseAutomationJob);
    }
    async createSubtask(input) {
        const record = await this.prisma.mvpSubtask.create({
            data: {
                taskId: input.taskId,
                title: input.title,
                goal: input.goal,
                status: input.status ?? "pending",
                assignedSkillsJson: JSON.stringify(input.assignedSkills ?? []),
                resultSummary: input.resultSummary ?? null,
            },
        });
        return parseSubtask(record);
    }
    async updateSubtask(subtaskId, patch) {
        const record = await this.prisma.mvpSubtask.update({
            where: { id: subtaskId },
            data: {
                title: patch.title,
                goal: patch.goal,
                status: patch.status,
                assignedSkillsJson: patch.assignedSkills ? JSON.stringify(patch.assignedSkills) : undefined,
                resultSummary: patch.resultSummary,
            },
        });
        return parseSubtask(record);
    }
    async listSubtasks(taskId) {
        const records = await this.prisma.mvpSubtask.findMany({
            where: { taskId },
            orderBy: { updatedAt: "desc" },
        });
        return records.map(parseSubtask);
    }
    async replacePlan(taskId, steps) {
        await this.prisma.mvpPlanStep.deleteMany({
            where: { taskId },
        });
        if (steps.length === 0) {
            return [];
        }
        await this.prisma.mvpPlanStep.createMany({
            data: steps.map((step) => ({
                taskId: step.taskId,
                stepOrder: step.stepOrder,
                title: step.title,
                description: step.description,
                risksJson: JSON.stringify(step.risks ?? []),
                acceptanceCriteriaJson: JSON.stringify(step.acceptanceCriteria ?? []),
                requiresHumanConfirmation: step.requiresHumanConfirmation,
                source: step.source ?? null,
            })),
        });
        return this.listPlanSteps(taskId);
    }
    async listPlanSteps(taskId) {
        const steps = await this.prisma.mvpPlanStep.findMany({
            where: { taskId },
            orderBy: { stepOrder: "asc" },
        });
        return steps.map(parsePlanStep);
    }
    async createDiscussionMessages(input) {
        const created = [];
        for (const message of input) {
            const record = await this.prisma.mvpDiscussionMessage.create({
                data: {
                    taskId: message.taskId,
                    threadId: message.threadId ?? null,
                    round: message.round,
                    role: message.role,
                    providerKey: message.providerKey,
                    providerLabel: message.providerLabel,
                    messageType: message.messageType,
                    stance: message.stance ?? null,
                    content: message.content,
                    summary: message.summary ?? null,
                    structuredDataJson: message.structuredData ? JSON.stringify(message.structuredData) : null,
                    responseToMessageId: message.responseToMessageId ?? null,
                },
            });
            created.push(parseDiscussionMessage(record));
        }
        return created;
    }
    async updateDiscussionMessageDecision(messageId, decision) {
        const message = await this.prisma.mvpDiscussionMessage.update({
            where: { id: messageId },
            data: {
                decision,
            },
        });
        return parseDiscussionMessage(message);
    }
    async listDiscussionMessages(taskId) {
        const messages = await this.prisma.mvpDiscussionMessage.findMany({
            where: { taskId },
            orderBy: [{ round: "asc" }, { createdAt: "asc" }],
        });
        return messages.map(parseDiscussionMessage);
    }
    async createChatThread(input) {
        const record = await this.prisma.mvpChatThread.create({
            data: {
                taskId: input.taskId,
                title: input.title,
                stageRole: input.stageRole,
                status: input.status ?? "active",
                isArchived: input.status === "archived",
                isDeleted: input.status === "deleted",
            },
        });
        return parseChatThread(record);
    }
    async updateChatThread(threadId, patch) {
        const record = await this.prisma.mvpChatThread.update({
            where: { id: threadId },
            data: {
                title: patch.title,
                status: patch.status,
                isArchived: patch.isArchived,
                isDeleted: patch.isDeleted,
                lastMessageAt: patch.lastMessageAt,
            },
        });
        return parseChatThread(record);
    }
    async getChatThread(threadId) {
        const record = await this.prisma.mvpChatThread.findUnique({
            where: { id: threadId },
        });
        return record ? parseChatThread(record) : null;
    }
    async listChatThreads(taskId, options) {
        const threads = await this.prisma.mvpChatThread.findMany({
            where: {
                taskId,
                ...(options?.includeArchived ? {} : { isArchived: false }),
                ...(options?.includeDeleted ? {} : { isDeleted: false }),
            },
            orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }, { createdAt: "desc" }],
        });
        return threads.map(parseChatThread);
    }
    async createChatMessages(input) {
        const created = [];
        for (const message of input) {
            const record = await this.prisma.mvpChatMessage.create({
                data: {
                    threadId: message.threadId,
                    taskId: message.taskId,
                    role: message.role,
                    provider: message.provider ?? null,
                    modelKey: message.modelKey ?? null,
                    contentText: message.contentText,
                    contentJson: message.contentJson ? JSON.stringify(message.contentJson) : null,
                    summaryJson: message.summaryJson ? JSON.stringify(message.summaryJson) : null,
                    rawPayloadJson: message.rawPayloadJson ? JSON.stringify(message.rawPayloadJson) : null,
                    providerSessionId: message.providerSessionId ?? null,
                },
            });
            await this.prisma.mvpChatThread.update({
                where: { id: message.threadId },
                data: {
                    lastMessageAt: record.createdAt,
                    status: "active",
                    isArchived: false,
                },
            });
            created.push(parseChatMessage(record));
        }
        return created;
    }
    async listChatMessages(threadId) {
        const messages = await this.prisma.mvpChatMessage.findMany({
            where: { threadId },
            orderBy: { createdAt: "asc" },
        });
        return messages.map(parseChatMessage);
    }
    async createEvent(input) {
        const record = await this.prisma.mvpEvent.create({
            data: {
                taskId: input.taskId,
                threadId: input.threadId ?? null,
                type: input.type,
                stage: input.stage ?? null,
                title: input.title,
                detail: input.detail ?? null,
                metaJson: input.meta ? JSON.stringify(input.meta) : null,
            },
        });
        return parseEvent(record);
    }
    async listEvents(taskId) {
        const events = await this.prisma.mvpEvent.findMany({
            where: { taskId },
            orderBy: { createdAt: "asc" },
        });
        return events.map(parseEvent);
    }
    async createApproval(input) {
        const record = await this.prisma.mvpApproval.create({
            data: {
                taskId: input.taskId,
                kind: input.kind,
                targetType: input.targetType ?? null,
                targetId: input.targetId ?? null,
                status: input.status,
                note: input.note ?? null,
                decidedAt: input.status === "pending" ? null : new Date(),
            },
        });
        return parseApproval(record);
    }
    async listApprovals(taskId) {
        const approvals = await this.prisma.mvpApproval.findMany({
            where: { taskId },
            orderBy: { createdAt: "asc" },
        });
        return approvals.map(parseApproval);
    }
    async createExecutionRun(input) {
        const record = await this.prisma.mvpExecutionRun.create({
            data: {
                taskId: input.taskId,
                threadId: input.threadId ?? null,
                executorKey: input.executorKey,
                executorModel: input.executorModel,
                executorRole: input.executorRole,
                status: input.status,
                switchFrom: input.switchFrom ?? null,
                switchReason: input.switchReason ?? null,
                attemptNumber: input.attemptNumber,
                commandsJson: JSON.stringify(input.commands ?? []),
                logsJson: JSON.stringify(input.logs ?? []),
                stdoutTail: input.stdoutTail ?? null,
                stderrTail: input.stderrTail ?? null,
                lastActivityAt: input.lastActivityAt ?? new Date(),
                changeSummary: input.changeSummary ?? null,
                validationSummary: input.validationSummary ?? null,
                resultJson: input.result ? JSON.stringify(input.result) : null,
                completedAt: input.status === "running" ? null : new Date(),
            },
        });
        return parseExecutionRun(record);
    }
    async updateExecutionRun(runId, patch) {
        const record = await this.prisma.mvpExecutionRun.update({
            where: { id: runId },
            data: {
                status: patch.status,
                commandsJson: patch.commands ? JSON.stringify(patch.commands) : undefined,
                logsJson: patch.logs ? JSON.stringify(patch.logs) : undefined,
                stdoutTail: patch.stdoutTail,
                stderrTail: patch.stderrTail,
                lastActivityAt: patch.lastActivityAt,
                changeSummary: patch.changeSummary,
                validationSummary: patch.validationSummary,
                resultJson: patch.result ? JSON.stringify(patch.result) : patch.result === null ? null : undefined,
                completedAt: patch.completedAt,
                switchFrom: patch.switchFrom,
                switchReason: patch.switchReason,
            },
        });
        return parseExecutionRun(record);
    }
    async listExecutionRuns(taskId) {
        const runs = await this.prisma.mvpExecutionRun.findMany({
            where: { taskId },
            orderBy: { startedAt: "asc" },
        });
        return runs.map(parseExecutionRun);
    }
    async getUsageOverview(models) {
        const [tasks, threads, chatMessages, executionRuns] = await Promise.all([
            this.prisma.mvpTask.findMany({
                select: {
                    id: true,
                    status: true,
                    stageModelConfigJson: true,
                },
            }),
            this.prisma.mvpChatThread.findMany({
                select: {
                    id: true,
                    taskId: true,
                    isArchived: true,
                    isDeleted: true,
                },
            }),
            this.prisma.mvpChatMessage.findMany({
                select: {
                    modelKey: true,
                    provider: true,
                    createdAt: true,
                },
            }),
            this.prisma.mvpExecutionRun.findMany({
                select: {
                    executorModel: true,
                    startedAt: true,
                    status: true,
                },
            }),
        ]);
        const modelByKey = new Map(models.map((model) => [model.key, model]));
        const providers = new Map();
        const ensureProvider = (providerKey, label) => {
            if (!providers.has(providerKey)) {
                providers.set(providerKey, {
                    provider: providerKey,
                    label: label ?? providerKey,
                    models: [],
                    taskIds: new Set(),
                    completedTaskIds: new Set(),
                    failedTaskIds: new Set(),
                    modelUsage: new Map(),
                });
            }
            return providers.get(providerKey);
        };
        for (const task of tasks) {
            const config = safeJsonParse(task.stageModelConfigJson, DEFAULT_STAGE_MODEL_CONFIG);
            const modelKeys = [
                config.planning?.modelKey,
                config.secretary?.modelKey,
                config.critic?.modelKey,
                config.finalizer?.modelKey,
                config.executor?.modelKey,
                config.fallbackExecutor?.modelKey,
            ].filter((value) => Boolean(value && value !== "none"));
            const providerKeys = new Set(modelKeys
                .map((modelKey) => modelByKey.get(modelKey)?.providerFamily ?? "unknown")
                .filter(Boolean));
            for (const providerKey of providerKeys) {
                const provider = ensureProvider(providerKey, providerKey);
                provider.taskIds.add(task.id);
                if (task.status === "completed") {
                    provider.completedTaskIds.add(task.id);
                }
                if (task.status === "failed") {
                    provider.failedTaskIds.add(task.id);
                }
            }
        }
        const registerCall = (modelKey, providerHint, when) => {
            if (!modelKey) {
                return;
            }
            const model = modelByKey.get(modelKey);
            const providerKey = model?.providerFamily ?? providerHint ?? "unknown";
            const provider = ensureProvider(providerKey, model?.providerFamily ?? providerKey);
            provider.callCount = (provider.callCount ?? 0) + 1;
            provider.lastUsedAtValue = !provider.lastUsedAtValue || provider.lastUsedAtValue < when ? when : provider.lastUsedAtValue;
            const existing = provider.modelUsage.get(modelKey) ?? {
                label: model?.label ?? modelKey,
                callCount: 0,
                lastUsedAt: null,
            };
            existing.callCount += 1;
            existing.lastUsedAt = !existing.lastUsedAt || existing.lastUsedAt < when ? when : existing.lastUsedAt;
            provider.modelUsage.set(modelKey, existing);
        };
        for (const message of chatMessages) {
            registerCall(message.modelKey, message.provider, message.createdAt);
        }
        for (const run of executionRuns) {
            registerCall(run.executorModel, modelByKey.get(run.executorModel ?? "")?.providerFamily ?? null, run.startedAt);
        }
        const providerMetrics = [...providers.values()]
            .map((provider) => {
            const completedTaskCount = provider.completedTaskIds.size;
            const failedTaskCount = provider.failedTaskIds.size;
            const taskCount = provider.taskIds.size;
            const actionableMetrics = {
                provider: provider.provider,
                label: provider.label,
                taskCount: taskCount || undefined,
                completedTaskCount: completedTaskCount || undefined,
                failedTaskCount: failedTaskCount || undefined,
                callCount: provider.callCount || undefined,
                successRate: taskCount > 0 ? completedTaskCount / taskCount : null,
                lastUsedAt: provider.lastUsedAtValue ?? null,
                models: [...provider.modelUsage.entries()].map(([modelKey, usage]) => ({
                    modelKey,
                    label: usage.label,
                    callCount: usage.callCount,
                    lastUsedAt: usage.lastUsedAt ?? null,
                })),
                externalMetrics: undefined,
            };
            return actionableMetrics;
        })
            .filter((provider) => Boolean(provider.taskCount ||
            provider.completedTaskCount ||
            provider.failedTaskCount ||
            provider.callCount ||
            provider.models.length > 0 ||
            (provider.externalMetrics && Object.keys(provider.externalMetrics).length > 0)))
            .sort((left, right) => (right.callCount ?? 0) - (left.callCount ?? 0));
        return {
            generatedAt: new Date(),
            taskCount: tasks.length || undefined,
            completedTaskCount: tasks.filter((task) => task.status === "completed").length || undefined,
            failedTaskCount: tasks.filter((task) => task.status === "failed").length || undefined,
            activeThreadCount: threads.filter((thread) => !thread.isArchived && !thread.isDeleted).length || undefined,
            archivedThreadCount: threads.filter((thread) => thread.isArchived && !thread.isDeleted).length || undefined,
            deletedThreadCount: threads.filter((thread) => thread.isDeleted).length || undefined,
            providers: providerMetrics,
        };
    }
}
//# sourceMappingURL=mvp-store.js.map