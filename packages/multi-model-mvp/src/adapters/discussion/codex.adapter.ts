// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { buildCodexCliEnv, runCodexCliPrompt, commandExists } from "../cli-utils";
export class CodexCliDiscussionAdapter {
    config;
    key = "codex_gpt54";
    label = "Codex GPT-5.4 CLI";
    available = true;
    constructor(config) {
        this.config = config;
    }
    async discuss(context) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Codex CLI command is not available.");
        }
        const roundInstruction = context.round <= 1
            ? "这是首轮讨论。请围绕计划本身提出支持点、关键风险和一条最重要的修改建议。"
            : "这不是首轮讨论。请明确回应上一轮其他模型的观点，判断哪些建议合理、哪些风险被夸大、哪些内容应该合并进最终计划。至少点名一次其他模型（Gemini CLI、Codex GPT-5.4 CLI、Claude CLI）并说明你的态度。";
        const prompt = [
            "你是 Codex GPT-5.4，正在参与多模型执行计划讨论。",
            "请用简体中文输出内容，但保留英文前缀关键字。",
            "严格只返回 3 行，不要输出其他内容：",
            "SUPPORT: ...",
            "RISK: ...",
            "SUGGESTION: ...",
            roundInstruction,
            "",
            context.compressedContext,
        ].join("\n");
        const result = await runCodexCliPrompt({
            ...this.config,
            args: [
                "exec",
                "--ephemeral",
                ...((this.config.args ?? []).filter(Boolean)),
                "--json",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "-C",
                this.config.cwd,
                "-",
            ],
        }, prompt, {
            env: buildCodexCliEnv(),
            timeoutMs: 120_000,
        });
        if (!result.success) {
            throw new Error(result.stderr || "Codex CLI discussion failed.");
        }
        return parseDiscussionOutput(result.stdout);
    }
}
export class MockCodexDiscussionAdapter {
    key = "codex_gpt54";
    label = "Codex GPT-5.4";
    available = true;
    async discuss(context) {
        return [
            {
                messageType: "support",
                stance: "supportive",
                content: `Codex 认可分层架构，当前 round=${context.round}，adapter 和状态机边界清晰。`,
                summary: "Codex 支持模块边界清晰的架构。",
            },
            {
                messageType: "risk",
                stance: "cautious",
                content: "Codex 关注 executor 默认行为过于激进时可能误改仓库，需要安全模式。",
                summary: "Codex 提醒执行器默认应安全。",
            },
            {
                messageType: "suggestion",
                stance: "constructive",
                content: "Codex 建议把真实执行默认设为 report-only，并用环境变量切换到 workspace-write。",
                summary: "Codex 建议默认 report-only。",
            },
        ];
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
//# sourceMappingURL=codex.adapter.js.map