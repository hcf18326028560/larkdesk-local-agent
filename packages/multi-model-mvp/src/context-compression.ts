// @ts-nocheck
import { summarizeText } from "../../core/src";
export function compressPlanningRequirement(requirementText, maxChars = 2_400) {
    const original = requirementText.trim();
    const compressed = summarizeText(original, maxChars);
    return {
        text: ["## Requirement", compressed].join("\n"),
        report: buildReport(original, compressed),
    };
}
export function compressDiscussionContext(input) {
    const original = JSON.stringify({
        requirement: input.task.requirementText,
        plan: input.plan,
        priorMessages: input.priorMessages,
        secretarySummary: input.secretarySummary,
        executionBrief: input.executionBrief,
    });
    const previousRoundMessages = input.priorMessages.filter((message) => message.round === input.round - 1);
    const olderMessages = input.priorMessages.filter((message) => message.round < input.round - 1);
    const compressed = [
        "## 当前目标",
        summarizeText(input.plan.goal, 280),
        "",
        "## 秘书摘要",
        input.secretarySummary
            ? [
                `必须完成：${input.secretarySummary.mustDo.join("；") || "无"}`,
                `风险：${input.secretarySummary.risks.join("；") || "无"}`,
                `相关文件：${input.secretarySummary.relevantFiles.join("；") || "无"}`,
            ].join("\n")
            : "暂无",
        "",
        "## 执行简报",
        input.executionBrief
            ? [
                `执行任务：${input.executionBrief.tasks.join("；") || "无"}`,
                `验证项：${input.executionBrief.validation.join("；") || "无"}`,
            ].join("\n")
            : "暂无",
        "",
        "## 上一轮讨论",
        ...previousRoundMessages.map((message) => `- ${message.role}/${message.providerLabel}/${message.messageType}: ${summarizeText(message.summary ?? message.content, 140)}`),
        "",
        olderMessages.length
            ? [
                "## 更早轮次",
                ...olderMessages.slice(-6).map((message) => `- round ${message.round} ${message.role}/${message.providerLabel}: ${summarizeText(message.summary ?? message.content, 100)}`),
            ].join("\n")
            : "## 更早轮次\n- 无",
        "",
        "## 压缩规则",
        "- 默认只向下游传秘书摘要和结构化 brief。",
        "- 原始长文本折叠保存，不作为下一阶段默认输入。",
    ].join("\n");
    return {
        text: compressed,
        report: buildReport(original, compressed),
    };
}
export function compressExecutionContext(input) {
    const original = JSON.stringify({
        requirement: input.task.requirementText,
        finalPlan: input.finalPlan,
        executionBrief: input.executionBrief,
        fallbackBrief: input.fallbackBrief,
        events: input.task.events.slice(-20).map((event) => ({
            type: event.type,
            stage: event.stage,
            title: event.title,
            detail: summarizeText(event.detail ?? "", 240),
        })),
    });
    const compressed = [
        "## 当前目标",
        summarizeText(input.finalPlan.goal, 280),
        "",
        "## 最终执行顺序",
        ...input.finalPlan.finalOrder.map((item, index) => `${index + 1}. ${summarizeText(item, 140)}`),
        "",
        "## 执行简报",
        ...input.executionBrief.tasks.map((item) => `- ${summarizeText(item, 180)}`),
        "",
        "## 验证项",
        ...input.executionBrief.validation.map((item) => `- ${summarizeText(item, 140)}`),
        "",
        input.fallbackBrief
            ? [
                "## 回退交接",
                `失败原因：${summarizeText(input.fallbackBrief.failureReason, 160)}`,
                ...input.fallbackBrief.remainingTasks.map((item) => `- ${summarizeText(item, 140)}`),
            ].join("\n")
            : "## 回退交接\n- 无",
    ].join("\n");
    return {
        text: compressed,
        report: buildReport(original, compressed),
    };
}
function buildReport(original, compressed) {
    return {
        originalChars: original.length,
        compressedChars: compressed.length,
        estimatedOriginalTokens: estimateTokens(original),
        estimatedCompressedTokens: estimateTokens(compressed),
    };
}
function estimateTokens(text) {
    return Math.max(1, Math.ceil(text.length / 4));
}
//# sourceMappingURL=context-compression.js.map