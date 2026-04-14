// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { commandExists, prepareGeminiCliRuntime, runPlainCliPrompt, } from "../cli-utils";
const STAGE_CLI_TIMEOUT_MS = 300_000;
class PlainCliStageAdapterBase {
    options;
    available = true;
    availability = "real";
    key;
    label;
    constructor(options) {
        this.options = options;
        this.key = options.key;
        this.label = options.label;
    }
    async requestText(prompt, stageSelection, timeoutMs = STAGE_CLI_TIMEOUT_MS, workspaceRoot) {
        if (!await commandExists(this.options.config.command)) {
            throw new Error(`${this.options.label} CLI command is not available.`);
        }
        const effectiveWorkspaceRoot = workspaceRoot ?? this.options.config.cwd;
        if (this.options.provider === "gemini") {
            const runtime = await prepareGeminiCliRuntime(effectiveWorkspaceRoot, [
                "--model",
                this.options.modelName,
                ...(this.options.config.args ?? []),
            ]);
            const geminiPrompt = [
                stageSelection?.operatingMode === "plan" ? "/plan" : "",
                stageSelection?.reasoningLevel ? `推理强度偏好：${stageSelection.reasoningLevel}` : "",
                prompt,
            ].filter(Boolean).join("\n");
            const result = await runPlainCliPrompt({
                ...this.options.config,
                cwd: runtime.cwd,
                args: runtime.args,
            }, geminiPrompt, {
                env: runtime.env,
                timeoutMs,
            });
            if (!result.success) {
                throw new Error(result.stderr || `${this.options.label} CLI request failed.`);
            }
            return result.stdout.trim();
        }
        const copilotPrompt = [
            stageSelection?.operatingMode === "plan" ? "/plan" : "",
            stageSelection?.reasoningLevel ? `推理强度偏好：${stageSelection.reasoningLevel}` : "",
            prompt,
        ].filter(Boolean).join("\n");
        const result = await runPlainCliPrompt({
            ...this.options.config,
            cwd: effectiveWorkspaceRoot,
            args: [
                ...(this.options.config.args ?? []),
                "-p",
                copilotPrompt,
                "--model",
                this.options.modelName,
                "--allow-all",
                "-s",
            ],
        }, "", { timeoutMs });
        if (!result.success) {
            throw new Error(result.stderr || `${this.options.label} CLI request failed.`);
        }
        return result.stdout.trim();
    }
    async requestJson(prompt, stageSelection, timeoutMs, workspaceRoot) {
        return parseJsonResponse(await this.requestText(prompt, stageSelection, timeoutMs, workspaceRoot));
    }
}
export class PlainCliSecretaryAdapter extends PlainCliStageAdapterBase {
    constructor(options) {
        super(options);
    }
    async summarizePlan(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage in a staged multi-model coding orchestrator.",
                "Do not chat freely. Produce a compact structured handoff for downstream stages.",
                "Prefer concise arrays over long prose. Keep outputs short, specific, and execution-oriented.",
                "Do not expand scope beyond the requirement and plan. Do not turn a local implementation task into a UI redesign, architecture rewrite, or broad refactor unless the requirement explicitly asks for it.",
                "Only include relevantFiles, mustDo items, and tasks that are directly supported by the requirement text, planner steps, or critic corrections.",
                "",
                "Required JSON shape:",
                '{"summary":{"mustDo":["string"],"risks":["string"],"optional":["string"],"conflicts":["string"],"openQuestions":["string"],"relevantFiles":["string"],"decisionNotes":["string"],"rawSummary":"string"},"executionBrief":{"goal":"string","constraints":["string"],"relevantFiles":["string"],"tasks":["string"],"validation":["string"],"stopConditions":["string"]},"compactedContextSummary":"string"}',
                "",
                "Compressed requirement:",
                context.compressedRequirement,
                "",
                "Plan JSON:",
                JSON.stringify(context.plan),
            ].join("\n"), context.task.stageModelConfig.secretary, undefined, context.task.workspaceRoot ?? undefined);
            return normalizeSecretaryOutput(context.plan, output, context.task.requirementText);
        }
        catch (error) {
            throw new Error(`${this.label} Secretary summarizePlan failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    async summarizeCritic(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage after Critic Round 1.",
                "Consume only the prior secretary summary plus critic structured output.",
                "Do not re-open the whole discussion. Compress and reconcile.",
                "Do not broaden scope. Keep the task anchored to the requirement and existing plan, and convert critic feedback into the smallest necessary correction.",
                "Do not introduce UI redesign, architecture rewrite, or unrelated cleanup unless it is explicitly required.",
                "",
                "Required JSON shape:",
                '{"summary":{"mustDo":["string"],"risks":["string"],"optional":["string"],"conflicts":["string"],"openQuestions":["string"],"relevantFiles":["string"],"decisionNotes":["string"],"rawSummary":"string"},"executionBrief":{"goal":"string","constraints":["string"],"relevantFiles":["string"],"tasks":["string"],"validation":["string"],"stopConditions":["string"]},"compactedContextSummary":"string"}',
                "",
                "Plan JSON:",
                JSON.stringify(context.plan),
                "",
                "Prior Secretary Summary JSON:",
                JSON.stringify(context.priorSummary),
                "",
                "Critic Review JSON:",
                JSON.stringify(context.criticReview ?? null),
            ].join("\n"), context.task.stageModelConfig.secretary, undefined, context.task.workspaceRoot ?? undefined);
            return normalizeSecretaryOutput(context.plan, output, context.task.requirementText, context.priorSummary);
        }
        catch (error) {
            throw new Error(`${this.label} Secretary summarizeCritic failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    async summarizeFallback(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage building a fallback brief after executor failure.",
                "Keep only the minimum continuation context needed by the fallback executor.",
                "Do not restate the entire history. Preserve changed files, failed commands, remaining tasks, and validation.",
                "",
                "Required JSON shape:",
                '{"summary":{"mustDo":["string"],"risks":["string"],"optional":["string"],"conflicts":["string"],"openQuestions":["string"],"relevantFiles":["string"],"decisionNotes":["string"],"rawSummary":"string"},"fallbackBrief":{"currentGoal":"string","changedFiles":["string"],"currentRepoState":["string"],"remainingTasks":["string"],"commandsAlreadyTried":["string"],"failureReason":"string","validationToComplete":["string"],"filesToInspectFirst":["string"]},"compactedContextSummary":"string"}',
                "",
                "Final plan JSON:",
                JSON.stringify(context.plan),
                "",
                "Failed run JSON:",
                JSON.stringify(context.failedRun),
                "",
                `Failure reason: ${context.failureReason}`,
            ].join("\n"), context.task.stageModelConfig.secretary, undefined, context.task.workspaceRoot ?? undefined);
            return normalizeFallbackOutput(context.plan, context.failureReason, output);
        }
        catch (error) {
            throw new Error(`${this.label} Secretary summarizeFallback failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
export class PlainCliCriticAdapter extends PlainCliStageAdapterBase {
    constructor(options) {
        super(options);
    }
    async review(context) {
        try {
            const review = await this.requestJson([
                "Return JSON only.",
                "You are the Critic stage.",
                "Only identify risks, missing items, order problems, and compatibility concerns.",
                "Do not redesign the whole solution. Keep the review compact and structured.",
                "",
                "Required JSON shape:",
                '{"agree":["string"],"risks":["string"],"missing":["string"],"recommendedChanges":["string"],"topPriorityFix":"string","rawText":"string"}',
                "",
                "Plan JSON:",
                JSON.stringify(context.plan),
                "",
                "Secretary Summary JSON:",
                JSON.stringify(context.secretarySummary),
                "",
                "Execution Brief JSON:",
                JSON.stringify(context.executionBrief),
            ].join("\n"), context.task.stageModelConfig.critic ?? undefined, undefined, context.task.workspaceRoot ?? undefined);
            return normalizeCriticReview(review);
        }
        catch (error) {
            throw new Error(`${this.label} Critic review failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
export class PlainCliFinalizerAdapter extends PlainCliStageAdapterBase {
    constructor(options) {
        super(options);
    }
    async finalize(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Finalizer stage.",
                "Base the result on secretary summary and optional critic review.",
                "Produce the final execution draft, validation checklist, and rollback notes.",
                "Do not expand the task into a redesign or broad refactor. Keep adoptedChanges, finalOrder, and executionSteps within the scope already confirmed by the requirement, planner, and scoped critic feedback.",
                "If critic feedback is broader than the requirement, narrow it to the smallest correction instead of changing direction.",
                "",
                "Required JSON shape:",
                '{"finalizerOutput":{"adoptedChanges":["string"],"rejectedChanges":["string"],"finalOrder":["string"],"validationChecklist":["string"],"rollbackNotes":["string"],"markdown":"string"},"finalPlan":{"goal":"string","summary":"string","executionSteps":[{"title":"string","description":"string","risks":["string"],"acceptanceCriteria":["string"],"requiresHumanConfirmation":false,"stepOrder":1}],"adoptedChanges":["string"],"rejectedChanges":["string"],"finalOrder":["string"],"risks":["string"],"mitigations":["string"],"acceptanceCriteria":["string"],"validationChecklist":["string"],"rollbackNotes":["string"],"markdown":"string"},"executionBrief":{"goal":"string","constraints":["string"],"relevantFiles":["string"],"tasks":["string"],"validation":["string"],"stopConditions":["string"]}}',
                "",
                "Secretary Summary JSON:",
                JSON.stringify(context.secretarySummary),
                "",
                "Critic Review JSON:",
                JSON.stringify(context.criticReview ?? null),
            ].join("\n"), context.task.stageModelConfig.finalizer, undefined, context.task.workspaceRoot ?? undefined);
            return normalizeFinalizerResult(context, output, context.task.requirementText);
        }
        catch (error) {
            throw new Error(`${this.label} Finalizer finalize failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
export class PlainCliReviewerAdapter extends PlainCliStageAdapterBase {
    constructor(options) {
        super(options);
    }
    async reviewExecution(context) {
        try {
            const review = await this.requestJson([
                "Return JSON only.",
                "You are the Reviewer stage after code execution.",
                "Judge whether the executor output appears complete enough to close the task.",
                "Review the final plan, execution brief, execution summary, validation summary, and recent run tails.",
                "Approve only if the execution appears aligned with the goal and there are no obvious unresolved issues in the latest run output.",
                "Hard rule: if changeSummary is empty, approve=false.",
                "Hard rule: if validationSummary is empty, approve=false.",
                "Hard rule: when rejecting for missing evidence, findings must explicitly mention the missing summary fields.",
                "",
                "Required JSON shape:",
                '{"approved":true,"summary":"string","findings":["string"],"rawText":"string"}',
                "",
                "Final plan JSON:",
                JSON.stringify(context.finalPlan),
                "",
                "Execution brief JSON:",
                JSON.stringify(context.executionBrief),
                "",
                `Execution summary: ${context.executionSummary ?? ""}`,
                `Validation summary: ${context.validationSummary ?? ""}`,
                "",
                "Latest run JSON:",
                JSON.stringify({
                    status: context.latestRun.status,
                    commands: context.latestRun.commands,
                    changeSummary: context.latestRun.changeSummary,
                    validationSummary: context.latestRun.validationSummary,
                    stdoutTail: context.latestRun.stdoutTail,
                    stderrTail: context.latestRun.stderrTail,
                }),
            ].join("\n"), context.task.stageModelConfig.reviewer ?? undefined, undefined, context.task.workspaceRoot ?? undefined);
            return {
                approved: Boolean(review.approved),
                summary: summarizeText(review.summary || "Reviewer returned no summary.", 320),
                findings: Array.isArray(review.findings) ? review.findings.slice(0, 8).map((item) => summarizeText(item, 180)) : [],
                rawText: review.rawText ?? null,
            };
        }
        catch (error) {
            throw new Error(`${this.label} Reviewer reviewExecution failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
function parseJsonResponse(text) {
    const trimmed = text.trim();
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    const direct = (fenced ?? trimmed).trim();
    const attempts = [direct];
    const firstBrace = direct.indexOf("{");
    const lastBrace = direct.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        attempts.push(direct.slice(firstBrace, lastBrace + 1));
    }
    for (const candidate of attempts) {
        try {
            return JSON.parse(candidate);
        }
        catch {
            continue;
        }
    }
    throw new Error("Failed to parse CLI JSON response.");
}
function normalizeStringArray(value, fallback = []) {
    if (!Array.isArray(value)) {
        return fallback;
    }
    return [...new Set(value.map((item) => String(item).trim()).filter(Boolean))];
}
function normalizeSecretarySummary(value, prior) {
    return {
        mustDo: normalizeStringArray(value.mustDo, prior?.mustDo ?? []),
        risks: normalizeStringArray(value.risks, prior?.risks ?? []),
        optional: normalizeStringArray(value.optional, prior?.optional ?? []),
        conflicts: normalizeStringArray(value.conflicts, prior?.conflicts ?? []),
        openQuestions: normalizeStringArray(value.openQuestions, prior?.openQuestions ?? []),
        relevantFiles: normalizeStringArray(value.relevantFiles, prior?.relevantFiles ?? []),
        decisionNotes: normalizeStringArray(value.decisionNotes, prior?.decisionNotes ?? []),
        rawSummary: typeof value.rawSummary === "string" ? value.rawSummary : prior?.rawSummary ?? null,
    };
}
function normalizeSecretaryOutput(plan, output, requirementText, prior) {
    const summary = scopeGuardSecretarySummary(normalizeSecretarySummary(output.summary, prior), requirementText, prior);
    const executionBrief = normalizeExecutionBrief(output.executionBrief, plan, summary, requirementText);
    return {
        summary,
        executionBrief,
        compactedContextSummary: String(output.compactedContextSummary ?? buildCompactedContextSummary(summary, executionBrief)),
    };
}
function normalizeFallbackOutput(plan, failureReason, output) {
    const summary = normalizeSecretarySummary(output.summary);
    const fallbackBrief = normalizeFallbackBrief(output.fallbackBrief, plan, failureReason, summary);
    return {
        summary,
        fallbackBrief,
        compactedContextSummary: String(output.compactedContextSummary ?? buildFallbackCompactedSummary(summary, fallbackBrief)),
    };
}
function normalizeCriticReview(value) {
    return {
        agree: normalizeStringArray(value.agree),
        risks: normalizeStringArray(value.risks),
        missing: normalizeStringArray(value.missing),
        recommendedChanges: normalizeStringArray(value.recommendedChanges),
        topPriorityFix: String(value.topPriorityFix ?? normalizeStringArray(value.recommendedChanges)[0] ?? "No top priority fix provided."),
        rawText: typeof value.rawText === "string" ? value.rawText : null,
    };
}
function normalizeFinalizerResult(context, output, requirementText) {
    const guardedSecretarySummary = scopeGuardSecretarySummary(context.secretarySummary, requirementText, context.secretarySummary);
    const finalizerOutput = scopeGuardFinalizerOutput(normalizeFinalizerOutput(output.finalizerOutput, context), requirementText, guardedSecretarySummary, context);
    const finalPlan = scopeGuardFinalPlan(normalizeFinalPlan(output.finalPlan, context, finalizerOutput), requirementText, context, finalizerOutput);
    return {
        finalizerOutput,
        finalPlan,
        executionBrief: normalizeExecutionBrief(output.executionBrief, finalPlan, guardedSecretarySummary, requirementText),
    };
}
function normalizeFinalizerOutput(value, context) {
    const adoptedChanges = normalizeStringArray(value.adoptedChanges, context.secretarySummary.mustDo);
    const rejectedChanges = normalizeStringArray(value.rejectedChanges);
    const finalOrder = normalizeStringArray(value.finalOrder, context.plan.steps.map((step) => step.title));
    const validationChecklist = normalizeStringArray(value.validationChecklist, context.executionBrief.validation);
    const rollbackNotes = normalizeStringArray(value.rollbackNotes);
    return {
        adoptedChanges,
        rejectedChanges,
        finalOrder,
        validationChecklist,
        rollbackNotes,
        markdown: typeof value.markdown === "string"
            ? value.markdown
            : [
                "# 定稿输出",
                "",
                "## 已采纳变更",
                ...adoptedChanges.map((item) => `- ${item}`),
                "",
                "## 最终执行顺序",
                ...finalOrder.map((item, index) => `${index + 1}. ${item}`),
            ].join("\n"),
    };
}
function normalizeFinalPlan(value, context, finalizerOutput) {
    const executionSteps = Array.isArray(value.executionSteps) && value.executionSteps.length > 0
        ? value.executionSteps.map((step, index) => ({
            title: String(step?.title ?? context.plan.steps[index]?.title ?? `Execution Step ${index + 1}`),
            description: String(step?.description ?? context.plan.steps[index]?.description ?? ""),
            risks: normalizeStringArray(step?.risks, context.plan.steps[index]?.risks ?? []),
            acceptanceCriteria: normalizeStringArray(step?.acceptanceCriteria, context.plan.steps[index]?.acceptanceCriteria ?? []),
            requiresHumanConfirmation: Boolean(step?.requiresHumanConfirmation),
            stepOrder: Number(step?.stepOrder ?? index + 1),
        }))
        : context.plan.steps;
    const risks = normalizeStringArray(value.risks, context.plan.risks);
    const acceptanceCriteria = normalizeStringArray(value.acceptanceCriteria, context.plan.acceptanceCriteria);
    const validationChecklist = normalizeStringArray(value.validationChecklist, finalizerOutput.validationChecklist);
    const rollbackNotes = normalizeStringArray(value.rollbackNotes, finalizerOutput.rollbackNotes);
    const finalOrder = normalizeStringArray(value.finalOrder, finalizerOutput.finalOrder);
    return {
        goal: String(value.goal ?? context.plan.goal),
        summary: String(value.summary ?? context.plan.summary),
        executionSteps,
        adoptedChanges: normalizeStringArray(value.adoptedChanges, finalizerOutput.adoptedChanges),
        rejectedChanges: normalizeStringArray(value.rejectedChanges, finalizerOutput.rejectedChanges),
        finalOrder,
        risks,
        mitigations: normalizeStringArray(value.mitigations, finalizerOutput.adoptedChanges),
        acceptanceCriteria,
        validationChecklist,
        rollbackNotes,
        markdown: typeof value.markdown === "string"
            ? value.markdown
            : [
                "# 最终执行计划",
                "",
                "## 当前目标",
                String(value.goal ?? context.plan.goal),
                "",
                "## 最终执行顺序",
                ...finalOrder.map((item, index) => `${index + 1}. ${item}`),
            ].join("\n"),
    };
}
function normalizeExecutionBrief(value, plan, summary, requirementText) {
    const goal = String(value?.goal ?? plan.goal);
    const constraints = normalizeStringArray(value?.constraints, [
        "不要自动切换模型。",
        "优先使用秘书摘要，不要回灌整段原始讨论历史。",
        "保留日志、事件和验证输出。",
    ]);
    const relevantFiles = normalizeStringArray(value?.relevantFiles, summary.relevantFiles);
    const tasks = normalizeStringArray(value?.tasks, ("executionSteps" in plan ? plan.executionSteps : plan.steps).map((step) => `${step.title}: ${summarizeText(step.description, 180)}`));
    const validation = normalizeStringArray(value?.validation, "validationChecklist" in plan ? plan.validationChecklist : plan.acceptanceCriteria);
    const stopConditions = normalizeStringArray(value?.stopConditions, [
        "当需求与当前简报冲突时停止。",
        "当仅靠安全检查仍不足以支撑确定性改动时停止。",
        "当连续失败表明需要切换回退执行器时停止。",
    ]);
    const guardedRelevantFiles = requirementText ? scopeGuardRelevantFiles(relevantFiles, requirementText, summary.relevantFiles) : relevantFiles;
    const guardedTasks = requirementText ? scopeGuardTaskLikeItems(tasks, requirementText, ("executionSteps" in plan ? plan.executionSteps : plan.steps).map((step) => `${step.title}: ${summarizeText(step.description, 180)}`)) : tasks;
    const guardedValidation = requirementText ? scopeGuardValidationItems(validation, requirementText) : validation;
    return {
        goal,
        constraints,
        relevantFiles: guardedRelevantFiles,
        tasks: guardedTasks,
        validation: guardedValidation,
        stopConditions,
        markdown: typeof value?.markdown === "string"
            ? value.markdown
            : [
                "# 执行简报",
                "",
                "## 当前目标",
                goal,
                "",
                "## 约束条件",
                ...constraints.map((item) => `- ${item}`),
                "",
                "## 相关文件",
                ...guardedRelevantFiles.map((item) => `- ${item}`),
                "",
                "## 执行任务",
                ...guardedTasks.map((item) => `- ${item}`),
                "",
                "## 验证项",
                ...guardedValidation.map((item) => `- ${item}`),
                "",
                "## 停止条件",
                ...stopConditions.map((item) => `- ${item}`),
            ].join("\n"),
    };
}
function normalizeFallbackBrief(value, plan, failureReason, summary) {
    const currentGoal = String(value?.currentGoal ?? plan.goal);
    const changedFiles = normalizeStringArray(value?.changedFiles, summary.relevantFiles);
    const currentRepoState = normalizeStringArray(value?.currentRepoState, ["Repository state summarized by Secretary."]);
    const remainingTasks = normalizeStringArray(value?.remainingTasks, plan.finalOrder);
    const commandsAlreadyTried = normalizeStringArray(value?.commandsAlreadyTried);
    const validationToComplete = normalizeStringArray(value?.validationToComplete, plan.validationChecklist);
    const filesToInspectFirst = normalizeStringArray(value?.filesToInspectFirst, summary.relevantFiles);
    return {
        currentGoal,
        changedFiles,
        currentRepoState,
        remainingTasks,
        commandsAlreadyTried,
        failureReason: String(value?.failureReason ?? failureReason),
        validationToComplete,
        filesToInspectFirst,
        markdown: typeof value?.markdown === "string"
            ? value.markdown
            : [
                "# 回退简报",
                "",
                "## 当前目标",
                currentGoal,
                "",
                "## 剩余任务",
                ...remainingTasks.map((item) => `- ${item}`),
                "",
                "## 失败原因",
                String(value?.failureReason ?? failureReason),
            ].join("\n"),
    };
}
function buildCompactedContextSummary(summary, executionBrief) {
    return [
        `MUST_DO: ${summary.mustDo.join(" | ")}`,
        `RISKS: ${summary.risks.join(" | ")}`,
        `FILES: ${summary.relevantFiles.join(" | ")}`,
        `TASKS: ${executionBrief.tasks.join(" | ")}`,
    ].filter(Boolean).join("\n");
}
function buildFallbackCompactedSummary(summary, fallbackBrief) {
    return [
        `MUST_DO: ${summary.mustDo.join(" | ")}`,
        `FAILURE: ${fallbackBrief.failureReason}`,
        `FILES: ${fallbackBrief.filesToInspectFirst.join(" | ")}`,
        `REMAINING: ${fallbackBrief.remainingTasks.join(" | ")}`,
    ].filter(Boolean).join("\n");
}
function isHarnessScopedRequirement(requirementText) {
    return /harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirementText);
}
function scopeGuardRelevantFiles(files, requirementText, fallback = []) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return files;
    }
    const allowed = files.filter((item) => /packages\/multi-model-mvp\/|apps\/server\/src\/mvp\/|packages\/executors\/|packages\/storage\//.test(item));
    return allowed.length > 0 ? allowed : fallback.filter((item) => /packages\/multi-model-mvp\/|apps\/server\/src\/mvp\/|packages\/executors\/|packages\/storage\//.test(item));
}
function scopeGuardTaskLikeItems(items, requirementText, fallback = []) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return items;
    }
    const blocked = /(apps\/web|页面|前端|UI|视觉|样式|layout|globals\.css)/i;
    const filtered = items.filter((item) => !blocked.test(item));
    return filtered.length > 0 ? filtered : fallback;
}
function scopeGuardValidationItems(items, requirementText) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return items;
    }
    const filtered = items.filter((item) => !/首页|任务详情页|UI|页面|视觉/i.test(item));
    return filtered.length > 0 ? filtered : ["build / typecheck 不报错", "验证结果只引用监督编排链路相关命令与文件变更"];
}
function scopeGuardSecretarySummary(summary, requirementText, prior) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return summary;
    }
    const fallbackFiles = prior?.relevantFiles ?? [];
    return {
        ...summary,
        mustDo: scopeGuardTaskLikeItems(summary.mustDo, requirementText, prior?.mustDo ?? []),
        optional: scopeGuardTaskLikeItems(summary.optional, requirementText, prior?.optional ?? []),
        conflicts: scopeGuardTaskLikeItems(summary.conflicts, requirementText, prior?.conflicts ?? []),
        decisionNotes: scopeGuardTaskLikeItems(summary.decisionNotes, requirementText, prior?.decisionNotes ?? []),
        relevantFiles: scopeGuardRelevantFiles(summary.relevantFiles, requirementText, fallbackFiles),
    };
}
function scopeGuardFinalizerOutput(output, requirementText, summary, context) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return output;
    }
    return {
        ...output,
        adoptedChanges: scopeGuardTaskLikeItems(output.adoptedChanges, requirementText, summary.mustDo),
        rejectedChanges: scopeGuardTaskLikeItems(output.rejectedChanges, requirementText),
        finalOrder: scopeGuardTaskLikeItems(output.finalOrder, requirementText, context.plan.steps.map((step) => step.title)),
        validationChecklist: scopeGuardValidationItems(output.validationChecklist, requirementText),
    };
}
function scopeGuardFinalPlan(plan, requirementText, context, finalizerOutput) {
    if (!isHarnessScopedRequirement(requirementText)) {
        return plan;
    }
    const fallbackSteps = context.plan.steps;
    const executionSteps = plan.executionSteps.filter((step) => !/(apps\/web|页面|前端|UI|视觉|样式|layout|globals\.css)/i.test(`${step.title} ${step.description}`));
    return {
        ...plan,
        executionSteps: executionSteps.length > 0 ? executionSteps : fallbackSteps,
        adoptedChanges: scopeGuardTaskLikeItems(plan.adoptedChanges, requirementText, finalizerOutput.adoptedChanges),
        rejectedChanges: scopeGuardTaskLikeItems(plan.rejectedChanges, requirementText, finalizerOutput.rejectedChanges),
        finalOrder: scopeGuardTaskLikeItems(plan.finalOrder, requirementText, finalizerOutput.finalOrder),
        validationChecklist: scopeGuardValidationItems(plan.validationChecklist, requirementText),
        acceptanceCriteria: scopeGuardValidationItems(plan.acceptanceCriteria, requirementText),
    };
}
//# sourceMappingURL=configurable-cli-stage.adapters.js.map