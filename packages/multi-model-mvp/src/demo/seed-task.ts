// @ts-nocheck
const DEMO_REQUIREMENT = `请实现一个本地优先的多模型协同办公编排器 MVP，要求支持 Copilot/Opus 规划导入、多模型讨论、定稿、执行和 UI 展示。`;
export async function seedDemoTask(service) {
    const task = await service.createTask({
        title: "多模型协同办公编排器 MVP 演示任务",
        requirementText: DEMO_REQUIREMENT,
        stageModelConfig: {
            planning: { modelKey: "gemini_25_api", operatingMode: "plan" },
            secretary: { modelKey: "claude_gpt54" },
            critic: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
            finalizer: { modelKey: "claude_gpt54" },
            reviewer: { modelKey: "claude_gpt54" },
            executor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
            fallbackExecutor: { modelKey: "codex_gpt54", reasoningLevel: "high", operatingMode: "agent" },
        },
        runtimeMode: "mock",
        executorMode: "report_only",
        criticEnabled: true,
        fallbackEnabled: true,
        modelPresetKey: "custom",
    });
    if (task.status === "created") {
        await service.generatePlan(task.id);
        await service.confirmPlan(task.id);
        await service.startDiscussion(task.id);
        await service.adoptAllDiscussion(task.id);
        await service.finalizeDiscussion(task.id);
        await service.startExecution(task.id);
    }
    return service.getTask(task.id);
}
//# sourceMappingURL=seed-task.js.map