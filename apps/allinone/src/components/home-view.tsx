import Link from "next/link";
import { Lake } from "@/components/lake";
import { ToolIcon } from "@/components/tool-icon";
import { toolHref } from "@/lib/tool-entry";
import type { HomeModuleStats } from "@/lib/home-stats";
import type { ToolConfig } from "@/lib/types";
import type { TaskGroup } from "@/lib/home-queue";

const shortcuts = [
  { id: "funding", detail: "登记入金与汇款" },
  { id: "reminders", detail: "安排日程与定时提醒" },
  { id: "documents", detail: "查看证件有效期" },
  { id: "framelab", detail: "为照片添加边框" },
];

interface HomeViewProps {
  tools: ToolConfig[];
  loadError: string | null;
  queue: { groups: TaskGroup[]; unavailable: string[] };
  stats: HomeModuleStats;
}

function TaskList({ groups }: { groups: TaskGroup[] }) {
  return (
    <ul className="home-rows">
      {groups.map(({ href, tone, label, count, items }, index) => (
        <li key={label}>
          <details open={index === 0}>
            <summary>
              <span className="home-task-dot" data-tone={tone} aria-hidden="true" />
              <span>{label}</span>
              <strong>{count}</strong>
              <ToolIcon icon="chevron" />
            </summary>
            <div className="home-task-list">
              {items.map((item, i) => (
                <Link href={item.href} prefetch={false} key={`${item.href}-${i}`}>
                  <span>{item.title}</span><span>{item.when}</span>
                </Link>
              ))}
              <Link className="home-group-link" href={href} prefetch={false}>
                {count > items.length ? `查看全部 ${count} 项` : '进入模块'} <ToolIcon icon="arrow" />
              </Link>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function HomeView({ tools, loadError, queue: { groups, unavailable }, stats }: HomeViewProps) {
  const activity = [
    { href: "/stocks", icon: "chart", label: "今日股票触发", count: stats.stockAlertsToday },
    { href: "/ledger", icon: "key", label: "有效 CDK", count: stats.cdkActive },
  ].filter(({ count }) => count !== null);
  const quickLinks = shortcuts.flatMap(({ id, detail }) => {
    const tool = tools.find((item) => item.id === id && item.lifecycle === "active" && item.integration === "path" && item.openMode === "same-tab");
    return tool ? [{ id, icon: tool.icon, name: tool.name, href: toolHref(tool), detail }] : [];
  });
  const total = groups.reduce((sum, { count }) => sum + count, 0);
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
      </header>
      {loadError && <p className="error-banner" role="alert">工具配置加载失败：{loadError}</p>}
      {unavailable.length > 0 && <p className="error-banner" role="status">部分待办暂时无法读取（{unavailable.join("、")}），以下仅统计已加载的事项。</p>}
      <div className="home-dashboard">
        <section className="home-queue" aria-labelledby="home-queue-title">
          <header className="home-queue-header">
            <Lake />
            <h2 id="home-queue-title">待处理事项</h2>
            <p className="home-total"><strong>{total}</strong> 项</p>
            {total > 0 ? (
              <div className="home-breakdown">
                <p>共 {groups.length} 组待办</p>
                <div aria-hidden="true">
                  {groups.map(({ label, count, tone }) => (
                    <span key={label} data-tone={tone} style={{ flexGrow: count }} />
                  ))}
                </div>
              </div>
            ) : (
              <p className="home-empty">
                {!unavailable.length && !loadError && <ToolIcon icon="check" />}
                {unavailable.length || loadError ? '已加载的模块暂无待办' : '当前没有待办事项'}
              </p>
            )}
          </header>
          {groups.length > 0 && <TaskList groups={groups} />}
        </section>
        <div className="home-side">
          {activity.length > 0 && (
            <section className="home-activity" aria-label="模块动态">
              <ul className="home-signals">
                {activity.map(({ href, icon, label, count }) => (
                  <li key={label} data-tool={icon}>
                    <Link href={href}>
                      <ToolIcon icon={icon} />
                      <span>{label}</span>
                      <strong>{count}</strong>
                      <ToolIcon icon="arrow" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {quickLinks.length > 0 && (
            <section className="home-tools" aria-labelledby="home-tools-title">
              <h2 id="home-tools-title">快捷入口</h2>
              <ul>
                {quickLinks.map(({ id, href, icon, name, detail }) => (
                  <li key={id} data-tool={id}>
                    <Link href={href}>
                      <ToolIcon icon={icon} />
                      <ToolIcon icon="arrow" />
                      <strong>{name}</strong>
                      <small>{detail}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
