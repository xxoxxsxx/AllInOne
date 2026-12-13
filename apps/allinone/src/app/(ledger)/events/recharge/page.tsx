import Link from "next/link";
import { listConfigItems } from "@/lib/ledger/config";
import { listRechargeRecords, listUpcomingRechargeCandidates, nextRechargeReminder, type RechargeFilters } from "@/lib/ledger/recharge-reminders";
import { formatShanghaiDateTime, toDateTimeLocalValue } from "@/lib/ledger/time";
import { RechargeSelection } from "./selection";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;
const value = (params: Params, name: string) => { const v = params[name]; return (Array.isArray(v) ? v[0] : v) || ""; };
function date(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : ""; }

export default async function RechargePage({ searchParams }: { searchParams?: Promise<Params> }) {
  const params = await (searchParams ?? Promise.resolve({}));
  const status = value(params, "status");
  const filters: RechargeFilters = {
    status: status === "all" || status === "void" || status === "replace" ? status : "active",
    from: date(value(params, "from")), to: date(value(params, "to")),
    packageCode: value(params, "packageCode"), platformCode: value(params, "platformCode"),
    counterpartyCode: value(params, "counterpartyCode"), keyword: value(params, "keyword").trim(),
  };
  const range = filters.status === "active" ? value(params, "days") : "";
  const days = range === "7" ? 7 : range === "30" ? 30 : undefined;
  const filterKey = JSON.stringify({ ...filters, days });
  const now = Date.now();
  const [rows, packages, platforms, resellers] = await Promise.all([
    days ? listUpcomingRechargeCandidates(days, now, filters) : listRechargeRecords(filters),
    listConfigItems("package"), listConfigItems("platform"), listConfigItems("reseller"),
  ]);
  const labels = { active: "有效", void: "已作废", replace: "已换新", superseded: "已有后续出货" };
  const items = rows.slice(0, 500).map((row) => {
    const active = row.status === "active";
    const at = "at" in row && typeof row.at === "string" ? row.at : active ? nextRechargeReminder(row.redeemed_at, now) : "";
    return {
      id: row.id, active, at,
      label: `${labels[row.status]} · ${row.package_name || "未指定套餐"} · ${row.cdk || `无 CDK · ${row.record_ref || row.id}`}`,
      details: [row.platform_name, row.counterparty_name, row.note].filter(Boolean).join(" · "),
      redeemed: formatShanghaiDateTime(row.redeemed_at), reminder: at ? formatShanghaiDateTime(at) : "",
    };
  });
  const distribution = new Map<string, number>();
  for (const row of rows.slice(0, 500)) {
    const day = String(Number(toDateTimeLocalValue(row.redeemed_at).slice(8, 10)));
    distribution.set(day, (distribution.get(day) ?? 0) + 1);
  }
  const selectClass = "h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3";
  return <main className="ledger-workspace"><div className="flex min-w-0 flex-col">
    <header className="ui-heading"><div><h1>兑换时间与提醒</h1><p className="ui-subtitle">筛选兑换记录，选择需要关注的项目，确认后创建一次提醒。</p></div><div className="ui-actions"><Link href="/events" className="ui-button">返回 CDK 台账</Link><Link href="/reminders" className="ui-button">提醒事项</Link></div></header>
    <section className="ui-panel"><form key={filterKey} action="/events/recharge" method="get" className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <label className="flex flex-col gap-2"><span>兑换开始日期</span><input className={selectClass} type="date" name="from" defaultValue={filters.from} /></label>
        <label className="flex flex-col gap-2"><span>兑换结束日期</span><input className={selectClass} type="date" name="to" defaultValue={filters.to} /></label>
        <label className="flex flex-col gap-2"><span>CDK / 台账编号 / 备注</span><input className={selectClass} name="keyword" defaultValue={filters.keyword} /></label>
        <label className="flex flex-col gap-2"><span>套餐</span><select className={selectClass} name="packageCode" defaultValue={filters.packageCode}><option value="">全部套餐</option>{packages.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className="flex flex-col gap-2"><span>售卖平台</span><select className={selectClass} name="platformCode" defaultValue={filters.platformCode}><option value="">全部平台</option>{platforms.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className="flex flex-col gap-2"><span>下游对象</span><select className={selectClass} name="counterpartyCode" defaultValue={filters.counterpartyCode}><option value="">全部下游</option>{resellers.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className="flex flex-col gap-2"><span>出货状态</span><select className={selectClass} name="status" defaultValue={filters.status}><option value="active">仅有效出货</option><option value="all">全部（含作废和换新）</option><option value="void">已作废</option><option value="replace">已换新</option></select></label>
        <label className="flex flex-col gap-2"><span>下次提醒（仅有效出货）</span><select className={selectClass} name="days" defaultValue={days ?? ""}><option value="">不限时间</option><option value="7">未来 7 天</option><option value="30">未来 30 天</option></select></label>
      </div><div className="flex flex-wrap gap-2"><button className="ui-button ui-primary">筛选</button><Link className="ui-button" href="/events/recharge">清除筛选</Link></div>
    </form><p className="mt-3 text-sm text-muted">仅有效出货可设置提醒，无 CDK 的出货按台账编号独立计算。按上海时间计算；目标月没有对应日期时，以该月最后一天为准，再提前一天提醒。</p>{rows.length > 500 && <p role="alert" className="mt-3">匹配超过 500 条，仅显示前 500 条，请缩小筛选范围。</p>}</section>
    <section className="ui-panel mt-5"><h2>兑换日期分布</h2><p className="mt-2 text-sm text-muted">按每月日期统计当前显示的 {items.length} 条记录，帮助发现集中的兑换日。</p><div className="mt-3 flex flex-wrap gap-2">{[...distribution].sort((a, b) => Number(a[0]) - Number(b[0])).map(([day, count]) => <span key={day} className="rounded-lg border border-border px-3 py-2 text-sm">{day} 日：{count} 条</span>)}{!items.length && <span className="text-sm text-muted">暂无数据</span>}</div></section>
    <RechargeSelection key={filterKey} items={items} />
  </div></main>;
}
