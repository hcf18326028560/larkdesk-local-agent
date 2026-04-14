// @ts-nocheck
import Fastify from "fastify";
import { AuditEngine, loadPromptCatalog, loadProviderConfig, loadRoleConfig, loadRoutingPolicy, loadSkillConfig, MonitorHub, ProviderRegistry, RoleRegistry, safeJsonParse, SkillRegistry, TaskOrchestrator, } from "@office-agent/core";
import { LocalCodexRunner } from "@office-agent/codex-runner";
import { DocMarkdownExecutor, ImagePromptExecutor, PptMarkdownExecutor, VideoPlanExecutor } from "@office-agent/executors";
import { FeishuBotApp, FeishuNotifier, NoopNotifier } from "@office-agent/feishu";
import { LocalAccessLayer } from "@office-agent/local-access";
import { CodexExecutorAdapter, CodexPlannerAdapter, commandExists, CopilotPlannerAdapter, DeterministicCriticAdapter, DeterministicFinalizerAdapter, DeterministicReviewerAdapter, DeterministicSecretaryAdapter, GeminiCliPlannerAdapter, HeuristicPlannerAdapter, MultiModelMvpService, MvpAdapterRegistry, MockCodexExecutorAdapter, NoopExecutorAdapter, PlainCliExecutorAdapter, PlainCliCriticAdapter, PlainCliFinalizerAdapter, PlainCliReviewerAdapter, PlainCliSecretaryAdapter, probeCodexCliAvailability, probeCopilotCliAvailability, } from "../../../packages/multi-model-mvp/src";
import { PrismaTaskStore, PrismaMvpStore, ensureMvpSkillSchemaColumns } from "@office-agent/storage";
import { ConfigHotReloader } from "./config-hot-reloader";
import { createProvider } from "./provider-factory";
import { ServerTaskNotifier } from "./notifier";
import { loadEnv } from "./env";
import { PushScheduler } from "./scheduler";
import { createTaskActionController } from "./task-actions";
import { GeminiApiCriticAdapter, GeminiApiExecutorAdapter, GeminiApiFinalizerAdapter, GeminiApiReviewerAdapter, GeminiApiPlannerAdapter, GeminiApiSecretaryAdapter, } from "./mvp/gemini-api-stage.adapters";
import type { ServerApprovalPolicy, ServerExtension, ServerExtensionSetupContext } from "./extensions";

export type { ServerApprovalPolicy, ServerExtension, ServerExtensionSetupContext } from "./extensions";

export interface AppServices {
    env: ReturnType<typeof loadEnv>;
    app: ReturnType<typeof Fastify>;
    store: PrismaTaskStore;
    registry: ProviderRegistry;
    orchestrator: TaskOrchestrator;
    mvpStore: PrismaMvpStore;
    mvpService: MultiModelMvpService;
    monitor: MonitorHub;
    feishuBot: FeishuBotApp;
    scheduler: PushScheduler | null;
    configHotReloader: ConfigHotReloader | null;
    prisma: ReturnType<typeof PrismaTaskStore.createClient>;
    taskController: ReturnType<typeof createTaskActionController>;
    extensions: ServerExtension[];
}

