// @ts-nocheck
function requireAdapter(map, kind, modelKey) {
    const adapter = map.get(modelKey);
    if (!adapter) {
        throw new Error(`${kind} adapter for model "${modelKey}" is not registered.`);
    }
    return adapter;
}
export class MvpAdapterRegistry {
    runtimeMode;
    modelCatalog;
    planners = new Map();
    secretaries = new Map();
    critics = new Map();
    finalizers = new Map();
    reviewers = new Map();
    executors = new Map();
    constructor(runtimeMode, input) {
        this.runtimeMode = runtimeMode;
        this.modelCatalog = input.modelCatalog;
        input.planners.forEach((adapter) => this.planners.set(String(adapter.key), adapter));
        input.secretaries.forEach((adapter) => this.secretaries.set(String(adapter.key), adapter));
        input.critics.forEach((adapter) => this.critics.set(String(adapter.key), adapter));
        input.finalizers.forEach((adapter) => this.finalizers.set(String(adapter.key), adapter));
        input.reviewers.forEach((adapter) => this.reviewers.set(String(adapter.key), adapter));
        input.executors.forEach((adapter) => this.executors.set(String(adapter.key), adapter));
    }
    getModelCatalog() {
        return [...this.modelCatalog];
    }
    getPlannerAdapter(modelKey) {
        return requireAdapter(this.planners, "Planner", modelKey);
    }
    getSecretaryAdapter(modelKey) {
        return requireAdapter(this.secretaries, "Secretary", modelKey);
    }
    getCriticAdapter(modelKey) {
        return requireAdapter(this.critics, "Critic", modelKey);
    }
    getFinalizerAdapter(modelKey) {
        return requireAdapter(this.finalizers, "Finalizer", modelKey);
    }
    getReviewerAdapter(modelKey) {
        return requireAdapter(this.reviewers, "Reviewer", modelKey);
    }
    getExecutorAdapter(modelKey) {
        return requireAdapter(this.executors, "Executor", modelKey);
    }
}
//# sourceMappingURL=registry.js.map