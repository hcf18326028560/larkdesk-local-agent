// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { prepareGeminiCliRuntime, runPlainCliPrompt, commandExists } from "../cli-utils";
export class GeminiCliDiscussionAdapter {
    config;
    key = "gemini";
    label = "Gemini CLI";
    available;
    constructor(config) {
        this.config = config;
        this.available = true;
    }
    async discuss(context) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Gemini CLI command is not available.");
        }
        const runtime = await prepareGeminiCliRuntime(this.config.cwd, this.config.args ?? []);
        const prompt = buildDiscussionPrompt("Gemini", context);
        const result = await runPlainCliPrompt({
            ...this.config,
            args: [...runtime.args, "--approval-mode", "plan", "--output-format", "text", "-p", prompt],
        }, "", {
            env: runtime.env,
            timeoutMs: 120_000,
        });
        if (!result.success) {
            throw new Error(result.stderr || "Gemini CLI discussion failed.");
        }
        return parseDiscussionOutput("Gemini", result.stdout);
    }
}
export class MockGeminiDiscussionAdapter {
    key = "gemini";
    label = "Gemini";
    available = true;
    async discuss(context) {
        return [
            {
                messageType: "support",
                stance: "supportive",
                content: `Gemini 认可当前总计划的主链路，当前 round=${context.round}，并认为结构化计划适合后续讨论。`,
                summary: "Gemini 支持当前主链路。",
            },
            {
                messageType: "risk",
                stance: "cautious",
                content: "Gemini 关注计划导入格式、上下文膨胀和最终执行计划收敛质量。",
                summary: "Gemini 提醒控制计划格式和上下文长度。",
            },
            {
                messageType: "suggestion",
                stance: "constructive",
                content: "Gemini 建议保留 timeline、人工确认节点和最终结果页的可追踪展示。",
                summary: "Gemini 建议强化可观测性。",
            },
        ];
    }
}
export class GeminiApiDiscussionAdapter extends MockGeminiDiscussionAdapter {
    available = false;
    async discuss(_context) {
        throw new Error("Gemini API adapter is not wired in this MVP. Use the CLI adapter or mock adapter.");
    }
}
function buildDiscussionPrompt(modelName, context) {
    const roundInstruction = context.round <= 1
        ? "这是首轮讨论。请基于当前计划给出你支持的部分、最关键风险、以及一条最值得推进的修改建议。"
        : "这不是首轮讨论。请明确回应上一轮其他模型的建议或风险，判断哪些合理、哪些需要修正，并给出你的收敛建议。至少在内容里点名一次其他模型（Gemini CLI、Codex GPT-5.4 CLI、Claude CLI）并说明你是支持、质疑还是整合其观点。";
    return [
        `你是 ${modelName}，现在参与多模型执行计划讨论。`,
        "请用简体中文输出内容，但保留英文前缀关键字。",
        "请基于压缩后的上下文输出恰好 3 行，每行一个条目，格式必须严格如下：",
        "SUPPORT: ...",
        "RISK: ...",
        "SUGGESTION: ...",
        "不要输出其他前言、解释或 Markdown 标题。",
        roundInstruction,
        "",
        context.compressedContext,
    ].join("\n");
}
function parseDiscussionOutput(label, output) {
    const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const mapped = [];
    for (const line of lines) {
        if (line.startsWith("SUPPORT:")) {
            const content = line.slice("SUPPORT:".length).trim();
            mapped.push({
                messageType: "support",
                stance: "supportive",
                content,
                summary: summarizeText(content, 120),
            });
            continue;
        }
        if (line.startsWith("RISK:")) {
            const content = line.slice("RISK:".length).trim();
            mapped.push({
                messageType: "risk",
                stance: "cautious",
                content,
                summary: summarizeText(content, 120),
            });
            continue;
        }
        if (line.startsWith("SUGGESTION:")) {
            const content = line.slice("SUGGESTION:".length).trim();
            mapped.push({
                messageType: "suggestion",
                stance: "constructive",
                content,
                summary: summarizeText(content, 120),
            });
        }
    }
    if (mapped.length > 0) {
        return mapped;
    }
    return [
        {
            messageType: "suggestion",
            stance: "fallback",
            content: output.trim(),
            summary: summarizeText(output, 120),
        },
    ];
}
//# sourceMappingURL=gemini.adapter.js.map