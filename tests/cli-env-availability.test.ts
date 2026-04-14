import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { buildCodexCliEnv } from "../packages/multi-model-mvp/src/adapters/cli-utils";

function setupCodexHome(files: { auth: Record<string, unknown>; config?: string }) {
  const root = mkdtempSync(join(tmpdir(), "codex-env-test-"));
  const codexHome = join(root, ".codex");
  mkdirSync(codexHome, { recursive: true });
  writeFileSync(join(codexHome, "auth.json"), JSON.stringify(files.auth), "utf8");
  writeFileSync(join(codexHome, "config.toml"), files.config ?? "", "utf8");
  return { root, codexHome };
}

describe("codex env selection", () => {
  it("drops custom OPENAI_BASE_URL when auth_mode is chatgpt and no API key exists", () => {
    const { root } = setupCodexHome({
      auth: {
        auth_mode: "chatgpt",
        tokens: {
          access_token: "test-access-token",
        },
      },
    });

    const env = buildCodexCliEnv({
      HOME: root,
      OPENAI_BASE_URL: "https://bugteam1.654301.xyz/v1",
    } as NodeJS.ProcessEnv);

    expect(env.OPENAI_BASE_URL).toBeUndefined();
    expect(env.CODEX_HOME).toBe(join(root, ".codex-runtime"));
  });

  it("keeps custom OPENAI_BASE_URL when an explicit OPENAI_API_KEY is present", () => {
    const { root } = setupCodexHome({
      auth: {
        auth_mode: "api_key",
        OPENAI_API_KEY: "sk-test",
      },
      config: 'openai_base_url = "https://bugteam1.654301.xyz/v1"\n',
    });

    const env = buildCodexCliEnv({
      HOME: root,
      OPENAI_BASE_URL: "https://bugteam1.654301.xyz/v1",
      OPENAI_API_KEY: "sk-test",
    } as NodeJS.ProcessEnv);

    expect(env.OPENAI_BASE_URL).toBe("https://bugteam1.654301.xyz/v1");
    expect(env.CODEX_HOME).toBe(join(root, ".codex-runtime"));
  });
});
