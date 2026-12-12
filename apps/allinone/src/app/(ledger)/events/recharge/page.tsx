import Link from "next/link";
import { listConfigItems } from "@/lib/ledger/config";
import { listRechargeRecords, nextRechargeReminder, type RechargeFilters } from "@/lib/ledger/recharge-reminders";
import { formatShanghaiDateTime, toDateTimeLocalValue } from "@/lib/ledger/time";
import { RechargeSelection } from "./selection";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;
const value = (params: Params, name: string) => { const v = params[name]; return (Array.isArray(v) ? v[0] : v) || ""; };
function date(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : ""; }

export default async function RechargePage({ searchParams }: { searchParams?: Promise<Params> }) {
  const params = await (searchParams ?? Promise.resolve({}));
  const filters: RechargeFilters = { from: date(value(params, "from")), to: date(value(params, "to")), packageCode: value(params, "packageCode"), platformCode: value(params, "platformCode"), counterpartyCode: value(params, "counterpartyCode"), keyword: value(params, "keyword").trim() };
  const [rows, packages, platforms, resellers] = await Promise.all([listRechargeRecords(filters), listConfigItems("package"), listConfigItems("platform"), listConfigItems("reseller")]);
  const now = Date.now();
  const items = rows.slice(0, 500).map((row) => {
    const at = nextRechargeReminder(row.redeemed_at, now);
    return { id: row.id, label: `${row.package_name || "未指定套餐"} · ${row.cdk || row.record_ref || row.id}`, details: [row.platform_name, row.counterparty_name, row.note].filter(Boolean).join(" · "), redeemed: formatShanghaiDateTime(row.redeemed_at), reminder: formatShanghaiDateTime(at), at };
  });
  const distribution = new Map<string, number>();
  for (const row of rows.slice(0, 500)) {
    const day = String(Number(toDateTimeLocalValue(row.redeemed_at).slice(8, 10)));
    distribution.set(day, (distribution.get(day) ?? 0) + 1);
  }
  const selectClass = "h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3";
  return <main className="ledger-workspace"><div className="flex min-w-0 flex-col">
    <header className="ui-heading"><div><h1>兑换时间与提醒</h1><p className="ui-subtitle">筛选兑换记录，选择需要关注的项目，确认后创建一次提醒。</p></div><div className="ui-actions"><Link href="/events" className="ui-button">返回 CDK 台账</Link><Link href="/reminders" className="ui-button">提醒事项</Link></div></header>
    <section className="ui-panel"><form action="/events/recharge" method="get" className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <label className="flex flex-col gap-2"><span>兑换开始日期</span><input className={selectClass} type="date" name="from" defaultValue={filters.from} /></label>
        <label className="flex flex-col gap-2"><span>兑换结束日期</span><input className={selectClass} type="date" name="to" defaultValue={filters.to} /></label>
        <label className="flex flex-col gap-2"><span>CDK / 台账编号 / 备注</span><input className={selectClass} name="keyword" defaultValue={filters.keyword} /></label>
        <label className="flex flex-col gap-2"><span>套餐</span><select className={selectClass} name="packageCode" defaultValue={filters.packageCode}><option value="">全部套餐</option>{packages.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className="flex flex-col gap-2"><span>售卖平台</span><select className={selectClass} name="platformCode" defaultValue={filters.platformCode}><option value="">全部平台</option>{platforms.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className="flex flex-col gap-2"><span>下游对象</span><select className={selectClass} name="counterpartyCode" defaultValue={filters.counterpartyCode}><option value="">全部下游</option>{resellers.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
      </div><div className="flex flex-wrap gap-2"><button className="ui-button ui-primary">筛选</button><Link className="ui-button" href="/events/recharge">清除筛选</Link></div>
    </form><p className="mt-3 text-sm text-muted">仅显示已记录兑换时间的自营发货和下游代发。按上海时间计算；目标月没有对应日期时，以该月最后一天为准，再提前一天提醒。</p>{rows.length > 500 && <p role="alert" className="mt-3">匹配超过 500 条，仅显示前 500 条，请缩小筛选范围。</p>}</section>
    <section className="ui-panel mt-5"><h2>兑换日期分布</h2><p className="mt-2 text-sm text-muted">按每月日期统计当前显示的 {items.length} 条记录，帮助发现集中的兑换日。</p><div className="mt-3 flex flex-wrap gap-2">{[...distribution].sort((a, b) => Number(a[0]) - Number(b[0])).map(([day, count]) => <span key={day} className="rounded-lg border border-border px-3 py-2 text-sm">{day} 日：{count} 条</span>)}{!items.length && <span className="text-sm text-muted">暂无数据</span>}</div></section>
    <RechargeSelection key={JSON.stringify(filters)} items={items} />
  </div></main>;
}
