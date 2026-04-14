// @ts-nocheck
import { GeminiApiProvider } from "@office-agent/gemini-api";
import { summarizeText } from "@office-agent/core";
import { DeterministicCriticAdapter, DeterministicFinalizerAdapter, DeterministicReviewerAdapter, DeterministicSecretaryAdapter, HeuristicPlannerAdapter, collectChangedFiles, } from "@office-agent/multi-model-mvp";
class GeminiStageAdapterBase {
    options;
    constructor(options) {
        this.options = options;
    }
    async requestText(prompt, preset = "standard", workspaceRoot) {
        const provider = new GeminiApiProvider({
            name: "gemini_api",
            enabled: true,
            tier: "cheap",
            capabilities: ["cheap_chat"],
            mode: "api",
            allowedDomains: [],
            headless: true,
            timeoutMs: 90_000,
            maxConcurrency: 2,
            rateLimitPerMinute: 60,
            defaultPreset: "standard",
            presets: {
                standard: {
                    reasoningIntensity: "medium",
                    costLevel: "low",
                    contextWindow: "medium",
                },
                expert: {
                    reasoningIntensity: "high",
                    costLevel: "medium",
                    contextWindow: "high",
                },
            },
            apiKey: process.env.GEMINI_API_KEY ?? "",
            model: this.options.model ?? process.env.GEMINI_API_MODEL ?? "gemini-flash-latest",
            workspaceRoot: workspaceRoot ?? this.options.workspaceRoot,
        });
        const request = {
            taskId: `mvp-${this.options.key}`,
            taskType: "CODING",
            prompt,
            inputSummary: summarizeText(prompt, 240),
            execution: {
                role: "zhongshu_drafter",
                preset,
                timeoutMs: preset === "expert" ? 120_000 : 90_000,
            },
        };
        const handle = await provider.sendPrompt(request);
        const completion = await provider.waitForCompletion(handle);
        const answer = await provider.extractAnswer(completion);
        return answer.outputText.trim();
    }
    async requestJson(prompt, preset = "standard", workspaceRoot) {
        const text = await this.requestText(prompt, preset, workspaceRoot);
        return parseJsonResponse(text);
    }
}
export class GeminiApiPlannerAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = new HeuristicPlannerAdapter(options.key, options.label, "mock");
    }
    async importPlan(input) {
        return this.generateFromText(input.rawPlanText || input.requirementText, input.workspaceRoot);
    }
    async generatePlan(input) {
        return this.generateFromText(input.requirementText, input.workspaceRoot);
    }
    async generateFromText(text, workspaceRoot) {
        try {
            return normalizeStructuredPlan(await this.requestJson([
                "Return JSON only.",
                "You are the Planning stage in a local-first multi-model orchestration system.",
                "Generate a concise but executable structured plan.",
                "",
                "Required JSON shape:",
                '{"goal":"string","summary":"string","risks":["string"],"acceptanceCriteria":["string"],"rawText":"string","steps":[{"title":"string","description":"string","risks":["string"],"acceptanceCriteria":["string"],"requiresHumanConfirmation":false,"stepOrder":1}]}',
                "",
                "User requirement:",
                text,
            ].join("\n"), "expert", workspaceRoot));
        }
        catch {
            return this.fallback.generatePlan?.({ requirementText: text }) ?? this.fallback.importPlan({ requirementText: text, rawPlanText: text });
        }
    }
}
export class GeminiApiSecretaryAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = new DeterministicSecretaryAdapter(options.key, options.label, "mock");
    }
    async summarizePlan(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage.",
                "Compress the planning result into a structured handoff for later stages.",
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
            ].join("\n"), "expert");
            return normalizeSecretaryOutput(context.plan, output, context.task.requirementText);
        }
        catch {
            return this.fallback.summarizePlan(context);
        }
    }
    async summarizeCritic(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage after Critic Round 1.",
                "Only consume the prior secretary summary plus the critic structured output.",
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
            ].join("\n"), "expert");
            return normalizeSecretaryOutput(context.plan, output, context.task.requirementText, context.priorSummary);
        }
        catch {
            return this.fallback.summarizeCritic(context);
        }
    }
    async summarizeFallback(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Secretary stage building a fallback brief after executor failure.",
                "Keep only the minimum context needed for the fallback executor to continue.",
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
            ].join("\n"), "expert");
            return normalizeFallbackOutput(context.plan, context.failureReason, output);
        }
        catch {
            return this.fallback.summarizeFallback(context);
        }
    }
}
export class GeminiApiCriticAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = new DeterministicCriticAdapter(options.key, options.label, "mock");
    }
    async review(context) {
        try {
            const review = await this.requestJson([
                "Return JSON only.",
                "You are the Critic stage.",
                "Do not redesign the whole plan. Only point out risks, missing items, ordering issues, and compatibility concerns.",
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
            ].join("\n"), "expert");
            return normalizeCriticReview(review);
        }
        catch {
            return this.fallback.review(context);
        }
    }
}
export class GeminiApiFinalizerAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = new DeterministicFinalizerAdapter(options.key, options.label, "mock");
    }
    async finalize(context) {
        try {
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Finalizer stage.",
                "Base your output on secretary summary and optional critic review.",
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
            ].join("\n"), "expert");
            return normalizeFinalizerResult(context, output, context.task.requirementText);
        }
        catch {
            return this.fallback.finalize(context);
        }
    }
}
export class GeminiApiReviewerAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = new DeterministicReviewerAdapter(options.key, options.label, "mock");
    }
    async reviewExecution(context) {
        try {
            const review = await this.requestJson([
                "Return JSON only.",
                "You are the Reviewer stage after code execution.",
                "Judge whether the executor output appears complete enough to close the task.",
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
            ].join("\n"), "expert");
            return {
                approved: Boolean(review.approved),
                summary: summarizeText(review.summary || "Reviewer returned no summary.", 320),
                findings: Array.isArray(review.findings) ? review.findings.slice(0, 8).map((item) => summarizeText(item, 180)) : [],
                rawText: review.rawText ?? null,
            };
        }
        catch {
            return this.fallback.reviewExecution(context);
        }
    }
}
export class GeminiApiExecutorAdapter extends GeminiStageAdapterBase {
    available = true;
    availability = "real";
    key;
    label;
    fallback;
    constructor(options, fallback) {
        super(options);
        this.key = options.key;
        this.label = options.label;
        this.fallback = fallback;
    }
    async execute(context) {
        try {
            const modeNote = context.executorMode === "workspace_write"
                ? "You may use the available local tools to inspect directories and write files when absolutely necessary."
                : "Do not modify files. Produce an execution report only.";
            const output = await this.requestJson([
                "Return JSON only.",
                "You are the Executor stage.",
                modeNote,
                "Prefer concise logs. Never invent shell success you did not actually perform.",
                "",
                "Required JSON shape:",
                '{"commands":["string"],"logs":["string"],"changeSummary":"string","validationSummary":"string","result":{"success":true,"changedFiles":["string"]}}',
                "",
                `Executor role: ${context.executorRole}`,
                `Attempt number: ${context.attemptNumber}`,
                `Execution mode: ${context.executorMode}`,
                "",
                "Compressed context:",
                context.compressedContext,
                "",
                "Execution brief JSON:",
                JSON.stringify(context.executionBrief),
                "",
                "Fallback brief JSON:",
                JSON.stringify(context.fallbackBrief ?? null),
            ].join("\n"), context.executorMode === "workspace_write" ? "expert" : "standard");
            return normalizeExecutionResult(output, context);
        }
        catch {
            return this.fallback.execute(context);
        }
    }
}
function parseJsonResponse(text) {
    const trimmed = text.trim();
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    const candidate = (fenced ?? trimmed).trim();
    return JSON.parse(candidate);
}
function normalizeStringArray(value, fallback = []) {
    if (!Array.isArray(value)) {
        return fallback;
    }
    return [...new Set(value.map((item) => String(item).trim()).filter(Boolean))];
}
function normalizeStructuredPlan(value) {
    const steps = Array.isArray(value.steps) && value.steps.length > 0
        ? value.steps.map((step, index) => ({
            title: String(step?.title ?? `Step ${index + 1}`),
            description: String(step?.description ?? ""),
            risks: normalizeStringArray(step?.risks),
            acceptanceCriteria: normalizeStringArray(step?.acceptanceCriteria),
            requiresHumanConfirmation: Boolean(step?.requiresHumanConfirmation),
            stepOrder: Number(step?.stepOrder ?? index + 1),
        }))
        : [{
                title: "Read the requirement",
                description: String(value.summary ?? value.goal ?? value.rawText ?? ""),
                risks: normalizeStringArray(value.risks),
                acceptanceCriteria: normalizeStringArray(value.acceptanceCriteria),
                requiresHumanConfirmation: false,
                stepOrder: 1,
            }];
    return {
        goal: String(value.goal ?? value.summary ?? value.rawText ?? "Deliver the requested task."),
        summary: String(value.summary ?? value.goal ?? ""),
        risks: normalizeStringArray(value.risks),
        acceptanceCriteria: normalizeStringArray(value.acceptanceCriteria),
        rawText: String(value.rawText ?? value.summary ?? value.goal ?? ""),
        steps,
    };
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
                "# Finalizer Output",
                "",
                "## Adopted Changes",
                ...adoptedChanges.map((item) => `- ${item}`),
                "",
                "## Final Order",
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
                "# Final Execution Plan",
                "",
                "## Goal",
                String(value.goal ?? context.plan.goal),
                "",
                "## Final Order",
                ...finalOrder.map((item, index) => `${index + 1}. ${item}`),
            ].join("\n"),
    };
}
function normalizeExecutionBrief(value, plan, summary, requirementText) {
    const goal = String(value?.goal ?? plan.goal);
    const constraints = normalizeStringArray(value?.constraints, [
        "Do not automatically switch models.",
        "Prefer secretary summaries over full raw discussion history.",
        "Preserve logs, events, and validation output.",
    ]);
    const relevantFiles = normalizeStringArray(value?.relevantFiles, summary.relevantFiles);
    const tasks = normalizeStringArray(value?.tasks, ("executionSteps" in plan ? plan.executionSteps : plan.steps).map((step) => `${step.title}: ${summarizeText(step.description, 180)}`));
    const validation = normalizeStringArray(value?.validation, "validationChecklist" in plan ? plan.validationChecklist : plan.acceptanceCriteria);
    const stopConditions = normalizeStringArray(value?.stopConditions, [
        "If requirements conflict with the current brief.",
        "If safe repository inspection is insufficient for a confident change.",
        "If repeated failure indicates fallback handoff is needed.",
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
                "# Execution Brief",
                "",
                "## Goal",
                goal,
                "",
                "## Constraints",
                ...constraints.map((item) => `- ${item}`),
                "",
                "## Relevant Files",
                ...guardedRelevantFiles.map((item) => `- ${item}`),
                "",
                "## Tasks",
                ...guardedTasks.map((item) => `- ${item}`),
                "",
                "## Validation",
                ...guardedValidation.map((item) => `- ${item}`),
                "",
                "## Stop Conditions",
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
    const brief = {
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
                "# Fallback Brief",
                "",
                "## Current Goal",
                currentGoal,
                "",
                "## Remaining Tasks",
                ...remainingTasks.map((item) => `- ${item}`),
                "",
                "## Failure Reason",
                String(value?.failureReason ?? failureReason),
            ].join("\n"),
    };
    return brief;
}
function normalizeExecutionResult(value, context) {
    const commands = normalizeStringArray(value.commands, ["gemini_api.generateContent"]);
    const logs = normalizeStringArray(value.logs, [`Executor role=${context.executorRole}`, `Attempt=${context.attemptNumber}`]);
    const changeSummary = String(value.changeSummary ?? "Gemini executor completed the requested execution pass.");
    const validationSummary = String(value.validationSummary ?? "Gemini executor returned no explicit validation summary.");
    const result = typeof value.result === "object" && value.result ? value.result : {};
    const changedFiles = collectChangedFiles([
        ...commands,
        ...logs,
        changeSummary,
        validationSummary,
        ...(Array.isArray(result.changedFiles) ? result.changedFiles.filter((item) => typeof item === "string") : []),
    ]);
    return {
        commands,
        logs,
        changeSummary,
        validationSummary,
        result: {
            ...result,
            provider: "gemini_api",
            mode: context.executorMode,
            changedFiles,
        },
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
//# sourceMappingURL=gemini-api-stage.adapters.js.map