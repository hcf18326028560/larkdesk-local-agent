import { describe, expect, it } from "vitest";
import {
  formatSmokeNoopChangeSummary,
  formatSmokeNoopValidationSummary,
  isAllowedReportOnlyNoopEvidence,
} from "../packages/multi-model-mvp/src/service";

describe("report-only execution evidence gate", () => {
  it("allows legitimate no-file smoke runs in report_only mode", () => {
    expect(
      isAllowedReportOnlyNoopEvidence({
        executorMode: "report_only",
        changeSummary: "ok No files were modified in this run.",
        validationSummary: 'Minimal smoke test completed by returning "ok".',
        changedFiles: [],
      }),
    ).toBe(true);
  });

  it("still requires changed files outside report_only noop runs", () => {
    expect(
      isAllowedReportOnlyNoopEvidence({
        executorMode: "workspace_write",
        changeSummary: "Implemented UI cleanup.",
        validationSummary: "pnpm build passed.",
        changedFiles: [],
      }),
    ).toBe(false);
  });

  it("does not treat workspace_write runs as noop even with friendly wording", () => {
    expect(
      isAllowedReportOnlyNoopEvidence({
        executorMode: "workspace_write",
        changeSummary: "Smoke check passed and no files were modified in this run.",
        validationSummary: "Command output looked healthy.",
        changedFiles: [],
      }),
    ).toBe(false);
  });

  it("normalizes smoke noop summaries for user-facing success wording", () => {
    expect(formatSmokeNoopChangeSummary("returned ok without modifying files")).toContain("Smoke / No-Op 执行成功");
    expect(formatSmokeNoopValidationSummary("minimal smoke passed")).toContain("Smoke / No-Op 验证成功");
  });
});
