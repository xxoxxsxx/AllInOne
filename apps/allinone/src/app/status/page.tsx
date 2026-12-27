import { getStatuses, STATUS_LABEL } from "@/lib/health";
import type { HealthState } from "@/lib/types";
import { loadCatalog } from "@/lib/tools";
import { schedulerHealth } from "@/lib/scheduler-health";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "工具状态 · 我的工具箱",
};

function formatTime(iso: string | null): string {
  if (!iso) return "尚未检查";
  const time = new Date(iso);
  return isNaN(time.getTime()) ? "尚未检查" : time.toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default async function StatusPage() {
  const { tools } = loadCatalog();
  let statuses: Awaited<ReturnType<typeof getStatuses>> = [];
  try {
    statuses = await getStatuses();
  } catch {
    statuses = [];
  }
  const byId = new Map(statuses.map((s) => [s.id, s]));

  const rows = tools.map((tool) => {
    const status = byId.get(tool.id);
    const state: HealthState = tool.integration === "external" ? "unmonitored" : (status?.state ?? "unknown");
    return { tool, state, checkedAt: status?.checkedAt ?? null };
  }).sort((left, right) => Number(right.state === "unreachable") - Number(left.state === "unreachable"));

  return (
    <div className="service-workspace">
      <header className="ui-heading ui-heading-stack">
        <h1>服务状态</h1>
        <p className="ui-subtitle">状态来自服务端定期检查，“可访问”仅表示检查目标通过，不代表业务功能或通知链路正常。</p>
      </header>
      <section className="ui-panel">
        <h2>后台任务</h2>
        <p className="ui-subtitle">显示当前进程最近一次检查的结果和北京时间。连续三个检查周期没有更新会标为超时。</p>
        <table aria-label="后台任务状态">
          <thead><tr><th scope="col">任务</th><th scope="col">状态</th><th scope="col">最近检查</th></tr></thead>
          <tbody>{schedulerHealth().map(row => (
            <tr key={row.job}>
              <td className="status-item-name">{row.label}</td>
              <td className="status-label" data-state={row.failed ? 'unreachable' : 'ok'}>{row.result}</td>
              <td className="status-item-detail">{formatTime(row.checkedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <section className="ui-panel">
        <h2>工具可用性</h2>
        <table aria-label="各工具的服务状态">
          <thead><tr><th scope="col">工具</th><th scope="col">状态</th><th scope="col">最近检查</th></tr></thead>
          <tbody>
            {rows.map(({ tool, state, checkedAt }) => {
              const maintenance = tool.lifecycle === "maintenance";
              const indicator = maintenance ? "unknown" : state;
              return (
                <tr key={tool.id}>
                  <td className="status-item-name">{tool.name}</td>
                  <td className="status-label" data-state={indicator}>
                    <span className={"status-dot " + indicator} aria-hidden="true" />
                    {maintenance ? "维护中" : STATUS_LABEL[state]}
                  </td>
                  <td className="status-item-detail">
                    {maintenance ? (tool.maintenanceMessage ?? "该工具正在维护中。") : formatTime(checkedAt)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
