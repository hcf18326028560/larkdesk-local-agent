// @ts-nocheck
export function synthesizeFinalPlan(plan, secretarySummary, criticReview, finalizerOutput) {
    const executionSteps = plan.steps.map((step, index) => ({
        ...step,
        description: index === 0
            ? `${step.description} 已结合秘书摘要与最终定稿进行收敛。`
            : step.description,
    }));
    const risks = unique([...plan.risks, ...secretarySummary.risks, ...(criticReview?.risks ?? [])]);
    const mitigations = unique([
        ...secretarySummary.decisionNotes,
        ...(criticReview?.recommendedChanges ?? []),
        ...finalizerOutput.rollbackNotes,
    ]);
    const acceptanceCriteria = unique([...plan.acceptanceCriteria, ...finalizerOutput.validationChecklist]);
    const markdown = [
        "# 最终执行计划",
        "",
        "## 目标",
        plan.goal,
        "",
        "## 执行顺序",
        ...finalizerOutput.finalOrder.map((item, index) => `${index + 1}. ${item}`),
        "",
        "## 关键步骤",
        ...executionSteps.map((step) => `${step.stepOrder}. ${step.title}：${step.description}`),
        "",
        "## 采纳变更",
        ...finalizerOutput.adoptedChanges.map((item) => `- ${item}`),
        "",
        "## 风险与缓解",
        ...risks.map((item) => `- 风险：${item}`),
        ...mitigations.map((item) => `- 缓解：${item}`),
        "",
        "## 验证清单",
        ...finalizerOutput.validationChecklist.map((item) => `- ${item}`),
        "",
        "## 回滚说明",
        ...finalizerOutput.rollbackNotes.map((item) => `- ${item}`),
    ].join("\n");
    return {
        goal: plan.goal,
        summary: `${plan.goal}，已基于秘书摘要${criticReview ? "和 critic 审视" : ""}形成最终执行稿。`,
        executionSteps,
        adoptedChanges: finalizerOutput.adoptedChanges,
        rejectedChanges: finalizerOutput.rejectedChanges,
        finalOrder: finalizerOutput.finalOrder,
        risks,
        mitigations,
        acceptanceCriteria,
        validationChecklist: finalizerOutput.validationChecklist,
        rollbackNotes: finalizerOutput.rollbackNotes,
        markdown,
    };
}
function unique(items) {
    return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}
//# sourceMappingURL=final-plan-synthesizer.js.map