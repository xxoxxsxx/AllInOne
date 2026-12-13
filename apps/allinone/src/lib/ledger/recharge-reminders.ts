import { loadChannelConfig } from "@/lib/channels/center";
import { filterModuleChannels, getModulePolicy } from "@/lib/channels/module-policy";
import { dbQuery, withTransaction } from "@/lib/ledger/db";
import { formatShanghaiDateTime, toShanghaiDateEndExclusiveIso, toShanghaiDateStartIso, toShanghaiIsoString } from "@/lib/ledger/time";
import { enabledChannels } from "@/modules/stocks/notify";
import { createReminder, getRemindersDB } from "@/lib/reminders/store";

export type RechargeRow = {
  status: "active" | "void" | "replace" | "superseded";
  id: string; redeemed_at: string; cdk: string | null; record_ref: string | null;
  package_name: string | null; platform_name: string | null; counterparty_name: string | null; note: string | null;
};

// 首页需遍历全部有效出货，复用时区格式化器。
const shanghaiClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function localParts(ms: number) {
  const parts = Object.fromEntries(shanghaiClock.formatToParts(ms).map(({ type, value }) => [type, value]));
  return { month: Number(parts.year) * 12 + Number(parts.month) - 1, day: Number(parts.day), clock: `${parts.hour}:${parts.minute}` };
}

/** 下一个未来的提醒：兑换日的下一周期前一天，按上海时间保留原时分。 */
export function nextRechargeReminder(redeemedAt: string, now = Date.now()): string {
  const redeemed = Date.parse(redeemedAt);
  if (!Number.isFinite(redeemed)) throw new Error("兑换时间无效");
  const { month, day, clock } = localParts(redeemed);
  const startMonth = Math.max(month + 1, localParts(now).month);
  for (let index = startMonth; index <= startMonth + 2; index++) {
    const y = Math.floor(index / 12), m = index % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const reminderDay = new Date(Date.UTC(y, m, Math.min(day, last) - 1));
    const date = reminderDay.toISOString().slice(0, 10);
    const result = new Date(`${date}T${clock}:00+08:00`).toISOString();
    if (Date.parse(result) > now) return result;
  }
  throw new Error("无法计算提醒时间");
}

export type RechargeFilters = {
  from: string; to: string; packageCode: string; platformCode: string; counterpartyCode: string; keyword: string;
  status?: RechargeRow["status"] | "all";
};

// 只看该次出货后的第一次状态变更。CDK 重新出货不复活旧记录，退款不改变状态，NULL CDK 各自独立。
// 同一发生及创建时刻按台账规则以失效为准。
const rechargeSql = `select e.id, e.redeemed_at, e.cdk, e.record_ref, e.note,
    p.name as package_name, sp.name as platform_name, r.name as counterparty_name,
    case when n.id is null then 'active' when n.cdk=e.cdk and n.event_type in ('void','replace')
      then n.event_type else 'superseded' end as status
  from events e
  left join packages p on p.code=e.package_code
  left join sales_platforms sp on sp.code=e.platform_code
  left join resellers r on r.code=e.counterparty_code
  left join events n on n.id=(
    select x.id from events x
    where e.cdk is not null and (x.cdk=e.cdk or x.related_cdk=e.cdk) and x.event_type <> 'refund'
      and (x.occurred_at, x.created_at, x.event_type in ('void','replace') and x.cdk=e.cdk, x.id)
        > (e.occurred_at, e.created_at, 0, e.id)
    order by x.occurred_at, x.created_at, x.event_type in ('void','replace') and x.cdk=e.cdk, x.id limit 1
  )
  where e.redeemed_at is not null and e.event_type in ('issue_self', 'issue_reseller')`;

async function queryRechargeRecords(filters: Partial<RechargeFilters>, limited: boolean) {
  const conditions: string[] = [];
  const values: string[] = [];
  const add = (condition: string, value: string) => { values.push(value); conditions.push(condition.replace("?", `$${values.length}`)); };
  if (!filters.status || filters.status === "active") conditions.push("n.id is null");
  else if (filters.status !== "all") add("status = ?", filters.status);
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
  const where = conditions.length ? ` and ${conditions.join(" and ")}` : "";
  const result = await dbQuery<RechargeRow>(`${rechargeSql}${where}${limited ? " order by e.redeemed_at desc, e.id limit 501" : ""}`, values);
  return result.rows;
}

export function listRechargeRecords(filters: RechargeFilters) {
  return queryRechargeRecords(filters, true);
}

