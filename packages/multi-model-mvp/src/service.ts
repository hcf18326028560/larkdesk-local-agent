// @ts-nocheck
import { assertTransition, getRollbackTarget } from "./state-machine";
import { compressDiscussionContext, compressExecutionContext, compressPlanningRequirement } from "./context-compression";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { DocMarkdownExecutor } from "../../executors/src/index";
import { CliExecutionError } from "./adapters/cli-utils";
export class MultiModelMvpService {
    store;
    adapters;
    options;
    constructor(store, adapters, options) {
        this.store = store;
        this.adapters = adapters;
        this.options = options;
    }
    async hideTask(taskId) {
        const task = await this.requireTask(taskId);
        await this.store.createEvent({
            taskId,
            type: "log",
            stage: task.currentStage,
            title: "任务已隐藏",
            detail: "任务已从默认列表中隐藏，可随时恢复。",
            meta: {
                taskVisibility: "hidden",
                hiddenAt: new Date().toISOString(),
            },
        });
        return this.requireTask(taskId);
    }
    async restoreTaskVisibility(taskId) {
        const task = await this.requireTask(taskId);
        await this.store.createEvent({
            taskId,
            type: "log",
            stage: task.currentStage,
            title: "任务已恢复显示",
            detail: "任务已重新出现在默认列表中。",
            meta: {
                taskVisibility: "visible",
                restoredAt: new Date().toISOString(),
            },
        });
        return this.requireTask(taskId);
    }
    async clearVisibleTasks() {
        const tasks = await this.store.listTasks(200);
        const updated = [];
        for (const item of tasks) {
            const task = await this.requireTask(item.id);
            if (resolveTaskVisibility(task.events ?? []).hidden) {
                continue;
            }
            await this.store.createEvent({
                taskId: item.id,
                type: "log",
                stage: task.currentStage,
                title: "任务已批量隐藏",
                detail: "任务列表执行了一键清空，该任务已被隐藏。",
                meta: {
                    taskVisibility: "hidden",
                    hiddenAt: new Date().toISOString(),
                    source: "bulk_clear",
                },
            });
            updated.push(await this.requireTask(item.id));
        }
        return updated;
    }
    async saveProgressSummary(taskId) {
        const task = await this.requireTask(taskId);
        const summary = buildSavedProgressSummary(task);
        await this.store.updateTask(taskId, {
            result: {
                ...(task.result ?? {}),
                savedProgressSummary: summary,
            },
        });
        await this.store.createEvent({
            taskId,
            type: "log",
            stage: task.currentStage,
            title: "任务进度总结已保存",
            detail: summary.summary,
            meta: {
                savedProgressSummary: summary,
            },
        });
        return this.requireTask(taskId);
    }
    async listSkillCatalog(systemSkills = []) {
        const persisted = await this.store.listSkills();
        const merged = new Map();
        for (const skill of systemSkills) {
            merged.set(skill.id, skill);
        }
        for (const skill of persisted) {
            merged.set(skill.id, skill);
        }
        return [...merged.values()].sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));
    }
    async createSkill(input) {
        return this.store.createSkill({
            ...input,
            id: input.id?.trim() || slugifySkillId(input.name) || `user-skill-${randomUUID().slice(0, 8)}`,
        });
    }
    async updateSkill(skillId, patch) {
        return this.store.updateSkill(skillId, patch);
    }
    async quarantineSkill(skillId) {
        return this.store.updateSkill(skillId, { status: "quarantined", enabled: false });
    }
    async restoreSkill(skillId) {
        return this.store.updateSkill(skillId, { status: "active", enabled: true });
    }
    async adoptSkill(skillId) {
        return this.store.updateSkill(skillId, { adoptionStatus: "adopted", enabled: true, status: "active" });
    }
    async archiveSkill(skillId) {
        return this.store.updateSkill(skillId, { status: "archived", enabled: false });
    }
    async createMemoryEntry(input) {
        return this.store.upsertMemoryEntry(input);
    }
    async listMemoryEntries(options) {
        return this.store.listMemoryEntries(options);
    }
    async createAutomationJob(input) {
        return this.store.createAutomationJob(input);
    }
    async updateAutomationJob(jobId, patch) {
        return this.store.updateAutomationJob(jobId, patch);
    }
    async listAutomationJobs(limit = 20) {
        return this.store.listAutomationJobs(limit);
    }
    async createSubtask(input) {
        await this.requireTask(input.taskId);
        return this.store.createSubtask(input);
    }
    async updateSubtask(subtaskId, patch) {
        return this.store.updateSubtask(subtaskId, patch);
    }
    async listSubtasks(taskId) {
        await this.requireTask(taskId);
        return this.store.listSubtasks(taskId);
    }
    listStageModels() {
        return this.adapters.getModelCatalog();
    }
    getModelCatalog() {
        return this.listStageModels();
    }
    getPresets() {
        return [
            {
                key: "cheap",
                label: "省钱模式",
                description: "用轻量模型承担秘书和批评，优先减少 token 与高级请求消耗。",
                stageModelConfig: {
                    planning: { modelKey: "gemini_25_api", operatingMode: "plan" },
                    secretary: { modelKey: "claude_gpt54" },
                    critic: { modelKey: "none" },
                    finalizer: { modelKey: "claude_gpt54" },
                    reviewer: { modelKey: "claude_gpt54" },
                    executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                },
                criticEnabled: false,
                fallbackEnabled: true,
            },
            {
                key: "steady",
                label: "稳妥模式",
                description: "保留 Critic 与 fallback，适合默认的稳妥编排。",
                stageModelConfig: {
                    planning: { modelKey: "copilot_opus46", reasoningLevel: "high", operatingMode: "plan" },
                    secretary: { modelKey: "claude_gpt54" },
                    critic: { modelKey: "gemini_25_api" },
                    finalizer: { modelKey: "claude_gpt54" },
                    reviewer: { modelKey: "claude_gpt54" },
                    executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                },
                criticEnabled: true,
                fallbackEnabled: true,
            },
            {
                key: "fast",
                label: "快速模式",
                description: "保留主链路，但允许跳过 Critic 或减少重型阶段。",
                stageModelConfig: {
                    planning: { modelKey: "gemini_31_flash", operatingMode: "plan" },
                    secretary: { modelKey: "claude_gpt54" },
                    critic: { modelKey: "none" },
                    finalizer: { modelKey: "claude_gpt54" },
                    reviewer: { modelKey: "claude_gpt54" },
                    executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                },
                criticEnabled: false,
                fallbackEnabled: true,
            },
            {
                key: "two_model",
                label: "双模型监督",
                description: "仅使用 Codex gpt5.4 与 Claude gpt5.4，适合当前 Harness Engineering 监督链路。",
                stageModelConfig: {
                    planning: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "plan" },
                    secretary: { modelKey: "claude_gpt54" },
                    critic: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    finalizer: { modelKey: "claude_gpt54" },
                    reviewer: { modelKey: "claude_gpt54" },
                    executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                },
                criticEnabled: true,
                fallbackEnabled: true,
            },
            {
                key: "custom",
                label: "自定义模式",
                description: "完全手动指定每个阶段的模型。",
                stageModelConfig: {
                    planning: { modelKey: "copilot_opus46", reasoningLevel: "high", operatingMode: "plan" },
                    secretary: { modelKey: "claude_gpt54" },
                    critic: { modelKey: "gemini_25_api" },
                    finalizer: { modelKey: "claude_gpt54" },
                    reviewer: { modelKey: "claude_gpt54" },
                    executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                    fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
                },
                criticEnabled: true,
                fallbackEnabled: true,
            },
        ];
    }
    async createTask(input) {
        const stageModelConfig = requireStageModelConfig(input.stageModelConfig);
        const artifactsDir = this.resolveArtifactDirPlaceholder();
        const task = await this.store.createTask({
            ...input,
            title: input.title?.trim() || generateTaskTitle(input.requirementText),
            runtimeMode: input.runtimeMode ?? this.options?.defaultRuntimeMode ?? this.adapters.runtimeMode ?? "mock",
            executorMode: input.executorMode ?? this.options?.defaultExecutorMode ?? "workspace_write",
            permissionMode: input.permissionMode ?? "default",
            skills: input.skills ?? [],
            workspaceRoot: input.workspaceRoot,
            stageModelConfig,
            participantModels: buildParticipantModels(stageModelConfig, input.criticEnabled ?? Boolean(stageModelConfig.critic), input.fallbackEnabled ?? Boolean(stageModelConfig.fallbackExecutor)),
            fallbackEnabled: input.fallbackEnabled ?? Boolean(stageModelConfig.fallbackExecutor),
            criticEnabled: input.criticEnabled ?? Boolean(stageModelConfig.critic),
        });
        await this.store.updateTask(task.id, stageConfigToPatch(stageModelConfig, {
            artifactsDir: artifactsDir ? join(artifactsDir, task.id) : null,
            currentExecutorModel: stageModelConfig.executor.modelKey,
            modelPresetKey: input.modelPresetKey ?? null,
            retryCount: 0,
        }));
        const userThread = await this.store.createChatThread({
            taskId: task.id,
            title: "用户需求",
            stageRole: "user",
            status: "active",
        });
        await this.store.createChatMessages([
            {
                threadId: userThread.id,
                taskId: task.id,
                role: "user",
                provider: "user",
                modelKey: "user",
                contentText: input.requirementText,
                summaryJson: {
                    title: input.title ?? null,
                },
            },
        ]);
        await this.store.createEvent({
            taskId: task.id,
            threadId: userThread.id,
            type: "status_changed",
            stage: task.status,
            title: "任务已创建",
            detail: "阶段模型配置已保存，等待按该配置执行。",
            meta: {
                stageModelConfig,
                fallbackEnabled: input.fallbackEnabled ?? Boolean(stageModelConfig.fallbackExecutor),
                criticEnabled: input.criticEnabled ?? Boolean(stageModelConfig.critic),
            },
        });
        if (this.options?.autoStartOnCreate) {
            const plannedTask = await this.generatePlan(task.id);
            if (plannedTask.status !== "awaiting_plan_confirmation") {
                return plannedTask;
            }
            const confirmedTask = await this.confirmPlan(task.id);
            if (confirmedTask.status !== "plan_confirmed") {
                return confirmedTask;
            }
            const discussionTask = await this.startDiscussion(task.id);
            if (discussionTask.status === "failed") {
                return discussionTask;
            }
            if (discussionTask.status === "awaiting_discussion_approval") {
                await this.adoptAllDiscussion(task.id);
                const finalizedTask = await this.finalizeDiscussion(task.id);
                if (finalizedTask.status !== "finalized") {
                    return finalizedTask;
                }
            }
            const latestTask = await this.requireTask(task.id);
            if (latestTask.status === "finalized") {
                return this.startExecution(task.id);
            }
            return latestTask;
        }
        return this.requireTask(task.id);
    }
    async importPlan(taskId, input) {
        const task = await this.requireTask(taskId);
        await this.transition(task, "planning", "开始导入规划");
        const plannerThread = await this.ensureThread(taskId, "planner");
        const planner = this.adapters.getPlannerAdapter(task.selectedPlannerModel);
        const structuredPlan = input.plan ?? (await planner.importPlan({
            requirementText: task.requirementText,
            rawPlanText: input.rawPlanText,
            stageSelection: task.stageModelConfig.planning,
            workspaceRoot: task.workspaceRoot ?? this.options?.defaultWorkspaceRoot ?? undefined,
        }));
        await this.persistPlan(taskId, structuredPlan, planner.label, "manual_import");
        await this.generatePlanningSecretaryArtifacts(taskId, structuredPlan);
        await this.store.createEvent({
            taskId,
            threadId: plannerThread.id,
            type: "planner_completed",
            stage: "planning",
            title: "Planner 已完成规划导入",
            detail: `${planner.label} 已生成总体计划并交给 Secretary。`,
        });
        await this.store.createChatMessages([
            {
                threadId: plannerThread.id,
                taskId,
                role: "planner",
                provider: planner.label,
                modelKey: task.selectedPlannerModel,
                contentText: structuredPlan.rawText,
                contentJson: structuredPlan,
                summaryJson: {
                    goal: structuredPlan.goal,
                    summary: structuredPlan.summary,
                },
            },
        ]);
        const updated = await this.transition(await this.requireTask(taskId), "awaiting_plan_confirmation", "规划已解析，等待人工确认");
        await this.store.createApproval({
            taskId,
            kind: "plan_confirmation",
            status: "pending",
            note: "等待人工确认规划内容。",
        });
        return updated;
    }
    async generatePlan(taskId) {
        const task = await this.requireTask(taskId);
        await this.transition(task, "planning", "开始执行 Planning 阶段");
        try {
            const plannerThread = await this.ensureThread(taskId, "planner");
            const compressed = compressPlanningRequirement(task.requirementText);
            await this.store.createEvent({
                taskId,
                threadId: plannerThread.id,
                type: "log",
                stage: "planning",
                title: "规划上下文已压缩",
                detail: `tokens ~${compressed.report.estimatedOriginalTokens} -> ~${compressed.report.estimatedCompressedTokens}`,
                meta: reportMeta(compressed.report),
            });
            const planningOutcome = await this.runStageWithQuotaFallback(taskId, "planning", "planning", async (activeTask, selection) => {
                const activePlanner = this.adapters.getPlannerAdapter(selection.modelKey);
                return activePlanner.generatePlan
                    ? activePlanner.generatePlan({ requirementText: compressed.text, stageSelection: selection, workspaceRoot: activeTask.workspaceRoot ?? this.options?.defaultWorkspaceRoot ?? undefined })
                    : activePlanner.importPlan({ requirementText: compressed.text, rawPlanText: compressed.text, stageSelection: selection, workspaceRoot: activeTask.workspaceRoot ?? this.options?.defaultWorkspaceRoot ?? undefined });
            });
            const structuredPlan = planningOutcome.result;
            const planner = this.adapters.getPlannerAdapter(planningOutcome.modelKey);
            await this.persistPlan(taskId, structuredPlan, planner.label, planner.generatePlan ? "cli_generate" : "heuristic_generate");
            await this.generatePlanningSecretaryArtifacts(taskId, structuredPlan);
            await this.store.createEvent({
                taskId,
                threadId: plannerThread.id,
                type: "planner_completed",
                stage: "planning",
                title: "Planning 阶段完成",
                detail: `${planner.label} 已生成总体计划。`,
            });
            await this.store.createChatMessages([
                {
                    threadId: plannerThread.id,
                    taskId,
                    role: "planner",
                    provider: planner.label,
                    modelKey: planningOutcome.modelKey,
                    contentText: structuredPlan.rawText,
                    contentJson: structuredPlan,
                    summaryJson: {
                        goal: structuredPlan.goal,
                        summary: structuredPlan.summary,
                    },
                },
            ]);
            const updated = await this.transition(await this.requireTask(taskId), "awaiting_plan_confirmation", "总体计划已生成，等待人工确认");
            await this.store.createApproval({
                taskId,
                kind: "plan_confirmation",
                status: "pending",
                note: "等待人工确认 Planning 阶段输出。",
            });
            return updated;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return this.failTask(taskId, "planning", message);
        }
    }
    async recoverInterruptedTasks() {
        const activeStatuses = new Set(["planning", "discussion", "executing", "validating"]);
        const tasks = await this.store.listTasks(200);
        const staleAfterMs = this.options?.recoverStaleAfterMs ?? 10 * 60 * 1000;
        const now = Date.now();
        let recoveredCount = 0;
        for (const task of tasks) {
            if (!activeStatuses.has(task.status)) {
                continue;
            }
            const lastUpdatedAt = task.updatedAt instanceof Date ? task.updatedAt.getTime() : new Date(task.updatedAt).getTime();
            if (!Number.isFinite(lastUpdatedAt) || now - lastUpdatedAt < staleAfterMs) {
                continue;
            }
            await this.failTask(task.id, task.status, "检测到服务重启或任务中断，系统已将该进行中的任务标记为失败，请回滚后重试。");
            recoveredCount += 1;
        }
        return recoveredCount;
    }
    async updateTaskConfig(taskId, input) {
        const task = await this.requireTask(taskId);
        const stageModelConfig = input.stageModelConfig ?? task.stageModelConfig;
        const fallbackEnabled = input.fallbackEnabled ?? task.fallbackEnabled;
        const criticEnabled = input.criticEnabled ?? task.criticEnabled;
        await this.store.updateTask(taskId, {
            runtimeMode: input.runtimeMode,
            executorMode: input.executorMode,
            permissionMode: input.permissionMode,
            skills: input.skills,
            participantModels: buildParticipantModels(stageModelConfig, criticEnabled, fallbackEnabled),
            fallbackEnabled,
            criticEnabled,
            modelPresetKey: input.modelPresetKey ?? task.modelPresetKey ?? null,
            workspaceRoot: input.workspaceRoot === undefined ? undefined : input.workspaceRoot,
            ...stageConfigToPatch(stageModelConfig, {
                currentExecutorModel: stageModelConfig.executor.modelKey,
            }),
        });
        const updated = await this.requireTask(taskId);
        await this.store.createEvent({
            taskId,
            type: "log",
            stage: updated.currentStage,
            title: "任务配置已更新",
            detail: `runtimeMode=${updated.runtimeMode}，executorMode=${updated.executorMode}`,
            meta: {
                stageModelConfig,
                fallbackEnabled,
                criticEnabled,
                permissionMode: updated.permissionMode,
                skills: updated.skills,
                workspaceRoot: updated.workspaceRoot,
            },
        });
        return updated;
    }
    async confirmPlan(taskId) {
        const task = await this.requireTask(taskId);
        const updated = await this.transition(task, "plan_confirmed", "人工已确认规划");
        await this.store.createApproval({
            taskId,
            kind: "plan_confirmation",
            status: "approved",
            note: "规划确认通过。",
        });
        return updated;
    }
    async startDiscussion(taskId) {
        const task = await this.requireTask(taskId);
        await this.transition(task, "discussion", "开始结构化讨论");
        try {
            const hydrated = await this.requireTask(taskId);
            const plan = this.toStructuredPlan(hydrated);
            const secretaryThread = await this.ensureThread(taskId, "secretary");
            const planningCompression = compressPlanningRequirement(hydrated.requirementText);
            const initialOutcome = await this.runStageWithQuotaFallback(taskId, "secretary", "discussion", async (activeTask, selection) => {
                const activeSecretary = this.adapters.getSecretaryAdapter(selection.modelKey);
                return activeSecretary.summarizePlan({
                    task: activeTask,
                    plan,
                    compressedRequirement: planningCompression.text,
                    compressionReport: planningCompression.report,
                });
            });
            const initial = initialOutcome.result;
            await this.persistSecretaryArtifacts(taskId, initial.summary, initial.executionBrief, initial.compactedContextSummary);
            const initialCompression = compressDiscussionContext({
                task: await this.requireTask(taskId),
                plan,
                priorMessages: [],
                round: 1,
            });
            await this.store.updateTask(taskId, {
                compactedContextSummary: initialCompression.text,
            });
            await this.store.createEvent({
                taskId,
                threadId: secretaryThread.id,
                type: "log",
                stage: "discussion",
                title: "讨论上下文已压缩",
                detail: `tokens ~${initialCompression.report.estimatedOriginalTokens} -> ~${initialCompression.report.estimatedCompressedTokens}`,
                meta: reportMeta(initialCompression.report),
            });
            let criticReview = null;
            const discussionTask = await this.requireTask(taskId);
            if (discussionTask.criticEnabled && discussionTask.selectedCriticModel && discussionTask.selectedCriticModel !== "none") {
                const criticThread = await this.ensureThread(taskId, "critic");
                const criticOutcome = await this.runStageWithQuotaFallback(taskId, "critic", "discussion", async (activeTask, selection) => {
                    const activeCritic = this.adapters.getCriticAdapter(selection.modelKey);
                    return activeCritic.review({
                        task: activeTask,
                        plan,
                        secretarySummary: initial.summary,
                        executionBrief: initial.executionBrief,
                    });
                });
                criticReview = criticOutcome.result;
                const critic = this.adapters.getCriticAdapter(criticOutcome.modelKey);
                await this.store.createDiscussionMessages([
                    {
                        taskId,
                        threadId: criticThread.id,
                        round: 1,
                        role: "critic",
                        providerKey: critic.key,
                        providerLabel: critic.label,
                        messageType: "critique",
                        stance: "structured",
                        content: criticReview.rawText ?? JSON.stringify(criticReview, null, 2),
                        summary: criticReview.topPriorityFix,
                        structuredData: criticReview,
                    },
                ]);
                await this.store.createEvent({
                    taskId,
                    threadId: criticThread.id,
                    type: "critic_round_completed",
                    stage: "discussion",
                    title: "Critic Round 1 完成",
                    detail: `${critic.label} 已输出风险、漏项和顺序建议。`,
                    meta: criticReview,
                });
                await this.store.createChatMessages([
                    {
                        threadId: criticThread.id,
                        taskId,
                        role: "critic",
                        provider: critic.label,
                        modelKey: criticOutcome.modelKey,
                        contentText: criticReview.rawText ?? criticReview.topPriorityFix,
                        contentJson: criticReview,
                        summaryJson: {
                            topPriorityFix: criticReview.topPriorityFix,
                            risks: criticReview.risks,
                        },
                    },
                ]);
            }
            else {
                await this.store.createEvent({
                    taskId,
                    threadId: secretaryThread.id,
                    type: "log",
                    stage: "discussion",
                    title: "Critic 阶段已跳过",
                    detail: "当前任务未启用 Critic，直接进入 Finalizer。",
                });
            }
            const refinedOutcome = await this.runStageWithQuotaFallback(taskId, "secretary", "discussion", async (activeTask, selection) => {
                const activeSecretary = this.adapters.getSecretaryAdapter(selection.modelKey);
                return activeSecretary.summarizeCritic({
                    task: activeTask,
                    plan,
                    priorSummary: initial.summary,
                    criticReview,
                });
            });
            const refined = refinedOutcome.result;
            const secretary = this.adapters.getSecretaryAdapter(refinedOutcome.modelKey);
            await this.persistSecretaryArtifacts(taskId, refined.summary, refined.executionBrief, refined.compactedContextSummary);
            await this.store.createDiscussionMessages([
                {
                    taskId,
                    threadId: secretaryThread.id,
                    round: 2,
                    role: "secretary",
                    providerKey: secretary.key,
                    providerLabel: secretary.label,
                    messageType: "summary",
                    stance: "structured",
                    content: refined.summary.rawSummary ?? refined.compactedContextSummary,
                    summary: refined.summary.mustDo.join("；"),
                    structuredData: refined.summary,
                },
            ]);
            await this.store.createChatMessages([
                {
                    threadId: secretaryThread.id,
                    taskId,
                    role: "secretary",
                    provider: secretary.label,
                    modelKey: refinedOutcome.modelKey,
                    contentText: refined.summary.rawSummary ?? refined.compactedContextSummary,
                    contentJson: refined.summary,
                    summaryJson: {
                        mustDo: refined.summary.mustDo,
                        relevantFiles: refined.summary.relevantFiles,
                    },
                },
            ]);
            const finalizerThread = await this.ensureThread(taskId, "finalizer");
            const finalizedOutcome = await this.runStageWithQuotaFallback(taskId, "finalizer", "discussion", async (activeTask, selection) => {
                const activeFinalizer = this.adapters.getFinalizerAdapter(selection.modelKey);
                return activeFinalizer.finalize({
                    task: activeTask,
                    plan,
                    secretarySummary: refined.summary,
                    executionBrief: refined.executionBrief,
                    criticReview,
                });
            });
            const finalized = finalizedOutcome.result;
            const finalizer = this.adapters.getFinalizerAdapter(finalizedOutcome.modelKey);
            await this.store.updateTask(taskId, {
                finalExecutionBrief: finalized.executionBrief,
            });
            await this.store.createDiscussionMessages([
                {
                    taskId,
                    threadId: finalizerThread.id,
                    round: 2,
                    role: "finalizer",
                    providerKey: finalizer.key,
                    providerLabel: finalizer.label,
                    messageType: "final",
                    stance: "structured",
                    content: finalized.finalizerOutput.markdown,
                    summary: finalized.finalPlan.summary,
                    structuredData: finalized.finalizerOutput,
                },
            ]);
            await this.store.createEvent({
                taskId,
                threadId: finalizerThread.id,
                type: "discussion",
                stage: "discussion",
                title: "Finalizer Round 2 完成",
                detail: `${finalizer.label} 已基于 Secretary 摘要生成最终执行稿候选。`,
            });
            await this.store.createChatMessages([
                {
                    threadId: finalizerThread.id,
                    taskId,
                    role: "finalizer",
                    provider: finalizer.label,
                    modelKey: finalizedOutcome.modelKey,
                    contentText: finalized.finalizerOutput.markdown,
                    contentJson: finalized.finalizerOutput,
                    summaryJson: {
                        finalOrder: finalized.finalPlan.finalOrder,
                        validationChecklist: finalized.finalPlan.validationChecklist,
                    },
                },
            ]);
            const updated = await this.transition(await this.requireTask(taskId), "awaiting_discussion_approval", "结构化讨论完成，等待人工确认");
            await this.store.createApproval({
                taskId,
                kind: "discussion_approval",
                status: "pending",
                note: "等待人工确认 Secretary / Critic / Finalizer 产物。",
            });
            return updated;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return this.failTask(taskId, "discussion", message);
        }
    }
    async setDiscussionDecision(taskId, messageId, decision) {
        await this.requireTask(taskId);
        const message = await this.store.updateDiscussionMessageDecision(messageId, decision);
        await this.store.createEvent({
            taskId,
            type: "approval",
            stage: "awaiting_discussion_approval",
            title: "讨论建议已处理",
            detail: `${message.providerLabel} 的建议被标记为 ${decision}。`,
            meta: {
                messageId,
                decision,
            },
        });
        return message;
    }
    async adoptAllDiscussion(taskId) {
        const task = await this.requireTask(taskId);
        if (task.status !== "awaiting_discussion_approval") {
            throw new Error("Task is not awaiting discussion approval.");
        }
        const messages = await this.store.listDiscussionMessages(taskId);
        const updated = [];
        for (const message of messages.filter((item) => item.decision !== "adopted")) {
            updated.push(await this.store.updateDiscussionMessageDecision(message.id, "adopted"));
        }
        await this.store.createEvent({
            taskId,
            type: "approval",
            stage: "awaiting_discussion_approval",
            title: "讨论建议已一键全部采纳",
            detail: `共采纳 ${updated.length} 条讨论消息。`,
            meta: {
                adoptedMessageCount: updated.length,
            },
        });
        return updated;
    }
    async finalizeDiscussion(taskId) {
        const task = await this.requireTask(taskId);
        if (!task.secretarySummary || !task.finalExecutionBrief) {
            throw new Error("Secretary artifacts are missing.");
        }
        if (task.finalPlan) {
            const finalizerThread = await this.ensureThread(taskId, "finalizer");
            await this.store.createApproval({
                taskId,
                kind: "discussion_approval",
                status: "approved",
                note: "讨论建议已收敛并定稿。",
            });
            await this.store.createEvent({
                taskId,
                threadId: finalizerThread.id,
                type: "final_plan_generated",
                stage: "finalized",
                title: "最终执行稿已采用当前编辑版本",
                detail: "已使用当前讨论页中保存的采纳结果与执行计划定稿。",
                meta: {
                    validationChecklist: task.finalPlan.validationChecklist,
                    edited: true,
                },
            });
            await this.store.createChatMessages([
                {
                    threadId: finalizerThread.id,
                    taskId,
                    role: "finalizer",
                    provider: "manual_edit",
                    modelKey: "manual_edit",
                    contentText: task.finalPlan.markdown,
                    summaryJson: {
                        summary: task.finalPlan.summary,
                        adoptedChanges: task.finalPlan.adoptedChanges,
                        validationChecklist: task.finalPlan.validationChecklist,
                    },
                },
            ]);
            await this.store.updateChatThread(finalizerThread.id, {
                status: "completed",
            });
            return this.transition(await this.requireTask(taskId), "finalized", "最终执行计划已采用当前编辑版本");
        }
        const plan = this.toStructuredPlan(task);
        const criticMessage = [...(task.discussionMessages ?? [])].reverse().find((message) => message.role === "critic");
        const criticReview = criticMessage?.structuredData;
        const finalizerThread = await this.ensureThread(taskId, "finalizer");
        const finalizedOutcome = await this.runStageWithQuotaFallback(taskId, "finalizer", "finalized", async (activeTask, selection) => {
            const activeFinalizer = this.adapters.getFinalizerAdapter(selection.modelKey);
            return activeFinalizer.finalize({
                task: activeTask,
                plan,
                secretarySummary: activeTask.secretarySummary ?? task.secretarySummary,
                executionBrief: activeTask.finalExecutionBrief ?? task.finalExecutionBrief,
                criticReview,
            });
        });
        const finalized = finalizedOutcome.result;
        const finalizer = this.adapters.getFinalizerAdapter(finalizedOutcome.modelKey);
        await this.store.updateTask(taskId, {
            finalPlan: finalized.finalPlan,
            finalExecutionBrief: finalized.executionBrief,
            executionSummary: finalized.finalPlan.summary,
        });
        await this.store.createApproval({
            taskId,
            kind: "discussion_approval",
            status: "approved",
            note: "讨论建议已收敛并定稿。",
        });
        await this.store.createEvent({
            taskId,
            threadId: finalizerThread.id,
            type: "final_plan_generated",
            stage: "finalized",
            title: "Finalizer 已生成最终执行稿",
            detail: `${finalizer.label} 已输出最终执行计划与验证清单。`,
            meta: {
                validationChecklist: finalized.finalPlan.validationChecklist,
            },
        });
        await this.store.updateChatThread(finalizerThread.id, {
            status: "completed",
        });
        return this.transition(await this.requireTask(taskId), "finalized", "最终执行计划已生成");
    }
    async updateDiscussionPlanDraft(taskId, input) {
        const task = await this.requireTask(taskId);
        if (!["awaiting_discussion_approval", "finalized"].includes(task.status)) {
            throw new Error("Discussion draft can only be edited after discussion has completed.");
        }
        const finalPlan = buildEditableFinalPlan(task, input);
        const executionBrief = buildExecutionBriefFromFinalPlan(task, finalPlan);
        const artifactPatch = await this.persistSecretaryArtifactFiles(taskId, task.secretarySummary ?? {}, executionBrief);
        await this.store.updateTask(taskId, {
            finalPlan,
            finalExecutionBrief: executionBrief,
            executionSummary: finalPlan.summary,
            validationSummary: finalPlan.validationChecklist.join(" / "),
            ...artifactPatch,
        });
        const finalizerThread = await this.ensureThread(taskId, "finalizer");
        await this.store.createChatMessages([
            {
                threadId: finalizerThread.id,
                taskId,
                role: "finalizer",
                provider: "manual_edit",
                modelKey: "manual_edit",
                contentText: finalPlan.markdown,
                contentJson: {
                    adoptedChanges: finalPlan.adoptedChanges,
                    rejectedChanges: finalPlan.rejectedChanges,
                    finalOrder: finalPlan.finalOrder,
                    validationChecklist: finalPlan.validationChecklist,
                    rollbackNotes: finalPlan.rollbackNotes,
                },
                summaryJson: {
                    summary: finalPlan.summary,
                },
            },
        ]);
        await this.store.createEvent({
            taskId,
            threadId: finalizerThread.id,
            type: "plan",
            stage: task.status,
            title: "讨论总结草稿已更新",
            detail: "已保存可编辑的采纳意见和最终执行计划。",
            meta: {
                adoptedChanges: finalPlan.adoptedChanges.length,
                finalOrder: finalPlan.finalOrder,
            },
        });
        return this.requireTask(taskId);
    }
    async startExecution(taskId) {
        let task = await this.requireTask(taskId);
        task = await this.transition(task, "executing", "执行器开始运行");
        if (!task.finalPlan || !task.finalExecutionBrief) {
            throw new Error("Final plan or execution brief is missing.");
        }
        return this.runExecution(task, false);
    }
    async switchExecutor(taskId, input) {
        const task = await this.requireTask(taskId);
        const targetModel = input.targetModel ?? task.selectedFallbackExecutorModel;
        if (!targetModel || targetModel === "none") {
            throw new Error("Fallback executor is not configured.");
        }
        await this.store.updateTask(taskId, {
            executorSwitchReason: input.reason,
            currentExecutorModel: targetModel,
            selectedFallbackExecutorModel: targetModel,
        });
        await this.store.createEvent({
            taskId,
            type: "executor_switched",
            stage: task.currentStage,
            title: "执行器已手动切换",
            detail: `${task.currentExecutorModel ?? task.selectedExecutorModel} -> ${targetModel}`,
            meta: {
                switchReason: input.reason,
            },
        });
        return this.requireTask(taskId);
    }
    async startFallback(taskId, reason = "manual fallback start") {
        let task = await this.requireTask(taskId);
        if (!task.selectedFallbackExecutorModel || task.selectedFallbackExecutorModel === "none") {
            throw new Error("Fallback executor is not configured.");
        }
        if (task.status === "completed") {
            await this.store.createEvent({
                taskId,
                type: "log",
                stage: "completed",
                title: "忽略过期 fallback 请求",
                detail: `task_already_completed: ${reason}`,
                meta: {
                    trigger: "manual_fallback",
                    reason,
                    ignoredBecause: "task_already_completed",
                },
            });
            return task;
        }
        const runningFallbackRun = [...(task.executionRuns ?? [])]
            .reverse()
            .find((run) => run.status === "running" && run.executorRole === "fallback_executor");
        if (runningFallbackRun) {
            await this.store.createEvent({
                taskId,
                threadId: runningFallbackRun.threadId ?? undefined,
                type: "log",
                stage: task.status,
                title: "忽略重复 fallback 请求",
                detail: `fallback_attempt_${runningFallbackRun.attemptNumber}_already_running: ${reason}`,
                meta: {
                    trigger: "manual_fallback",
                    reason,
                    ignoredBecause: "fallback_already_running",
                    attemptNumber: runningFallbackRun.attemptNumber,
                    executorModel: runningFallbackRun.executorModel,
                },
            });
            return task;
        }
        const lastRun = [...(task.executionRuns ?? [])].reverse()[0];
        if (!lastRun) {
            throw new Error("No execution run available for fallback.");
        }
        await this.closeSupersededExecutionRuns(task);
        task = await this.requireTask(taskId);
        if (task.status === "completed" || task.status === "awaiting_result_review") {
            await this.store.updateTask(taskId, {
                status: "finalized",
                currentStage: "finalized",
                error: null,
                completedAt: null,
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: "finalized",
                title: "任务已重新打开",
                detail: `${task.status} -> finalized，准备切换到 fallback executor。`,
            });
            task = await this.requireTask(taskId);
        }
        if (task.status !== "executing") {
            task = await this.transition(task, "executing", "Fallback 执行器开始接管");
        }
        await this.store.updateTask(taskId, {
            executorSwitchReason: reason,
            currentExecutorModel: task.selectedFallbackExecutorModel,
            error: null,
        });
        return this.startFallbackExecution(taskId, reason, lastRun);
    }
    async rollbackTask(taskId) {
        const task = await this.requireTask(taskId);
        const savedProgressSummary = readSavedProgressSummary(task.result ?? null);
        if (task.status === "completed") {
            await this.closeRunningExecutionRuns(task);
            await this.store.updateTask(taskId, {
                status: "finalized",
                currentStage: "finalized",
                error: null,
                rollbackTarget: null,
                completedAt: null,
                result: {
                    ...(task.result ?? {}),
                    savedProgressSummary,
                },
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: "finalized",
                title: "任务已回滚",
                detail: "任务从 completed 回滚到 finalized，可继续查看结果或重新执行。",
            });
            return this.requireTask(taskId);
        }
        if (task.status === "awaiting_result_review") {
            await this.closeRunningExecutionRuns(task);
            await this.store.updateTask(taskId, {
                status: "finalized",
                currentStage: "finalized",
                error: null,
                rollbackTarget: null,
                result: {
                    ...(task.result ?? {}),
                    savedProgressSummary,
                },
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: "finalized",
                title: "任务已回滚",
                detail: "任务从 awaiting_result_review 回滚到 finalized。",
            });
            return this.requireTask(taskId);
        }
        if (task.status === "failed" && task.rollbackTarget) {
            await this.closeRunningExecutionRuns(task);
            await this.store.updateTask(taskId, {
                status: task.rollbackTarget,
                currentStage: task.rollbackTarget,
                error: null,
                rollbackTarget: null,
                result: {
                    ...(task.result ?? {}),
                    savedProgressSummary,
                },
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: task.rollbackTarget,
                title: "任务已回滚",
                detail: `任务回滚到 ${task.rollbackTarget}。`,
            });
            return this.requireTask(taskId);
        }
        if ((task.status === "executing" || task.status === "validating") && getRollbackTarget(task.status)) {
            const rollbackTarget = getRollbackTarget(task.status);
            await this.closeRunningExecutionRuns(task);
            await this.store.updateTask(taskId, {
                status: rollbackTarget,
                currentStage: rollbackTarget,
                error: null,
                rollbackTarget: null,
                result: {
                    ...(task.result ?? {}),
                    savedProgressSummary,
                },
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: rollbackTarget,
                title: "任务已回滚",
                detail: `${task.status} -> ${rollbackTarget}。`,
            });
            return this.requireTask(taskId);
        }
        throw new Error("Task cannot be rolled back.");
    }
    async retryTask(taskId) {
        const task = await this.requireTask(taskId);
        if (task.status === "completed" || task.status === "awaiting_result_review") {
            await this.store.updateTask(taskId, {
                status: "finalized",
                currentStage: "finalized",
                error: null,
                completedAt: null,
            });
            await this.store.createEvent({
                taskId,
                type: "status_changed",
                stage: "finalized",
                title: "任务已重新打开",
                detail: `${task.status} -> finalized，保留现有计划与历史执行记录，等待重新执行。`,
            });
            return this.requireTask(taskId);
        }
        if (task.status === "failed" && task.rollbackTarget) {
            return this.rollbackTask(taskId);
        }
        throw new Error("Task cannot be retried.");
    }
    async listTasks(limit = 20) {
        return this.store.listTasks(limit);
    }
    async getTask(taskId) {
        const task = await this.store.getTask(taskId);
        if (!task) {
            return null;
        }
        const artifactFiles = await this.listArtifactsForTask(task);
        const memoryEntries = await this.store.listMemoryEntries({ taskId, limit: 20 });
        const subtasks = await this.store.listSubtasks(taskId);
        return {
            ...task,
            chatThreads: (task.chatThreads ?? []).filter((thread) => !thread.isArchived && !thread.isDeleted),
            artifactFiles,
            workspaceMode: task.workspaceRoot ? "project" : "assistant",
            memoryEntries,
            subtasks,
        };
    }
    async listTimeline(taskId) {
        await this.requireTask(taskId);
        return this.store.listEvents(taskId);
    }
    async listDiscussion(taskId) {
        const messages = await this.store.listDiscussionMessages(taskId);
        const rounds = new Map();
        for (const message of messages) {
            if (!rounds.has(message.round)) {
                rounds.set(message.round, { round: message.round, messages: [] });
            }
            rounds.get(message.round)?.messages.push(message);
        }
        return [...rounds.values()].sort((left, right) => left.round - right.round);
    }
    async getExecution(taskId) {
        await this.requireTask(taskId);
        return this.store.listExecutionRuns(taskId);
    }
    async createThread(taskId, input) {
        await this.requireTask(taskId);
        const thread = await this.store.createChatThread({
            taskId,
            title: input.title?.trim() || defaultThreadTitle(input.stageRole ?? "user"),
            stageRole: input.stageRole ?? "user",
            status: "active",
        });
        if (input.contentText?.trim()) {
            await this.store.createChatMessages([
                {
                    threadId: thread.id,
                    taskId,
                    role: input.stageRole ?? "user",
                    provider: input.stageRole === "user" || !input.stageRole ? "user" : undefined,
                    modelKey: input.stageRole === "user" || !input.stageRole ? "user" : undefined,
                    contentText: input.contentText.trim(),
                },
            ]);
        }
        return thread;
    }
    async listThreads(taskId, options) {
        await this.requireTask(taskId);
        return this.store.listChatThreads(taskId, options);
    }
    async getThread(threadId) {
        return this.store.getChatThread(threadId);
    }
    async getThreadMessages(threadId) {
        return this.store.listChatMessages(threadId);
    }
    async archiveThread(threadId) {
        return this.store.updateChatThread(threadId, {
            status: "archived",
            isArchived: true,
        });
    }
    async deleteThread(threadId) {
        return this.store.updateChatThread(threadId, {
            status: "deleted",
            isDeleted: true,
        });
    }
    async continueThread(threadId) {
        return this.store.updateChatThread(threadId, {
            status: "active",
            isArchived: false,
            isDeleted: false,
        });
    }
    async listArtifacts(taskId) {
        const task = await this.requireTask(taskId);
        const candidates = this.getArtifactCandidates(task);
        const records = await Promise.all(candidates.map(async (candidate) => {
            const resolvedPath = candidate.path ?? (task.artifactsDir ? join(task.artifactsDir, candidate.name) : null);
            if (!resolvedPath) {
                return {
                    taskId,
                    name: candidate.name,
                    path: null,
                    exists: false,
                    updatedAt: candidate.updatedAt ?? null,
                    sizeBytes: null,
                    contentType: candidate.type,
                };
            }
            try {
                const info = await stat(resolvedPath);
                return {
                    taskId,
                    name: candidate.name,
                    path: resolvedPath,
                    exists: true,
                    updatedAt: candidate.updatedAt ?? info.mtime,
                    sizeBytes: info.size,
                    contentType: candidate.type,
                };
            }
            catch {
                return {
                    taskId,
                    name: candidate.name,
                    path: resolvedPath,
                    exists: false,
                    updatedAt: candidate.updatedAt ?? null,
                    sizeBytes: null,
                    contentType: candidate.type,
                };
            }
        }));
        return records.filter((artifact) => artifact.path || artifact.exists);
    }
    async readArtifact(taskId, artifactName) {
        const artifacts = await this.listArtifacts(taskId);
        const artifact = artifacts.find((item) => item.name === artifactName);
        if (!artifact?.path || !artifact.exists) {
            throw new Error(`Artifact ${artifactName} not found.`);
        }
        return {
            artifact,
            content: artifact.contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                ? await readFile(artifact.path)
                : await readFile(artifact.path, "utf8"),
        };
    }
    async getUsageOverview() {
        return this.store.getUsageOverview(this.adapters.getModelCatalog());
    }
    async runStageWithQuotaFallback(taskId, stageKey, stage, run) {
        let activeTask = await this.requireTask(taskId);
        const attempted = new Set();
        while (true) {
            const selection = getStageSelection(activeTask.stageModelConfig, stageKey);
            if (!selection?.modelKey || selection.modelKey === "none") {
                throw new Error(`${formatStageConfigKey(stageKey)} model is not configured.`);
            }
            attempted.add(selection.modelKey);
            try {
                const result = await run(activeTask, selection);
                return { result, task: activeTask, modelKey: selection.modelKey, selection };
            }
            catch (error) {
                if (!isQuotaOrCapacityFailure(error)) {
                    throw error;
                }
                const fallbackKey = getQuotaFallbackCandidates(selection).find((candidate) => !attempted.has(candidate) && isModelSupportedForStage(this.adapters.getModelCatalog(), candidate, stageKey));
                if (!fallbackKey) {
                    throw error;
                }
                const message = error instanceof Error ? error.message : String(error);
                activeTask = await this.applyQuotaFallbackStageModel(taskId, activeTask, stageKey, fallbackKey, stage, message);
            }
        }
    }
    async applyQuotaFallbackStageModel(taskId, task, stageKey, fallbackKey, stage, reason) {
        const currentSelection = getStageSelection(task.stageModelConfig, stageKey);
        const fallbackItem = this.adapters.getModelCatalog().find((item) => item.key === fallbackKey);
        const nextSelection = {
            modelKey: fallbackKey,
            label: fallbackItem?.label ?? fallbackKey,
            reasoningLevel: fallbackItem?.defaultReasoningLevel ?? currentSelection?.reasoningLevel ?? null,
            operatingMode: fallbackItem?.defaultOperatingMode ?? currentSelection?.operatingMode ?? null,
            fallbackModelKeys: currentSelection?.fallbackModelKeys,
        };
        const nextConfig = cloneStageModelConfig(task.stageModelConfig);
        setStageSelection(nextConfig, stageKey, nextSelection);
        await this.store.updateTask(taskId, {
            participantModels: buildParticipantModels(nextConfig, task.criticEnabled, task.fallbackEnabled),
            ...stageConfigToPatch(nextConfig, {
                currentExecutorModel: stageKey === "executor" || stageKey === "fallbackExecutor"
                    ? fallbackKey
                    : task.currentExecutorModel,
            }),
        });
        await this.store.createEvent({
            taskId,
            type: "log",
            stage,
            title: `${formatStageConfigKey(stageKey)} 因额度/容量切换模型`,
            detail: `${currentSelection?.modelKey ?? "unknown"} -> ${fallbackKey}`,
            meta: {
                trigger: "quota_or_capacity",
                reason: summarizeText(reason, 600),
                stageKey,
            },
        });
        return this.requireTask(taskId);
    }
    async runExecution(task, useFallback) {
        const executorModel = useFallback ? task.selectedFallbackExecutorModel : task.selectedExecutorModel;
        if (!executorModel) {
            throw new Error("Executor model is not configured.");
        }
        let executor = null;
        let executionThread = null;
        let attemptNumber = 0;
        let run = null;
        try {
            const executionTask = await this.requireTask(task.id);
            executionThread = await this.ensureThread(task.id, useFallback ? "fallback_executor" : "executor");
            attemptNumber = (executionTask.executionRuns?.length ?? 0) + 1;
            executor = this.adapters.getExecutorAdapter(executorModel);
            run = await this.store.createExecutionRun({
                taskId: task.id,
                threadId: executionThread.id,
                executorKey: String(executor.key),
                executorModel,
                executorRole: useFallback ? "fallback_executor" : "executor",
                status: "running",
                switchFrom: useFallback ? task.selectedExecutorModel : undefined,
                switchReason: useFallback ? task.executorSwitchReason ?? "executor_failed" : undefined,
                attemptNumber,
                logs: [`Selected executor model: ${executorModel}`],
            });
            await this.store.updateTask(task.id, {
                currentExecutorModel: executorModel,
            });
            await this.store.createEvent({
                taskId: task.id,
                threadId: executionThread.id,
                type: useFallback ? "fallback_started" : "executor_started",
                stage: "executing",
                title: useFallback ? "Fallback Executor 已启动" : "Executor 已启动",
                detail: `${executor.label} 正在执行最终计划。`,
                meta: {
                    executorModel,
                    attemptNumber,
                },
            });
            const refreshed = await this.requireTask(task.id);
            const compressedContext = compressExecutionContext({
                task: refreshed,
                finalPlan: refreshed.finalPlan,
                executionBrief: refreshed.finalExecutionBrief,
                fallbackBrief: useFallback ? refreshed.fallbackBrief ?? null : null,
            });
            await this.store.updateTask(task.id, {
                compactedContextSummary: compressedContext.text,
            });
            await this.store.createEvent({
                taskId: task.id,
                type: "log",
                stage: "executing",
                title: "执行上下文已压缩",
                detail: `tokens ~${compressedContext.report.estimatedOriginalTokens} -> ~${compressedContext.report.estimatedCompressedTokens}`,
                meta: reportMeta(compressedContext.report),
            });
            let result = await executor.execute({
                task: refreshed,
                finalPlan: refreshed.finalPlan,
                executionBrief: refreshed.finalExecutionBrief,
                fallbackBrief: useFallback ? refreshed.fallbackBrief ?? null : null,
                compressedContext: compressedContext.text,
                compressionReport: compressedContext.report,
                attemptNumber,
                executorRole: useFallback ? "fallback_executor" : "executor",
                executorMode: refreshed.executorMode,
            });
            const staleOutcome = await this.detectSupersededExecutionOutcome(task.id, run.id, attemptNumber, useFallback);
            if (staleOutcome) {
                await this.store.updateExecutionRun(run.id, {
                    status: "superseded",
                    commands: result.commands,
                    logs: [
                        ...result.logs,
                        `[stale_outcome]\n${staleOutcome.reason}`,
                    ],
                    stdoutTail: result.stdoutTail ?? null,
                    stderrTail: result.stderrTail ?? null,
                    lastActivityAt: result.lastActivityAt ?? new Date(),
                    changeSummary: result.changeSummary,
                    validationSummary: result.validationSummary,
                    result: {
                        ...(result.result ?? {}),
                        staleOutcome,
                        changeSummary: result.changeSummary,
                        validationSummary: result.validationSummary,
                    },
                    completedAt: new Date(),
                });
                await this.store.createEvent({
                    taskId: task.id,
                    threadId: executionThread.id,
                    type: "log",
                    stage: staleOutcome.taskStatus,
                    title: "忽略过期执行结果",
                    detail: staleOutcome.reason,
                    meta: {
                        staleOutcome,
                        executorModel,
                        attemptNumber,
                    },
                });
                return this.requireTask(task.id);
            }
            result = mergePriorChangedFilesIntoResult(result, refreshed);
            const executionEvidence = evaluateExecutionResultEvidence(result);
            if (!executionEvidence.passed) {
                const failureMessage = `Executor 未通过最小结构校验：${executionEvidence.findings.join("；")}`;
                const failedRun = await this.store.updateExecutionRun(run.id, {
                    status: "failed",
                    commands: result.commands,
                    logs: [
                        ...result.logs,
                        `[evidence_gate]\n${executionEvidence.findings.join("\n")}`,
                    ],
                    stdoutTail: result.stdoutTail ?? null,
                    stderrTail: result.stderrTail ?? null,
                    lastActivityAt: result.lastActivityAt ?? new Date(),
                    changeSummary: result.changeSummary,
                    validationSummary: result.validationSummary,
                    result: {
                        ...(result.result ?? {}),
                        changeSummary: result.changeSummary,
                        validationSummary: result.validationSummary,
                        executionEvidenceGate: executionEvidence,
                    },
                    completedAt: new Date(),
                });
                await this.store.updateTask(task.id, {
                    retryCount: (refreshed.retryCount ?? 0) + 1,
                    executionSummary: result.changeSummary,
                    validationSummary: result.validationSummary,
                    result: {
                        ...(refreshed.result ?? task.result ?? {}),
                        ...(result.result ?? {}),
                        changeSummary: result.changeSummary,
                        validationSummary: result.validationSummary,
                        executionEvidenceGate: executionEvidence,
                    },
                });
                await this.store.createEvent({
                    taskId: task.id,
                    threadId: executionThread.id,
                    type: "executor_failed",
                    stage: "executing",
                    title: useFallback ? "Fallback Executor 未通过最小结构校验" : "Executor 未通过最小结构校验",
                    detail: failureMessage,
                    meta: {
                        executorModel,
                        attemptNumber,
                        evidenceGate: executionEvidence,
                    },
                });
                await this.store.createChatMessages([
                    {
                        threadId: executionThread.id,
                        taskId: task.id,
                        role: useFallback ? "fallback_executor" : "executor",
                        provider: executor.label,
                        modelKey: executorModel,
                        contentText: [
                            failureMessage,
                            result.changeSummary ? `\n[changeSummary]\n${result.changeSummary}` : "",
                            result.validationSummary ? `\n[validationSummary]\n${result.validationSummary}` : "",
                        ].join("").trim(),
                        contentJson: {
                            ...(result.result ?? {}),
                            changeSummary: result.changeSummary,
                            validationSummary: result.validationSummary,
                            executionEvidenceGate: executionEvidence,
                        },
                        summaryJson: {
                            evidenceGate: executionEvidence,
                            commands: result.commands,
                            logs: result.logs.slice(-8),
                        },
                    },
                ]);
                if (!useFallback && canFallback(task)) {
                    return this.startFallbackExecution(task.id, failureMessage, failedRun);
                }
                return this.failTask(task.id, "executing", failureMessage);
            }
            const normalizedChangeSummary = executionEvidence.reportOnlyNoopAllowed
                ? formatSmokeNoopChangeSummary(result.changeSummary)
                : result.changeSummary;
            const normalizedValidationSummary = executionEvidence.reportOnlyNoopAllowed
                ? formatSmokeNoopValidationSummary(result.validationSummary)
                : result.validationSummary;
            await this.store.updateExecutionRun(run.id, {
                status: "completed",
                commands: result.commands,
                logs: result.logs,
                stdoutTail: result.stdoutTail ?? null,
                stderrTail: result.stderrTail ?? null,
                lastActivityAt: result.lastActivityAt ?? new Date(),
                changeSummary: normalizedChangeSummary,
                validationSummary: normalizedValidationSummary,
                result: {
                    ...(result.result ?? {}),
                    ...(executionEvidence.reportOnlyNoopAllowed
                        ? { smokeNoop: true, runKind: "smoke_noop" }
                        : {}),
                    changeSummary: normalizedChangeSummary,
                    validationSummary: normalizedValidationSummary,
                    executionEvidenceGate: executionEvidence,
                },
                completedAt: new Date(),
            });
            if (executionEvidence.reportOnlyNoopAllowed) {
                await this.store.createEvent({
                    taskId: task.id,
                    threadId: executionThread.id,
                    type: "log",
                    stage: "executing",
                    title: "Smoke / No-Op 执行完成",
                    detail: "该任务以 report_only 模式成功完成一次 smoke/no-op 执行；未修改任何文件。",
                    meta: {
                        smokeNoop: true,
                        executorMode: refreshed.executorMode ?? result?.result?.mode ?? null,
                        evidenceGate: {
                            hasChangedFiles: false,
                            reportOnlyNoopAllowed: true,
                        },
                    },
                });
            }
            let updated = await this.transition(await this.requireTask(task.id), "validating", "进入验证阶段");
            await this.store.updateTask(task.id, {
                executionSummary: normalizedChangeSummary,
                validationSummary: normalizedValidationSummary,
                result: {
                    ...(refreshed.result ?? task.result ?? {}),
                    ...(result.result ?? {}),
                    ...(executionEvidence.reportOnlyNoopAllowed
                        ? { smokeNoop: true, runKind: "smoke_noop" }
                        : {}),
                    changeSummary: normalizedChangeSummary,
                    validationSummary: normalizedValidationSummary,
                    executionEvidenceGate: executionEvidence,
                },
            });
            await this.store.createChatMessages([
                {
                    threadId: executionThread.id,
                    taskId: task.id,
                    role: useFallback ? "fallback_executor" : "executor",
                    provider: executor.label,
                    modelKey: executorModel,
                    contentText: [normalizedChangeSummary, normalizedValidationSummary].filter(Boolean).join("\n\n"),
                    contentJson: {
                        ...(result.result ?? {}),
                        changeSummary: normalizedChangeSummary,
                        validationSummary: normalizedValidationSummary,
                        executionEvidenceGate: executionEvidence,
                    },
                    summaryJson: {
                        commands: result.commands,
                        logs: result.logs.slice(-8),
                    },
                },
            ]);
            await this.store.updateChatThread(executionThread.id, {
                status: "completed",
            });
            updated = await this.transition(await this.requireTask(task.id), "awaiting_result_review", "执行与验证已完成，等待人工验收");
            await this.store.createApproval({
                taskId: task.id,
                kind: "execution_review",
                status: "pending",
                note: "等待人工审核代码改动与实际效果。",
            });
            await this.store.createEvent({
                taskId: task.id,
                threadId: executionThread.id,
                type: "approval",
                stage: "awaiting_result_review",
                title: "执行结果进入 Reviewer 审核",
                detail: "执行器已返回改动摘要与验证结果，正在交给 Reviewer 模型自动审核。",
            });
            return this.autoReviewExecution(task.id);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const failureType = classifyExecutionFailure(message);
            const failureThread = executionThread ?? (await this.ensureThread(task.id, useFallback ? "fallback_executor" : "executor"));
            const failureTelemetry = extractExecutionFailureTelemetry(error, message);
            const staleOutcome = run
                ? await this.detectSupersededExecutionOutcome(task.id, run.id, attemptNumber, useFallback)
                : null;
            if (staleOutcome) {
                if (run) {
                    await this.store.updateExecutionRun(run.id, {
                        status: "superseded",
                        logs: [
                            ...failureTelemetry.logs,
                            `[stale_outcome]\n${staleOutcome.reason}`,
                        ],
                        stdoutTail: failureTelemetry.stdoutTail,
                        stderrTail: failureTelemetry.stderrTail,
                        lastActivityAt: failureTelemetry.lastActivityAt,
                        changeSummary: failureTelemetry.changeSummary,
                        validationSummary: failureTelemetry.validationSummary,
                        result: {
                            staleOutcome,
                        },
                        completedAt: new Date(),
                    });
                }
                await this.store.createEvent({
                    taskId: task.id,
                    threadId: failureThread.id,
                    type: "log",
                    stage: staleOutcome.taskStatus,
                    title: "忽略过期执行失败回写",
                    detail: `${staleOutcome.reason}: ${message}`,
                    meta: {
                        staleOutcome,
                        failureType,
                        executorModel,
                        attemptNumber,
                    },
                });
                return this.requireTask(task.id);
            }
            if (run) {
                await this.store.updateExecutionRun(run.id, {
                    status: failureType === "executor_timed_out" ? "timed_out" : "failed",
                    logs: failureTelemetry.logs,
                    stdoutTail: failureTelemetry.stdoutTail,
                    stderrTail: failureTelemetry.stderrTail,
                    lastActivityAt: failureTelemetry.lastActivityAt,
                    changeSummary: failureTelemetry.changeSummary,
                    validationSummary: failureTelemetry.validationSummary,
                    completedAt: new Date(),
                });
            }
            await this.store.updateTask(task.id, {
                retryCount: (task.retryCount ?? 0) + 1,
            });
            await this.store.createEvent({
                taskId: task.id,
                threadId: failureThread.id,
                type: failureType,
                stage: "executing",
                title: useFallback ? "Fallback Executor 执行失败" : "Executor 执行失败",
                detail: message,
                meta: {
                    executorModel,
                    failureType,
                },
            });
            await this.store.createChatMessages([
                {
                    threadId: failureThread.id,
                    taskId: task.id,
                    role: useFallback ? "fallback_executor" : "executor",
                    provider: executor?.label ?? "unknown_executor",
                    modelKey: executorModel,
                    contentText: [
                        message,
                        failureTelemetry.stdoutTail ? `\n[stdout tail]\n${failureTelemetry.stdoutTail}` : "",
                        failureTelemetry.stderrTail ? `\n[stderr tail]\n${failureTelemetry.stderrTail}` : "",
                    ].join("").trim(),
                    summaryJson: {
                        failureType,
                        attemptNumber,
                        lastActivityAt: failureTelemetry.lastActivityAt?.toISOString() ?? null,
                    },
                    rawPayloadJson: {
                        stdoutTail: failureTelemetry.stdoutTail,
                        stderrTail: failureTelemetry.stderrTail,
                        logs: failureTelemetry.logs,
                    },
                },
            ]);
            if (!useFallback && canFallback(task) && run) {
                return this.startFallbackExecution(task.id, message, run);
            }
            return this.failTask(task.id, "executing", message);
        }
    }
    async approveExecutionResult(taskId, note) {
        const task = await this.requireTask(taskId);
        if (task.status !== "awaiting_result_review") {
            throw new Error("Task is not awaiting execution review.");
        }
        const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0];
        if (!latestRun) {
            throw new Error("No execution run available for approval.");
        }
        const evidenceCheck = this.evaluateExecutionReviewEvidence(task, latestRun);
        if (!evidenceCheck.approved) {
            throw new Error(`执行结果未通过最小结构门槛：${evidenceCheck.findings.join("；")}`);
        }
        await this.store.createApproval({
            taskId,
            kind: "execution_review",
            status: "approved",
            note: note?.trim() || "Reviewer 审核通过，任务闭环。",
        });
        await this.store.createEvent({
            taskId,
            type: "approval",
            stage: "awaiting_result_review",
            title: "执行结果审核通过",
            detail: note?.trim() || "Reviewer 确认代码改动与效果符合预期。",
        });
        await this.generateSummaryDocumentArtifacts(taskId, latestRun);
        const updated = await this.transition(await this.requireTask(taskId), "completed", "Reviewer 审核通过，任务闭环");
        await this.store.updateTask(taskId, {
            completedAt: new Date(),
            error: null,
        });
        await this.consolidateReusableIntelligence(updated.id);
        return this.requireTask(updated.id);
    }
    async rejectExecutionResult(taskId, note) {
        const task = await this.requireTask(taskId);
        if (task.status !== "awaiting_result_review") {
            throw new Error("Task is not awaiting execution review.");
        }
        await this.store.createApproval({
            taskId,
            kind: "execution_review",
            status: "rejected",
            note: note?.trim() || "Reviewer 审核未通过，退回定稿阶段继续修改。",
        });
        await this.store.createEvent({
            taskId,
            type: "approval",
            stage: "awaiting_result_review",
            title: "执行结果被打回",
            detail: note?.trim() || "Reviewer 审核未通过，已退回 finalized 以便继续调整。",
        });
        await this.store.updateTask(taskId, {
            completedAt: null,
            error: null,
        });
        return this.transition(await this.requireTask(taskId), "finalized", "执行结果未通过 Reviewer 审核，退回定稿阶段");
    }
    async autoReviewExecution(taskId) {
        const task = await this.requireTask(taskId);
        if (task.status !== "awaiting_result_review") {
            return task;
        }
        const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0];
        if (!latestRun) {
            throw new Error("No execution run available for reviewer.");
        }
        const reviewerSelection = getStageSelection(task.stageModelConfig, "reviewer");
        const reviewerModel = reviewerSelection?.modelKey;
        if (!reviewerModel || reviewerModel === "none") {
            const evidenceCheck = this.evaluateExecutionReviewEvidence(task, latestRun);
            if (!evidenceCheck.approved) {
                return this.rejectExecutionResult(taskId, `未配置 Reviewer 模型，且执行结果未通过最小结构门槛：${evidenceCheck.findings.join("；")}`);
            }
            return this.approveExecutionResult(taskId, "未配置 Reviewer 模型，但执行结果已通过最小结构门槛，允许直接闭环。");
        }
        const reviewerThread = await this.ensureThread(taskId, "reviewer");
        try {
            const reviewOutcome = await this.runStageWithQuotaFallback(taskId, "reviewer", "awaiting_result_review", async (activeTask, selection) => {
                const activeReviewer = this.adapters.getReviewerAdapter(selection.modelKey);
                return activeReviewer.reviewExecution({
                    task: activeTask,
                    finalPlan: activeTask.finalPlan,
                    executionBrief: activeTask.finalExecutionBrief,
                    latestRun,
                    executionSummary: activeTask.executionSummary,
                    validationSummary: activeTask.validationSummary,
                });
            });
            const review = reviewOutcome.result;
            const reviewer = this.adapters.getReviewerAdapter(reviewOutcome.modelKey);
            const evidenceCheck = this.evaluateExecutionReviewEvidence(task, latestRun);
            const effectiveApproved = review.approved && evidenceCheck.approved;
            const effectiveFindings = uniqueStrings([...(review.findings ?? []), ...(evidenceCheck.findings ?? [])]);
            const effectiveSummary = evidenceCheck.approved
                ? review.summary
                : `${review.summary}；系统未检测到足够的执行证据，已自动打回。`;
            await this.store.createChatMessages([
                {
                    threadId: reviewerThread.id,
                    taskId,
                    role: "reviewer",
                    provider: reviewer.label,
                    modelKey: reviewOutcome.modelKey,
                    contentText: [effectiveSummary, ...effectiveFindings.map((item) => `- ${item}`)].join("\n"),
                    summaryJson: {
                        approved: effectiveApproved,
                        findings: effectiveFindings,
                    },
                    rawPayloadJson: {
                        rawText: review.rawText ?? null,
                        reviewerApproved: review.approved,
                        evidenceApproved: evidenceCheck.approved,
                    },
                },
            ]);
            await this.store.createEvent({
                taskId,
                threadId: reviewerThread.id,
                type: "approval",
                stage: "awaiting_result_review",
                title: effectiveApproved ? "Reviewer 审核通过" : "Reviewer 要求继续修改",
                detail: effectiveSummary,
                meta: {
                    reviewerModel: reviewOutcome.modelKey,
                    findings: effectiveFindings,
                    reviewerApproved: review.approved,
                    evidenceApproved: evidenceCheck.approved,
                },
            });
            await this.store.updateChatThread(reviewerThread.id, {
                status: "completed",
            });
            if (effectiveApproved) {
                return this.approveExecutionResult(taskId, `${reviewer.label} 自动审核通过：${effectiveSummary}`);
            }
            return this.rejectExecutionResult(taskId, `${reviewer.label} 自动审核未通过：${effectiveSummary}`);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await this.store.createEvent({
                taskId,
                threadId: reviewerThread.id,
                type: "error",
                stage: "awaiting_result_review",
                title: "Reviewer 审核失败",
                detail: message,
                meta: {
                    reviewerModel,
                },
            });
            return this.failTask(taskId, "awaiting_result_review", message);
        }
    }
    evaluateExecutionReviewEvidence(task, latestRun) {
        const resultGate = evaluateExecutionRunEvidence(task, latestRun);
        return {
            approved: resultGate.passed,
            findings: resultGate.findings,
        };
    }
    async startFallbackExecution(taskId, failureReason, failedRun) {
        const task = await this.requireTask(taskId);
        if (!task.finalPlan) {
            throw new Error("Final plan is missing.");
        }
        const secretaryThread = await this.ensureThread(taskId, "secretary");
        const fallbackOutcome = await this.runStageWithQuotaFallback(taskId, "secretary", "executing", async (activeTask, selection) => {
            const activeSecretary = this.adapters.getSecretaryAdapter(selection.modelKey);
            return activeSecretary.summarizeFallback({
                task: activeTask,
                plan: activeTask.finalPlan,
                failedRun,
                failureReason,
            });
        });
        const fallback = fallbackOutcome.result;
        const secretary = this.adapters.getSecretaryAdapter(fallbackOutcome.modelKey);
        await this.store.updateTask(taskId, {
            secretarySummary: fallback.summary,
            fallbackBrief: fallback.fallbackBrief,
            compactedContextSummary: fallback.compactedContextSummary,
            executorSwitchReason: failureReason,
            currentExecutorModel: task.selectedFallbackExecutorModel,
            ...(await this.persistFallbackArtifactFiles(taskId, fallback.summary, fallback.fallbackBrief)),
        });
        await this.store.createEvent({
            taskId,
            threadId: secretaryThread.id,
            type: "fallback_brief_generated",
            stage: "executing",
            title: "Fallback Brief 已生成",
            detail: `${secretary.label} 已生成回退交接简报。`,
        });
        await this.store.createEvent({
            taskId,
            threadId: secretaryThread.id,
            type: "executor_switched",
            stage: "executing",
            title: "执行器已切换",
            detail: `${task.selectedExecutorModel} -> ${task.selectedFallbackExecutorModel}`,
            meta: {
                switchReason: failureReason,
                switchTime: new Date().toISOString(),
            },
        });
        await this.store.createChatMessages([
            {
                threadId: secretaryThread.id,
                taskId,
                role: "secretary",
                provider: secretary.label,
                modelKey: fallbackOutcome.modelKey,
                contentText: fallback.fallbackBrief.markdown,
                contentJson: fallback.fallbackBrief,
                summaryJson: fallback.summary,
            },
        ]);
        return this.runExecution(await this.requireTask(taskId), true);
    }
    async generatePlanningSecretaryArtifacts(taskId, plan) {
        const task = await this.requireTask(taskId);
        const compressed = compressPlanningRequirement(task.requirementText);
        const artifactOutcome = await this.runStageWithQuotaFallback(taskId, "secretary", "planning", async (activeTask, selection) => {
            const activeSecretary = this.adapters.getSecretaryAdapter(selection.modelKey);
            return activeSecretary.summarizePlan({
                task: activeTask,
                plan,
                compressedRequirement: compressed.text,
                compressionReport: compressed.report,
            });
        });
        const artifact = artifactOutcome.result;
        await this.persistSecretaryArtifacts(taskId, artifact.summary, artifact.executionBrief, artifact.compactedContextSummary);
    }
    async persistSecretaryArtifacts(taskId, summary, executionBrief, compactedContextSummary) {
        const filePatch = await this.persistSecretaryArtifactFiles(taskId, summary, executionBrief);
        const secretaryThread = await this.ensureThread(taskId, "secretary");
        await this.store.updateTask(taskId, {
            secretarySummary: summary,
            finalExecutionBrief: executionBrief,
            compactedContextSummary,
            ...filePatch,
        });
        await this.store.createEvent({
            taskId,
            threadId: secretaryThread.id,
            type: "secretary_summary_generated",
            stage: "planning",
            title: "Secretary Summary 已生成",
            detail: "秘书已输出结构化摘要。",
        });
        await this.store.createEvent({
            taskId,
            threadId: secretaryThread.id,
            type: "execution_brief_generated",
            stage: "planning",
            title: "Execution Brief 已生成",
            detail: "已为执行器生成压缩执行简报。",
        });
    }
    async generateSummaryDocumentArtifacts(taskId, latestRun) {
        const task = await this.requireTask(taskId);
        if (!task.artifactsDir) {
            return;
        }
        const executor = new DocMarkdownExecutor({ artifactRootDir: resolve(task.artifactsDir, "..") });
        const summarySections = [
            task.finalPlan?.markdown,
            "## Execution Summary",
            task.executionSummary ?? latestRun.changeSummary ?? "",
            "",
            "## Validation Summary",
            task.validationSummary ?? latestRun.validationSummary ?? "",
            "",
            "## Changed Files",
            ...collectChangedFilesFromTaskResult(task).map((file) => `- ${file}`),
            "",
            "## Commands",
            ...(latestRun.commands.length > 0 ? latestRun.commands.map((command) => `- ${command}`) : ["- 无明确命令记录"]),
        ].filter(Boolean).join("\n");
        const artifactInput = {
            taskId,
            intent: "doc",
            userInput: task.requirementText,
            finalOutput: summarySections,
            draftOutput: task.finalPlan?.summary ?? task.planSummary ?? task.requirementText,
            reviewOutput: task.validationSummary ?? latestRun.validationSummary ?? undefined,
            localContextSummary: [
                `workspaceRoot=${task.workspaceRoot ?? this.options?.defaultWorkspaceRoot ?? ""}`,
                `executor=${latestRun.executorModel}`,
            ].filter(Boolean).join("\n"),
            providerName: "mvp_summary",
            providerMeta: {
                taskId,
                changedFiles: collectChangedFilesFromTaskResult(task),
                commands: latestRun.commands,
                validationSummary: task.validationSummary ?? latestRun.validationSummary ?? null,
            },
        };
        try {
            await executor.execute(artifactInput);
        }
        catch (error) {
            await this.store.createEvent({
                taskId,
                type: "error",
                stage: "awaiting_result_review",
                title: "总结文档产物生成失败",
                detail: error instanceof Error ? error.message : String(error),
            });
            return;
        }
    }
    async persistPlan(taskId, structuredPlan, sourceLabel, plannerMode) {
        await this.store.updateTask(taskId, {
            planRawText: structuredPlan.rawText,
            planGoal: structuredPlan.goal,
            planSummary: structuredPlan.summary,
            planSource: sourceLabel,
            plannerMode,
        });
        await this.store.replacePlan(taskId, structuredPlan.steps.map((step) => ({
            ...step,
            taskId,
            source: sourceLabel,
        })));
    }
    async failTask(taskId, fromStage, message) {
        const thread = await this.ensureThread(taskId, resolveThreadRoleFromStatus(fromStage));
        const rollbackTarget = getRollbackTarget(fromStage);
        const task = await this.store.updateTask(taskId, {
            status: "failed",
            currentStage: "failed",
            error: message,
            rollbackTarget,
        });
        await this.store.createEvent({
            taskId,
            threadId: thread.id,
            type: "error",
            stage: "failed",
            title: "任务失败",
            detail: message,
            meta: {
                rollbackTarget,
            },
        });
        return this.requireTask(task.id);
    }
    async closeRunningExecutionRuns(task) {
        const runningRuns = (task.executionRuns ?? []).filter((run) => run.status === "running");
        for (const run of runningRuns) {
            await this.store.updateExecutionRun(run.id, {
                status: "timed_out",
                logs: [...run.logs, "[auto_cleanup]\n任务状态已回滚/终止，残留 running run 已被自动关闭。"],
                lastActivityAt: run.lastActivityAt ?? new Date(),
                completedAt: new Date(),
            });
        }
    }
    async closeSupersededExecutionRuns(task) {
        const runningRuns = (task.executionRuns ?? []).filter((run) => run.status === "running");
        for (const run of runningRuns) {
            await this.store.updateExecutionRun(run.id, {
                status: "superseded",
                logs: [...run.logs, "[superseded]\n运行中的旧执行已被人工 fallback/切换接管，自动关闭。"],
                lastActivityAt: run.lastActivityAt ?? new Date(),
                completedAt: new Date(),
            });
        }
    }
    async detectSupersededExecutionOutcome(taskId, runId, attemptNumber, useFallback) {
        const latestTask = await this.requireTask(taskId);
        const latestRun = [...(latestTask.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
        if (latestTask.status === "completed") {
            return {
                reason: `task_already_completed (attempt=${attemptNumber}, role=${useFallback ? "fallback_executor" : "executor"})`,
                taskStatus: latestTask.status,
            };
        }
        if (latestTask.status !== "executing" && latestTask.status !== "validating" && latestTask.status !== "awaiting_result_review") {
            return {
                reason: `task_already_advanced_to_${latestTask.status} (attempt=${attemptNumber}, role=${useFallback ? "fallback_executor" : "executor"})`,
                taskStatus: latestTask.status,
            };
        }
        if (latestRun && latestRun.id !== runId && latestRun.attemptNumber > attemptNumber) {
            return {
                reason: `superseded_by_attempt_${latestRun.attemptNumber} (attempt=${attemptNumber}, role=${useFallback ? "fallback_executor" : "executor"})`,
                taskStatus: latestTask.status,
            };
        }
        return null;
    }
    async transition(task, nextStatus, title) {
        assertTransition(task.status, nextStatus);
        const thread = await this.ensureThread(task.id, resolveThreadRoleFromStatus(nextStatus));
        const updated = await this.store.updateTask(task.id, {
            status: nextStatus,
            currentStage: nextStatus,
            rollbackTarget: null,
            error: null,
        });
        await this.store.createEvent({
            taskId: task.id,
            threadId: thread.id,
            type: "status_changed",
            stage: nextStatus,
            title,
            detail: `${task.status} -> ${nextStatus}`,
        });
        return this.requireTask(updated.id);
    }
    toStructuredPlan(task) {
        return {
            goal: task.planGoal ?? task.requirementText,
            summary: task.planSummary ?? task.requirementText,
            steps: (task.planSteps ?? []).map((step) => ({
                title: step.title,
                description: step.description,
                risks: step.risks,
                acceptanceCriteria: step.acceptanceCriteria,
                requiresHumanConfirmation: step.requiresHumanConfirmation,
                stepOrder: step.stepOrder,
            })),
            risks: [...new Set((task.planSteps ?? []).flatMap((step) => step.risks))],
            acceptanceCriteria: [...new Set((task.planSteps ?? []).flatMap((step) => step.acceptanceCriteria))],
            rawText: task.planRawText ?? task.requirementText,
        };
    }
    async requireTask(taskId) {
        const task = await this.store.getTask(taskId);
        if (!task) {
            throw new Error(`MVP task ${taskId} not found.`);
        }
        const artifactFiles = await this.listArtifactsForTask(task);
        return {
            ...task,
            chatThreads: (task.chatThreads ?? []).filter((thread) => !thread.isArchived && !thread.isDeleted),
            artifactFiles,
        };
    }
    resolveArtifactDirPlaceholder() {
        return this.options?.artifactRootDir ? this.options.artifactRootDir : null;
    }
    async listArtifactsForTask(task) {
        const candidates = this.getArtifactCandidates(task);
        const artifacts = await Promise.all(candidates.map(async (candidate) => {
            const resolvedPath = candidate.path ?? (task.artifactsDir ? join(task.artifactsDir, candidate.name) : null);
            if (!resolvedPath) {
                return null;
            }
            try {
                const info = await stat(resolvedPath);
                return {
                    taskId: task.id,
                    name: candidate.name,
                    path: resolvedPath,
                    exists: true,
                    updatedAt: candidate.updatedAt ?? info.mtime,
                    sizeBytes: info.size,
                    contentType: candidate.type,
                };
            }
            catch {
                return {
                    taskId: task.id,
                    name: candidate.name,
                    path: resolvedPath,
                    exists: false,
                    updatedAt: candidate.updatedAt ?? null,
                    sizeBytes: null,
                    contentType: candidate.type,
                };
            }
        }));
        return artifacts.filter(Boolean);
    }
    getArtifactCandidates(task) {
        return [
            { name: "secretary-summary.json", path: task.secretarySummaryPath, updatedAt: task.secretarySummaryUpdatedAt, type: "application/json" },
            { name: "execution-brief.md", path: task.executionBriefPath, updatedAt: task.executionBriefUpdatedAt, type: "text/markdown" },
            { name: "fallback-brief.md", path: task.fallbackBriefPath, updatedAt: task.fallbackBriefUpdatedAt, type: "text/markdown" },
            { name: "document.md", type: "text/markdown" },
            { name: "document.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
            { name: "document_outline.md", type: "text/markdown" },
        ];
    }
    async ensureThread(taskId, stageRole, preferredTitle) {
        const existing = (await this.store.listChatThreads(taskId, { includeArchived: true, includeDeleted: false }))
            .find((thread) => thread.stageRole === stageRole);
        if (existing) {
            if (existing.isArchived || existing.status === "archived") {
                return this.store.updateChatThread(existing.id, {
                    status: "active",
                    isArchived: false,
                });
            }
            return existing;
        }
        return this.store.createChatThread({
            taskId,
            title: preferredTitle ?? defaultThreadTitle(stageRole),
            stageRole,
            status: "active",
        });
    }
    async persistArtifactFile(task, artifactName, content) {
        if (!task.artifactsDir) {
            return null;
        }
        await mkdir(task.artifactsDir, { recursive: true });
        const filePath = join(task.artifactsDir, artifactName);
        await writeFile(filePath, content, "utf8");
        const fileInfo = await stat(filePath);
        return {
            path: filePath,
            updatedAt: fileInfo.mtime,
        };
    }
    async persistSecretaryArtifactFiles(taskId, summary, executionBrief) {
        const task = await this.requireTask(taskId);
        try {
            const [summaryFile, executionFile] = await Promise.all([
                this.persistArtifactFile(task, "secretary-summary.json", JSON.stringify(summary, null, 2)),
                this.persistArtifactFile(task, "execution-brief.md", executionBrief.markdown),
            ]);
            return {
                secretarySummaryPath: summaryFile?.path ?? task.secretarySummaryPath ?? null,
                executionBriefPath: executionFile?.path ?? task.executionBriefPath ?? null,
                secretarySummaryUpdatedAt: summaryFile?.updatedAt ?? task.secretarySummaryUpdatedAt ?? null,
                executionBriefUpdatedAt: executionFile?.updatedAt ?? task.executionBriefUpdatedAt ?? null,
            };
        }
        catch {
            return {};
        }
    }
    async persistFallbackArtifactFiles(taskId, summary, fallbackBrief) {
        const task = await this.requireTask(taskId);
        try {
            const [summaryFile, fallbackFile] = await Promise.all([
                this.persistArtifactFile(task, "secretary-summary.json", JSON.stringify(summary, null, 2)),
                this.persistArtifactFile(task, "fallback-brief.md", fallbackBrief.markdown),
            ]);
            return {
                secretarySummaryPath: summaryFile?.path ?? task.secretarySummaryPath ?? null,
                fallbackBriefPath: fallbackFile?.path ?? task.fallbackBriefPath ?? null,
                secretarySummaryUpdatedAt: summaryFile?.updatedAt ?? task.secretarySummaryUpdatedAt ?? null,
                fallbackBriefUpdatedAt: fallbackFile?.updatedAt ?? task.fallbackBriefUpdatedAt ?? null,
            };
        }
        catch {
            return {};
        }
    }
    async consolidateReusableIntelligence(taskId) {
        const task = await this.requireTask(taskId);
        if (task.status !== "completed") {
            return;
        }
        const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
        const selectedSkills = task.skills ?? [];
        const workspaceMode = task.workspaceRoot ? "project" : "assistant";
        const changedFiles = collectChangedFilesFromTaskResult(task);
        const changeSummary = normalizeExecutionSummary(latestRun?.changeSummary ?? task.executionSummary);
        const validationSummary = normalizeExecutionSummary(latestRun?.validationSummary ?? task.validationSummary);
        const conciseTitle = summarizeText(task.title?.trim() || task.planGoal?.trim() || task.requirementText, 72);
        const taskMemoryEntries = [
            {
                scope: "task",
                kind: "execution_experience",
                title: `${conciseTitle} · 执行经验`,
                content: [
                    `任务：${task.requirementText}`,
                    `阶段：${task.currentStage}`,
                    selectedSkills.length > 0 ? `使用技能：${selectedSkills.map((item) => item.label).join("、")}` : null,
                    changeSummary ? `改动摘要：${changeSummary}` : null,
                    validationSummary ? `验证结果：${validationSummary}` : null,
                    changedFiles.length > 0 ? `涉及文件：${changedFiles.join(", ")}` : null,
                ].filter(Boolean).join("\n"),
                summary: validationSummary || changeSummary || "任务已完成并沉淀执行经验。",
                tags: uniqueStrings([
                    "task_completion",
                    "execution_experience",
                    task.currentStage,
                    ...selectedSkills.map((item) => item.id),
                ]),
            },
            {
                scope: workspaceMode === "project" ? "project" : "global",
                kind: workspaceMode === "project" ? "project_context" : "fact",
                title: `${conciseTitle} · ${workspaceMode === "project" ? "项目沉淀" : "助手记忆"}`,
                content: [
                    workspaceMode === "project" ? `项目工作区：${task.workspaceRoot ?? this.options?.defaultWorkspaceRoot ?? "默认工作区"}` : "个人助手模式完成了一次稳定回复。",
                    selectedSkills.length > 0 ? `本次有效技能：${selectedSkills.map((item) => item.label).join("、")}` : null,
                    changeSummary ? `完成结果：${changeSummary}` : null,
                    validationSummary ? `结果验证：${validationSummary}` : null,
                ].filter(Boolean).join("\n"),
                summary: changeSummary || validationSummary || "任务闭环完成。",
                tags: uniqueStrings([
                    workspaceMode,
                    "task_completion",
                    ...selectedSkills.map((item) => item.id),
                ]),
            },
        ];
        for (const entry of taskMemoryEntries) {
            await this.store.upsertMemoryEntry({
                taskId: task.id,
                scope: entry.scope,
                kind: entry.kind,
                title: entry.title,
                content: entry.content,
                summary: entry.summary,
                tags: entry.tags,
                source: "task_consolidation",
            });
        }
        for (const skill of selectedSkills) {
            const skillTitle = `${skill.label} · 复用经验`;
            await this.store.upsertMemoryEntry({
                taskId: task.id,
                scope: workspaceMode === "project" ? "project" : "global",
                kind: "execution_experience",
                title: skillTitle,
                content: [
                    `技能：${skill.label}`,
                    skill.description ? `技能说明：${skill.description}` : null,
                    `适用任务：${task.requirementText}`,
                    changeSummary ? `有效做法：${changeSummary}` : null,
                    validationSummary ? `验证结果：${validationSummary}` : null,
                    changedFiles.length > 0 ? `典型改动文件：${changedFiles.join(", ")}` : null,
                ].filter(Boolean).join("\n"),
                summary: changeSummary || validationSummary || `技能 ${skill.label} 已产生一次可复用经验。`,
                tags: uniqueStrings(["skill_experience", skill.id, skill.label, workspaceMode]),
                source: "skill_consolidation",
            });
            const existingSkill = (await this.store.listSkills()).find((item) => item.id === skill.id);
            if (existingSkill?.source === "user") {
                const nextToolHints = limitStringItems(uniqueStrings([...(existingSkill.toolHints ?? []), ...changedFiles.slice(0, 6)]), 8, 80);
                const nextMemoryLayers = uniqueStrings([...(existingSkill.memoryLayers ?? []), workspaceMode, "execution_experience"]);
                const nextPromptHints = mergeSkillPromptHints(existingSkill.promptHints ?? [], [
                    changeSummary ? summarizeText(changeSummary, 120) : "",
                    validationSummary ? `验证：${summarizeText(validationSummary, 80)}` : "",
                ]);
                await this.store.updateSkill(existingSkill.id, {
                    toolHints: nextToolHints,
                    memoryLayers: nextMemoryLayers,
                    promptHints: nextPromptHints,
                });
            }
        }
        if (selectedSkills.length === 0 && changedFiles.length > 0) {
            const autoSkillId = `learned-${task.id.slice(0, 8)}`;
            const autoSkillName = generateLearnedSkillName(task);
            const autoSkillDescription = summarizeText(changeSummary || validationSummary || task.requirementText, 120);
            const existing = (await this.store.listSkills()).find((item) => item.id === autoSkillId);
            if (!existing) {
                await this.store.createSkill({
                    id: autoSkillId,
                    name: autoSkillName,
                    description: autoSkillDescription,
                    scope: workspaceMode === "project" ? "task" : "global",
                    adoptionStatus: "pending_confirmation",
                    packName: "Auto Learned",
                    toolHints: limitStringItems(changedFiles, 6, 100),
                    promptHints: mergeSkillPromptHints([], [
                        changeSummary ? summarizeText(changeSummary, 120) : "",
                        validationSummary ? `验证：${summarizeText(validationSummary, 80)}` : "",
                    ]),
                    memoryLayers: uniqueStrings([workspaceMode, "execution_experience"]),
                });
            }
            else if (existing.adoptionStatus !== "adopted") {
                await this.store.updateSkill(existing.id, {
                    description: autoSkillDescription,
                    adoptionStatus: "pending_confirmation",
                    toolHints: limitStringItems(uniqueStrings([...(existing.toolHints ?? []), ...changedFiles]), 6, 100),
                    promptHints: mergeSkillPromptHints(existing.promptHints ?? [], [
                        changeSummary ? summarizeText(changeSummary, 120) : "",
                        validationSummary ? `验证：${summarizeText(validationSummary, 80)}` : "",
                    ]),
                    memoryLayers: uniqueStrings([...(existing.memoryLayers ?? []), workspaceMode, "execution_experience"]),
                });
            }
        }
        await this.store.createEvent({
            taskId: task.id,
            type: "log",
            stage: "completed",
            title: "任务经验已沉淀",
            detail: selectedSkills.length > 0
                ? `已写入 ${taskMemoryEntries.length + selectedSkills.length} 条记忆，并更新当前任务技能的复用经验。`
                : `已写入 ${taskMemoryEntries.length} 条记忆，并自动沉淀 1 个可复用技能草案。`,
            meta: {
                memoryEntriesCreated: taskMemoryEntries.length + selectedSkills.length,
                changedFiles,
                autoSkillGenerated: selectedSkills.length === 0 && changedFiles.length > 0,
            },
        });
    }
}
function slugifySkillId(input) {
    return input
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48);
}
function buildEditableFinalPlan(task, input) {
    const adoptedChanges = normalizeEditableLines(input.adoptedChanges);
    const rejectedChanges = normalizeEditableLines(input.rejectedChanges);
    const finalOrder = normalizeEditableLines(input.finalOrder);
    const validationChecklist = normalizeEditableLines(input.validationChecklist);
    const rollbackNotes = normalizeEditableLines(input.rollbackNotes);
    const baseSteps = task.finalPlan?.executionSteps?.length
        ? task.finalPlan.executionSteps
        : task.planSteps?.map((step) => ({
            title: step.title,
            description: step.description,
            risks: step.risks,
            acceptanceCriteria: step.acceptanceCriteria,
            requiresHumanConfirmation: step.requiresHumanConfirmation,
            stepOrder: step.stepOrder,
        })) ?? [];
    const executionSteps = reorderExecutionSteps(baseSteps, finalOrder);
    const existingRisks = uniqueStrings([
        ...(task.finalPlan?.risks ?? []),
        ...(task.secretarySummary?.risks ?? []),
        ...executionSteps.flatMap((step) => step.risks ?? []),
    ]);
    const existingAcceptance = uniqueStrings([
        ...(task.finalPlan?.acceptanceCriteria ?? []),
        ...executionSteps.flatMap((step) => step.acceptanceCriteria ?? []),
    ]);
    return {
        goal: task.finalPlan?.goal ?? task.planGoal ?? task.requirementText,
        summary: input.summary.trim(),
        executionSteps,
        adoptedChanges,
        rejectedChanges,
        finalOrder: finalOrder.length > 0 ? finalOrder : executionSteps.map((step) => step.title),
        risks: existingRisks,
        mitigations: task.finalPlan?.mitigations ?? [],
        acceptanceCriteria: existingAcceptance,
        validationChecklist,
        rollbackNotes,
        markdown: input.planMarkdown.trim(),
    };
}
function buildExecutionBriefFromFinalPlan(task, finalPlan) {
    const base = task.finalExecutionBrief;
    const relevantFiles = uniqueStrings([...(base?.relevantFiles ?? []), ...(task.secretarySummary?.relevantFiles ?? [])]);
    const constraints = uniqueStrings([...(base?.constraints ?? []), ...(task.secretarySummary?.mustDo ?? []), ...(task.secretarySummary?.conflicts ?? [])]);
    const tasks = finalPlan.finalOrder.length > 0 ? finalPlan.finalOrder : finalPlan.executionSteps.map((step) => step.title);
    const validation = finalPlan.validationChecklist.length > 0 ? finalPlan.validationChecklist : base?.validation ?? [];
    const stopConditions = uniqueStrings([...(base?.stopConditions ?? []), ...(finalPlan.rollbackNotes ?? [])]);
    return {
        goal: finalPlan.goal,
        constraints,
        relevantFiles,
        tasks,
        validation,
        stopConditions,
        markdown: buildExecutionBriefMarkdown(finalPlan, relevantFiles, constraints, tasks, validation, stopConditions),
    };
}
function buildExecutionBriefMarkdown(finalPlan, relevantFiles, constraints, tasks, validation, stopConditions) {
    return [
        "# 执行简报",
        "",
        "## 当前目标",
        finalPlan.goal,
        "",
        "## 执行摘要",
        finalPlan.summary,
        "",
        "## 已采纳变更",
        ...(finalPlan.adoptedChanges.length > 0 ? finalPlan.adoptedChanges.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 执行任务",
        ...(tasks.length > 0 ? tasks.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 相关文件",
        ...(relevantFiles.length > 0 ? relevantFiles.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 约束条件",
        ...(constraints.length > 0 ? constraints.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 验证项",
        ...(validation.length > 0 ? validation.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 停止条件",
        ...(stopConditions.length > 0 ? stopConditions.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
    ].join("\n");
}
function reorderExecutionSteps(steps, finalOrder) {
    const normalizedBase = steps.map((step) => ({
        ...step,
        title: step.title.trim(),
        description: step.description.trim(),
    }));
    const stepByTitle = new Map(normalizedBase.map((step) => [step.title.toLowerCase(), step]));
    const used = new Set();
    const ordered = finalOrder.map((title, index) => {
        const normalizedTitle = title.toLowerCase();
        const matched = stepByTitle.get(normalizedTitle);
        if (matched) {
            used.add(normalizedTitle);
            return {
                ...matched,
                stepOrder: index + 1,
            };
        }
        return {
            title,
            description: title,
            risks: [],
            acceptanceCriteria: [],
            requiresHumanConfirmation: false,
            stepOrder: index + 1,
        };
    });
    const remaining = normalizedBase
        .filter((step) => !used.has(step.title.toLowerCase()))
        .map((step, index) => ({
        ...step,
        stepOrder: ordered.length + index + 1,
    }));
    const all = [...ordered, ...remaining];
    if (all.length === 0) {
        return [
            {
                title: "Review edited discussion plan",
                description: "Review the manually edited discussion plan before execution.",
                risks: [],
                acceptanceCriteria: [],
                requiresHumanConfirmation: false,
                stepOrder: 1,
            },
        ];
    }
    return all;
}
function normalizeEditableLines(lines) {
    return lines.map((line) => line.trim()).filter(Boolean);
}
function readSavedProgressSummary(result) {
    if (!result || typeof result !== "object") {
        return null;
    }
    const value = result.savedProgressSummary;
    return value && typeof value === "object" ? value : null;
}
function resolveTaskVisibility(events = []) {
    let hidden = false;
    for (const event of events) {
        const visibility = event.meta && typeof event.meta === "object" ? event.meta.taskVisibility : undefined;
        if (visibility === "hidden") {
            hidden = true;
        }
        if (visibility === "visible") {
            hidden = false;
        }
    }
    return { hidden };
}
function buildSavedProgressSummary(task) {
    const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
    const recentEvents = [...(task.events ?? [])].slice(-6).map((event) => `${event.title}${event.detail ? `：${event.detail}` : ""}`);
    const adoptedChanges = task.finalPlan?.adoptedChanges ?? [];
    const nextSuggestedAction = task.rollbackTarget
        ? `建议先回滚到 ${task.rollbackTarget} 后继续处理。`
        : task.status === "completed"
            ? "任务已完成，如需继续迭代可先回滚到 finalized。"
            : "建议先处理当前失败点，再决定是否重新执行。";
    return {
        savedAt: new Date().toISOString(),
        taskId: task.id,
        status: task.status,
        currentStage: task.currentStage,
        summary: task.executionSummary?.trim() || task.finalPlan?.summary || task.planSummary || "已保存当前任务进度总结。",
        brief: task.finalExecutionBrief?.markdown ?? null,
        adoptedChanges,
        latestRun: latestRun
            ? {
                attemptNumber: latestRun.attemptNumber,
                executorModel: latestRun.executorModel,
                status: latestRun.status,
                commands: latestRun.commands,
                changeSummary: latestRun.changeSummary ?? null,
                validationSummary: latestRun.validationSummary ?? null,
            }
            : null,
        recentEvents,
        nextSuggestedAction,
    };
}
function uniqueStrings(items) {
    return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}
function limitStringItems(items, maxItems, maxItemLength) {
    return uniqueStrings(items.map((item) => summarizeText(item, maxItemLength))).slice(0, maxItems);
}
function mergeSkillPromptHints(existing, additions) {
    return limitStringItems([...(existing ?? []), ...additions], 6, 120);
}
function requireStageModelConfig(stageModelConfig) {
    if (!stageModelConfig) {
        throw new Error("Stage model config is required.");
    }
    if (!stageModelConfig.planning?.modelKey || !stageModelConfig.secretary?.modelKey || !stageModelConfig.finalizer?.modelKey || !stageModelConfig.executor?.modelKey) {
        throw new Error("Planning / Secretary / Finalizer / Executor models must be selected.");
    }
    return stageModelConfig;
}
function cloneStageModelConfig(input) {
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
function getStageSelection(config, stageKey) {
    const selection = config[stageKey];
    if (stageKey === "reviewer" && !selection?.modelKey) {
        return config.secretary;
    }
    return selection;
}
function setStageSelection(config, stageKey, selection) {
    switch (stageKey) {
        case "planning":
            config.planning = selection;
            return;
        case "secretary":
            config.secretary = selection;
            return;
        case "critic":
            config.critic = selection;
            return;
        case "finalizer":
            config.finalizer = selection;
            return;
        case "reviewer":
            config.reviewer = selection;
            return;
        case "executor":
            config.executor = selection;
            return;
        case "fallbackExecutor":
            config.fallbackExecutor = selection;
            return;
    }
}
function formatStageConfigKey(stageKey) {
    return stageKey === "fallbackExecutor" ? "Fallback Executor" : stageKey[0].toUpperCase() + stageKey.slice(1);
}
function getQuotaFallbackCandidates(selection) {
    if (selection.fallbackModelKeys?.length) {
        return uniqueStrings(selection.fallbackModelKeys);
    }
    if (selection.modelKey === "gemini_31_pro") {
        return ["gemini_31_flash", "gemini_25_pro_api", "gemini_25_api"];
    }
    if (selection.modelKey === "gemini_31_flash") {
        return ["gemini_25_pro_api", "gemini_25_api"];
    }
    return [];
}
function isQuotaOrCapacityFailure(error) {
    const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
    return [
        "429",
        "quota",
        "rate limit",
        "ratelimit",
        "too many requests",
        "resource_exhausted",
        "capacity",
        "model_capacity_exhausted",
        "no capacity available",
        "404",
        "modelnotfound",
        "model not found",
        "requested entity was not found",
        "model unavailable",
        "not available",
    ].some((needle) => message.includes(needle));
}
function isModelSupportedForStage(catalog, modelKey, stageKey) {
    const role = stageKey === "fallbackExecutor" ? "fallback_executor" : stageKey;
    return Boolean(catalog.find((item) => item.key === modelKey && item.supportedRoles.includes(role)));
}
function summarizeText(text, maxLength) {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, Math.max(0, maxLength - 1))}…`;
}
function buildParticipantModels(stageModelConfig, criticEnabled, fallbackEnabled) {
    const models = [
        stageModelConfig.planning.modelKey,
        stageModelConfig.secretary.modelKey,
        criticEnabled ? stageModelConfig.critic?.modelKey ?? null : null,
        stageModelConfig.finalizer.modelKey,
        stageModelConfig.reviewer?.modelKey ?? null,
        stageModelConfig.executor.modelKey,
        fallbackEnabled ? stageModelConfig.fallbackExecutor?.modelKey ?? null : null,
    ].filter((value) => Boolean(value) && value !== "none");
    return [...new Set(models)];
}
function stageConfigToPatch(stageModelConfig, extra) {
    return {
        stageModelConfig,
        selectedPlannerModel: stageModelConfig.planning.modelKey,
        selectedSecretaryModel: stageModelConfig.secretary.modelKey,
        selectedCriticModel: stageModelConfig.critic?.modelKey ?? null,
        selectedFinalizerModel: stageModelConfig.finalizer.modelKey,
        selectedReviewerModel: stageModelConfig.reviewer?.modelKey ?? null,
        selectedExecutorModel: stageModelConfig.executor.modelKey,
        selectedFallbackExecutorModel: stageModelConfig.fallbackExecutor?.modelKey ?? null,
        ...extra,
    };
}
function reportMeta(report) {
    return { ...report };
}
function canFallback(task) {
    return Boolean(task.fallbackEnabled && task.selectedFallbackExecutorModel && task.selectedFallbackExecutorModel !== "none");
}
function classifyExecutionFailure(message) {
    const normalized = message.toLowerCase();
    if (normalized.includes("timeout") || normalized.includes("timed out")) {
        return "executor_timed_out";
    }
    return "executor_failed";
}
function extractExecutionFailureTelemetry(error, fallbackMessage) {
    if (error instanceof CliExecutionError) {
        const logs = [
            error.result.stdout ? `[stdout]\n${error.result.stdout}` : null,
            error.result.stderr ? `[stderr]\n${error.result.stderr}` : null,
        ].filter((entry) => Boolean(entry));
        return {
            logs: logs.length > 0 ? logs : [fallbackMessage],
            stdoutTail: error.result.stdoutTail || null,
            stderrTail: error.result.stderrTail || null,
            lastActivityAt: error.result.lastActivityAt ?? new Date(),
            changeSummary: summarizeFailureTail(error.result.stdoutTail),
            validationSummary: summarizeFailureTail(error.result.stderrTail),
        };
    }
    return {
        logs: [fallbackMessage],
        stdoutTail: null,
        stderrTail: null,
        lastActivityAt: new Date(),
        changeSummary: null,
        validationSummary: null,
    };
}
function summarizeFailureTail(text) {
    if (!text?.trim()) {
        return null;
    }
    const normalized = text.trim();
    return normalized.length > 280 ? `...${normalized.slice(-280)}` : normalized;
}
function evaluateExecutionResultEvidence(result) {
    const changeSummary = normalizeExecutionSummary(result.changeSummary);
    const validationSummary = normalizeExecutionSummary(result.validationSummary);
    const commands = normalizeExecutionCommands(result.commands);
    const changedFiles = extractChangedFiles(result.result);
    const reportOnlyNoopAllowed = isAllowedReportOnlyNoopEvidence({
        executorMode: result?.result?.mode,
        changeSummary,
        validationSummary,
        changedFiles,
    });
    const findings = [];
    if (!changeSummary) {
        findings.push("缺少明确的 changeSummary。");
    }
    if (!validationSummary) {
        findings.push("缺少明确的 validationSummary。");
    }
    if (commands.length === 0) {
        findings.push("缺少真实执行命令记录。");
    }
    if (changedFiles.length === 0 && !reportOnlyNoopAllowed) {
        findings.push("缺少 changedFiles 记录。");
    }
    return {
        // expose to callers so they can annotate timeline/result for smoke/no-op
        reportOnlyNoopAllowed,
        hasChangeSummary: Boolean(changeSummary),
        hasValidationSummary: Boolean(validationSummary),
        hasRealCommands: commands.length > 0,
        hasChangedFiles: changedFiles.length > 0 || reportOnlyNoopAllowed,
        passed: findings.length === 0,
        findings,
    };
}
function mergePriorChangedFilesIntoResult(result, task) {
    if (extractChangedFiles(result.result).length > 0) {
        return result;
    }
    const inheritedChangedFiles = collectChangedFilesFromPreviousRuns(task.executionRuns);
    if (inheritedChangedFiles.length === 0) {
        return result;
    }
    return {
        ...result,
        logs: [
            ...result.logs,
            `[evidence_gate]\nchangedFiles inherited from previous execution runs: ${inheritedChangedFiles.join(", ")}`,
        ],
        result: {
            ...result.result,
            changedFiles: inheritedChangedFiles,
            changedFilesSource: "previous_execution_run",
        },
    };
}
function collectChangedFilesFromTaskResult(task) {
    return [
        ...new Set([
            ...extractChangedFiles(task.result ?? null),
            ...collectChangedFilesFromPreviousRuns(task.executionRuns),
        ]),
    ];
}
function collectChangedFilesFromPreviousRuns(runs) {
    const files = new Set();
    for (const run of runs ?? []) {
        for (const file of extractChangedFiles(run.result)) {
            files.add(file);
        }
    }
    return [...files];
}
function evaluateExecutionRunEvidence(task, latestRun) {
    const commands = normalizeExecutionCommands(latestRun.commands);
    const changeSummary = normalizeExecutionSummary(latestRun.changeSummary ?? task.executionSummary);
    const validationSummary = normalizeExecutionSummary(latestRun.validationSummary ?? task.validationSummary);
    const changedFiles = [
        ...new Set([
            ...extractChangedFiles(latestRun.result ?? task.result ?? null),
            ...collectChangedFilesFromPreviousRuns(task.executionRuns),
        ]),
    ];
    const reportOnlyNoopAllowed = isAllowedReportOnlyNoopEvidence({
        executorMode: latestRun?.result?.mode ?? task.executorMode,
        changeSummary,
        validationSummary,
        changedFiles,
    });
    const findings = [];
    if (!changeSummary) {
        findings.push("系统拦截：缺少明确的 changeSummary，无法确认本轮到底改动了哪些内容。");
    }
    if (!validationSummary) {
        findings.push("系统拦截：缺少明确的 validationSummary，无法确认构建、页面效果或关键验证是否真实完成。");
    }
    if (commands.length === 0) {
        findings.push("系统拦截：缺少真实执行命令记录，无法确认执行器是否真的跑过关键步骤。");
    }
    if (changedFiles.length === 0 && !reportOnlyNoopAllowed) {
        findings.push("系统拦截：缺少 changedFiles 记录，无法确认哪些文件真的被修改。");
    }
    return {
        // expose to callers so they can annotate timeline/result for smoke/no-op
        reportOnlyNoopAllowed,
        hasChangeSummary: Boolean(changeSummary),
        hasValidationSummary: Boolean(validationSummary),
        hasRealCommands: commands.length > 0,
        hasChangedFiles: changedFiles.length > 0 || reportOnlyNoopAllowed,
        passed: findings.length === 0,
        findings,
    };
}
export function isAllowedReportOnlyNoopEvidence(input) {
    if (input?.executorMode !== "report_only") {
        return false;
    }
    if ((input?.changedFiles ?? []).length > 0) {
        return false;
    }
    const haystack = `${input?.changeSummary ?? ""}\n${input?.validationSummary ?? ""}`.toLowerCase();
    return [
        "no files were modified",
        "no file edits were made",
        "no code changes",
        "未修改文件",
        "没有修改文件",
        "未做代码改动",
        "未修改任何文件",
    ].some((marker) => haystack.includes(marker));
}
export function formatSmokeNoopChangeSummary(summary) {
    const normalized = normalizeExecutionSummary(summary);
    if (!normalized) {
        return "Smoke / No-Op 执行成功：未修改任何文件。";
    }
    if (containsSmokeNoopMarker(normalized)) {
        return normalized;
    }
    return `Smoke / No-Op 执行成功：${normalized}`;
}
export function formatSmokeNoopValidationSummary(summary) {
    const normalized = normalizeExecutionSummary(summary);
    if (!normalized) {
        return "Smoke / No-Op 验证成功：未修改任何文件，最小烟测已完成。";
    }
    if (containsSmokeNoopMarker(normalized) && normalized.toLowerCase().includes("smoke / no-op 验证成功")) {
        return normalized;
    }
    return `Smoke / No-Op 验证成功：${normalized}`;
}
function containsSmokeNoopMarker(text) {
    const normalized = text.toLowerCase();
    return normalized.includes("smoke / no-op") ||
        normalized.includes("smoke/no-op") ||
        normalized.includes("smoke noop") ||
        normalized.includes("未修改文件") ||
        normalized.includes("未修改任何文件") ||
        normalized.includes("没有修改文件");
}
function normalizeExecutionCommands(commands) {
    return (commands ?? []).map((item) => item.trim()).filter((item) => item.length > 0);
}
function normalizeExecutionSummary(summary) {
    const normalized = summary?.trim() ?? "";
    if (!normalized) {
        return "";
    }
    if (normalized === "暂无" || normalized === "Executor returned no explicit validation summary.") {
        return "";
    }
    return normalized;
}
function extractChangedFiles(result) {
    if (!result || typeof result !== "object") {
        return [];
    }
    const value = result.changedFiles;
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((item) => typeof item === "string" && item.trim().length > 0);
}
function generateTaskTitle(requirementText) {
    const text = requirementText.replace(/\s+/g, " ").trim();
    if (!text) {
        return "未命名任务";
    }
    return text.length > 36 ? `${text.slice(0, 36)}...` : text;
}
function generateLearnedSkillName(task) {
    const base = task.title?.trim() || task.planGoal?.trim() || task.requirementText.trim();
    const short = base.length > 18 ? `${base.slice(0, 18)}…` : base;
    return `${short} 经验技能`;
}
function defaultThreadTitle(stageRole) {
    switch (stageRole) {
        case "planner":
            return "Planning 线程";
        case "secretary":
            return "Secretary 线程";
        case "critic":
            return "Critic 线程";
        case "finalizer":
            return "Finalizer 线程";
        case "reviewer":
            return "Reviewer 线程";
        case "executor":
            return "Executor 线程";
        case "fallback_executor":
            return "Fallback Executor 线程";
        case "user":
        default:
            return "用户线程";
    }
}
function resolveThreadRoleFromStatus(status) {
    switch (status) {
        case "planning":
        case "awaiting_plan_confirmation":
        case "plan_confirmed":
            return "planner";
        case "discussion":
        case "awaiting_discussion_approval":
            return "secretary";
        case "finalized":
            return "finalizer";
        case "awaiting_result_review":
            return "reviewer";
        case "executing":
        case "validating":
        case "completed":
            return "executor";
        case "failed":
            return "fallback_executor";
        case "created":
        default:
            return "user";
    }
}
//# sourceMappingURL=service.js.map
