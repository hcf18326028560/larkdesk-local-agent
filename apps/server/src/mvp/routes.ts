// @ts-nocheck
import { loadSkillConfig } from "@office-agent/core";
import { artifactParamsSchema, createSkillCatalogSchema, createThreadSchema, executionReviewSchema, createMvpTaskSchema, importPlanSchema, messageIdParamsSchema, skillIdParamsSchema, startFallbackSchema, switchExecutorSchema, taskIdParamsSchema, threadIdParamsSchema, threadListQuerySchema, updateSkillCatalogSchema, updateDiscussionPlanSchema, updateTaskConfigSchema, } from "./schemas";
import { presentMvpApprovals, presentMvpArtifacts, presentMvpDiscussion, presentMvpExecution, presentMvpTask, presentMvpTaskList, presentMvpThreadMessages, presentMvpThreads, presentMvpTimeline, presentMvpUsageOverview, } from "./presenters";
export async function registerMvpRoutes(app, services) {
    const { mvpService } = services;
    app.get("/mvp/model-catalog", async () => {
        return {
            models: mvpService.listStageModels(),
        };
    });
    app.get("/mvp/skills", async () => {
        const config = await loadSkillConfig(services.env.configDir);
        const skills = await mvpService.listSkillCatalog(config.skills.map((skill) => ({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            enabled: skill.enabled,
            source: "system",
            scope: "global",
            status: "active",
            adoptionStatus: "adopted",
            packId: skill.packId ?? null,
            packName: skill.packName ?? null,
            packDescription: skill.packDescription ?? null,
            keywords: skill.keywords ?? [],
            toolHints: skill.toolHints ?? [],
            promptHints: skill.promptHints ?? [],
            memoryLayers: skill.memoryLayers ?? [],
            createdAt: null,
            updatedAt: null,
        })));
        return {
            skills,
        };
    });
    app.post("/mvp/skills", async (request, reply) => {
        const body = createSkillCatalogSchema.parse(request.body);
        const skill = await mvpService.createSkill(body);
        reply.code(201);
        return { skill };
    });
    app.patch("/mvp/skills/:id", async (request, reply) => {
        const { id } = skillIdParamsSchema.parse(request.params);
        const body = updateSkillCatalogSchema.parse(request.body ?? {});
        const skill = await mvpService.updateSkill(id, body);
        reply.code(202);
        return { skill };
    });
    app.post("/mvp/skills/:id/quarantine", async (request, reply) => {
        const { id } = skillIdParamsSchema.parse(request.params);
        const skill = await mvpService.quarantineSkill(id);
        reply.code(202);
        return { skill };
    });
    app.post("/mvp/skills/:id/restore", async (request, reply) => {
        const { id } = skillIdParamsSchema.parse(request.params);
        const skill = await mvpService.restoreSkill(id);
        reply.code(202);
        return { skill };
    });
    app.post("/mvp/skills/:id/adopt", async (request, reply) => {
        const { id } = skillIdParamsSchema.parse(request.params);
        const skill = await mvpService.adoptSkill(id);
        reply.code(202);
        return { skill };
    });
    app.delete("/mvp/skills/:id", async (request, reply) => {
        const { id } = skillIdParamsSchema.parse(request.params);
        const skill = await mvpService.archiveSkill(id);
        reply.code(202);
        return { skill };
    });
    app.get("/mvp/tasks", async () => {
        return {
            tasks: presentMvpTaskList(await mvpService.listTasks(50)),
        };
    });
    app.get("/mvp/presets", async () => {
        return {
            presets: mvpService.getPresets(),
        };
    });
    app.get("/mvp/usage/overview", async () => {
        const overview = await mvpService.getUsageOverview();
        return {
            overview: presentMvpUsageOverview(overview),
        };
    });
    app.get("/mvp/usage/providers", async () => {
        const overview = await mvpService.getUsageOverview();
        return {
            providers: presentMvpUsageOverview(overview).providers,
        };
    });
    app.get("/mvp/automation/jobs", async () => {
        return {
            jobs: await mvpService.listAutomationJobs(50),
        };
    });
    app.post("/mvp/tasks", async (request, reply) => {
        const body = createMvpTaskSchema.parse(request.body);
        let task = await mvpService.createTask(body);
        if (task.status === "created") {
            task = await mvpService.generatePlan(task.id);
            if (task.status === "awaiting_plan_confirmation") {
                task = await mvpService.confirmPlan(task.id);
            }
            if (task.status === "plan_confirmed") {
                task = await mvpService.startDiscussion(task.id);
            }
            if (task.status === "awaiting_discussion_approval") {
                await mvpService.adoptAllDiscussion(task.id);
                task = await mvpService.finalizeDiscussion(task.id);
            }
            if (task.status === "finalized") {
                task = await mvpService.startExecution(task.id);
            }
        }
        reply.code(201);
        return {
            task: presentMvpTask((await mvpService.getTask(task.id))),
        };
    });
    app.get("/mvp/tasks/:id", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/hide", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.hideTask(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/unhide", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.restoreTaskVisibility(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/clear-hidden", async (_request, reply) => {
        const tasks = await mvpService.clearVisibleTasks();
        reply.code(202);
        return {
            tasks: presentMvpTaskList(tasks),
        };
    });
    app.post("/mvp/tasks/:id/progress-summary", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.saveProgressSummary(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/config", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = updateTaskConfigSchema.parse(request.body);
        const task = await mvpService.updateTaskConfig(id, body);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/plan/import", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = importPlanSchema.parse(request.body);
        const task = await mvpService.importPlan(id, body);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/plan/generate", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.generatePlan(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/plan/confirm", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.confirmPlan(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/discussion/start", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.startDiscussion(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
            discussion: presentMvpDiscussion(await mvpService.listDiscussion(id)),
        };
    });
    app.post("/mvp/tasks/:id/discussion/messages/:messageId/adopt", async (request, reply) => {
        const { id, messageId } = messageIdParamsSchema.parse(request.params);
        const message = await mvpService.setDiscussionDecision(id, messageId, "adopted");
        reply.code(202);
        return { message };
    });
    app.post("/mvp/tasks/:id/discussion/messages/:messageId/reject", async (request, reply) => {
        const { id, messageId } = messageIdParamsSchema.parse(request.params);
        const message = await mvpService.setDiscussionDecision(id, messageId, "rejected");
        reply.code(202);
        return { message };
    });
    app.post("/mvp/tasks/:id/discussion/messages/:messageId/merge", async (request, reply) => {
        const { id, messageId } = messageIdParamsSchema.parse(request.params);
        const message = await mvpService.setDiscussionDecision(id, messageId, "merged");
        reply.code(202);
        return { message };
    });
    app.post("/mvp/tasks/:id/discussion/adopt-all", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const messages = await mvpService.adoptAllDiscussion(id);
        reply.code(202);
        return {
            count: messages.length,
            messages,
        };
    });
    app.post("/mvp/tasks/:id/discussion/plan-draft", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = updateDiscussionPlanSchema.parse(request.body);
        const task = await mvpService.updateDiscussionPlanDraft(id, body);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/discussion/finalize", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.finalizeDiscussion(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/execution/start", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.startExecution(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
            execution: presentMvpExecution(await mvpService.getExecution(id)),
        };
    });
    app.post("/mvp/tasks/:id/execution/review/approve", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = executionReviewSchema.parse(request.body ?? {});
        const task = await mvpService.approveExecutionResult(id, body.note);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/execution/review/reject", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = executionReviewSchema.parse(request.body ?? {});
        const task = await mvpService.rejectExecutionResult(id, body.note);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/execution/switch", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = switchExecutorSchema.parse(request.body);
        const task = await mvpService.switchExecutor(id, body);
        reply.code(202);
        return {
            task: presentMvpTask(task),
            execution: presentMvpExecution(await mvpService.getExecution(id)),
        };
    });
    app.post("/mvp/tasks/:id/fallback/start", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = startFallbackSchema.parse(request.body ?? {});
        const task = await mvpService.startFallback(id, body.reason);
        reply.code(202);
        return {
            task: presentMvpTask(task),
            execution: presentMvpExecution(await mvpService.getExecution(id)),
        };
    });
    app.post("/mvp/tasks/:id/rollback", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.rollbackTask(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.post("/mvp/tasks/:id/retry", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.retryTask(id);
        reply.code(202);
        return {
            task: presentMvpTask(task),
        };
    });
    app.get("/mvp/tasks/:id/timeline", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            events: presentMvpTimeline(await mvpService.listTimeline(id)),
        };
    });
    app.get("/mvp/tasks/:id/discussion", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            rounds: presentMvpDiscussion(await mvpService.listDiscussion(id)),
            approvals: presentMvpApprovals(task.approvals),
        };
    });
    app.get("/mvp/tasks/:id/execution", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            runs: presentMvpExecution(await mvpService.getExecution(id)),
        };
    });
    app.post("/mvp/tasks/:id/threads", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const body = createThreadSchema.parse(request.body ?? {});
        const thread = await mvpService.createThread(id, body);
        reply.code(201);
        return {
            thread: presentMvpThreads([thread])[0],
        };
    });
    app.get("/mvp/tasks/:id/threads", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const query = threadListQuerySchema.parse(request.query ?? {});
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            threads: presentMvpThreads(await mvpService.listThreads(id, query)),
        };
    });
    app.get("/mvp/threads/:threadId", async (request, reply) => {
        const { threadId } = threadIdParamsSchema.parse(request.params);
        const thread = await mvpService.getThread(threadId);
        if (!thread) {
            reply.code(404);
            return { error: "Thread not found." };
        }
        return {
            thread: presentMvpThreads([thread])[0],
        };
    });
    app.get("/mvp/threads/:threadId/messages", async (request, reply) => {
        const { threadId } = threadIdParamsSchema.parse(request.params);
        const thread = await mvpService.getThread(threadId);
        if (!thread) {
            reply.code(404);
            return { error: "Thread not found." };
        }
        return {
            messages: presentMvpThreadMessages(await mvpService.getThreadMessages(threadId)),
        };
    });
    app.post("/mvp/threads/:threadId/archive", async (request, reply) => {
        const { threadId } = threadIdParamsSchema.parse(request.params);
        const thread = await mvpService.archiveThread(threadId);
        reply.code(202);
        return { thread: presentMvpThreads([thread])[0] };
    });
    app.post("/mvp/threads/:threadId/delete", async (request, reply) => {
        const { threadId } = threadIdParamsSchema.parse(request.params);
        const thread = await mvpService.deleteThread(threadId);
        reply.code(202);
        return { thread: presentMvpThreads([thread])[0] };
    });
    app.post("/mvp/threads/:threadId/continue", async (request, reply) => {
        const { threadId } = threadIdParamsSchema.parse(request.params);
        const thread = await mvpService.continueThread(threadId);
        reply.code(202);
        return { thread: presentMvpThreads([thread])[0] };
    });
    app.get("/mvp/tasks/:id/artifacts", async (request, reply) => {
        const { id } = taskIdParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        return {
            artifacts: presentMvpArtifacts(await mvpService.listArtifacts(id)),
        };
    });
    app.get("/mvp/tasks/:id/artifacts/:artifactName", async (request, reply) => {
        const { id, artifactName } = artifactParamsSchema.parse(request.params);
        const task = await mvpService.getTask(id);
        if (!task) {
            reply.code(404);
            return { error: "MVP task not found." };
        }
        try {
            const { artifact, content } = await mvpService.readArtifact(id, artifactName);
            reply.header("Content-Disposition", `inline; filename="${artifactName}"`);
            if (artifact.contentType === "application/json") {
                reply.type("application/json; charset=utf-8");
                return reply.send(content.toString("utf8"));
            }
            if (artifact.contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
                reply.type("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
                return reply.send(content);
            }
            reply.type("text/markdown; charset=utf-8");
            return reply.send(content.toString("utf8"));
        }
        catch {
            reply.code(404);
            return { error: "Artifact not found." };
        }
    });
}
//# sourceMappingURL=routes.js.map