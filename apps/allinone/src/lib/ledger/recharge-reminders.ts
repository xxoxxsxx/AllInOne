import { dbQuery } from "@/lib/ledger/db";
import { formatShanghaiDateTime, toDateTimeLocalValue, toShanghaiDateEndExclusiveIso, toShanghaiDateStartIso } from "@/lib/ledger/time";
import { createReminder, getRemindersDB } from "@/lib/reminders/store";

export type RechargeRow = {
  id: string; redeemed_at: string; cdk: string | null; record_ref: string | null;
  package_name: string | null; platform_name: string | null; counterparty_name: string | null; note: string | null;
};

/** 下一个未来的提醒：兑换日的下一周期前一天，按上海时间保留原时分。 */
export function nextRechargeReminder(redeemedAt: string, now = Date.now()): string {
  const local = toDateTimeLocalValue(redeemedAt);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(local);
  if (!match) throw new Error("兑换时间无效");
  const [, year, month, day, clock] = match;
  const originMonth = Number(year) * 12 + Number(month) - 1;
  const current = toDateTimeLocalValue(new Date(now).toISOString());
  const startMonth = Math.max(originMonth + 1, Number(current.slice(0, 4)) * 12 + Number(current.slice(5, 7)) - 1);
  for (let index = startMonth; index <= startMonth + 2; index++) {
    const y = Math.floor(index / 12), m = index % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const reminderDay = new Date(Date.UTC(y, m, Math.min(Number(day), last) - 1));
    const date = reminderDay.toISOString().slice(0, 10);
    const result = new Date(`${date}T${clock}:00+08:00`).toISOString();
    if (Date.parse(result) > now) return result;
  }
  throw new Error("无法计算提醒时间");
}

export type RechargeFilters = { from: string; to: string; packageCode: string; platformCode: string; counterpartyCode: string; keyword: string };

export async function listRechargeRecords(filters: RechargeFilters): Promise<RechargeRow[]> {
  const conditions = ["e.redeemed_at is not null", "e.event_type in ('issue_self', 'issue_reseller')"];
  const values: string[] = [];
  const add = (condition: string, value: string) => { values.push(value); conditions.push(condition.replace("?", `$${values.length}`)); };
  if (filters.from) add("e.redeemed_at >= ?", toShanghaiDateStartIso(filters.from));
  if (filters.to) add("e.redeemed_at < ?", toShanghaiDateEndExclusiveIso(filters.to));
  if (filters.packageCode) add("e.package_code = ?", filters.packageCode);
  if (filters.platformCode) add("e.platform_code = ?", filters.platformCode);
  if (filters.counterpartyCode) add("e.counterparty_code = ?", filters.counterpartyCode);
  if (filters.keyword) {
    values.push(`%${filters.keyword}%`);
    const n = values.length;
    conditions.push(`(coalesce(e.cdk, '') like $${n} or coalesce(e.record_ref, '') like $${n} or coalesce(e.note, '') like $${n})`);
  }
  const result = await dbQuery<RechargeRow>(`select e.id, e.redeemed_at, e.cdk, e.record_ref, e.note, p.name as package_name, sp.name as platform_name, r.name as counterparty_name from events e left join packages p on p.code=e.package_code left join sales_platforms sp on sp.code=e.platform_code left join resellers r on r.code=e.counterparty_code where ${conditions.join(" and ")} order by e.redeemed_at desc limit 501`, values);
  return result.rows;
}

export function saveRechargeReminders(records: { record: RechargeRow; at: string }[], now: number) {
  const db = getRemindersDB();
  db.exec(`create table if not exists cdk_reminder_links (event_id text not null, scheduled_at text not null, reminder_id integer not null references reminders(id) on delete cascade, primary key(event_id, scheduled_at))`);
  const exists = db.prepare("select 1 from cdk_reminder_links l join reminder_schedules s on s.reminder_id=l.reminder_id and s.kind='once' and s.at=l.scheduled_at where l.event_id=? and l.scheduled_at=?");
  const removeStale = db.prepare("delete from cdk_reminder_links where event_id=? and scheduled_at=?");
  const insert = db.prepare("insert into cdk_reminder_links(event_id, scheduled_at, reminder_id) values (?, ?, ?)");
  return db.transaction(() => {
    let created = 0, skipped = 0;
    for (const { record, at } of records) {
      if (exists.get(record.id, at)) { skipped++; continue; }
      removeStale.run(record.id, at);
      const identity = record.cdk || record.record_ref || record.id;
      const text = [`CDK 充值提醒：${record.package_name || "未指定套餐"}`, `记录：${identity}`, `兑换时间：${formatShanghaiDateTime(record.redeemed_at)}`, record.platform_name && `平台：${record.platform_name}`, record.counterparty_name && `下游：${record.counterparty_name}`, record.note && `备注：${record.note.slice(0, 500)}`].filter(Boolean).join("\n");
      const reminderId = createReminder(db, { text, enabled: true, schedules: [{ kind: "once", at }] }, now);
      insert.run(record.id, at, reminderId);
      created++;
    }
    return { created, skipped };
  })();
}

export async function getRechargeRecord(id: string): Promise<RechargeRow | undefined> {
  const result = await dbQuery<RechargeRow>(`select e.id, e.redeemed_at, e.cdk, e.record_ref, e.note, p.name as package_name, sp.name as platform_name, r.name as counterparty_name from events e left join packages p on p.code=e.package_code left join sales_platforms sp on sp.code=e.platform_code left join resellers r on r.code=e.counterparty_code where e.id=$1 and e.redeemed_at is not null and e.event_type in ('issue_self', 'issue_reseller')`, [id]);
  return result.rows[0];
}
