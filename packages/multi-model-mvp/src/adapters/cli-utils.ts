// @ts-nocheck
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareGeminiCliArgs, prepareGeminiCliEnv } from "../../../core/src";
export class CliExecutionError extends Error {
    result;
    constructor(message, result) {
        super(message);
        this.result = result;
        this.name = "CliExecutionError";
    }
}
export function buildCodexCliEnv(baseEnv = process.env) {
    const env = {
        ...baseEnv,
    };
    const runtimeHome = ensureCodexRuntimeHome(baseEnv);
    if (runtimeHome) {
        env.CODEX_HOME = runtimeHome;
    }
    if (!shouldUseCodexCustomOpenAiBaseUrl(env)) {
        delete env.OPENAI_BASE_URL;
    }
    if (!env.OPENAI_BASE_URL) {
        const configBaseUrl = readCodexOpenAiBaseUrl(baseEnv);
        if (configBaseUrl && shouldUseCodexCustomOpenAiBaseUrl({ ...env, OPENAI_BASE_URL: configBaseUrl })) {
            env.OPENAI_BASE_URL = configBaseUrl;
        }
    }
    return env;
}
export async function probeCodexCliAvailability(config, modelName = "gpt-5.4") {
    if (!await commandExists(config.command)) {
        return false;
    }
    const result = await runCodexCliPrompt({
        ...config,
        args: [
            "exec",
            "--ephemeral",
            ...((config.args ?? []).filter(Boolean)),
            "--json",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "-m",
            modelName,
            "-C",
            config.cwd,
            "-",
        ],
    }, "Reply with exactly: ok", {
        env: buildCodexCliEnv(),
        timeoutMs: 30_000,
        timeoutMode: "absolute",
    });
    return result.success && /\bok\b/i.test(result.stdout);
}
export async function probeCopilotCliAvailability(config, modelName = "gpt-4o") {
    if (!await commandExists(config.command)) {
        return false;
    }
    const result = await runPlainCliPrompt({
        ...config,
        args: [
            ...(config.args ?? []),
            "-p",
            "Reply with exactly: ok",
            "--model",
            modelName,
            "--allow-all",
            "-s",
        ],
    }, "", { timeoutMs: 30_000 });
    return result.success && /\bok\b/i.test(result.stdout);
}
export async function commandExists(command) {
    return new Promise((resolvePromise) => {
        const child = spawn("bash", ["-lc", `command -v ${command}`], { stdio: "ignore" });
        child.on("exit", (code) => resolvePromise(code === 0));
        child.on("error", () => resolvePromise(false));
    });
}
export async function runPlainCliPrompt(config, prompt, options) {
    const timeoutMs = options?.timeoutMs ?? 120_000;
    const timeoutMode = options?.timeoutMode ?? "absolute";
    const activityRoot = options?.activityRoot ?? config.cwd;
    const watchFileActivity = options?.watchFileActivity ?? false;
    const pollIntervalMs = options?.pollIntervalMs ?? 5_000;
    const latestWorkspaceMtime = watchFileActivity
        ? await getLatestWorkspaceMtime(activityRoot)
        : null;
    return new Promise((resolvePromise) => {
        const child = spawn(config.command, config.args ?? [], {
            cwd: config.cwd,
            env: options?.env,
            stdio: ["pipe", "pipe", "pipe"],
            detached: true,
        });
        let stdout = "";
        let stderr = "";
        let rawStderr = "";
        let settled = false;
        let lastActivityAt = Date.now();
        let lastObservedWorkspaceMtime = latestWorkspaceMtime ?? 0;
        let pollingWorkspace = false;
        const timeoutHandle = setInterval(() => {
            if (settled) {
                return;
            }
            const referenceTime = timeoutMode === "inactivity" ? lastActivityAt : startedAt;
            if (Date.now() - referenceTime <= timeoutMs) {
                return;
            }
            settled = true;
            terminateProcessTree(child.pid);
            resolvePromise({
                stdout,
                stderr: timeoutMode === "inactivity"
                    ? `${stderr}\nCLI execution timed out after ${Math.round(timeoutMs / 1000)}s without output or file changes.`
                    : `${stderr}\nCLI execution timed out after ${Math.round(timeoutMs / 1000)}s.`,
                stdoutTail: tailText(stdout),
                stderrTail: tailText(timeoutMode === "inactivity"
                    ? `${stderr}\nCLI execution timed out after ${Math.round(timeoutMs / 1000)}s without output or file changes.`
                    : `${stderr}\nCLI execution timed out after ${Math.round(timeoutMs / 1000)}s.`),
                lastActivityAt: new Date(lastActivityAt),
                success: false,
            });
        }, 1_000);
        const startedAt = Date.now();
        const activityPollHandle = watchFileActivity
            ? setInterval(async () => {
                if (settled || pollingWorkspace) {
                    return;
                }
                pollingWorkspace = true;
                try {
                    const currentWorkspaceMtime = await getLatestWorkspaceMtime(activityRoot);
                    if (currentWorkspaceMtime > lastObservedWorkspaceMtime) {
                        lastObservedWorkspaceMtime = currentWorkspaceMtime;
                        lastActivityAt = Date.now();
                    }
                }
                finally {
                    pollingWorkspace = false;
                }
            }, pollIntervalMs)
            : null;
        function finish(payload) {
            if (settled) {
                return;
            }
            settled = true;
            clearInterval(timeoutHandle);
            if (activityPollHandle) {
                clearInterval(activityPollHandle);
            }
            resolvePromise({
                ...payload,
                stdoutTail: payload.stdoutTail ?? tailText(payload.stdout),
                stderrTail: payload.stderrTail ?? tailText(payload.stderr),
                lastActivityAt: payload.lastActivityAt ?? new Date(lastActivityAt),
            });
        }
        function abortIfQuotaOrCapacityFailure() {
            // Only trust stderr for hard provider failures. stdout may contain source
            // code or model/tool text that mentions "quota" and would be a false kill.
            if (settled || !containsQuotaOrCapacityFailure(stderr)) {
                return;
            }
            terminateProcessTree(child.pid);
            finish({
                stdout: stdout.trim(),
                stderr: `${stderr}\nCLI quota/capacity failure detected; stopping current model so the orchestrator can use the configured fallback.`.trim(),
                success: false,
            });
        }
        child.stdout.on("data", (chunk) => {
            const text = chunk.toString();
            stdout += text;
            if (!options?.stdoutActivityFilter || options.stdoutActivityFilter(text)) {
                lastActivityAt = Date.now();
            }
            abortIfQuotaOrCapacityFailure();
        });
        child.stderr.on("data", (chunk) => {
            stderr += filterBenignCodexWarnings(chunk.toString());
            lastActivityAt = Date.now();
            abortIfQuotaOrCapacityFailure();
        });
        child.on("exit", (code) => {
            finish({
                stdout: stdout.trim(),
                stderr: stderr.trim(),
                success: code === 0,
            });
        });
        child.on("error", (error) => {
            finish({
                stdout: stdout.trim(),
                stderr: `${stderr}\n${error.message}`.trim(),
                success: false,
            });
        });
        if (prompt.length > 0) {
            child.stdin.write(prompt);
        }
        child.stdin.end();
    });
}
export async function runCodexCliPrompt(config, prompt, options) {
    const timeoutMs = options?.timeoutMs ?? 180_000;
    const timeoutMode = options?.timeoutMode ?? "absolute";
    const activityRoot = options?.activityRoot ?? config.cwd;
    const watchFileActivity = options?.watchFileActivity ?? false;
    const pollIntervalMs = options?.pollIntervalMs ?? 5_000;
    const latestWorkspaceMtime = watchFileActivity
        ? await getLatestWorkspaceMtime(activityRoot)
        : null;
    return new Promise((resolvePromise) => {
        const child = spawn(config.command, config.args ?? [], {
            cwd: config.cwd,
            env: options?.env,
            stdio: ["pipe", "pipe", "pipe"],
            detached: true,
        });
        let stdout = "";
        let stderr = "";
        let rawStderr = "";
        let pendingLine = "";
        const messages = [];
        const codexErrors = [];
        let settled = false;
        let lastActivityAt = Date.now();
        let lastObservedWorkspaceMtime = latestWorkspaceMtime ?? 0;
        let pollingWorkspace = false;
        const timeoutHandle = setInterval(() => {
            if (settled) {
                return;
            }
            const referenceTime = timeoutMode === "inactivity" ? lastActivityAt : startedAt;
            if (Date.now() - referenceTime <= timeoutMs) {
                return;
            }
            settled = true;
            terminateProcessTree(child.pid);
            resolvePromise({
                stdout: messages.join("\n\n").trim() || stdout.trim(),
                stderr: timeoutMode === "inactivity"
                    ? `${stderr}\nCodex CLI execution timed out after ${Math.round(timeoutMs / 1000)}s without output or file changes.`.trim()
                    : `${stderr}\nCodex CLI execution timed out after ${Math.round(timeoutMs / 1000)}s.`.trim(),
                stdoutTail: tailText(messages.join("\n\n").trim() || stdout.trim()),
                stderrTail: tailText(timeoutMode === "inactivity"
                    ? `${stderr}\nCodex CLI execution timed out after ${Math.round(timeoutMs / 1000)}s without output or file changes.`.trim()
                    : `${stderr}\nCodex CLI execution timed out after ${Math.round(timeoutMs / 1000)}s.`.trim()),
                lastActivityAt: new Date(lastActivityAt),
                success: false,
            });
        }, 1_000);
        const startedAt = Date.now();
        const activityPollHandle = watchFileActivity
            ? setInterval(async () => {
                if (settled || pollingWorkspace) {
                    return;
                }
                pollingWorkspace = true;
                try {
                    const currentWorkspaceMtime = await getLatestWorkspaceMtime(activityRoot);
                    if (currentWorkspaceMtime > lastObservedWorkspaceMtime) {
                        lastObservedWorkspaceMtime = currentWorkspaceMtime;
                        lastActivityAt = Date.now();
                    }
                }
                finally {
                    pollingWorkspace = false;
                }
            }, pollIntervalMs)
            : null;
        function finish(payload) {
            if (settled) {
                return;
            }
            settled = true;
            clearInterval(timeoutHandle);
            if (activityPollHandle) {
                clearInterval(activityPollHandle);
            }
            resolvePromise({
                ...payload,
                stdoutTail: payload.stdoutTail ?? tailText(payload.stdout),
                stderrTail: payload.stderrTail ?? tailText(payload.stderr),
                lastActivityAt: payload.lastActivityAt ?? new Date(lastActivityAt),
            });
        }
        function abortIfQuotaOrCapacityFailure() {
            const providerFailure = detectCodexProviderFailure(rawStderr, codexErrors, stdout);
            if (settled || !providerFailure) {
                return;
            }
            terminateProcessTree(child.pid);
            finish({
                stdout: (messages.join("\n\n").trim() || stdout.trim()),
                stderr: providerFailure,
                success: false,
            });
        }
        child.stdout.on("data", (chunk) => {
            const text = chunk.toString();
            stdout += text;
            lastActivityAt = Date.now();
            pendingLine += text;
            const lines = pendingLine.split("\n");
            pendingLine = lines.pop() ?? "";
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("{")) {
                    continue;
                }
                try {
                    const parsed = JSON.parse(trimmed);
                    if (parsed.type === "error" && typeof parsed.message === "string") {
                        codexErrors.push(parsed.message.trim());
                        abortIfQuotaOrCapacityFailure();
                        continue;
                    }
                    if (parsed.type === "turn.failed") {
                        const error = parsed.error;
                        if (error && typeof error === "object" && typeof error.message === "string") {
                            codexErrors.push(String(error.message).trim());
                            abortIfQuotaOrCapacityFailure();
                        }
                        continue;
                    }
                    if (parsed.type !== "item.completed" && parsed.type !== "item.started") {
                        continue;
                    }
                    const item = parsed.item;
                    if (!item || typeof item !== "object") {
                        continue;
                    }
                    const entry = item;
                    if (entry.type === "agent_message" && typeof entry.text === "string") {
                        messages.push(entry.text.trim());
                    }
                }
                catch {
                    continue;
                }
            }
            abortIfQuotaOrCapacityFailure();
        });
        child.stderr.on("data", (chunk) => {
            const text = chunk.toString();
            rawStderr += text;
            stderr += filterBenignCodexWarnings(text);
            lastActivityAt = Date.now();
            abortIfQuotaOrCapacityFailure();
        });
        child.on("exit", (code) => {
            finish({
                stdout: messages.join("\n\n").trim() || stdout.trim(),
                stderr: stderr.trim(),
                success: code === 0,
            });
        });
        child.on("error", (error) => {
            finish({
                stdout: messages.join("\n\n").trim() || stdout.trim(),
                stderr: `${stderr}\n${error.message}`.trim(),
                success: false,
            });
        });
        child.stdin.write(prompt);
        child.stdin.end();
    });
}
function terminateProcessTree(pid) {
    if (!pid) {
        return;
    }
    try {
        process.kill(-pid, "SIGTERM");
    }
    catch {
        try {
            process.kill(pid, "SIGTERM");
        }
        catch {
            return;
        }
    }
    setTimeout(() => {
        try {
            process.kill(-pid, "SIGKILL");
        }
        catch {
            try {
                process.kill(pid, "SIGKILL");
            }
            catch {
                // Process already exited.
            }
        }
    }, 5_000).unref();
}
function tailText(text, maxChars = 8_000) {
    const normalized = text.trim();
    if (normalized.length <= maxChars) {
        return normalized;
    }
    return normalized.slice(-maxChars);
}
function readCodexOpenAiBaseUrl(baseEnv) {
    const home = resolveCodexConfigHome(baseEnv);
    if (!home) {
        return null;
    }
    try {
        const configText = readFileSync(join(home, "config.toml"), "utf8");
        const matched = configText.match(/^\s*openai_base_url\s*=\s*"([^"]+)"\s*$/m);
        return matched?.[1]?.trim() || null;
    }
    catch {
        return null;
    }
}
function readCodexAuthMetadata(baseEnv) {
    const home = resolveCodexConfigHome(baseEnv);
    if (!home) {
        return {
            authMode: null,
            hasOpenAiApiKey: false,
        };
    }
    try {
        const auth = JSON.parse(readFileSync(join(home, "auth.json"), "utf8"));
        return {
            authMode: typeof auth.auth_mode === "string" ? auth.auth_mode.trim() : null,
            hasOpenAiApiKey: typeof auth.OPENAI_API_KEY === "string" && auth.OPENAI_API_KEY.trim().length > 0,
        };
    }
    catch {
        return {
            authMode: null,
            hasOpenAiApiKey: false,
        };
    }
}
function shouldUseCodexCustomOpenAiBaseUrl(baseEnv) {
    const auth = readCodexAuthMetadata(baseEnv);
    const hasEnvApiKey = typeof baseEnv.OPENAI_API_KEY === "string" && baseEnv.OPENAI_API_KEY.trim().length > 0;
    if (auth.authMode === "chatgpt" && !hasEnvApiKey && !auth.hasOpenAiApiKey) {
        return false;
    }
    return true;
}
function resolveCodexConfigHome(baseEnv) {
    const explicit = baseEnv.CODEX_HOME;
    if (explicit) {
        return explicit;
    }
    const home = baseEnv.HOME;
    if (!home) {
        return null;
    }
    return join(home, ".codex");
}
function ensureCodexRuntimeHome(baseEnv) {
    const home = baseEnv.HOME;
    if (!home) {
        return null;
    }
    const configHome = resolveCodexConfigHome({ ...baseEnv, CODEX_HOME: undefined });
    if (!configHome || !existsSync(configHome)) {
        return null;
    }
    const runtimeHome = join(home, ".codex-runtime");
    mkdirSync(runtimeHome, { recursive: true });
    mkdirSync(join(runtimeHome, "shell_snapshots"), { recursive: true });
    mkdirSync(join(runtimeHome, "log"), { recursive: true });
    mkdirSync(join(runtimeHome, "tmp"), { recursive: true });
    mirrorCodexRuntimeFile(configHome, runtimeHome, "auth.json");
    mirrorCodexRuntimeFile(configHome, runtimeHome, "config.toml");
    linkCodexRuntimeDir(configHome, runtimeHome, "skills");
    linkCodexRuntimeDir(configHome, runtimeHome, "prompts");
    linkCodexRuntimeDir(configHome, runtimeHome, "plugins");
    return runtimeHome;
}
function mirrorCodexRuntimeFile(sourceRoot, runtimeRoot, name) {
    const source = join(sourceRoot, name);
    if (!existsSync(source)) {
        return;
    }
    const target = join(runtimeRoot, name);
    cpSync(source, target, { force: true });
}
function linkCodexRuntimeDir(sourceRoot, runtimeRoot, name) {
    const source = join(sourceRoot, name);
    if (!existsSync(source)) {
        return;
    }
    const target = join(runtimeRoot, name);
    if (existsSync(target)) {
        return;
    }
    try {
        symlinkSync(source, target, "dir");
    }
    catch {
        mkdirSync(target, { recursive: true });
    }
}
function filterBenignCodexWarnings(stderr) {
    const lines = stderr
        .split(/\r?\n/)
        .filter((line) => line.length > 0)
        .filter((line) => !isBenignCodexWarning(line));
    return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}
