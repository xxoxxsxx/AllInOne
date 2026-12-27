import Link from "next/link";
import { ToolIcon } from "./tool-icon";
import { HomeQueue, QuickLinks, QuickCreate } from './home-actions';
import type { HomeModuleStats } from "@/lib/home-stats";
import type { ToolConfig } from "@/lib/types";
import type { TaskGroup } from "@/lib/home-queue";

interface HomeViewProps {
  tools: ToolConfig[];
  loadError: string | null;
  queue: { groups: TaskGroup[]; unavailable: string[] };
  stats: HomeModuleStats;
}

export function HomeView({ tools, loadError, queue: { groups, unavailable }, stats }: HomeViewProps) {
  const activity = [
    { href: "/stocks", icon: "chart", label: "今日股票触发", count: stats.stockAlertsToday },
    { href: "/ledger", icon: "key", label: "有效 CDK", count: stats.cdkActive },
  ].filter(({ count }) => count !== null);
  const now = new Date();
  const timeZone = "Asia/Shanghai";
  const date = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone }).format(now);
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone }).format(now);
  const dateValue = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);
  return (
    <main className="portal-overview desk">
      <header className="desk-heading home-heading">
        <h1>工作台概览</h1>
        <time className="home-date" dateTime={dateValue}><ToolIcon icon="calendar" />{date}<span>{weekday}</span></time>
        <QuickCreate />
      </header>
      {loadError && <p className="error-banner" role="alert">工具配置加载失败：{loadError}</p>}
      {unavailable.length > 0 && <p className="error-banner" role="status">部分待办暂时无法读取（{unavailable.join("、")}），以下仅统计已加载的事项。</p>}
      <div className="home-dashboard">
        <HomeQueue groups={groups} incomplete={Boolean(unavailable.length || loadError)} />
        <div className="home-side">
          {activity.length > 0 && (
            <section className="home-activity" aria-label="模块动态">
              <ul className="home-signals">
                {activity.map(({ href, icon, label, count }) => (
                  <li key={label} data-tool={icon}>
                    <Link href={href}>
                      <ToolIcon icon={icon} /><span>{label}</span><strong>{count}</strong><ToolIcon icon="arrow" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <QuickLinks tools={tools.filter(t => t.lifecycle === 'active' && t.integration === 'path' && t.openMode === 'same-tab')} />
        </div>
      </div>
    </main>
  );
}
