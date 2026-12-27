import Link from "next/link";
import { backupOverview } from "@/lib/backup";
import { AlertButton, CreateButton } from "./controls";
import "./backups.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "数据备份 · 我的工具箱" };

const date = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" });

function bytes(value: number | null) {
  if (value === null) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${Number(value.toFixed(1))} ${units[unit]}`;
}

export default async function BackupsPage() {
  const status = await backupOverview();
  const { configured, running, scheduled, hours, latest, check, size, keep, count, alerts, usage } = status;
  const due = latest + hours * 3_600_000;
  const validKeep = Number.isInteger(keep) && keep >= 1 && keep <= 365;
  const next = !scheduled ? "未启用" : running ? "正在执行" : count === null ? "待检查"
    : due <= Date.now() ? "下次检查时执行" : date.format(due);
  return <div className="backups">
    <header className="ui-heading">
      <div>
        <h1>数据备份</h1>
        <p className="ui-subtitle">每份备份在隔离目录中通过恢复校验后才会发布。时间均为北京时间。</p>
      </div>
      <CreateButton configured={configured && validKeep} running={running} />
    </header>
    {!configured && <p className="backup-warning">尚未配置 BACKUP_DIR，请设置独立的备份目录。</p>}
    {configured && !status.validHours && <p className="backup-warning">BACKUP_INTERVAL_HOURS 应为 1 至 8760 的整数，自动备份未启动。</p>}
    {!validKeep && <p className="backup-warning">BACKUP_KEEP 应为 1 至 365 的整数。</p>}
    {configured && count === null && validKeep && <p className="backup-warning">暂时无法读取备份记录，请检查目录配置和访问权限。</p>}
    {status.failedAt && <p className="backup-warning">{date.format(status.failedAt)} 备份失败，未发布新备份。</p>}
    <section className="ui-panel">
      <h2>备份概览</h2>
      <dl>
        <div><dt>上次成功备份</dt><dd>{latest ? date.format(latest) : count === 0 ? "暂无备份" : "—"}</dd></div>
        <div><dt>最近恢复校验</dt><dd>{check ? <><span className={check.passed ? "backup-ok" : "backup-error"}>{check.passed ? "通过" : "失败"}</span> · {date.format(check.at)}</> : "暂无记录"}</dd></div>
        <div><dt>下次预计备份</dt><dd>{next}</dd></div>
        <div><dt>最新备份数据大小</dt><dd>{bytes(size)}</dd></div>
        <div><dt>保留数量 / 上限</dt><dd>{count ?? "—"} / {validKeep ? keep : "—"} 份</dd></div>
        <div><dt>自动备份间隔</dt><dd>{scheduled ? `${hours} 小时` : "未启用"}</dd></div>
      </dl>
      {scheduled && <p>系统每 15 分钟检查一次，手动备份成功后会重新计算下次时间。</p>}
    </section>
    <div className="ui-split">
      <section className="ui-panel">
        <h2>当前数据用量{usage && ` · ${bytes(usage.bytes)}`}</h2>
        {usage?.rows.length ? <table>
          <thead><tr><th>模块</th><th>数据</th><th>附件</th></tr></thead>
          <tbody>{usage.rows.map(row => <tr key={row.label}>
            <th scope="row">{row.label}</th><td>{bytes(row.data)}</td><td>{bytes(row.attachments)}</td>
          </tr>)}</tbody>
        </table> : <p>{usage ? "暂无可备份文件。" : "无法统计用量，请检查数据目录和文件权限。"}</p>}
        <p>按可备份文件大小统计，不含 SQLite 临时日志。附件包括照片、图片和证件文件。</p>
      </section>
      <aside className="ui-panel ui-rail">
        <h2>备份失败推送</h2>
        <strong>{alerts === null ? "设置暂不可用" : alerts ? "已开启" : "已关闭"}</strong>
        <p>通过已启用的<Link href="/channels">全局推送渠道</Link>发送。连续失败只提醒一次，下一次成功后重置。</p>
        <p>消息不含文件名、路径或错误详情。</p>
        {alerts !== null && <AlertButton enabled={alerts} />}
      </aside>
    </div>
  </div>;
}
