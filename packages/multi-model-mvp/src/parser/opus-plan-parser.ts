// @ts-nocheck
export function parseOpusPlan(rawText) {
    const normalized = rawText.trim();
    const lines = normalized.split(/\r?\n/).map((line) => line.trim());
    const sections = collectSections(lines);
    const goal = firstNonEmpty([
        extractSectionText(sections, ["总目标", "目标", "goal", "objective"]),
        inferGoalFromIntro(lines),
        "完成用户提出的多模型协同办公编排任务。",
    ]);
    const risks = extractBullets(sections, ["风险", "risks", "风险提示"]);
    const acceptanceCriteria = extractBullets(sections, ["验收标准", "acceptance", "acceptance criteria"]);
    const steps = extractSteps(normalized);
    return {
        goal,
        summary: `${goal} 共 ${steps.length} 个步骤，聚焦规划导入、讨论收敛、执行与展示闭环。`,
        steps: steps.length > 0 ? steps : buildFallbackSteps(goal),
        risks,
        acceptanceCriteria,
        rawText: normalized,
    };
}
function collectSections(lines) {
    const sections = new Map();
    let current = "root";
    sections.set(current, []);
    for (const line of lines) {
        const heading = line.match(/^#{1,6}\s*(.+)$/) ?? line.match(/^([一二三四五六七八九十\d]+[、.)）]\s*.+)$/);
        if (heading) {
            current = cleanSectionKey(heading[1] ?? heading[0]);
            if (!sections.has(current)) {
                sections.set(current, []);
            }
            continue;
        }
        sections.get(current)?.push(line);
    }
    return sections;
}
function cleanSectionKey(input) {
    return input.replace(/^[一二三四五六七八九十\d]+[、.)）]\s*/, "").trim().toLowerCase();
}
function extractSectionText(sections, candidates) {
    const keys = [...sections.keys()];
    const match = keys.find((key) => candidates.some((candidate) => key.includes(candidate.toLowerCase())));
    if (!match) {
        return null;
    }
    const text = (sections.get(match) ?? []).join(" ").trim();
    return text || null;
}
function extractBullets(sections, candidates) {
    const text = extractSectionText(sections, candidates);
    if (!text) {
        return [];
    }
    return text
        .split(/\n|；|;/)
        .map((entry) => entry.replace(/^[-*•]\s*/, "").trim())
        .filter(Boolean);
}
function inferGoalFromIntro(lines) {
    for (const line of lines) {
        if (!line) {
            continue;
        }
        if (/总目标|目标|goal|objective/i.test(line)) {
            return line.replace(/^[-*#\s]+/, "").trim();
        }
        if (line.length >= 12) {
            return line;
        }
    }
    return null;
}
function extractSteps(rawText) {
    const blocks = rawText
        .split(/\r?\n(?=(?:\d+[.)]|[-*]\s|[一二三四五六七八九十]+[、.)）]))/g)
        .map((block) => block.trim())
        .filter(Boolean);
    const parsed = [];
    for (const block of blocks) {
        const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const head = lines[0] ?? "";
        const stepMatch = head.match(/^(?:\d+[.)]|[一二三四五六七八九十]+[、.)）]|[-*])\s*(.+)$/);
        if (!stepMatch) {
            continue;
        }
        const title = stepMatch[1].trim();
        const body = lines.slice(1).join(" ");
        parsed.push({
            title,
            description: body || `${title}，并补充必要的执行说明。`,
            risks: extractInlineItems(block, /(风险|risk)/i),
            acceptanceCriteria: extractInlineItems(block, /(验收|acceptance)/i),
            requiresHumanConfirmation: /确认|审批|approval/i.test(block),
            stepOrder: parsed.length + 1,
        });
    }
    return parsed;
}
function extractInlineItems(block, marker) {
    const lines = block.split(/\r?\n/);
    return lines
        .filter((line) => marker.test(line))
        .flatMap((line) => line
        .split(/[；;、]/)
        .map((entry) => entry.replace(/^[-*•]\s*/, "").trim())
        .filter(Boolean));
}
function buildFallbackSteps(goal) {
    return [
        {
            title: "导入并结构化规划",
            description: `${goal}，先把外部规划结果转成结构化步骤。`,
            risks: ["原始规划格式不统一，可能需要人工修正。"],
            acceptanceCriteria: ["计划被成功解析并可确认。"],
            requiresHumanConfirmation: true,
            stepOrder: 1,
        },
        {
            title: "组织多模型讨论",
            description: "让 Gemini、Codex、GPT-5.4 API 围绕计划进行两轮讨论并沉淀建议。",
            risks: ["模型意见可能冲突。"],
            acceptanceCriteria: ["形成可采纳的讨论建议集。"],
            requiresHumanConfirmation: false,
            stepOrder: 2,
        },
        {
            title: "定稿并执行",
            description: "收敛讨论意见，生成最终执行计划并推动执行器产出结果。",
            risks: ["执行阶段可能失败，需要回滚。"],
            acceptanceCriteria: ["输出执行摘要和验证结果。"],
            requiresHumanConfirmation: true,
            stepOrder: 3,
        },
    ];
}
function firstNonEmpty(values) {
    for (const value of values) {
        if (value && value.trim()) {
            return value.trim();
        }
    }
    return "";
}
//# sourceMappingURL=opus-plan-parser.js.map