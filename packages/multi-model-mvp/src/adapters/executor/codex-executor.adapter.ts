// @ts-nocheck
import { summarizeText } from "../../../../core/src";
import { CliExecutionError, buildCodexCliEnv, runCodexCliPrompt, commandExists } from "../cli-utils";
import { collectChangedFiles, collectTouchedWorkspaceFiles, snapshotWorkspaceFiles, } from "./changed-files";
const CODEX_REPORT_ONLY_TIMEOUT_MS = 300_000;
const CODEX_WORKSPACE_WRITE_INACTIVITY_TIMEOUT_MS = 1_200_000;
export class CodexExecutorAdapter {
    config;
    options;
    key;
    label;
    available = true;
    availability = "real";
    modelName;
    constructor(config, options) {
        this.config = config;
        this.options = options;
        this.key = options?.key ?? "codex_executor";
        this.label = options?.label ?? "Codex Executor CLI";
        this.modelName = options?.modelName ?? "gpt-5";
    }
    async execute(context) {
        if (!await commandExists(this.config.command)) {
            throw new Error("Codex CLI command is not available.");
        }
        const selectedStage = context.executorRole === "fallback_executor"
            ? context.task.stageModelConfig.fallbackExecutor
            : context.task.stageModelConfig.executor;
        const requestedMode = selectedStage?.operatingMode ?? "agent";
        const mode = requestedMode === "plan" ? "report_only" : context.task.executorMode ?? this.options?.mode ?? "report_only";
        const workspaceRoot = context.task.workspaceRoot ?? this.config.cwd;
        const reasoningArgs = selectedStage?.reasoningLevel
            ? ["-c", `model_reasoning_effort="${selectedStage.reasoningLevel}"`]
            : [];
        const beforeSnapshot = mode === "workspace_write"
            ? await snapshotWorkspaceFiles(workspaceRoot)
            : null;
        const prompt = [
            "You are Codex executor.",
            requestedMode === "plan"
                ? "Stay in planning mode. Do not modify files. Produce an executor handoff report only."
                : mode === "workspace_write"
                    ? "Apply the final plan in the local repository, then report only changes that were actually written to disk."
                    : "Do not modify files. Review the final plan and produce an execution report as if you were the executor, including commands, change summary, and validation summary.",
            mode === "workspace_write"
                ? "Do not describe planned or attempted edits as completed. CHANGED_FILES must contain only files that were actually modified on disk. If writing is blocked or you cannot safely edit files, leave CHANGED_FILES empty and say that no changes were applied."
                : "Because this is report-only mode, leave CHANGED_FILES empty unless the workspace was actually changed before this run.",
            "Return plain text with exactly these sections:",
            "COMMANDS:",
            "CHANGED_FILES:",
            "CHANGE_SUMMARY:",
            "VALIDATION_SUMMARY:",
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
                "-m",
                this.modelName,
                ...reasoningArgs,
                "--sandbox",
                mode === "workspace_write" ? "workspace-write" : "read-only",
                "-C",
                workspaceRoot,
                "-",
            ],
        }, prompt, {
            env: buildCodexCliEnv(),
            timeoutMs: mode === "workspace_write" ? CODEX_WORKSPACE_WRITE_INACTIVITY_TIMEOUT_MS : CODEX_REPORT_ONLY_TIMEOUT_MS,
            timeoutMode: mode === "workspace_write" ? "inactivity" : "absolute",
            activityRoot: workspaceRoot,
            watchFileActivity: mode === "workspace_write",
        });
        const touchedChangedFiles = beforeSnapshot
            ? await collectTouchedWorkspaceFiles(workspaceRoot, beforeSnapshot)
            : [];
        if (!result.success) {
            throw new CliExecutionError(result.stderr || "Codex executor failed.", result);
        }
        const commands = extractListSection(result.stdout, "COMMANDS");
        const reportedChangedFiles = extractListSection(result.stdout, "CHANGED_FILES");
        const changeSummary = extractTextSection(result.stdout, "CHANGE_SUMMARY") || summarizeText(result.stdout, 280);
        const validationSummary = extractTextSection(result.stdout, "VALIDATION_SUMMARY") || "Codex executor returned no explicit validation summary.";
        const changedFiles = collectChangedFiles([
            ...reportedChangedFiles,
            ...touchedChangedFiles,
            result.stdout,
            result.stderr,
            changeSummary,
            validationSummary,
            ...commands,
        ]);
        return {
            commands: commands.length > 0 ? commands : ["codex exec --json --skip-git-repo-check ..."],
            logs: [result.stdout, result.stderr].filter(Boolean),
            stdoutTail: result.stdoutTail,
            stderrTail: result.stderrTail,
            lastActivityAt: result.lastActivityAt,
            changeSummary,
            validationSummary,
            result: {
                mode,
                provider: "codex_cli",
                changedFiles,
            },
        };
    }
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
        if (active && line.trim()) {
            results.push(line.trim());
        }
    }
    return results.join(" ").trim();
}
//# sourceMappingURL=codex-executor.adapter.js.map