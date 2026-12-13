import Link from "next/link";
import { ToolIcon } from "@/components/tool-icon";
import { toolHref } from "@/lib/tool-entry";
import type { HomeModuleStats } from "@/lib/home-stats";
import type { ToolConfig } from "@/lib/types";
import type { TaskGroup } from "@/lib/home-queue";

const shortcuts = [
  { id: "funding", detail: "登记资金，核对入金与汇款" },
  { id: "reminders", detail: "安排日程与定时提醒" },
  { id: "documents", detail: "查看证件和到期日期" },
  { id: "framelab", detail: "给照片加上相机边框" },
];

interface HomeViewProps {
  tools: ToolConfig[];
  loadError: string | null;
  queue: { groups: TaskGroup[]; unavailable: string[] };
  stats: HomeModuleStats;
}

export function HomeView({ tools, loadError, queue, stats }: HomeViewProps) {
  const overview = queue.groups;
  const activity = [
    { href: "/stocks", icon: "chart", label: "今日股票触发", count: stats.stockAlertsToday },
    { href: "/ledger", icon: "key", label: "有效 CDK", count: stats.cdkActive },
  ].filter(({ count }) => count !== null);
  const quickLinks = shortcuts.flatMap(({ id, detail }) => {
    const tool = tools.find((item) => item.id === id && item.lifecycle === "active" && item.integration === "path" && item.openMode === "same-tab");
    return tool ? [{ id, icon: tool.icon, name: tool.name, href: toolHref(tool), detail }] : [];
  });
  const total = overview.reduce((sum, { count }) => sum + count, 0);
  const now = new Date();
  const timeZone = "Asia/Shanghai";
  const date = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone }).format(now);
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone }).format(now);
  const dateValue = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);

  return (
    <main className="portal-overview desk">
      <header className="desk-heading home-heading">
        <h1>工作台概览</h1>
        <time className="home-date" dateTime={dateValue}><strong>{date}</strong><span>{weekday}</span></time>
      </header>
      {loadError && <p className="error-banner" role="alert">工具配置加载失败：{loadError}</p>}
      {queue.unavailable.length > 0 && <p className="error-banner" role="status">部分待办暂时无法读取（{queue.unavailable.join("、")}），以下仅统计已加载的事项。</p>}
      <div className="home-dashboard">
        <section className="home-queue" aria-labelledby="home-queue-title">
          <header className="home-queue-header">
            <div>
              <h2 id="home-queue-title">待处理事项</h2>
              <p className="home-total"><strong>{total}</strong><span>项</span></p>
            </div>
            {total > 0 && (
              <div className="home-breakdown" aria-hidden="true">
                {overview.map(({ label, count, tone }) => (
                  <span key={label} data-tone={tone} style={{ flexGrow: count }} />
                ))}
              </div>
            )}
          </header>
          {overview.length > 0 ? (
            <ul className="home-rows">
              {overview.map(({ href, tone, label, count, items }, index) => (
                <li key={label}>
                  <details open={index === 0}>
                    <summary>
                      <span className="home-task-dot" data-tone={tone} aria-hidden="true" />
                      <span>{label}</span>
                      <strong>{count}</strong>
                      <span className="home-chevron" aria-hidden="true">›</span>
                    </summary>
                    <div className="home-task-list">
                      {items.map((item, i) => (
                        <Link href={item.href} prefetch={false} key={`${item.href}-${i}`}>
                          <span>{item.title}</span><span>{item.when}</span>
                        </Link>
                      ))}
                      <Link className="home-group-link" href={href} prefetch={false}>
                        {count > items.length ? `已列出前 ${items.length} 项，前往处理` : '进入模块'} ↗
                      </Link>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-empty">{queue.unavailable.length ? '已加载的模块暂无待办。' : '当前没有待处理事项。'}</p>
          )}
        </section>
        {activity.length > 0 && (
          <section className="home-activity" aria-labelledby="home-activity-title">
            <h2 id="home-activity-title">模块动态</h2>
            <ul className="home-signals">
              {activity.map(({ href, icon, label, count }) => (
                <li key={label}>
                  <Link href={href}>
                    <ToolIcon icon={icon} />
                    <strong>{count}</strong>
                    <span>{label}</span>
                    <span className="home-chevron" aria-hidden="true">↗</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {quickLinks.length > 0 && (
        <section className="home-tools" aria-labelledby="home-tools-title">
          <h2 id="home-tools-title">快捷入口</h2>
          <ul>
            {quickLinks.map(({ id, href, icon, name, detail }) => (
              <li key={id} data-tool={id}>
                <Link href={href}>
                  <ToolIcon icon={icon} />
                  <span className="home-chevron" aria-hidden="true">↗</span>
                  <span className="home-tool-name"><strong>{name}</strong><small>{detail}</small></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
