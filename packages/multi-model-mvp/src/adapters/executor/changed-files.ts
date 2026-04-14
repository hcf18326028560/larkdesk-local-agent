// @ts-nocheck
import { readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
const PATH_PATTERN = /(?:^|[\s`'"(:])((?:apps|packages|scripts|tests|docs|config|data|harness|engine|orchestrator|reports|\.github|\.agents)\/[A-Za-z0-9._/\-[\]]+\.(?:py|tsx?|jsx?|css|scss|md|txt|json|ya?ml|prisma|sh|mjs|cjs|sql|html)|(?:README|CHANGELOG|LICENSE)\.md|\.env\.example|package\.json|tsconfig\.json|pnpm-lock\.yaml)(?=$|[\s`'",).;:])/g;
const SINGLE_PATH_PATTERN = /^(?:(?:apps|packages|scripts|tests|docs|config|data|harness|engine|orchestrator|reports|\.github|\.agents)\/[A-Za-z0-9._/\-[\]]+\.(?:py|tsx?|jsx?|css|scss|md|txt|json|ya?ml|prisma|sh|mjs|cjs|sql|html)|(?:README|CHANGELOG|LICENSE)\.md|\.env\.example|package\.json|tsconfig\.json|pnpm-lock\.yaml)$/;
const SNAPSHOT_ROOTS = ["apps", "packages", "scripts", "tests", "docs", "config", "data", "harness", "engine", "orchestrator", "reports", ".github", ".agents"];
const SNAPSHOT_FILES = ["README.md", "CHANGELOG.md", "LICENSE.md", ".env.example", "package.json", "tsconfig.json", "pnpm-lock.yaml"];
const SNAPSHOT_IGNORED_DIRS = new Set([
    ".git",
    "node_modules",
    ".next",
    "dist",
    "build",
    "coverage",
    ".turbo",
    ".cache",
    ".profiles",
]);
export function collectChangedFiles(candidates) {
    const files = new Set();
    for (const candidate of candidates) {
        if (!candidate) {
            continue;
        }
        const text = Array.isArray(candidate) ? candidate.join("\n") : String(candidate);
        for (const item of text.split(/\r?\n|,/)) {
            const trimmed = normalizeFilePath(item);
            if (trimmed) {
                files.add(trimmed);
            }
        }
        for (const match of text.matchAll(PATH_PATTERN)) {
            const normalized = normalizeFilePath(match[1]);
            if (normalized) {
                files.add(normalized);
            }
        }
    }
    return [...files];
}
export async function snapshotWorkspaceFiles(root) {
    const snapshot = new Map();
    for (const rootName of SNAPSHOT_ROOTS) {
        await visit(join(root, rootName), root, snapshot);
    }
    for (const fileName of SNAPSHOT_FILES) {
        await visit(join(root, fileName), root, snapshot);
    }
    return snapshot;
}
export async function collectTouchedWorkspaceFiles(root, before) {
    const after = await snapshotWorkspaceFiles(root);
    const touched = [];
    for (const [filePath, mtimeMs] of after.entries()) {
        const previousMtime = before.get(filePath);
        if (previousMtime === undefined || mtimeMs > previousMtime + 1) {
            touched.push(filePath);
        }
    }
    return touched.sort();
}
async function visit(path, root, snapshot) {
    let pathStat;
    try {
        pathStat = await stat(path);
    }
    catch {
        return;
    }
    if (pathStat.isDirectory()) {
        const name = path.split(sep).at(-1) ?? "";
        if (SNAPSHOT_IGNORED_DIRS.has(name)) {
            return;
        }
        let entries;
        try {
            entries = await readdir(path, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            await visit(join(path, entry.name), root, snapshot);
        }
        return;
    }
    const relativePath = relative(root, path).split(sep).join("/");
    if (SINGLE_PATH_PATTERN.test(relativePath)) {
        snapshot.set(relativePath, pathStat.mtimeMs);
    }
}
function normalizeFilePath(value) {
    const normalized = value
        .trim()
        .replace(/^[-*]\s*/, "")
        .replace(/^Files?:\s*/i, "")
        .replace(/^File:\s*/i, "")
        .replace(/^`+|`+$/g, "")
        .replace(/[).,;:]+$/g, "");
    if (!normalized || normalized.includes(" ")) {
        return null;
    }
    if (normalized === "." || normalized === "..") {
        return null;
    }
    return SINGLE_PATH_PATTERN.test(normalized) ? normalized : null;
}
//# sourceMappingURL=changed-files.js.map