/** 从现在至未来第 7/30 天同一时刻（含）内的下次提醒，按出货计数，先筛选再展示。 */
export async function listUpcomingRechargeCandidates(days: 7 | 30, now = Date.now(), filters: Partial<RechargeFilters> = {}) {
  const rows = await queryRechargeRecords({ ...filters, status: "active" }, false);
  const end = now + days * 86_400_000;
  return rows.map(row => ({ ...row, at: nextRechargeReminder(row.redeemed_at, now) }))
    .filter(row => Date.parse(row.at) <= end)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

function reminderText(record: RechargeRow) {
  const identity = record.cdk || record.record_ref || record.id;
  return [`CDK 充值提醒：${record.package_name || "未指定套餐"}`, `记录：${identity}`, `兑换时间：${formatShanghaiDateTime(record.redeemed_at)}`, record.platform_name && `平台：${record.platform_name}`, record.counterparty_name && `下游：${record.counterparty_name}`, record.note && `备注：${record.note.slice(0, 500)}`].filter(Boolean).join("\n").trim();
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
      if (record.status !== "active") throw new Error("仅有效出货可设置提醒。");
      if (exists.get(record.id, at)) { skipped++; continue; }
      removeStale.run(record.id, at);
      const text = reminderText(record);
      const reminderId = createReminder(db, { text, enabled: true, schedules: [{ kind: "once", at }] }, now);
      insert.run(record.id, at, reminderId);
      created++;
    }
    return { created, skipped };
  })();
}

export async function getRechargeRecord(id: string): Promise<RechargeRow | undefined> {
  const result = await dbQuery<RechargeRow>(`${rechargeSql} and e.id=$1 and n.id is null`, [id]);
  return result.rows[0];
}

export function createSelectedRechargeReminders(items: { id: string; at: string }[], now = Date.now()) {
  // 串行化台账复验与提醒写入，避免预览后作废或换新的出货被重新加入。
  return withTransaction(async () => {
    const records = await Promise.all(items.map(async (item) => {
      const record = await getRechargeRecord(item.id);
      if (!record) throw new Error("部分出货已作废、换新或没有有效兑换记录，请刷新后重试。");
      const at = nextRechargeReminder(record.redeemed_at, now);
      if (at !== item.at) throw new Error("部分提醒时间已发生变化，请刷新后重新确认。");
      return { record, at };
    }));
    return saveRechargeReminders(records, now);
  });
}

export function rechargePushWarning() {
  try {
    const policy = getModulePolicy(getRemindersDB(), "reminders");
    if (!policy.enabled) return "提醒事项的自动推送已关闭，请在提醒事项中开启。";
    const config = loadChannelConfig();
    if (!config || !enabledChannels(filterModuleChannels(config, policy)).length) {
      return "暂无可用推送渠道，请检查全局推送渠道及提醒事项的渠道选择。";
    }
    return "";
  } catch {
    return "暂时无法读取推送设置，请检查提醒事项及全局推送渠道。";
  }
}

/** 仅在账务提交后调用。用本次事件唯一键定位紧邻的原出货，不按 CDK 或提醒文案批量取消。 */
export async function cancelShipmentReminders(event: { kind: "void" | "replace"; cdk: string; occurredAt: string; shipmentId?: string }, now = Date.now()) {
  try {
    const cdk = event.cdk.toUpperCase().replace(/\s+/g, "");
    const { rows } = await dbQuery<RechargeRow>(`${rechargeSql}
      and e.cdk=$1 and n.cdk=$1 and n.event_type=$2 and n.occurred_at=$3`,
      [cdk, event.kind, toShanghaiIsoString(event.occurredAt)]);
    const source = rows[0];
    if (rows.length !== 1 || (event.shipmentId && event.shipmentId !== source.id)) return "未找到可取消提醒的原出货。";
    const db = getRemindersDB();
    if (!db.prepare("select 1 from sqlite_master where type='table' and name='cdk_reminder_links'").get()) return "原出货没有关联提醒。";
    // 暂停并保留历史。手工改文案、改期、增加计划/附件、已处理或投递过的提醒全部保留。
    const result = db.prepare(`update reminders set enabled=0, updated_at=?
      where enabled=1 and updated_at=created_at and text=? and id in (
        select l.reminder_id from cdk_reminder_links l join reminder_schedules s on s.reminder_id=l.reminder_id
        where l.event_id=? and s.kind='once' and s.at=l.scheduled_at and s.enabled=1
          and s.sent=0 and s.missed_at is null and s.retry_at is null and s.retry_count=0
          and not exists (select 1 from reminder_fire_log f where f.schedule_id=s.id)
          and not exists (select 1 from reminder_schedules other where other.reminder_id=l.reminder_id and other.id<>s.id)
          and not exists (select 1 from reminder_images i where i.reminder_id=l.reminder_id)
      )`).run(new Date(now).toISOString(), reminderText(source), source.id);
    return `已暂停 ${result.changes} 条原出货提醒，已处理或手动调整的提醒保留。`;
  } catch {
    return "账务已保存，取消提醒失败，请到提醒事项中手动核实。";
  }
}
