import Link from "next/link";
import { ToolIcon } from "@/components/tool-icon";
import { toolHref } from "@/lib/tool-entry";
import type { HomeModuleStats } from "@/lib/home-stats";
import type { ToolConfig } from "@/lib/types";

const shortcuts = [
  { id: "funding", detail: "登记资金，核对入金与汇款" },
  { id: "reminders", detail: "安排日程与定时提醒" },
  { id: "documents", detail: "查看证件和到期日期" },
  { id: "framelab", detail: "给照片加上相机边框" },
];

interface HomeViewProps {
  tools: ToolConfig[];
  loadError: string | null;
  documentSummary: { expiring: number; expired: number } | null;
  documentReminderError: boolean;
  filmSummary: { expired: number; soon: number } | null;
  fundingPending: number | null;
  stats: HomeModuleStats;
}

export function HomeView({ tools, loadError, documentSummary, documentReminderError, filmSummary, fundingPending, stats }: HomeViewProps) {
  const overview = [
    { href: "/reminders", tone: "amber", label: "今日待办提醒", count: stats.remindersToday },
    { href: "/funding#fund-review", tone: "green", label: "资金来源与路径待核实", count: fundingPending },
    { href: "/documents?status=expiring", tone: "amber", label: "即将到期的证件", count: documentSummary?.expiring ?? null },
    { href: "/documents?status=expired", tone: "red", label: "已过期的证件", count: documentSummary?.expired ?? null },
    { href: "/filmlog", tone: "red", label: "已过期的库存胶卷", count: filmSummary?.expired ?? null },
    { href: "/filmlog", tone: "amber", label: "半年内到期的库存胶卷", count: filmSummary?.soon ?? null },
  ].filter((item): item is typeof item & { count: number } => item.count !== null && item.count > 0);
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
      {documentReminderError && <p className="error-banner" role="status">暂时无法读取证件到期信息，请打开证件夹检查。</p>}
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
              {overview.map(({ href, tone, label, count }) => (
                <li key={label}>
                  <Link href={href}>
                    <span className="home-task-dot" data-tone={tone} aria-hidden="true" />
                    <span>{label}</span>
                    <strong>{count}</strong>
                    <span className="home-chevron" aria-hidden="true">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-empty">当前没有待处理事项。</p>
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
