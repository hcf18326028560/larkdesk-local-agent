// @ts-nocheck
const GENERIC_INTERRUPTED_ERROR = "检测到服务重启或任务中断，系统已将该进行中的任务标记为失败，请回滚后重试。";
function withIsoDates(record) {
    const output = {};
    for (const [key, value] of Object.entries(record)) {
        if (value instanceof Date) {
            output[key] = value.toISOString();
            continue;
        }
        if (Array.isArray(value)) {
            output[key] = value.map((item) => (item && typeof item === "object" ? withIsoDates(item) : item));
            continue;
        }
        if (value && typeof value === "object") {
            output[key] = withIsoDates(value);
            continue;
        }
        output[key] = value;
    }
    return output;
}
function summarizeFailureDetail(detail) {
    if (!detail) {
        return null;
    }
    const capacityMatch = detail.match(/No capacity available for model ([^\n"']+)/i);
    if (capacityMatch) {
        const model = capacityMatch[1]?.trim();
        if (detail.includes("CLI execution timed out")) {
            return `${model} 连续返回 429 capacity exhausted，最终触发 CLI execution timed out。`;
        }
        return `${model} 返回 429 capacity exhausted。`;
    }
    const quotaMatch = detail.match(/quota exceeded/i);
    if (quotaMatch) {
        return detail.includes("CLI execution timed out")
            ? "模型调用因 quota exceeded 持续失败，最终触发 CLI execution timed out。"
            : "模型调用返回 quota exceeded。";
    }
    if (detail.includes("CLI execution timed out")) {
        return "执行器 CLI 超时。";
    }
    return detail;
}
function resolveDisplayedTaskError(task) {
    const hasRunningExecution = (task.executionRuns ?? []).some((run) => run.status === "running");
    if (hasRunningExecution) {
        return null;
    }
    if (task.status !== "failed") {
        return task.error;
    }
    const events = [...(task.events ?? [])].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    const preferredFailureEvent = events.find((event) => event.type === "executor_timed_out" || event.type === "executor_failed" || event.type === "error");
    const summarized = summarizeFailureDetail(preferredFailureEvent?.detail);
    if (!task.error || task.error === GENERIC_INTERRUPTED_ERROR) {
        return summarized ?? task.error;
    }
    return task.error;
}
function resolveDisplayedTaskState(task) {
    const latestRunningRun = [...(task.executionRuns ?? [])]
        .sort((left, right) => new Date(right.startedAt).getTime() - new Date(left.startedAt).getTime())
        .find((run) => run.status === "running");
    if (!latestRunningRun || (task.status !== "executing" && task.status !== "failed")) {
        return {
            error: resolveDisplayedTaskError(task),
        };
    }
    return {
        status: "executing",
        currentStage: "executing",
        currentExecutorModel: latestRunningRun.executorModel ?? task.currentExecutorModel ?? task.selectedExecutorModel,
        error: null,
    };
}
function isSmokeNoopRun(record) {
    return record?.meta?.smokeNoop === true || record?.result?.smokeNoop === true || record?.result?.runKind === "smoke_noop";
}
function decorateSmokeNoopTask(task) {
    const latestRun = [...(task.executionRuns ?? [])].sort((left, right) => new Date(right.startedAt).getTime() - new Date(left.startedAt).getTime())[0];
    if (!isSmokeNoopRun(latestRun) && !isSmokeNoopRun({ result: task.result })) {
        return {};
    }
    return {
        executionBadge: "smoke_noop",
        executionLabel: "Smoke / No-Op 成功",
        executionNarrative: "该任务已在 report_only 模式下完成一次成功的 smoke / no-op 验证，本次执行未修改任何文件。",
    };
}
function decorateSmokeNoopEvent(event) {
    if (!isSmokeNoopRun(event)) {
        return event;
    }
    return {
        ...event,
        presentationKind: "smoke_noop",
        title: event.title || "Smoke / No-Op 执行完成",
        detail: event.detail || "该任务以 report_only 模式成功完成一次 smoke / no-op 执行；未修改任何文件。",
    };
}
function decorateSmokeNoopExecution(run) {
    if (!isSmokeNoopRun(run)) {
        return run;
    }
    return {
        ...run,
        presentationKind: "smoke_noop",
        outcomeLabel: "Smoke / No-Op 成功",
        outcomeSummary: run.validationSummary || run.changeSummary || "report_only 模式 smoke / no-op 执行成功，未修改任何文件。",
    };
}
export function presentMvpTaskList(tasks) {
    return tasks.map((task) => withIsoDates(task));
}
export function presentMvpTask(task) {
    return withIsoDates({
        ...task,
        ...resolveDisplayedTaskState(task),
        ...decorateSmokeNoopTask(task),
    });
}
export function presentMvpTimeline(events) {
    return events.map((event) => withIsoDates(decorateSmokeNoopEvent(event)));
}
export function presentMvpDiscussion(rounds) {
    return rounds.map((round) => withIsoDates(round));
}
export function presentMvpExecution(runs) {
    return runs.map((run) => withIsoDates(decorateSmokeNoopExecution(run)));
}
export function presentMvpApprovals(approvals) {
    return approvals.map((approval) => withIsoDates(approval));
}
export function presentMvpThreads(threads) {
    return threads.map((thread) => withIsoDates(thread));
}
export function presentMvpThreadMessages(messages) {
    return messages.map((message) => withIsoDates(message));
}
export function presentMvpArtifacts(artifacts) {
    return artifacts.map((artifact) => withIsoDates(artifact));
}
export function presentMvpUsageOverview(overview) {
    return withIsoDates(overview);
}
//# sourceMappingURL=presenters.js.map