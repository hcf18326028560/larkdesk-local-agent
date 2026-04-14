// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { parseOpusPlan } from "../../parser/opus-plan-parser";
import { synthesizeFinalPlan } from "../../synthesizer/final-plan-synthesizer";
export class HeuristicPlannerAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key, label, availability) {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async importPlan(input) {
        return parseOpusPlan(input.rawPlanText || input.requirementText);
    }
    async generatePlan(input) {
        const requirement = input.requirementText.trim();
        const short = summarizeText(requirement, 520);
        const requirementFocus = inferFocusAreas(requirement);
        const planSteps = buildHeuristicPlanSteps(requirementFocus);
        const harnessScoped = /harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirement);
        return {
            goal: short,
            summary: `围绕“${summarizeText(requirement, 120)}”产出一份可执行、可验证、与当前需求直接对齐的实施计划。`,
            risks: harnessScoped
                ? [
                    "需求范围较大时，执行器可能先改到低优先级区域",
                    "若计划未明确监督链路边界，容易漂移到无关 UI 或重构工作",
                    "如果验证标准不具体，后续 Reviewer 难以判断是否真正完成",
                ]
                : [
                    "需求范围较大时，执行器可能先改到低优先级区域",
                    "若计划未明确目标页面或组件，容易出现偏题修改",
                    "如果验证标准不具体，后续 Reviewer 难以判断是否真正完成",
                ],
            acceptanceCriteria: harnessScoped
                ? [
                    "计划明确需要修改的监督编排链路代码区域与边界",
                    "计划包含可执行步骤和可验证的验收项",
                    "执行阶段能基于该计划直接开展代码改动",
                ]
                : [
                    "计划明确目标页面、关键交互和需要修改的代码区域",
                    "计划包含可执行步骤和可验证的验收项",
                    "执行阶段能基于该计划直接开展代码改动",
                ],
            rawText: requirement,
            steps: planSteps,
        };
    }
}
export class DeterministicSecretaryAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key, label, availability) {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async summarizePlan(context) {
        const relevantFiles = inferRelevantFiles(context.task.requirementText);
        const mustDo = unique([
            ...context.plan.steps.slice(0, 5).map((step) => step.title),
            ...extractRequirementMustDos(context.task.requirementText),
        ]).slice(0, 6);
        const optional = unique([
            ...context.plan.steps.slice(5, 8).map((step) => step.title),
            ...extractOptionalItems(context.task.requirementText),
        ]).slice(0, 4);
        const summary = {
            mustDo,
            risks: unique(context.plan.risks.slice(0, 5)),
            optional,
            conflicts: extractConflicts(context.task.requirementText),
            openQuestions: [],
            relevantFiles,
            decisionNotes: [
                `${this.label} 负责输出结构化摘要而非长对话`,
                "执行与回退都优先消费秘书产物",
            ],
            rawSummary: context.plan.summary,
        };
        const executionBrief = buildExecutionBrief(context.plan.goal, summary, context.plan.acceptanceCriteria, context.plan.steps);
        return {
            summary,
            executionBrief,
            compactedContextSummary: buildCompactedSummary(summary, executionBrief),
        };
    }
    async summarizeCritic(context) {
        const critic = context.criticReview;
        const summary = {
            mustDo: unique([
                ...context.priorSummary.mustDo,
                ...(critic?.recommendedChanges ?? []).slice(0, 3),
            ]),
            risks: unique([...context.priorSummary.risks, ...(critic?.risks ?? [])]),
            optional: context.priorSummary.optional,
            conflicts: unique([...(context.priorSummary.conflicts ?? []), ...(critic?.missing ?? [])]),
            openQuestions: context.priorSummary.openQuestions,
            relevantFiles: context.priorSummary.relevantFiles,
            decisionNotes: unique([
                ...context.priorSummary.decisionNotes,
                critic?.topPriorityFix ? `优先修正：${critic.topPriorityFix}` : "",
            ]),
            rawSummary: critic?.rawText ?? context.priorSummary.rawSummary ?? null,
        };
        const executionBrief = buildExecutionBrief(context.plan.goal, summary, unique([...context.plan.acceptanceCriteria, ...(critic?.recommendedChanges ?? []).slice(0, 2)]), context.plan.steps);
        return {
            summary,
            executionBrief,
            compactedContextSummary: buildCompactedSummary(summary, executionBrief),
        };
    }
    async summarizeFallback(context) {
        const changedFiles = extractChangedFiles(context.failedRun);
        const summary = {
            mustDo: ["保留已完成改动", "避免重复尝试已失败命令", "优先检查失败点附近文件"],
            risks: [context.failureReason, "重复执行可能扩大改动面"],
            optional: ["在 fallback executor 中缩小改动范围"],
            conflicts: [],
            openQuestions: [],
            relevantFiles: unique([
                ...changedFiles,
                ...inferRelevantFiles(context.task.requirementText),
            ]),
            decisionNotes: ["fallback brief 只保留继续完成任务所需的最小上下文"],
            rawSummary: context.failureReason,
        };
        const fallbackBrief = buildFallbackBrief(context, summary, changedFiles);
        return {
            summary,
            fallbackBrief,
            compactedContextSummary: buildCompactedFallbackSummary(summary, fallbackBrief),
        };
    }
}
export class DeterministicCriticAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key, label, availability) {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async review(context) {
        const briefTasks = context.executionBrief.tasks.slice(0, 4);
        const likelyMissing = inferCriticMissing(context.task.requirementText, context.secretarySummary.relevantFiles);
        return {
            agree: unique([
                ...context.secretarySummary.mustDo.slice(0, 3),
                ...briefTasks.slice(0, 2),
            ]).slice(0, 4),
            risks: unique([
                ...context.plan.risks.slice(0, 3),
                "若 execution brief 不够具体，executor 容易误改或停滞",
            ]),
            missing: likelyMissing,
            recommendedChanges: inferCriticRecommendations(context.task.requirementText, context.executionBrief.relevantFiles),
            topPriorityFix: likelyMissing[0] ?? context.executionBrief.tasks[0] ?? context.plan.steps[0]?.title ?? "先修正当前计划中最关键的缺口",
            rawText: `${this.label} 聚焦当前任务的漏项、风险与执行顺序，建议先补齐最关键缺口再进入执行。`,
        };
    }
}
export class DeterministicFinalizerAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key, label, availability) {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async finalize(context) {
        const adoptedChanges = unique([
            ...context.secretarySummary.mustDo,
            ...(context.criticReview?.recommendedChanges ?? []),
        ]);
        const rejectedChanges = unique(context.secretarySummary.optional.slice(3));
        const finalOrder = unique([
            ...(context.criticReview?.topPriorityFix ? [context.criticReview.topPriorityFix] : []),
            ...context.plan.steps.map((step) => step.title),
            ...context.executionBrief.tasks,
        ]).slice(0, 8);
        const validationChecklist = unique([
            ...context.executionBrief.validation,
            ...context.plan.acceptanceCriteria,
            ...inferValidationHints(context.task.requirementText),
        ]);
        const rollbackNotes = [
            "优先回到最近一个稳定阶段重新生成 brief",
            "重新执行前先核对当前工作区已经存在的改动",
            "fallback executor 应先检查失败命令和已改文件",
        ];
        const finalizerOutput = {
            adoptedChanges,
            rejectedChanges,
            finalOrder,
            validationChecklist,
            rollbackNotes,
            markdown: [
                "# 定稿输出",
                "",
                "## 已采纳变更",
                ...adoptedChanges.map((item) => `- ${item}`),
                "",
                "## 最终执行顺序",
                ...finalOrder.map((item, index) => `${index + 1}. ${item}`),
                "",
                "## 验证清单",
                ...validationChecklist.map((item) => `- ${item}`),
                "",
                "## 回退说明",
                ...rollbackNotes.map((item) => `- ${item}`),
            ].join("\n"),
        };
        const finalPlan = synthesizeFinalPlan(context.plan, context.secretarySummary, context.criticReview, finalizerOutput);
        const executionBrief = buildExecutionBrief(finalPlan.goal, context.secretarySummary, validationChecklist, finalPlan.executionSteps);
        return {
            finalizerOutput,
            finalPlan,
            executionBrief,
        };
    }
}
export class DeterministicReviewerAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key, label, availability) {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async reviewExecution(context) {
        const missingSignals = [
            !context.latestRun.changeSummary?.trim() ? "缺少明确的 changeSummary，无法确认到底改了什么。" : "",
            !context.latestRun.validationSummary?.trim() ? "缺少明确的 validationSummary，无法确认执行后验证是否真实完成。" : "",
        ].filter(Boolean);
        const findings = unique([
            ...missingSignals,
            ...(context.validationSummary ? [context.validationSummary] : []),
            ...(context.latestRun.stdoutTail ? [summarizeText(context.latestRun.stdoutTail, 180)] : []),
            ...(context.latestRun.stderrTail ? [summarizeText(context.latestRun.stderrTail, 180)] : []),
        ]).filter(Boolean);
        const approved = context.latestRun.status === "completed" &&
            !context.task.error &&
            missingSignals.length === 0;
        return {
            approved,
            summary: approved
                ? `${this.label} 认为本次执行已经完成，代码修改与验证摘要看起来可接受。`
                : `${this.label} 认为本次执行证据不足或仍有风险，建议回到 finalized 继续修改。`,
            findings: findings.length > 0 ? findings : ["未检测到额外 reviewer 发现，建议仍抽查关键页面与日志。"],
            rawText: context.executionSummary ?? context.validationSummary ?? null,
        };
    }
}
function buildExecutionBrief(goal, summary, validation, steps) {
    const tasks = steps.slice(0, 8).map((step) => `${step.title}: ${summarizeText(step.description, 180)}`);
    const constraints = unique([
        "不要自动更换阶段模型",
        "优先使用秘书摘要和 brief，避免传完整长历史",
        "保留事件、日志、状态切换和验证结果",
    ]);
    const stopConditions = [
        "遇到需求不一致或会破坏现有主链路",
        "需要超出当前 brief 的重大架构改写",
        "连续失败或长时间无进展，需要切换 fallback executor",
    ];
    const markdown = [
        "# 执行简报",
        "",
        "## 当前目标",
        goal,
        "",
        "## 约束条件",
        ...constraints.map((item) => `- ${item}`),
        "",
        "## 相关文件",
        ...summary.relevantFiles.map((item) => `- ${item}`),
        "",
        "## 执行任务",
        ...tasks.map((item) => `- ${item}`),
        "",
        "## 验证项",
        ...validation.map((item) => `- ${item}`),
        "",
        "## 停止条件",
        ...stopConditions.map((item) => `- ${item}`),
    ].join("\n");
    return {
        goal,
        constraints,
        relevantFiles: summary.relevantFiles,
        tasks,
        validation,
        stopConditions,
        markdown,
    };
}
function buildFallbackBrief(context, summary, changedFiles) {
    const remainingTasks = context.plan.executionSteps.slice(0, 6).map((step) => step.title);
    const currentRepoState = [
        `当前阶段：${context.task.currentStage}`,
        `当前执行器：${context.task.currentExecutorModel ?? context.task.selectedExecutorModel}`,
        `失败轮次：${context.failedRun.attemptNumber}`,
    ];
    const commandsAlreadyTried = context.failedRun.commands;
    const filesToInspectFirst = unique([...changedFiles, ...summary.relevantFiles]).slice(0, 8);
    const markdown = [
        "# 回退简报",
        "",
        "## 当前目标",
        context.plan.goal,
        "",
        "## 已有变更",
        ...(changedFiles.length ? changedFiles.map((item) => `- ${item}`) : ["- 暂无明确文件变更记录"]),
        "",
        "## 当前仓库状态",
        ...currentRepoState.map((item) => `- ${item}`),
        "",
        "## 剩余任务",
        ...remainingTasks.map((item) => `- ${item}`),
        "",
        "## 已尝试命令",
        ...(commandsAlreadyTried.length ? commandsAlreadyTried.map((item) => `- ${item}`) : ["- 暂无"]),
        "",
        "## 失败原因",
        context.failureReason,
        "",
        "## 待完成验证",
        ...context.plan.validationChecklist.map((item) => `- ${item}`),
        "",
        "## 优先检查文件",
        ...filesToInspectFirst.map((item) => `- ${item}`),
    ].join("\n");
    return {
        currentGoal: context.plan.goal,
        changedFiles,
        currentRepoState,
        remainingTasks,
        commandsAlreadyTried,
        failureReason: context.failureReason,
        validationToComplete: context.plan.validationChecklist,
        filesToInspectFirst,
        markdown,
    };
}
function buildCompactedSummary(summary, brief) {
    return [
        `must_do=${summary.mustDo.join(" | ")}`,
        `risks=${summary.risks.join(" | ")}`,
        `files=${summary.relevantFiles.join(" | ")}`,
        `tasks=${brief.tasks.join(" | ")}`,
    ].join("\n");
}
function buildCompactedFallbackSummary(summary, brief) {
    return [
        `must_do=${summary.mustDo.join(" | ")}`,
        `failure=${brief.failureReason}`,
        `changed=${brief.changedFiles.join(" | ")}`,
        `remaining=${brief.remainingTasks.join(" | ")}`,
    ].join("\n");
}
function inferRelevantFiles(requirement) {
    const files = [];
    if (/api|服务|route|server|后端/i.test(requirement)) {
        files.push("apps/server/src/mvp/routes.ts", "apps/server/src/mvp/schemas.ts");
    }
    if (/mvp|模型|调度|brief|secretary|finalizer|executor|harness|编排|监督|执行链路/i.test(requirement)) {
        files.push("packages/multi-model-mvp/src/service.ts", "packages/multi-model-mvp/src/types.ts", "packages/multi-model-mvp/src/adapters/stage/configurable-cli-stage.adapters.ts", "packages/multi-model-mvp/src/adapters/stage/structured-role.adapters.ts", "packages/multi-model-mvp/src/synthesizer/final-plan-synthesizer.ts");
    }
    if (/ui|页面|web|前端/i.test(requirement) && !/harness|编排|监督|执行链路/i.test(requirement)) {
        files.push("apps/web/app/page.tsx", "apps/web/components/create-task-form.tsx");
    }
    return unique(files);
}
function extractChangedFiles(run) {
    const resultFiles = Array.isArray(run.result?.changedFiles) ? run.result?.changedFiles : [];
    const logMatches = run.logs
        .flatMap((line) => line.match(/([A-Za-z0-9_./-]+\.(ts|tsx|md|json|prisma))/g) ?? []);
    return unique([...resultFiles, ...logMatches]);
}
function unique(items) {
    return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}
