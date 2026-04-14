import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../apps/server/src/app";

describe("server smoke", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const originalEnv = {
    SCHEDULER_ENABLED: process.env.SCHEDULER_ENABLED,
    FEISHU_USE_LONG_CONNECTION: process.env.FEISHU_USE_LONG_CONNECTION,
    CONFIG_HOT_RELOAD: process.env.CONFIG_HOT_RELOAD,
  };

  beforeAll(async () => {
    process.env.SCHEDULER_ENABLED = "false";
    process.env.FEISHU_USE_LONG_CONNECTION = "false";
    process.env.CONFIG_HOT_RELOAD = "false";
    app = await buildApp(process.cwd());
  });

  afterAll(async () => {
    await app.close();
    process.env.SCHEDULER_ENABLED = originalEnv.SCHEDULER_ENABLED;
    process.env.FEISHU_USE_LONG_CONNECTION = originalEnv.FEISHU_USE_LONG_CONNECTION;
    process.env.CONFIG_HOT_RELOAD = originalEnv.CONFIG_HOT_RELOAD;
  });

  it("returns health", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true });
  });

  it("runs simple flow through mock provider", async () => {
    const createResponse = await app.inject({
      method: "POST",
      url: "/tasks",
      payload: {
        input: "请简单总结这个系统的用途。",
        requestedType: "SIMPLE",
        sourceMeta: {
          routeOverrides: {
            draftProvider: "mock_provider",
          },
        },
      },
    });

    expect(createResponse.statusCode).toBe(202);
    const created = createResponse.json() as { taskId: string };

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const detail = await app.inject({
        method: "GET",
        url: `/tasks/${created.taskId}`,
      });
      const task = detail.json() as { status: string; result?: { answer?: string; provider?: string } };
      if (task.status === "completed") {
        expect(task.result?.answer).toBeTruthy();
        expect(String(task.result?.provider ?? "")).not.toBe("");
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    throw new Error("Task did not complete in time.");
  });

  it("marks api tasks for default feishu notifications", async () => {
    const createResponse = await app.inject({
      method: "POST",
      url: "/tasks",
      payload: {
        input: "请检查一下默认飞书通知标记。",
        requestedType: "SIMPLE",
        sourceMeta: {
          routeOverrides: {
            draftProvider: "mock_provider",
          },
        },
      },
    });

    expect(createResponse.statusCode).toBe(202);
    const created = createResponse.json() as { taskId: string };

    const detail = await app.inject({
      method: "GET",
      url: `/tasks/${created.taskId}`,
    });

    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      sourceMeta: {
        feishuNotify: true,
      },
    });
  });

  it("exposes remediation timeline entries on task detail", async () => {
    const createResponse = await app.inject({
      method: "POST",
      url: "/tasks",
      payload: {
        input: "请创建一个可验证的整改时间线任务。",
        requestedType: "SIMPLE",
        sourceMeta: {
          routeOverrides: {
            draftProvider: "mock_provider",
          },
        },
      },
    });

    expect(createResponse.statusCode).toBe(202);
    const created = createResponse.json() as { taskId: string };

    const taskResponse = await app.inject({
      method: "GET",
      url: `/tasks/${created.taskId}`,
    });
    expect(taskResponse.statusCode).toBe(200);

    const taskPayload = taskResponse.json() as { workflow?: Record<string, unknown> };
    expect(taskPayload.workflow?.remediationTimeline ?? []).toEqual([]);

    const services = (app as unknown as { officeAgentServices?: { store: { getTask(id: string): Promise<any>; updateTask(id: string, patch: Record<string, unknown>): Promise<any>; }; }; }).officeAgentServices;
    const rawTask = await services?.store.getTask(created.taskId);
    await services?.store.updateTask(created.taskId, {
      result: {
        ...((rawTask?.result ?? {}) as Record<string, unknown>),
        remediationStatus: "verified",
        remediationUpdatedAt: new Date().toISOString(),
        remediationTimeline: [
          { taskId: created.taskId, status: "pending", summary: "待处理", source: "test", createdAt: new Date().toISOString() },
          { taskId: created.taskId, status: "in_progress", summary: "处理中", source: "test", createdAt: new Date().toISOString() },
          { taskId: created.taskId, status: "verified", summary: "已验证", source: "test", createdAt: new Date().toISOString() },
        ],
      },
    });

    const updatedResponse = await app.inject({
      method: "GET",
      url: `/tasks/${created.taskId}`,
    });
    const updatedPayload = updatedResponse.json() as { workflow?: { remediationStatus?: string; remediationTimeline?: Array<{ taskId?: string; status?: string }> } };
    expect(updatedPayload.workflow?.remediationStatus).toBe("verified");
    expect(updatedPayload.workflow?.remediationTimeline).toHaveLength(3);
    expect(updatedPayload.workflow?.remediationTimeline?.map((entry) => entry.status)).toEqual(["pending", "in_progress", "verified"]);
    expect(updatedPayload.workflow?.remediationTimeline?.every((entry) => entry.taskId === created.taskId)).toBe(true);
  });

  it("decorates report-only smoke noop MVP responses as successful noop runs", async () => {
    const services = (app as unknown as { officeAgentServices?: { mvpStore: any } }).officeAgentServices;
    const task = await services?.mvpStore.createTask({
      requirementText: "验证 report_only smoke noop 文案。",
      title: "Smoke noop MVP task",
      executorMode: "report_only",
      runtimeMode: "mock",
      fallbackEnabled: true,
      criticEnabled: true,
    });

    await services?.mvpStore.updateTask(task.id, {
      status: "completed",
      currentStage: "completed",
      result: {
        smokeNoop: true,
        runKind: "smoke_noop",
        changedFiles: [],
      },
      executionSummary: "Smoke noop run succeeded. No files were modified in this run.",
      validationSummary: 'Minimal smoke test completed by returning "ok".',
      completedAt: new Date(),
    });

    await services?.mvpStore.createExecutionRun({
      taskId: task.id,
      executorKey: "mock_executor",
      executorModel: "mock-model",
      executorRole: "fallback_executor",
      status: "completed",
      attemptNumber: 1,
      commands: ["vitest run tests/mvp-evidence-gate.test.ts"],
      logs: [],
      changeSummary: "Smoke noop run succeeded. No files were modified in this run.",
      validationSummary: 'Minimal smoke test completed by returning "ok".',
      result: {
        mode: "report_only",
        smokeNoop: true,
        runKind: "smoke_noop",
        changedFiles: [],
      },
      completedAt: new Date(),
    });

    await services?.mvpStore.createEvent({
      taskId: task.id,
      type: "log",
      stage: "executing",
      title: "Smoke / No-Op 执行完成",
      detail: "该任务以 report_only 模式成功完成一次 smoke/no-op 执行；未修改任何文件。",
      meta: {
        smokeNoop: true,
      },
    });

    const detailResponse = await app.inject({
      method: "GET",
      url: `/mvp/tasks/${task.id}`,
    });
    expect(detailResponse.statusCode).toBe(200);
    const detailPayload = detailResponse.json() as { task: { executionBadge?: string; executionLabel?: string; executionNarrative?: string } };
    expect(detailPayload.task.executionBadge).toBe("smoke_noop");
    expect(detailPayload.task.executionLabel).toBe("Smoke / No-Op 成功");
    expect(detailPayload.task.executionNarrative).toContain("未修改任何文件");

    const timelineResponse = await app.inject({
      method: "GET",
      url: `/mvp/tasks/${task.id}/timeline`,
    });
    expect(timelineResponse.statusCode).toBe(200);
    const timelinePayload = timelineResponse.json() as { events: Array<{ presentationKind?: string; title?: string; detail?: string }> };
    expect(timelinePayload.events).toHaveLength(1);
    expect(timelinePayload.events[0]?.presentationKind).toBe("smoke_noop");
    expect(timelinePayload.events[0]?.title).toBe("Smoke / No-Op 执行完成");
    expect(timelinePayload.events[0]?.detail).toContain("成功");

    const executionResponse = await app.inject({
      method: "GET",
      url: `/mvp/tasks/${task.id}/execution`,
    });
    expect(executionResponse.statusCode).toBe(200);
    const executionPayload = executionResponse.json() as { runs: Array<{ presentationKind?: string; outcomeLabel?: string; outcomeSummary?: string }> };
    expect(executionPayload.runs).toHaveLength(1);
    expect(executionPayload.runs[0]?.presentationKind).toBe("smoke_noop");
    expect(executionPayload.runs[0]?.outcomeLabel).toBe("Smoke / No-Op 成功");
    expect(executionPayload.runs[0]?.outcomeSummary).toContain("Minimal smoke test");
  });
});