export async function createServices(cwd = process.cwd(), options) {
    const env = loadEnv(cwd);
    const app = Fastify({
        logger: {
            level: env.logLevel,
            redact: {
                paths: [
                    "req.headers.authorization",
                    "req.headers.cookie",
                    "res.headers['set-cookie']",
                    "body.app_secret",
                    "body.tenant_access_token",
                ],
                censor: "[redacted]",
            },
        },
    });
    const providerConfig = await loadProviderConfig(env.configDir);
    const routingPolicy = await loadRoutingPolicy(env.configDir);
    const roleConfig = await loadRoleConfig(env.configDir);
    const skillConfig = await loadSkillConfig(env.configDir);
    const prompts = await loadPromptCatalog(env.configDir);
    const extensions = options?.extensions ?? [];
    const extensionContext = {
        cwd,
        app,
        env,
        providerConfig,
        routingPolicy,
        roleConfig,
        skillConfig,
        prompts,
    };
    const prisma = PrismaTaskStore.createClient();
    const schemaHeal = await ensureMvpSkillSchemaColumns(prisma);
    if (schemaHeal.appliedColumns.length > 0) {
        app.log.warn({ appliedColumns: schemaHeal.appliedColumns }, "Applied MvpSkill schema self-heal patches.");
    }
    else if (!schemaHeal.tablePresent) {
        app.log.debug("Skipped MvpSkill schema self-heal because the table is not present yet.");
    }
    const store = new PrismaTaskStore(prisma);
    const mvpStore = new PrismaMvpStore(prisma);
    await ensureDefaultApprovalPolicies(store, extensions.flatMap((extension) => extension.approvalPolicies ?? []));
    const extensionProviders = (await Promise.all(extensions.map(async (extension) => extension.createProviders?.(extensionContext) ?? []))).flat();
    const providers = [
        ...providerConfig.providers.map((config) => createProvider(config, env.configDir, env.screenshotDir, env.localAccess.workspaceRoot)),
        ...extensionProviders,
    ];
    const registry = new ProviderRegistry(providers, store);
    const bootstrapNotifier = env.feishu.webhookUrl ? new FeishuNotifier(env.feishu) : new NoopNotifier();
    const extensionNotifiers = (await Promise.all(extensions.map(async (extension) => extension.createNotifiers?.(extensionContext) ?? []))).flat();
    const notifier = new ServerTaskNotifier(bootstrapNotifier, undefined, extensionNotifiers);
    const codexRunner = new LocalCodexRunner({
        enabled: env.codex.enabled,
        mode: env.codex.mode,
        command: env.codex.command,
        args: env.codex.args,
        gemini: env.geminiRunner,
        artifactRootDir: env.taskArtifactDir,
        workspaceRoot: env.localAccess.workspaceRoot,
    });
    const localAccess = new LocalAccessLayer({
        workspaceRoot: env.localAccess.workspaceRoot,
        codexCli: env.localAccess.codex,
        geminiCli: env.localAccess.gemini,
    });
    const extensionExecutors = (await Promise.all(extensions.map(async (extension) => extension.createExecutors?.(extensionContext) ?? []))).flat();
    const executors = [
        new DocMarkdownExecutor({ artifactRootDir: env.taskArtifactDir }),
        new ImagePromptExecutor({ artifactRootDir: env.taskArtifactDir }),
        new PptMarkdownExecutor({ artifactRootDir: env.taskArtifactDir }),
        new VideoPlanExecutor({ artifactRootDir: env.taskArtifactDir }),
        ...extensionExecutors,
    ];
    const roleRegistry = new RoleRegistry(roleConfig.roles);
    const skillRegistry = new SkillRegistry(skillConfig.skills);
    const auditEngine = new AuditEngine();
    const monitor = new MonitorHub();
    const orchestrator = new TaskOrchestrator(store, registry, routingPolicy, prompts, notifier, codexRunner, localAccess, executors, {
        roleRegistry,
        skillRegistry,
        auditEngine,
        monitor,
    });
    const mvpAdapters = await buildMvpAdapterRegistry(env);
    const mvpService = new MultiModelMvpService(mvpStore, mvpAdapters, {
        defaultRuntimeMode: resolveDefaultMvpRuntimeMode(env, mvpAdapters),
        defaultExecutorMode: env.mvp.executorMode,
        artifactRootDir: env.taskArtifactDir,
        defaultWorkspaceRoot: env.localAccess.workspaceRoot,
        autoStartOnCreate: false,
    });
    const shouldRecoverMvpTasks = (options?.recoverMvpTasks ?? true) &&
        process.env.VITEST !== "true" &&
        process.env.NODE_ENV !== "test";
    if (shouldRecoverMvpTasks) {
        const recoveredMvpTasks = await mvpService.recoverInterruptedTasks();
        if (recoveredMvpTasks > 0) {
            app.log.warn({ recoveredMvpTasks }, "Recovered interrupted MVP tasks after startup.");
        }
    }
    const feishuBot = new FeishuBotApp(env.feishu, orchestrator, store, {
        workspaceRoot: env.localAccess.workspaceRoot,
        auditConfirmTimeoutMs: 10_000,
        lightweightAssistant: true,
        weather: env.scheduler.weather.enabled
            ? {
                location: env.scheduler.weather.location,
                latitude: env.scheduler.weather.latitude,
                longitude: env.scheduler.weather.longitude,
            }
            : undefined,
    });
    const taskController = createTaskActionController({ store, monitor, prisma, codexRunner, notifier });
    feishuBot.setTaskController(taskController);
    const scheduler = env.scheduler.enabled ? new PushScheduler(env, orchestrator, store, feishuBot, app.log) : null;
    const shouldStartScheduler = options?.startScheduler ?? false;
    let configHotReloader = null;
    if (env.config.hotReload) {
        configHotReloader = new ConfigHotReloader(env.configDir, roleRegistry, skillRegistry, monitor, app.log);
        configHotReloader.start();
        app.log.info("Role/skill YAML hot reload enabled.");
    }
    notifier.setFeishuBot(feishuBot);
    if (shouldStartScheduler) {
        scheduler?.start();
    }
    if ((options?.startFeishuLongConnection ?? true) && env.feishu.useLongConnection) {
        try {
            await feishuBot.startLongConnection();
            app.log.info("Feishu long connection mode started.");
        }
        catch (error) {
            app.log.error({ err: error }, "Failed to start Feishu long connection mode");
        }
    }
    const recentTasks = await store.listTasks(20);
    for (const recentTask of recentTasks) {
        const hydrated = await store.getTask(recentTask.id);
        if (!hydrated) {
            continue;
        }
        const sourceMeta = (hydrated.sourceMeta ?? {});
        const workflow = sourceMeta.workflow && typeof sourceMeta.workflow === "object"
            ? safeJsonParse(JSON.stringify(sourceMeta.workflow), undefined)
            : undefined;
        monitor.recordTask(hydrated, workflow);
    }
    const services = {
        env,
        app,
        store,
        registry,
        orchestrator,
        mvpStore,
        mvpService,
        monitor,
        feishuBot,
        scheduler,
        configHotReloader,
        prisma,
        taskController,
        extensions,
    };
    for (const extension of extensions) {
        await extension.onServicesCreated?.(services);
    }
    return services;
}