function isBenignCodexWarning(line) {
    const normalized = line.toLowerCase();
    return normalized.includes("warn codex_core::shell_snapshot: failed to delete shell snapshot")
        || normalized.includes("warn codex_core::file_watcher: failed to unwatch");
}
function detectCodexProviderFailure(stderr, stdoutErrors = [], stdout = "") {
    const stderrMessage = normalizeProviderFailure(stderr);
    if (stderrMessage) {
        return stderrMessage;
    }
    for (const message of stdoutErrors) {
        const normalized = normalizeProviderFailure(message);
        if (normalized) {
            return normalized;
        }
    }
    const latestStdoutError = extractLatestCodexErrorMessage(stdout);
    const stdoutMessage = latestStdoutError ? normalizeProviderFailure(latestStdoutError) : null;
    if (stdoutMessage) {
        return stdoutMessage;
    }
    return null;
}
function extractLatestCodexErrorMessage(stdout) {
    if (!stdout.trim()) {
        return null;
    }
    const lines = stdout.split(/\r?\n/).reverse();
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) {
            continue;
        }
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed.type === "error" && typeof parsed.message === "string") {
                return parsed.message.trim();
            }
        }
        catch {
            continue;
        }
    }
    return null;
}
function containsQuotaOrCapacityFailure(text) {
    const normalized = text.toLowerCase();
    const explicitNeedles = [
        "quota",
        "rate limit",
        "ratelimit",
        "too many requests",
        "resource_exhausted",
        "model_capacity_exhausted",
        "no capacity available",
        "modelnotfound",
        "model not found",
        "requested entity was not found",
        "model unavailable",
        "not available",
    ];
    if (explicitNeedles.some((needle) => normalized.includes(needle))) {
        return true;
    }
    return [
        /\b(api|http|status|error)\s*[:=]?\s*429\b/,
        /\b429\s+(too many requests|quota|rate limit|resource_exhausted)\b/,
        /\b(api|http|status|error)\s*[:=]?\s*404\b.*\b(model|resource|entity)\b/,
        /\b404\b.*\b(model not found|modelnotfound|requested entity was not found)\b/,
    ].some((pattern) => pattern.test(normalized));
}
function normalizeProviderFailure(text) {
    const normalized = text.trim();
    if (!normalized) {
        return null;
    }
    if (containsAuthFailure(normalized)) {
        return normalized;
    }
    if (containsQuotaOrCapacityFailure(normalized)) {
        return `${normalized}\nCLI quota/capacity failure detected; stopping current model so the orchestrator can use the configured fallback.`.trim();
    }
    return null;
}
function containsAuthFailure(text) {
    const normalized = text.toLowerCase();
    return [
        "401 unauthorized",
        "incorrect api key",
        "invalid api key",
        "authentication",
        "auth",
        "unauthorized",
        "forbidden",
        "permission denied",
        "expired api key",
        "invalid x-api-key",
        "api key provided",
    ].some((needle) => normalized.includes(needle));
}
const IGNORED_ACTIVITY_DIRS = new Set([
    ".git",
    "node_modules",
    ".next",
    "dist",
    "build",
    "coverage",
    ".turbo",
    ".cache",
]);
async function getLatestWorkspaceMtime(root) {
    let latest = 0;
    async function visit(currentPath) {
        let currentStat;
        try {
            currentStat = await stat(currentPath);
        }
        catch {
            return;
        }
        latest = Math.max(latest, currentStat.mtimeMs);
        if (!currentStat.isDirectory()) {
            return;
        }
        let entries;
        try {
            entries = await readdir(currentPath, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            if (entry.isDirectory() && IGNORED_ACTIVITY_DIRS.has(entry.name)) {
                continue;
            }
            await visit(join(currentPath, entry.name));
        }
    }
    await visit(root);
    return latest;
}
export async function prepareGeminiCliRuntime(workspaceRoot, args) {
    const env = prepareGeminiCliEnv(workspaceRoot);
    const runtimeCwd = join(tmpdir(), "office-agent", "gemini-cli-runtime", createHash("sha256").update(workspaceRoot).digest("hex").slice(0, 12));
    if (runtimeCwd) {
        await mkdir(runtimeCwd, { recursive: true });
    }
    const withIncludeDirectories = [
        "--include-directories",
        workspaceRoot,
        ...args,
    ];
    return {
        env,
        cwd: runtimeCwd,
        args: prepareGeminiCliArgs(withIncludeDirectories, env),
    };
}
//# sourceMappingURL=cli-utils.js.map
