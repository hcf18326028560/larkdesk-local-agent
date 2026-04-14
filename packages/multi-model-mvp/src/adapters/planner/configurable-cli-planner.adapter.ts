// @ts-nocheck
import { parseOpusPlan } from "../../parser/opus-plan-parser";
import { buildCodexCliEnv, commandExists, prepareGeminiCliRuntime, runCodexCliPrompt, runPlainCliPrompt } from "../cli-utils";
const PLANNER_CLI_TIMEOUT_MS = 300_000;
export class CodexPlannerAdapter {
    key;
    label;
    config;
    modelName;
    available = true;
    availability = "real";
    constructor(key, label, config, modelName) {
        this.key = key;
        this.label = label;
        this.config = config;
        this.modelName = modelName;
    }
    async importPlan(input) {
        return parseOpusPlan(input.rawPlanText || input.requirementText);
    }
    async generatePlan(input) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Codex CLI command is not available.");
        }
        const reasoningArgs = input.stageSelection?.reasoningLevel
            ? ["-c", `model_reasoning_effort="${input.stageSelection.reasoningLevel}"`]
            : [];
        const prompt = [
            "You are a planning-only coding agent.",
            "Do not modify files. Produce a concise structured plan.",
            "Return markdown with exactly these sections:",
            "## 总目标",
            "## 分步骤计划",
            "## 风险",
            "## 验收标准",
            input.stageSelection?.operatingMode === "plan" ? "Stay in plan mode only." : "You may inspect and reason like an agent, but still output planning only.",
            "",
            input.requirementText,
        ].join("\n");
        const workspaceRoot = input.workspaceRoot ?? this.config.cwd;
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
                "-m",
                this.modelName,
                ...reasoningArgs,
                "-C",
                workspaceRoot,
                "-",
            ],
        }, prompt, {
            env: buildCodexCliEnv(),
            timeoutMs: PLANNER_CLI_TIMEOUT_MS,
        });
        if (!result.success) {
            throw new Error(result.stderr || "Codex planner generation failed.");
        }
        return parseOpusPlan(result.stdout);
    }
}
export class GeminiCliPlannerAdapter {
    key;
    label;
    config;
    modelName;
    available = true;
    availability = "real";
    constructor(key, label, config, modelName) {
        this.key = key;
        this.label = label;
        this.config = config;
        this.modelName = modelName;
    }
    async importPlan(input) {
        return parseOpusPlan(input.rawPlanText || input.requirementText);
    }
    async generatePlan(input) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Gemini CLI command is not available.");
        }
        const workspaceRoot = input.workspaceRoot ?? this.config.cwd;
        const runtime = await prepareGeminiCliRuntime(workspaceRoot, [
            "--model",
            this.modelName,
            ...(this.config.args ?? []),
        ]);
        const prompt = [
            input.stageSelection?.operatingMode === "plan" ? "/plan" : "",
            "你是一个只负责规划的代码智能体。",
            "不要直接修改文件，只输出结构化计划。",
            "请严格输出：",
            "## 总目标",
            "## 分步骤计划",
            "## 风险",
            "## 验收标准",
            input.stageSelection?.reasoningLevel ? `推理强度偏好：${input.stageSelection.reasoningLevel}` : "",
            "",
            input.requirementText,
        ].join("\n");
        const result = await runPlainCliPrompt({
            ...this.config,
            cwd: runtime.cwd,
            args: runtime.args,
        }, prompt, {
            env: runtime.env,
            timeoutMs: PLANNER_CLI_TIMEOUT_MS,
        });
        if (!result.success) {
            throw new Error(result.stderr || "Gemini planner generation failed.");
        }
        return parseOpusPlan(result.stdout);
    }
}
//# sourceMappingURL=configurable-cli-planner.adapter.js.map