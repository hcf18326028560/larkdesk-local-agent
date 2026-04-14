// @ts-nocheck
import { parseOpusPlan } from "../../parser/opus-plan-parser";
export class ManualOpusImportAdapter {
    key = "manual_opus";
    label = "Copilot / Opus 手动导入";
    available = true;
    availability = "mock";
    async importPlan(input) {
        return parseOpusPlan(input.rawPlanText || input.requirementText);
    }
}
//# sourceMappingURL=manual-opus-import.adapter.js.map