"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SkillStudioPanel } from "../../components/skill-studio-panel";
import { api } from "../../lib/api";
import { usePolling } from "../../lib/polling";
import type { MvpSkillConfig } from "../../lib/types";

const MAX_AUTO_SELECTED_SKILLS = 20;

export default function SkillsPage() {
  const [selectedSkills, setSelectedSkills] = useState<MvpSkillConfig[]>([]);
  const [skillsRefreshTick, setSkillsRefreshTick] = useState(0);
  const { data: skillsData, loading, error } = usePolling(() => api.listSkills(), [skillsRefreshTick], 15000);

  const availableSkills = useMemo(
    () => (skillsData?.skills ?? []).filter((skill) => skill.status === "active" && skill.enabled),
    [skillsData?.skills],
  );

  const autoSelectedSkills = useMemo<MvpSkillConfig[]>(
    () =>
      availableSkills.slice(0, MAX_AUTO_SELECTED_SKILLS).map((skill) => ({
        id: skill.id,
        label: skill.name,
        description: skill.description,
      })),
    [availableSkills],
  );

  useEffect(() => {
    if (autoSelectedSkills.length === 0) {
      return;
    }
    setSelectedSkills((current) => (current.length === 0 ? autoSelectedSkills : current));
  }, [autoSelectedSkills]);

  return (
    <div className="skills-page-shell">
      <section className="skills-page-hero">
        <div className="skills-page-hero-copy">
          <span className="skills-page-kicker">Skills management</span>
          <h1>技能管理 / 浏览 / 编辑</h1>
          <p>
            左侧边栏只保留轻量入口，完整的技能浏览、搜索、选择、移除、启用、停用、采纳、隔离、恢复、编辑与新建操作集中在这个全屏级页面中完成。
          </p>
        </div>
        <div className="skills-page-hero-actions">
          <Link className="button ghost" href="/">
            返回工作台
          </Link>
        </div>
      </section>

      <SkillStudioPanel
        open
        availableSkills={skillsData?.skills ?? []}
        selectedSkills={selectedSkills}
        loading={loading}
        error={error}
        onChange={setSelectedSkills}
        onRefresh={async () => setSkillsRefreshTick((value) => value + 1)}
      />
    </div>
  );
}