function makeStep(stepOrder, title, description) {
    return {
        stepOrder,
        title,
        description,
        risks: [],
        acceptanceCriteria: [],
        requiresHumanConfirmation: false,
    };
}
function inferFocusAreas(requirement) {
    const focus = [];
    if (/harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirement)) {
        focus.push("围绕当前需求直接涉及的监督编排链路完成最小实现与验证闭环");
    }
    if (/ui|页面|前端|工作台|layout|交互/i.test(requirement) && !/harness|编排|监督|执行链路/i.test(requirement)) {
        focus.push("定位并修改当前需求直接涉及的页面或交互");
    }
    if (/附件|图片|upload|上传/i.test(requirement)) {
        focus.push("补齐当前需求直接涉及的附件或上传能力");
    }
    if (/api|服务|route|server|后端/i.test(requirement)) {
        focus.push("修正当前需求直接涉及的后端接口或服务逻辑");
    }
    if (focus.length === 0) {
        focus.push("围绕当前需求完成最小实现与验证闭环");
    }
    return unique(focus);
}
function buildHeuristicPlanSteps(focusAreas) {
    return focusAreas.slice(0, 6).map((focus, index) => makeStep(index + 1, focus, `围绕“${focus}”完成需求分析、代码改动和验证闭环。`));
}
function extractRequirementMustDos(requirement) {
    const items = [];
    if (/复制.*id|copy.*id/i.test(requirement)) {
        items.push("补齐任务/线程 ID 复制交互");
    }
    if (/删除|soft delete/i.test(requirement)) {
        items.push("补齐任务或线程删除/软删除交互");
    }
    if (/\+/.test(requirement) || /高级配置|plan\/agent|reasoning/i.test(requirement)) {
        items.push("将高级阶段配置收进输入区的 + 面板");
    }
    if (/附件|图片|upload|上传/i.test(requirement)) {
        items.push("补齐附件/图片上传入口与预览占位");
    }
    return unique(items);
}
function extractOptionalItems(requirement) {
    const items = [];
    if (/响应式|移动端/i.test(requirement)) {
        items.push("补齐移动端/响应式细节");
    }
    if (/动画|过渡|折叠/i.test(requirement)) {
        items.push("优化侧栏折叠与交互动效");
    }
    return unique(items);
}
function extractConflicts(requirement) {
    const items = [];
    if (/不要伪造|真实.*用量/i.test(requirement)) {
        items.push("只能展示真实可获取的 provider 用量，不能用假数据占位");
    }
    if (/不要推倒重来|增量/i.test(requirement)) {
        items.push("需要保留现有主链路和现有组件结构，避免大面积重写");
    }
    return unique(items);
}
function inferCriticMissing(requirement, relevantFiles) {
    const missing = [];
    if (/ui|页面|前端/i.test(requirement) && !/harness|编排|监督|执行链路/i.test(requirement) && !relevantFiles.some((item) => item.includes("globals.css"))) {
        missing.push("需要补充全局样式或布局文件，否则 UI 变化可能不明显");
    }
    if (/删除|soft delete/i.test(requirement)) {
        missing.push("需要确认删除入口是否已有确认交互和后端对接");
    }
    if (/附件|图片|upload|上传/i.test(requirement)) {
        missing.push("需要确认上传入口即使后端未完全支持，也能先展示预览与状态占位");
    }
    if (/harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirement)) {
        missing.push("需要确保 final brief 只锚定监督编排链路相关文件与步骤，不引入 UI 页面改动");
    }
    if (missing.length === 0) {
        missing.push("需要确保执行步骤直接对应当前需求，而不是泛化成旧任务的架构整理项");
    }
    return unique(missing);
}
function inferCriticRecommendations(requirement, relevantFiles) {
    const changes = [];
    if (/harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirement)) {
        changes.push("把执行步骤限制在监督编排链路相关代码，不要扩展到 apps/web 或视觉层改动");
    }
    if (/ui|页面|前端/i.test(requirement) && !/harness|编排|监督|执行链路/i.test(requirement)) {
        changes.push("把执行步骤聚焦到当前需求直接涉及的页面和交互，不要扩展成整体改版");
    }
    if (relevantFiles.some((item) => item.includes("task-list"))) {
        changes.push("只补当前需求要求的任务列表交互与验收项");
    }
    if (/用量|billing|provider/i.test(requirement)) {
        changes.push("只补当前需求涉及的真实 provider 指标展示，不额外扩展信息架构");
    }
    return unique(changes.length > 0 ? changes : ["让最终执行稿直接对应当前任务目标，不要沿用历史架构模板"]);
}
function inferValidationHints(requirement) {
    const hints = ["build / typecheck 不报错"];
    if (/harness|编排|监督|执行链路|tool|工具系统|状态|记忆|可观测|恢复/i.test(requirement)) {
        hints.push("验证结果只引用监督编排链路相关命令与文件变更");
    }
    if (/ui|页面|前端/i.test(requirement) && !/harness|编排|监督|执行链路/i.test(requirement)) {
        hints.push("首页和任务详情页肉眼可见发生变化");
    }
    if (/复制.*id/i.test(requirement)) {
        hints.push("任务列表可直接复制 ID");
    }
    if (/\+/.test(requirement) || /高级配置/i.test(requirement)) {
        hints.push("输入区存在 + 面板并能展开高级阶段配置");
    }
    return unique(hints);
}
//# sourceMappingURL=structured-role.adapters.js.map