async function buildMvpAdapterRegistry(env) {
    const [copilotCommandReady, codexCommandReady, geminiCliReady, claudeReady] = await Promise.all([
        commandExists(env.mvp.copilot.command),
        commandExists(env.codex.command || env.localAccess.codex.command || "codex"),
        commandExists(env.geminiRunner.command || env.localAccess.gemini.command || "gemini"),
        commandExists(env.mvp.claude.command),
    ]);
    const [copilotReady, codexReady] = await Promise.all([
        copilotCommandReady
            ? probeCopilotCliAvailability({
                command: env.mvp.copilot.command,
                args: env.mvp.copilot.args,
                cwd: env.localAccess.workspaceRoot,
            }, process.env.MVP_COPILOT_MODEL_GPT4O ?? "gpt-4o").catch(() => false)
            : Promise.resolve(false),
        codexCommandReady
            ? probeCodexCliAvailability({
                command: env.codex.command || env.localAccess.codex.command || "codex",
                args: env.codex.args,
                cwd: env.localAccess.workspaceRoot,
            }, process.env.MVP_CODEX_MODEL_GPT54 ?? "gpt-5").catch(() => false)
            : Promise.resolve(false),
    ]);
    const geminiApiReady = Boolean(process.env.GEMINI_API_KEY);
    const runtimeMode = env.mvp.providerMode === "mock"
        ? "mock"
        : env.mvp.providerMode === "cli"
            ? "cli"
            : copilotReady || codexReady || geminiApiReady || geminiCliReady
                ? "cli"
                : "mock";
    const allRoles = ["planning", "secretary", "critic", "finalizer", "reviewer", "executor", "fallback_executor"];
    const geminiAvailability = runtimeMode === "cli" && geminiApiReady ? "real" : "mock";
    const geminiCliAvailability = runtimeMode === "cli" && geminiCliReady ? "real" : "mock";
    const copilotAvailability = runtimeMode === "cli" && copilotReady ? "real" : "mock";
    const codexAvailability = runtimeMode === "cli" && codexReady ? "real" : "mock";
    const claudeAvailability = runtimeMode === "cli" && claudeReady ? "real" : "mock";
    const copilotModels = {
        opus46: process.env.MVP_COPILOT_MODEL_OPUS46 ?? "claude-opus-4.6",
        gpt5mini: process.env.MVP_COPILOT_MODEL_GPT5MINI ?? "gpt-5-mini",
        gpt4o: process.env.MVP_COPILOT_MODEL_GPT4O ?? "gpt-4o",
    };
    const codexModel = process.env.MVP_CODEX_MODEL_GPT54 ?? "gpt-5";
    const geminiApiModel = process.env.GEMINI_API_MODEL ?? process.env.MVP_GEMINI_API_MODEL_25 ?? "gemini-flash-latest";
    const geminiApiProModel = process.env.MVP_GEMINI_API_MODEL_25_PRO ?? process.env.GEMINI_API_MODEL_PRO ?? "gemini-2.5-pro";
    const geminiCliModels = {
        pro31: process.env.MVP_GEMINI_CLI_MODEL_31_PRO ?? "gemini-3.1-pro-preview",
        flash31: process.env.MVP_GEMINI_CLI_MODEL_31_FLASH ?? "gemini-3.1-flash-preview",
    };
    const claudeModels = {
        gpt54: process.env.MVP_CLAUDE_MODEL_GPT54,
    };
    const planners = [
        new HeuristicPlannerAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new CopilotPlannerAdapter({
                command: env.mvp.copilot.command,
                args: env.mvp.copilot.args,
                cwd: env.localAccess.workspaceRoot,
            }, {
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                modelName: copilotModels.opus46,
            })
            : new HeuristicPlannerAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new CopilotPlannerAdapter({
                command: env.mvp.copilot.command,
                args: env.mvp.copilot.args,
                cwd: env.localAccess.workspaceRoot,
            }, {
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                modelName: copilotModels.gpt5mini,
            })
            : new HeuristicPlannerAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new CopilotPlannerAdapter({
                command: env.mvp.copilot.command,
                args: env.mvp.copilot.args,
                cwd: env.localAccess.workspaceRoot,
            }, {
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                modelName: copilotModels.gpt4o,
            })
            : new HeuristicPlannerAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiPlannerAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            })
            : new HeuristicPlannerAdapter("gemini_25_api", "Gemini 2.5", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiPlannerAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            })
            : new HeuristicPlannerAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new GeminiCliPlannerAdapter("gemini_31_pro", "Gemini 3.1pro", {
                command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                args: env.geminiRunner.args,
                cwd: env.localAccess.workspaceRoot,
            }, geminiCliModels.pro31)
            : new HeuristicPlannerAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new GeminiCliPlannerAdapter("gemini_31_flash", "Gemini 3.1flash", {
                command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                args: env.geminiRunner.args,
                cwd: env.localAccess.workspaceRoot,
            }, geminiCliModels.flash31)
            : new HeuristicPlannerAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        runtimeMode === "cli" && codexReady
            ? new CodexPlannerAdapter("codex_gpt54", "Codex gpt5.4", {
                command: env.codex.command || env.localAccess.codex.command || "codex",
                args: env.codex.args,
                cwd: env.localAccess.workspaceRoot,
            }, codexModel)
            : new HeuristicPlannerAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        new HeuristicPlannerAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const secretaries = [
        new DeterministicSecretaryAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliSecretaryAdapter({
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.opus46,
                provider: "copilot",
            })
            : new DeterministicSecretaryAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliSecretaryAdapter({
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt5mini,
                provider: "copilot",
            })
            : new DeterministicSecretaryAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliSecretaryAdapter({
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt4o,
                provider: "copilot",
            })
            : new DeterministicSecretaryAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiSecretaryAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            })
            : new DeterministicSecretaryAdapter("gemini_25_api", "Gemini 2.5", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiSecretaryAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            })
            : new DeterministicSecretaryAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliSecretaryAdapter({
                key: "gemini_31_pro",
                label: "Gemini 3.1pro",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.pro31,
                provider: "gemini",
            })
            : new DeterministicSecretaryAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliSecretaryAdapter({
                key: "gemini_31_flash",
                label: "Gemini 3.1flash",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.flash31,
                provider: "gemini",
            })
            : new DeterministicSecretaryAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        new DeterministicSecretaryAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        new DeterministicSecretaryAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const critics = [
        new DeterministicCriticAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliCriticAdapter({
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.opus46,
                provider: "copilot",
            })
            : new DeterministicCriticAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliCriticAdapter({
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt5mini,
                provider: "copilot",
            })
            : new DeterministicCriticAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliCriticAdapter({
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt4o,
                provider: "copilot",
            })
            : new DeterministicCriticAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiCriticAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            })
            : new DeterministicCriticAdapter("gemini_25_api", "Gemini 2.5", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiCriticAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            })
            : new DeterministicCriticAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliCriticAdapter({
                key: "gemini_31_pro",
                label: "Gemini 3.1pro",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.pro31,
                provider: "gemini",
            })
            : new DeterministicCriticAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliCriticAdapter({
                key: "gemini_31_flash",
                label: "Gemini 3.1flash",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.flash31,
                provider: "gemini",
            })
            : new DeterministicCriticAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        new DeterministicCriticAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        new DeterministicCriticAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const finalizers = [
        new DeterministicFinalizerAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliFinalizerAdapter({
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.opus46,
                provider: "copilot",
            })
            : new DeterministicFinalizerAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliFinalizerAdapter({
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt5mini,
                provider: "copilot",
            })
            : new DeterministicFinalizerAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliFinalizerAdapter({
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt4o,
                provider: "copilot",
            })
            : new DeterministicFinalizerAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiFinalizerAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            })
            : new DeterministicFinalizerAdapter("gemini_25_api", "Gemini 2.5", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiFinalizerAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            })
            : new DeterministicFinalizerAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliFinalizerAdapter({
                key: "gemini_31_pro",
                label: "Gemini 3.1pro",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.pro31,
                provider: "gemini",
            })
            : new DeterministicFinalizerAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliFinalizerAdapter({
                key: "gemini_31_flash",
                label: "Gemini 3.1flash",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.flash31,
                provider: "gemini",
            })
            : new DeterministicFinalizerAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        new DeterministicFinalizerAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        new DeterministicFinalizerAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const reviewers = [
        new DeterministicReviewerAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliReviewerAdapter({
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.opus46,
                provider: "copilot",
            })
            : new DeterministicReviewerAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliReviewerAdapter({
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt5mini,
                provider: "copilot",
            })
            : new DeterministicReviewerAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliReviewerAdapter({
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt4o,
                provider: "copilot",
            })
            : new DeterministicReviewerAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiReviewerAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            })
            : new DeterministicReviewerAdapter("gemini_25_api", "Gemini 2.5", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiReviewerAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            })
            : new DeterministicReviewerAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliReviewerAdapter({
                key: "gemini_31_pro",
                label: "Gemini 3.1pro",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.pro31,
                provider: "gemini",
            })
            : new DeterministicReviewerAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliReviewerAdapter({
                key: "gemini_31_flash",
                label: "Gemini 3.1flash",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.flash31,
                provider: "gemini",
            })
            : new DeterministicReviewerAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        new DeterministicReviewerAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        new DeterministicReviewerAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const geminiApiExecutorFallback = new MockCodexExecutorAdapter("gemini_25_api", "Gemini 2.5", "mock");
    const geminiApiProExecutorFallback = new MockCodexExecutorAdapter("gemini_25_pro_api", "Gemini 2.5 Pro", "mock");
    const executors = [
        new NoopExecutorAdapter("none", "Skip / None", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliExecutorAdapter({
                key: "copilot_opus46",
                label: "Copilot Opus4.6",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.opus46,
                provider: "copilot",
            })
            : new MockCodexExecutorAdapter("copilot_opus46", "Copilot Opus4.6", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliExecutorAdapter({
                key: "copilot_gpt5mini",
                label: "Copilot gpt5mini",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt5mini,
                provider: "copilot",
            })
            : new MockCodexExecutorAdapter("copilot_gpt5mini", "Copilot gpt5mini", "mock"),
        runtimeMode === "cli" && copilotReady
            ? new PlainCliExecutorAdapter({
                key: "copilot_gpt4o",
                label: "Copilot gpt4o",
                config: {
                    command: env.mvp.copilot.command,
                    args: env.mvp.copilot.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: copilotModels.gpt4o,
                provider: "copilot",
            })
            : new MockCodexExecutorAdapter("copilot_gpt4o", "Copilot gpt4o", "mock"),
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiExecutorAdapter({
                key: "gemini_25_api",
                label: "Gemini 2.5",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiModel,
            }, geminiApiExecutorFallback)
            : geminiApiExecutorFallback,
        runtimeMode === "cli" && geminiApiReady
            ? new GeminiApiExecutorAdapter({
                key: "gemini_25_pro_api",
                label: "Gemini 2.5 Pro",
                workspaceRoot: env.localAccess.workspaceRoot,
                model: geminiApiProModel,
            }, geminiApiProExecutorFallback)
            : geminiApiProExecutorFallback,
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliExecutorAdapter({
                key: "gemini_31_pro",
                label: "Gemini 3.1pro",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.pro31,
                provider: "gemini",
            })
            : new MockCodexExecutorAdapter("gemini_31_pro", "Gemini 3.1pro", "mock"),
        runtimeMode === "cli" && geminiCliReady
            ? new PlainCliExecutorAdapter({
                key: "gemini_31_flash",
                label: "Gemini 3.1flash",
                config: {
                    command: env.geminiRunner.command || env.localAccess.gemini.command || "gemini",
                    args: env.geminiRunner.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: geminiCliModels.flash31,
                provider: "gemini",
            })
            : new MockCodexExecutorAdapter("gemini_31_flash", "Gemini 3.1flash", "mock"),
        runtimeMode === "cli" && codexReady
            ? new CodexExecutorAdapter({
                command: env.codex.command || env.localAccess.codex.command || "codex",
                args: env.codex.args,
                cwd: env.localAccess.workspaceRoot,
            }, {
                mode: env.mvp.executorMode,
                key: "codex_gpt54",
                label: "Codex gpt5.4",
                modelName: codexModel,
            })
            : new MockCodexExecutorAdapter("codex_gpt54", "Codex gpt5.4", "mock"),
        runtimeMode === "cli" && claudeReady
            ? new PlainCliExecutorAdapter({
                key: "claude_gpt54",
                label: "Claude gpt5.4",
                config: {
                    command: env.mvp.claude.command,
                    args: env.mvp.claude.args,
                    cwd: env.localAccess.workspaceRoot,
                },
                modelName: claudeModels.gpt54,
                provider: "claude",
            })
            : new MockCodexExecutorAdapter("claude_gpt54", "Claude gpt5.4", "mock"),
    ];
    const baseCatalog = [
        {
            key: "none",
            label: "Skip / None",
            description: "跳过当前阶段。Planning / Secretary / Finalizer 会退回到系统内置最小化本地收敛逻辑；Executor 直接跳过执行。",
            availability: "mock",
            providerFamily: "none",
        },
        {
            key: "copilot_opus46",
            label: "Copilot Opus4.6",
            description: "Copilot CLI 机型选择项。支持强度 High / Medium / Low，以及 plan / agent 两种模式。",
            availability: copilotAvailability,
            reasoningOptions: ["high", "medium", "low"],
            operatingModeOptions: ["plan", "agent"],
            defaultReasoningLevel: "high",
            defaultOperatingMode: "agent",
            providerFamily: "copilot_cli",
            providerModel: copilotModels.opus46,
        },
        {
            key: "copilot_gpt5mini",
            label: "Copilot gpt5mini",
            description: "Copilot CLI 机型选择项。支持强度 High / Medium / Low，以及 plan / agent 两种模式。",
            availability: copilotAvailability,
            reasoningOptions: ["high", "medium", "low"],
            operatingModeOptions: ["plan", "agent"],
            defaultReasoningLevel: "high",
            defaultOperatingMode: "agent",
            providerFamily: "copilot_cli",
            providerModel: copilotModels.gpt5mini,
        },
        {
            key: "copilot_gpt4o",
            label: "Copilot gpt4o",
            description: "Copilot CLI 机型选择项。支持 plan / agent 两种模式。",
            availability: copilotAvailability,
            operatingModeOptions: ["plan", "agent"],
            defaultOperatingMode: "agent",
            providerFamily: "copilot_cli",
            providerModel: copilotModels.gpt4o,
        },
        {
            key: "claude_gpt54",
            label: "Claude gpt5.4",
            description: "Claude 包装的 GPT-5.4 入口。当前不开放 plan / agent 或强度切换。",
            availability: claudeAvailability,
            providerFamily: "claude_gpt",
            providerModel: claudeModels.gpt54 ?? "gpt-5.4",
        },
        {
            key: "codex_gpt54",
            label: "Codex gpt5.4",
            description: "Codex CLI 入口。支持强度 High / Medium / Low，以及 plan / agent 两种模式。",
            availability: codexAvailability,
            reasoningOptions: ["high", "medium", "low"],
            operatingModeOptions: ["plan", "agent"],
            defaultReasoningLevel: "high",
            defaultOperatingMode: "agent",
            providerFamily: "codex_cli",
            providerModel: codexModel,
        },
        {
            key: "gemini_25_api",
            label: "Gemini 2.5",
            description: geminiAvailability === "real"
                ? "Gemini API key 直连入口。"
                : "Gemini API key 未配置时回退为本地调试链路。",
            availability: geminiAvailability,
            providerFamily: "gemini_api",
            providerModel: geminiApiModel,
        },
        {
            key: "gemini_25_pro_api",
            label: "Gemini 2.5 Pro",
            description: geminiAvailability === "real"
                ? "Gemini 2.5 Pro API key 直连入口，可作为 Gemini CLI 容量/额度不足时的回退模型。"
                : "Gemini API key 未配置时回退为本地调试链路。",
            availability: geminiAvailability,
            providerFamily: "gemini_api",
            providerModel: geminiApiProModel,
        },
        {
            key: "gemini_31_pro",
            label: "Gemini 3.1pro",
            description: "Gemini CLI 机型选择项。支持 plan / agent 两种模式。",
            availability: geminiCliAvailability,
            operatingModeOptions: ["plan", "agent"],
            defaultOperatingMode: "agent",
            providerFamily: "gemini_cli",
            providerModel: geminiCliModels.pro31,
        },
        {
            key: "gemini_31_flash",
            label: "Gemini 3.1flash",
            description: "Gemini CLI 机型选择项。支持 plan / agent 两种模式。",
            availability: geminiCliAvailability,
            operatingModeOptions: ["plan", "agent"],
            defaultOperatingMode: "agent",
            providerFamily: "gemini_cli",
            providerModel: geminiCliModels.flash31,
        },
    ];
    const modelCatalog = baseCatalog.map((item) => ({
        ...item,
        supportedRoles: [...allRoles],
        runtimeMode: runtimeMode,
    }));
    return new MvpAdapterRegistry(runtimeMode, {
        modelCatalog,
        planners,
        secretaries,
        critics,
        finalizers,
        reviewers,
        executors,
    });
}
function resolveDefaultMvpRuntimeMode(env, registry) {
    if (env.mvp.providerMode === "mock") {
        return "mock";
    }
    if (env.mvp.providerMode === "cli") {
        return "cli";
    }
    return registry.runtimeMode;
}
async function ensureDefaultApprovalPolicies(store, extraPolicies = []) {
    await Promise.all([
        store.upsertApprovalPolicy({
            key: "cli_authorization",
            name: "CLI 授权续跑",
            description: "当 Codex/Gemini CLI 需要继续授权时，进入人工审批。",
            mode: "manual",
            priority: 10,
            matchTaskTypes: ["CODING"],
            matchRunners: ["codex", "gemini"],
        }),
        store.upsertApprovalPolicy({
            key: "desktop_control",
            name: "桌面控制观察",
            description: "涉及截图、打开目录、桌面操作时记录审批计划，便于在控制台追踪。",
            mode: "observe",
            priority: 30,
            matchKeywords: ["截图", "桌面", "打开", "文件夹", "目录"],
        }),
        store.upsertApprovalPolicy({
            key: "filesystem_write",
            name: "工程写入观察",
            description: "涉及代码修改、写文件、重构时进入工程写入观察策略。",
            mode: "observe",
            priority: 40,
            matchTaskTypes: ["CODING"],
            matchKeywords: ["修改", "编辑", "修复", "实现", "重构", "新增", "删除", "rename", "edit", "fix", "implement"],
        }),
        store.upsertApprovalPolicy({
            key: "model_upgrade",
            name: "高阶模型升级",
            description: "明确要求切换更强模型时保留审批记录。",
            mode: "manual",
            priority: 60,
            matchKeywords: ["专家模式", "更好的模型", "更强模型", "升级模型", "高级模型"],
        }),
        ...extraPolicies.map((policy) => store.upsertApprovalPolicy(policy)),
    ]).catch(() => undefined);
}
