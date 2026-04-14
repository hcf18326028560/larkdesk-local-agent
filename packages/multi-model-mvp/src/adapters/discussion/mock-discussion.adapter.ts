// @ts-nocheck
export class MockDiscussionAdapter {
    key;
    label;
    persona;
    available = true;
    constructor(key, label, persona) {
        this.key = key;
        this.label = label;
        this.persona = persona;
    }
    async discuss(context) {
        const firstStep = context.plan.steps[0];
        const previous = context.previousRoundMessages
            .map((message) => `${message.providerLabel}: ${message.summary ?? message.content}`)
            .join(" | ");
        if (context.round === 1) {
            return [
                {
                    messageType: "support",
                    stance: "supportive",
                    content: `${this.label} 认可当前总计划的主链路，尤其是“${firstStep?.title ?? "结构化规划"}”这个起点，${this.persona.supportStyle}。`,
                    summary: `${this.label} 支持主链路并认可起始步骤。`,
                },
                {
                    messageType: "risk",
                    stance: "cautious",
                    content: `${this.label} 关注的核心风险是 ${this.persona.riskLens}，建议在 UI 和状态机里显式记录人工确认与失败回滚。`,
                    summary: `${this.label} 提醒补足确认节点和回滚链路。`,
                },
                {
                    messageType: "suggestion",
                    stance: "constructive",
                    content: `${this.label} 建议把计划步骤补充为“导入规划、两轮讨论、定稿、执行、验证、展示”六段式，并在结果页汇总 ${this.persona.suggestionStyle}。`,
                    summary: `${this.label} 建议细化阶段和结果展示。`,
                },
            ];
        }
        return [
            {
                messageType: "response",
                stance: "iterative",
                content: `${this.label} 阅读上一轮观点后认为可以收敛：${previous || "暂无其他模型观点"}。建议保留共识项，把分歧统一折叠进最终计划的风险与缓解章节。`,
                summary: `${this.label} 建议基于上一轮意见收敛并沉淀风险缓解。`,
            },
            {
                messageType: "suggestion",
                stance: "refinement",
                content: `${this.label} 第二轮补充：执行器先用 mock，但接口字段要一次设计完整，至少输出命令、日志、变更摘要和验证结果。`,
                summary: `${this.label} 建议执行器接口完整预留真实接入点。`,
            },
        ];
    }
}
//# sourceMappingURL=mock-discussion.adapter.js.map