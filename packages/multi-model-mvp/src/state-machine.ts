// @ts-nocheck
const ALLOWED_TRANSITIONS = {
    created: ["planning", "failed"],
    planning: ["awaiting_plan_confirmation", "failed"],
    awaiting_plan_confirmation: ["plan_confirmed", "planning", "failed"],
    plan_confirmed: ["discussion", "failed"],
    discussion: ["awaiting_discussion_approval", "failed"],
    awaiting_discussion_approval: ["finalized", "discussion", "failed"],
    finalized: ["executing", "failed"],
    executing: ["validating", "failed"],
    validating: ["awaiting_result_review", "failed"],
    awaiting_result_review: ["completed", "finalized", "failed"],
    completed: [],
    failed: ["created", "planning", "discussion", "finalized", "executing", "validating", "awaiting_result_review"],
};
const ROLLBACK_TARGETS = {
    planning: "created",
    discussion: "plan_confirmed",
    executing: "finalized",
    validating: "executing",
    awaiting_result_review: "finalized",
};
export function canTransition(from, to) {
    return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}
export function assertTransition(from, to) {
    if (!canTransition(from, to)) {
        throw new Error(`Invalid MVP task transition: ${from} -> ${to}`);
    }
}
export function getRollbackTarget(status) {
    return ROLLBACK_TARGETS[status] ?? null;
}
//# sourceMappingURL=state-machine.js.map