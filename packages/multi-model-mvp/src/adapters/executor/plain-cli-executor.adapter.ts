// @ts-nocheck
import { relative, sep } from "node:path";
import { summarizeText } from "../../../../core/src";
import { CliExecutionError, commandExists, prepareGeminiCliRuntime, runPlainCliPrompt, } from "../cli-utils";
import { collectChangedFiles, collectTouchedWorkspaceFiles, snapshotWorkspaceFiles, } from "./changed-files";
const REPORT_ONLY_TIMEOUT_MS = 300_000;
const WORKSPACE_WRITE_INACTIVITY_TIMEOUT_MS = 1_200_000;
export function resolvePlainCliExecutorTimeoutMs(workspaceWrite) {
    return workspaceWrite ? WORKSPACE_WRITE_INACTIVITY_TIMEOUT_MS : REPORT_ONLY_TIMEOUT_MS;
}
export function buildClaudeExecutorInvocation(input) {
    const baseArgs = input.config.args ?? [];
    return {
        config: {
            ...input.config,
            args: [
                ...baseArgs,
                ...appendArgIfMissing(baseArgs, "--bare"),
                "-p",
                ...appendArgIfMissing(baseArgs, "--verbose"),
                "--output-format",
                "stream-json",
                ...appendArgIfMissing(baseArgs, "--no-session-persistence"),
                "--permission-mode",
                input.workspaceWrite ? "acceptEdits" : "plan",
                "--allowedTools",
                "Bash,Edit,MultiEdit,Write,LS,Glob,Grep",
                ...(input.reasoningLevel ? ["--effort", input.reasoningLevel] : []),
                ...(input.modelName ? ["--model", input.modelName] : []),
                "--add-dir",
                input.workspaceRoot,
            ],
        },
        prompt: input.prompt,
        timeoutMs: resolvePlainCliExecutorTimeoutMs(input.workspaceWrite),
    };
}
function appendArgIfMissing(args, arg) {
    return args.includes(arg) ? [] : [arg];
}
export class PlainCliExecutorAdapter {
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
    async execute(context) {
        if (!await commandExists(this.options.config.command)) {
            throw new Error(`${this.options.label} CLI command is not available.`);
        }
        const selectedStage = context.executorRole === "fallback_executor"
            ? context.task.stageModelConfig.fallbackExecutor
            : context.task.stageModelConfig.executor;
        const requestedMode = selectedStage?.operatingMode ?? "agent";
        const mode = requestedMode === "plan" ? "report_only" : context.task.executorMode;
        const workspaceRoot = context.task.workspaceRoot ?? this.options.config.cwd;
        const prompt = buildExecutorPrompt(context, requestedMode, mode, workspaceRoot);
        const beforeSnapshot = mode === "workspace_write"
            ? await snapshotWorkspaceFiles(workspaceRoot)
            : null;
        const result = await this.runProviderPrompt(prompt, selectedStage?.reasoningLevel ?? "low", mode === "workspace_write", workspaceRoot);
        const touchedChangedFiles = beforeSnapshot
            ? await collectTouchedWorkspaceFiles(workspaceRoot, beforeSnapshot)
            : [];
        if (!result.success) {
            throw new CliExecutionError(result.stderr || `${this.options.label} executor failed.`, result);
        }
        const normalizedStdout = this.options.provider === "claude" ? extractClaudeStreamResult(result.stdout) : result.stdout;
        const commands = extractListSection(normalizedStdout, "COMMANDS");
        const reportedChangedFiles = extractListSection(normalizedStdout, "CHANGED_FILES")
            .map((filePath) => toRepoRelativePath(filePath, workspaceRoot));
        const changeSummary = extractTextSection(normalizedStdout, "CHANGE_SUMMARY") || summarizeText(normalizedStdout, 280);
        const validationSummary = extractTextSection(normalizedStdout, "VALIDATION_SUMMARY") || "Executor returned no explicit validation summary.";
        const changedFiles = collectChangedFiles([
            ...reportedChangedFiles,
            ...touchedChangedFiles,
        ]);
        return {
            commands: commands.length > 0 ? commands : [defaultCommandLabel(this.options.provider, this.options.modelName)],
            logs: [
                normalizedStdout,
                result.stderr,
                this.options.provider === "claude" ? summarizeClaudeStreamActivity(result.stdout) : null,
            ].filter((entry) => Boolean(entry)),
            stdoutTail: result.stdoutTail,
            stderrTail: result.stderrTail,
            lastActivityAt: result.lastActivityAt,
            changeSummary,
            validationSummary,
            result: {
                mode,
                provider: `${this.options.provider}_cli`,
                model: this.options.modelName ?? this.options.key,
                changedFiles,
            },
        };
    }
    async runProviderPrompt(prompt, reasoningLevel, workspaceWrite, workspaceRoot) {
        const timeoutMs = resolvePlainCliExecutorTimeoutMs(workspaceWrite);
        switch (this.options.provider) {
            case "gemini": {
                const runtime = await prepareGeminiCliRuntime(workspaceRoot, [
                    ...(this.options.config.args ?? []),
                    "--output-format",
                    "text",
                    "--approval-mode",
                    workspaceWrite ? "yolo" : "plan",
                    ...(this.options.modelName ? ["--model", this.options.modelName] : []),
                    "-p",
                    prompt,
                ]);
                return runPlainCliPrompt({
                    ...this.options.config,
                    cwd: runtime.cwd,
                    args: runtime.args,
                }, "", {
                    env: runtime.env,
                    timeoutMs,
                    timeoutMode: workspaceWrite ? "inactivity" : "absolute",
                    activityRoot: workspaceRoot,
                    watchFileActivity: workspaceWrite,
                });
            }
            case "claude": {
                const invocation = buildClaudeExecutorInvocation({
                    config: this.options.config,
                    modelName: this.options.modelName,
                    reasoningLevel,
                    workspaceWrite,
                    workspaceRoot,
                    prompt,
                });
                return runPlainCliPrompt(invocation.config, invocation.prompt, {
                    timeoutMs: invocation.timeoutMs,
                    timeoutMode: workspaceWrite ? "inactivity" : "absolute",
                    activityRoot: workspaceRoot,
                    watchFileActivity: workspaceWrite,
                    stdoutActivityFilter: isMeaningfulClaudeStreamActivity,
                });
            }
            case "copilot":
            default:
                return runPlainCliPrompt({
                    ...this.options.config,
                    args: [
                        ...(this.options.config.args ?? []),
                        "-p",
                        prompt,
                        "--model",
                        this.options.modelName ?? this.options.key,
                        "--output-format",
                        "text",
                        "--allow-all",
                        "--add-dir",
                        workspaceRoot,
                        ...(reasoningLevel ? ["--effort", reasoningLevel] : []),
                        "-s",
                    ],
                }, "", {
                    timeoutMs,
                    timeoutMode: workspaceWrite ? "inactivity" : "absolute",
                    activityRoot: workspaceRoot,
                    watchFileActivity: workspaceWrite,
                });
        }
    }
}
function buildExecutorPrompt(context, requestedMode, mode, workspaceRoot) {
    return [
        `You are the ${context.executorRole} stage in a staged multi-model coding orchestrator.`,
        requestedMode === "plan"
            ? "Stay in planning mode. Do not modify files. Produce an executor handoff report only."
            : mode === "workspace_write"
                ? "Apply the final plan in the local repository. You may edit files and run local validation commands when necessary. Report only changes that were actually written to disk."
                : "Do not modify files. Review the final plan and produce an execution report as if you were the executor.",
        mode === "workspace_write"
            ? "Do not describe planned or attempted edits as completed. CHANGED_FILES must contain only files that were actually modified on disk. If writing is blocked or you cannot safely edit files, leave CHANGED_FILES empty and say that no changes were applied."
            : "Because this is report-only mode, leave CHANGED_FILES empty unless the workspace was actually changed before this run.",
        "Use the current workspace only. Do not access external network resources.",
        `Repository root: ${workspaceRoot}`,
        "When editing files, edit files under the repository root above, not any temporary CLI runtime directory.",
        "Execution discipline:",
        "- Do not perform a broad repository audit before making progress.",
        "- Inspect only the files named in the brief first; avoid unrelated files unless a direct import/type error requires it.",
        "- The Read tool is intentionally unavailable to reduce token cost. Inspect files with Grep/Glob/LS or Bash using rg and small sed ranges.",
        "- Hard read budget: no cat of full files; no more than 120 lines per shell output; no more than 900 observed source lines before the first edit. If this is not enough, stop with a blocker in VALIDATION_SUMMARY.",
        "- Do not spawn subagents or run open-ended exploration.",
        "- Make the smallest safe implementation slice first, then validate that slice.",
        "- If you cannot make a real edit after inspecting 8 files, stop and return the required sections with CHANGED_FILES empty and a clear blocker in VALIDATION_SUMMARY.",
        "Return plain text with exactly these sections:",
        "COMMANDS:",
        "CHANGED_FILES:",
        "CHANGE_SUMMARY:",
        "VALIDATION_SUMMARY:",
        "",
        context.compressedContext,
    ].join("\n");
}
function extractListSection(output, name) {
    const lines = output.split(/\r?\n/);
    let active = false;
    const results = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === `${name}:`) {
            active = true;
            continue;
        }
        if (/^[A-Z_]+:$/.test(trimmed) && trimmed !== `${name}:`) {
            active = false;
        }
        if (active && trimmed) {
            results.push(trimmed.replace(/^[-*]\s*/, ""));
        }
    }
    return results;
}
function extractTextSection(output, name) {
    const lines = output.split(/\r?\n/);
    let active = false;
    const results = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === `${name}:`) {
            active = true;
            continue;
        }
        if (/^[A-Z_]+:$/.test(trimmed) && trimmed !== `${name}:`) {
            active = false;
        }
        if (active && trimmed) {
            results.push(trimmed);
        }
    }
    return results.join(" ").trim();
}
export function isMeaningfulClaudeStreamActivity(chunk) {
    let sawJsonLine = false;
    for (const line of chunk.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
            continue;
        }
        if (!trimmed.startsWith("{")) {
            return true;
        }
        try {
            JSON.parse(trimmed);
            sawJsonLine = true;
        }
        catch {
            return true;
        }
    }
    return sawJsonLine;
}
function toRepoRelativePath(filePath, workspaceRoot) {
    if (filePath.startsWith(workspaceRoot)) {
        return relative(workspaceRoot, filePath).split(sep).join("/");
    }
    return filePath;
}
function extractClaudeStreamResult(output) {
    const resultTexts = [];
    const assistantTexts = [];
    for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) {
            continue;
        }
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed.type === "result" && typeof parsed.result === "string") {
                resultTexts.push(parsed.result.trim());
                continue;
            }
            if (parsed.type === "assistant") {
                const message = parsed.message;
                if (!message || typeof message !== "object") {
                    continue;
                }
                const content = message.content;
                if (!Array.isArray(content)) {
                    continue;
                }
                for (const item of content) {
                    if (!item || typeof item !== "object") {
                        continue;
                    }
                    const block = item;
                    if (block.type === "text" && typeof block.text === "string") {
                        assistantTexts.push(block.text.trim());
                    }
                }
            }
        }
        catch {
            continue;
        }
    }
    return (resultTexts.join("\n\n") || assistantTexts.join("\n\n") || output).trim();
}
function summarizeClaudeStreamActivity(output) {
    let assistantMessages = 0;
    let toolUses = 0;
    let toolResults = 0;
    let finalDurationMs = null;
    for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) {
            continue;
        }
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed.type === "assistant") {
                assistantMessages += 1;
                const message = parsed.message;
                const content = message && typeof message === "object" ? message.content : null;
                if (Array.isArray(content)) {
                    for (const item of content) {
                        if (item && typeof item === "object" && item.type === "tool_use") {
                            toolUses += 1;
                        }
                    }
                }
            }
            else if (parsed.type === "user") {
                const message = parsed.message;
                const content = message && typeof message === "object" ? message.content : null;
                if (Array.isArray(content)) {
                    for (const item of content) {
                        if (item && typeof item === "object" && item.type === "tool_result") {
                            toolResults += 1;
                        }
                    }
                }
            }
            else if (parsed.type === "result" && typeof parsed.duration_ms === "number") {
                finalDurationMs = parsed.duration_ms;
            }
        }
        catch {
            continue;
        }
    }
    if (assistantMessages === 0 && toolUses === 0 && toolResults === 0 && finalDurationMs === null) {
        return null;
    }
    return [
        "[claude_stream_activity]",
        `assistant_messages=${assistantMessages}`,
        `tool_uses=${toolUses}`,
        `tool_results=${toolResults}`,
        finalDurationMs === null ? null : `duration_ms=${finalDurationMs}`,
    ].filter((entry) => Boolean(entry)).join("\n");
}
function defaultCommandLabel(provider, modelName) {
    switch (provider) {
        case "gemini":
            return `gemini --model ${modelName ?? "default"} -p <prompt>`;
        case "claude":
            return `claude -p --permission-mode acceptEdits <prompt>`;
        case "copilot":
        default:
            return `copilot -p <prompt> --model ${modelName ?? "default"}`;
    }
}
//# sourceMappingURL=plain-cli-executor.adapter.js.map