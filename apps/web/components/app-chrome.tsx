"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

function isTaskRoute(pathname: string) {
  return pathname.startsWith("/tasks/");
}

export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const taskRoute = isTaskRoute(pathname);
  const skillsRoute = pathname === "/skills";

  return (
    <div className={`app-shell ${taskRoute ? "app-shell-task" : "app-shell-home"}`}>
      <header className="topbar app-topbar-shell">
        <div className="app-topbar-left">
          <div>
            <Link className="brand" href="/">
              IAI
            </Link>
            <div className="brand-subtitle">多模型编排工作台</div>
          </div>
          <nav className="app-topbar-nav" aria-label="全局导航">
            <Link className={`app-topbar-link ${pathname === "/" ? "is-active" : ""}`} href="/">
              工作台
            </Link>
            <Link className={`app-topbar-link ${skillsRoute ? "is-active" : ""}`} href="/skills">
              Skills
            </Link>
            <Link className={`app-topbar-link ${taskRoute ? "is-active" : ""}`} href={taskRoute ? pathname : "/"}>
              当前任务
            </Link>
          </nav>
        </div>
        <div className="app-topbar-right">
          <span className="app-topbar-chip">Web MVP</span>
          <span className="app-topbar-chip">多模型监督链</span>
          <span className="app-topbar-chip accent">{skillsRoute ? "技能管理" : taskRoute ? "任务视图" : "首页总览"}</span>
        </div>
      </header>
      <div className="app-content-shell">{children}</div>
    </div>
  );
}
