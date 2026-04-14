// @ts-nocheck
export class MockCodexExecutorAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key = "codex_executor", label = "Codex Executor", availability = "mock") {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async execute(context) {
        const selectedExecutor = context.task.currentExecutorModel || context.task.selectedExecutorModel || "mock-executor";
        const changedFiles = context.executionBrief.relevantFiles.length > 0
            ? context.executionBrief.relevantFiles
            : ["mock/generated-change.txt"];
        const commands = [
            "pnpm --filter @office-agent/server dev",
            "pnpm --filter @office-agent/web dev",
            "pnpm test -- mvp",
        ];
        const logs = [
            `当前选定执行模型：${selectedExecutor}`,
            `读取最终计划：${context.finalPlan.goal}`,
            `准备执行 ${context.finalPlan.executionSteps.length} 个步骤`,
            "生成 mock 代码修改摘要与验证结果",
            "执行完成，等待结果页展示",
        ];
        const changeSummary = [
            `按所选执行模型 ${selectedExecutor} 走通执行链路`,
            "新增 MVP 编排服务、状态机、adapter 抽象和 mock 实现",
            "新增 Fastify /mvp API 与 SQLite 持久化",
            "新增 Next.js UI 页面和轮询展示",
        ].join("；");
        const validationSummary = "Mock 验证通过：主链路从任务创建到结果页展示均有对应接口和状态记录。";
        return {
            commands,
            logs,
            changeSummary,
            validationSummary,
            result: {
                success: true,
                touchedAreas: ["backend", "storage", "ui"],
                changedFiles,
            },
        };
    }
}
export class NoopExecutorAdapter {
    key;
    label;
    availability;
    available = true;
    constructor(key = "none", label = "Skip / None Executor", availability = "mock") {
        this.key = key;
        this.label = label;
        this.availability = availability;
    }
    async execute(context) {
        return {
            commands: ["stage skipped"],
            logs: [
                `Executor stage skipped for model=${this.key}`,
                `Goal preserved: ${context.finalPlan.goal}`,
            ],
            changeSummary: "Executor stage was skipped by user selection. No repository changes were applied.",
            validationSummary: "No executor validation was performed because this stage was skipped.",
            result: {
                success: true,
                skipped: true,
                provider: "none",
                executorRole: context.executorRole,
            },
        };
    }
}
//# sourceMappingURL=mock-executor.adapter.js.map