// @ts-nocheck
import { parseOpusPlan } from "../../parser/opus-plan-parser";
import { runPlainCliPrompt, commandExists } from "../cli-utils";
export class CopilotPlannerAdapter {
    config;
    key;
    label;
    available;
    availability = "real";
    modelName;
    constructor(config, options) {
        this.config = config;
        this.key = options?.key ?? "copilot_planner";
        this.label = options?.label ?? "Copilot CLI Planner";
        this.modelName = options?.modelName ?? "gpt-5.2-codex";
        this.available = true;
    }
    async importPlan(input) {
        return parseOpusPlan(input.rawPlanText || input.requirementText);
    }
    async generatePlan(input) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Copilot CLI command is not available.");
        }
        const stageSelection = input.stageSelection;
        const modeHint = stageSelection?.operatingMode === "plan" ? "/plan" : "";
        const reasoningHint = stageSelection?.reasoningLevel ? `推理强度偏好：${stageSelection.reasoningLevel}` : "";
        const prompt = [
            modeHint,
            "你是总体任务规划器，只输出结构化总体计划，不执行代码。",
            "请使用以下固定结构输出：",
            "## 总目标",
            "## 分步骤计划",
            "## 风险",
            "## 验收标准",
            "要求：步骤 4-8 条；每步简洁；优先输出可被外部系统读取的计划。",
            reasoningHint,
            "",
            "用户需求：",
            input.requirementText,
        ].join("\n");
        const result = await runPlainCliPrompt({
            ...this.config,
            cwd: input.workspaceRoot ?? this.config.cwd,
            args: [...(this.config.args ?? []), "-p", prompt, "--model", this.modelName, "--allow-all", "-s"],
        }, "", { timeoutMs: 120_000 });
        if (!result.success) {
            throw new Error(result.stderr || "Copilot planner generation failed.");
        }
        return parseOpusPlan(result.stdout);
    }
}
//# sourceMappingURL=copilot-planner.adapter.js.map