// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { runPlainCliPrompt, commandExists } from "../cli-utils";
export class ClaudeCliDiscussionAdapter {
    config;
    key = "openai_gpt54";
    label = "Claude CLI";
    available = true;
    constructor(config) {
        this.config = config;
    }
    async discuss(context) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Claude CLI command is not available.");
        }
        const roundInstruction = context.round <= 1
            ? "这是首轮讨论。请聚焦计划是否完整、风险是否充分、建议是否可执行。"
            : "这不是首轮讨论。请明确回应上一轮其他模型的建议，判断哪些观点值得采纳、哪些需要收缩，并给出更适合最终定稿的合并意见。至少点名一次其他模型（Gemini CLI、Codex GPT-5.4 CLI、Claude CLI）并说明你为何同意或不同意。";
        const prompt = [
            "你是 Claude CLI，当前参与多模型执行计划讨论。",
            "请用简体中文输出内容，但保留英文前缀关键字。",
            "请严格输出恰好 3 行：",
            "SUPPORT: ...",
            "RISK: ...",
            "SUGGESTION: ...",
            "不要输出其他说明。",
            roundInstruction,
            "",
            context.compressedContext,
        ].join("\n");
        const result = await runPlainCliPrompt({
            ...this.config,
            args: [...(this.config.args ?? []), "-p", "--output-format", "text", "--permission-mode", "plan", prompt],
        }, "", { timeoutMs: 120_000 });
        if (!result.success) {
            throw new Error(result.stderr || "Claude CLI discussion failed.");
        }
        return parseDiscussionOutput(result.stdout);
    }
}
export class MockOpenAIGpt54DiscussionAdapter {
    key = "openai_gpt54";
    label = "Claude CLI";
    available = true;
    async discuss(context) {
        return [
            {
                messageType: "support",
                stance: "supportive",
                content: `Claude 认可把 planner / discussants / executor 分开封装，当前 round=${context.round}。`,
                summary: "Claude 支持解耦式 adapter 架构。",
            },
            {
                messageType: "risk",
                stance: "cautious",
                content: "Claude 关注讨论历史和计划文本过长时会造成 token 浪费，需要做压缩和摘要锚点。",
                summary: "Claude 提醒控制上下文膨胀。",
            },
            {
                messageType: "suggestion",
                stance: "constructive",
                content: "Claude 建议在每轮讨论前固定压缩计划、保留上一轮摘要、折叠更早轮次，以稳定 prompt 前缀。",
                summary: "Claude 建议固定压缩策略与稳定前缀。",
            },
        ];
    }
}
export class OpenAIGpt54ApiDiscussionAdapter extends MockOpenAIGpt54DiscussionAdapter {
    available = false;
    async discuss(_context) {
        throw new Error("OpenAI GPT-5.4 API adapter is not wired in this MVP. Use Claude CLI or mock adapter.");
    }
}
function parseDiscussionOutput(output) {
    const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const results = [];
    for (const line of lines) {
        if (line.startsWith("SUPPORT:")) {
            const content = line.slice("SUPPORT:".length).trim();
            results.push({ messageType: "support", stance: "supportive", content, summary: summarizeText(content, 120) });
        }
        else if (line.startsWith("RISK:")) {
            const content = line.slice("RISK:".length).trim();
            results.push({ messageType: "risk", stance: "cautious", content, summary: summarizeText(content, 120) });
        }
        else if (line.startsWith("SUGGESTION:")) {
            const content = line.slice("SUGGESTION:".length).trim();
            results.push({ messageType: "suggestion", stance: "constructive", content, summary: summarizeText(content, 120) });
        }
    }
    if (results.length > 0) {
        return results;
    }
    return [{ messageType: "suggestion", stance: "fallback", content: output.trim(), summary: summarizeText(output, 120) }];
}
//# sourceMappingURL=openai-gpt54.adapter.js.map