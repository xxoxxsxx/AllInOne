import { getDocumentsDB, statusOf } from "./documents/db";
import { getFilmDb, listRolls } from "./filmlog/store";
import { businessDate } from "./funding/dates";
import { FundingStore } from "./funding/store";
import { shanghaiDayRange } from "./home-stats";
import { listUpcomingRechargeCandidates } from "./ledger/recharge-reminders";
import { latestDeliveryIssues } from "./reminders/overview";
import { getRemindersDB } from "./reminders/store";
import { plansDB } from "./plans";
import { listPendingTasks } from './reminders/tasks';
import { getTravelDB, listTripSummaries } from "./travel/db";
import { getDB } from "@/modules/stocks/store";

const day = 86_400_000;
const clock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
type Task = { title: string; href: string; when: string };
export type QueueKind = 'action' | 'upcoming' | 'alert';
export type TaskGroup = { kind: QueueKind; label: string; href: string; tone: "green" | "red" | "amber"; count: number; items: Task[] };

/** 首页仅提供定位信息。证件号、完整 CDK、资金金额、推送错误详情留在各业务页面。 */
export async function homeQueue(enabled: string[], now = Date.now()) {
  const groups: TaskGroup[] = [];
  const unavailable: string[] = [];
  const { startMs, endMs } = shanghaiDayRange(now);
  const date = (ms: number) => businessDate(new Date(ms).toISOString());
  const today = date(now);
  const add = (kind: QueueKind, label: string, href: string, tone: TaskGroup["tone"], items: Task[]) => {
    if (items.length) groups.push({ kind, label, href, tone, count: items.length, items: items.slice(0, 5) });
  };
  async function collect(id: string, label: string, read: () => void | Promise<void>) {
    if (!enabled.includes(id)) return;
    try { await read(); } catch (error) {
      unavailable.push(label);
      console.error(`首页待办读取失败 ${id}`, error);
    }
  }
  await collect("reminders", "提醒事项", () => {
    const db = getRemindersDB();
    const rows = db.prepare(`SELECT r.id, substr(r.text,1,64) AS title,
      coalesce(s.retry_at,case when s.kind='once' and s.sent=0 and s.missed_at is null then s.at
        when s.kind='interval' and s.sent<s.total then s.next_at when s.kind='cron' then s.next_at end) AS due
      FROM reminders r JOIN reminder_schedules s ON r.id=s.reminder_id
      WHERE r.enabled=1 AND s.enabled=1 AND due < ? AND (s.kind!='once' OR s.retry_at IS NOT NULL OR due>=?)
      ORDER BY due`).all(new Date(endMs).toISOString(), new Date(now-day).toISOString()) as { id: number; title: string; due: string }[];
    const toReminder = (id: number) => `/reminders#reminder-${id}`;
    const issues = [...latestDeliveryIssues(db).values()].filter(row => Date.parse(row.attempted_at) >= startMs - 6*day);
    add('alert', "提醒推送异常 · 近 7 天", "/reminders?view=failed", "red", issues.map(row => ({
      title: `提醒 #${row.reminder_id} · ${row.status === 'failed' ? '投递失败' : '未完全送达'}`,
      when: clock.format(Date.parse(row.attempted_at)), href: toReminder(row.reminder_id),
    })));
    const tasks = listPendingTasks(db, endMs - 1);
    const pending = tasks.filter(task => !task.snoozeUntil || Date.parse(task.snoozeUntil) <= now);
    add('action', '等待手动完成', '/reminders?view=pending', 'amber', pending.map(task => ({
      title: task.text.split('\n')[0].slice(0, 64) || '图片提醒', href: toReminder(task.reminderId),
      when: clock.format(Date.parse(task.snoozeUntil ?? task.scheduledAt)),
    })));
    const seen = new Set(tasks.map(task => task.reminderId));
    const upcoming: Task[] = tasks.filter(task => task.snoozeUntil && Date.parse(task.snoozeUntil) > now).map(task => ({
      title: task.text.split('\n')[0].slice(0, 64) || '图片提醒', href: toReminder(task.reminderId),
      when: clock.format(Date.parse(task.snoozeUntil!)),
    }));
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      upcoming.push({ title: row.title.split('\n')[0] || '图片提醒', href: toReminder(row.id), when: clock.format(Date.parse(row.due)) });
    }
    add('upcoming', '今日待办与通知计划', '/reminders?view=today', 'amber', upcoming);
  });
  await collect("tickersentry", "股票提醒", () => {
    const rows = getDB().prepare(`SELECT run_id,symbol,status,created_at FROM notifications
      WHERE status IN ('失败','部分成功','不确定') AND created_at>=? ORDER BY id DESC`)
      .all(new Date(startMs-6*day).toISOString().replace('.000Z','Z')) as {run_id: number; symbol: string; status: string; created_at: string}[];
    add('alert', "股票推送异常 · 近 7 天", "/stocks", "red", rows.map(r => ({
      title: `${r.symbol} · ${r.status}`, href: `/stocks/runs/${r.run_id}`, when: clock.format(Date.parse(r.created_at)),
    })));
  });
  await collect("funding", "券商入金", () => {
    const funding = new FundingStore();
    const names = new Map(funding.list("accounts").map(a => [a.id, a.name]));
    const pending: Task[] = [], review: Task[] = [];
    for (const t of funding.list("transfers")) {
      if (t.status === "void") continue;
      const name = names.get(t.toAccountId || t.fromAccountId || "") ?? "未关联账户";
      const title = `${name} · ${t.number ? `${t.kind === 'broker' ? '入金' : '汇款'} #${t.number}` : t.receivedCurrency}`;
      const item = { title, when: businessDate(t.confirmedAt ?? t.occurredAt), href: `/funding?tab=transfers&focus=${encodeURIComponent(t.id)}` };
      if (t.status === "pending") pending.push(item);
      else if (t.pathStatus !== "verified" || (t.historical && t.kind === "broker" && !t.allocations.length)) review.push(item);
    }
    for (const b of funding.list("batches")) {
      if (!b.voided && b.sourceStatus !== "verified") review.push({
        title: `${names.get(b.accountId) ?? '银行'} · ${b.name}`, when: businessDate(b.occurredAt), href: `/funding?tab=funds&focus=${encodeURIComponent(b.id)}`,
      });
    }
    add('action', "待确认到账", "/funding?tab=transfers&status=pending", "amber", pending);
    add('action', "资金来源与路径待核实", "/funding#fund-review", "green", review);
  });
  await collect("cdk-ledger", "CDK 台账", async () => {
    const rows = await listUpcomingRechargeCandidates(7, now);
    add('upcoming', "充值提醒日 · 未来 7 天", "/events/recharge?days=7", "amber", rows.map(r => ({
      title: [r.package_name || '未指定套餐', r.platform_name, r.record_ref || (r.cdk ? `尾号 ${r.cdk.length > 4 ? r.cdk.slice(-4) : '••••'}` : '')].filter(Boolean).join(' · '),
      when: clock.format(Date.parse(r.at)), href: `/events/${encodeURIComponent(r.id)}`,
    })));
  });
  await collect("documents", "证件夹", () => {
    const docs = getDocumentsDB().prepare(`SELECT id,title,start_date,expiry_date FROM documents d WHERE expiry_date<>''
      AND NOT EXISTS (SELECT 1 FROM document_versions v JOIN document_versions newer ON newer.series_id=v.series_id
        WHERE v.document_id=d.id AND newer.document_id>d.id) ORDER BY expiry_date`).all() as {id: number; title: string; start_date: string; expiry_date: string}[];
    const expired: Task[] = [], expiring: Task[] = [];
    for (const d of docs) {
      const { status } = statusOf(d.expiry_date, today, d.start_date);
      if (status !== 'expired' && status !== 'expiring') continue;
      (status === 'expired' ? expired : expiring).push({ title: d.title, when: d.expiry_date, href: `/documents?focus=${d.id}` });
    }
    add('alert', "已过期的证件", "/documents?status=expired", "red", expired);
    add('upcoming', "即将到期的证件", "/documents?status=expiring", "amber", expiring);
  });
  await collect("plans", "年度计划", () => {
    const year = today.slice(0, 4);
    const rows = plansDB().prepare(`SELECT id, title, due FROM plans WHERE current < target
      AND due >= ? AND due < ? ORDER BY due, id`).all(`${year}-01-01`, date(startMs + 7 * day)) as { id: number; title: string; due: string }[];
    const items = rows.map(row => ({ title: row.title, when: row.due, href: `/plans?year=${row.due.slice(0, 4)}#plan-${row.id}` }));
    add('alert', '已逾期的年度目标', `/plans?year=${year}&view=overdue`, 'red', items.filter(item => item.when < today));
    // 年末的七天可能跨年，分组链接应打开对应年份。
    const upcoming = items.filter(item => item.when >= today);
    for (const dueYear of new Set(upcoming.map(item => item.when.slice(0, 4)))) {
      add('upcoming', `${dueYear} 年目标截止 · 未来 7 天`, `/plans?year=${dueYear}`, 'amber', upcoming.filter(item => item.when.startsWith(dueYear)));
    }
  });
  await collect("travel", "旅行攻略", () => {
    const until = date(startMs + 30 * day);
    const trips = listTripSummaries(getTravelDB()).filter(t => t.startDate >= today && t.startDate < until).sort((a,b) => a.startDate.localeCompare(b.startDate));
    add('upcoming', "即将出发 · 未来 30 天", "/travel", "green", trips.map(t => ({title: t.title, when: t.startDate, href: `/travel/${t.id}`})));
  });
  await collect("filmlog", "胶卷日志", () => {
    const rolls = listRolls(getFilmDb()).filter(r => r.status === "stock" && r.expiresAt).sort((a,b) => a.expiresAt.localeCompare(b.expiresAt));
    const items = rolls.map(r => ({title: `${r.brand} ${r.film}`.trim(), when: r.expiresAt, href: `/filmlog#roll-${r.id}`}));
    add('alert', "已过期的库存胶卷", "/filmlog?status=expired", "red", items.filter(r => r.when < today));
    add('upcoming', "半年内到期的库存胶卷", "/filmlog?status=expiring", "amber", items.filter(r => r.when >= today && r.when <= date(startMs + 183*day)));
  });
  return { groups, unavailable };
}
