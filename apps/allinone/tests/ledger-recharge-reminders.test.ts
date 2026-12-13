import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, initLedgerSchemaIfNeeded } from "../src/lib/ledger/db.ts";
import { createIssueSelf, createReplace, createVoid } from "../src/lib/ledger/events.ts";
import {
  cancelShipmentReminders, createSelectedRechargeReminders, getRechargeRecord, listRechargeRecords,
  listUpcomingRechargeCandidates, nextRechargeReminder, rechargePushWarning, saveRechargeReminders,
} from "../src/lib/ledger/recharge-reminders.ts";
import { getRemindersDB, listReminders, logFire, resetRemindersDBForTest, updateReminder } from "../src/lib/reminders/store.ts";
import { closeChannelsDbForTest, saveChannelConfig } from "../src/lib/channels/center.ts";
import { saveModulePolicy } from "../src/lib/channels/module-policy.ts";

const shanghai = (value: string) => new Date(`${value}:00+08:00`).toISOString();

test("兑换提醒从下一周期开始，并跳过已经过去的提醒", () => {
  assert.equal(nextRechargeReminder(shanghai("2026-01-15T10:30"), Date.parse(shanghai("2026-04-10T12:00"))), shanghai("2026-04-14T10:30"));
  assert.equal(nextRechargeReminder(shanghai("2026-01-15T10:30"), Date.parse(shanghai("2026-04-14T10:30"))), shanghai("2026-05-14T10:30"));
  assert.equal(nextRechargeReminder(shanghai("2026-04-15T10:30"), Date.parse(shanghai("2026-04-01T10:00"))), shanghai("2026-05-14T10:30"));
});

const filters = { from: "", to: "", packageCode: "", platformCode: "", counterpartyCode: "", keyword: "" };
const issue = { occurredAt: "2026-01-01T09:00", redeemedAt: "2026-01-15T10:00", packageCode: "plus", platformCode: "taobao", note: "" };
const now = Date.parse(shanghai("2026-04-10T12:00"));

function setup(t: TestContext) {
  const previous = process.env.DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "recharge-filter-"));
  process.env.DATA_DIR = dir;
  t.after(() => {
    closeChannelsDbForTest();
    resetRemindersDBForTest();
    globalThis.__ledgerSqlite?.close();
    globalThis.__ledgerSqlite = undefined; globalThis.__ledgerSchemaReady = undefined; globalThis.__ledgerStatementCache = undefined; globalThis.__ledgerTransactionQueue = undefined;
    if (previous === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  initLedgerSchemaIfNeeded();
  getDb().prepare("update packages set cost_price='6.00', sale_price='20.00' where code='plus'").run();
  return getDb();
}

test("按兑换时间而非事件时间筛选，并组合套餐及备注", async (t) => {
  setup(t);
  await createIssueSelf({ ...issue, cdk: "A", redeemedAt: "2026-02-15T10:00", note: "需要关注" });
  await createIssueSelf({ ...issue, cdk: "B", occurredAt: "2026-02-15T09:00", redeemedAt: "2026-03-15T10:00", note: "其他" });
  const rows = await listRechargeRecords({ from: "2026-02-01", to: "2026-02-28", packageCode: "plus", platformCode: "taobao", counterpartyCode: "", keyword: "关注" });
  assert.deepEqual(rows.map((row) => row.cdk), ["A"]);
  const at = nextRechargeReminder(rows[0].redeemed_at, now);
  const selection = [{ record: rows[0], at }];
  assert.deepEqual(saveRechargeReminders(selection, now), { created: 1, skipped: 0 });
  assert.deepEqual(saveRechargeReminders(selection, now), { created: 0, skipped: 1 });
  const db = getRemindersDB();
  const [reminder] = listReminders(db);
  updateReminder(db, reminder.id, { schedules: [{ kind: "once", at: shanghai("2026-05-20T10:00") }] }, now);
  assert.deepEqual(saveRechargeReminders(selection, now), { created: 1, skipped: 0 });
  assert.equal(listReminders(db).length, 2);
});

test("出货状态按每次出货独立判断，无 CDK 记录各自保留，批量创建复验状态和时间", async (t) => {
  setup(t);
  await createIssueSelf({ ...issue, cdk: "A" });
  await createIssueSelf({ ...issue, cdk: "B" });
  await createIssueSelf({ ...issue, cdk: "", noCdk: true });
  await createIssueSelf({ ...issue, cdk: "", noCdk: true });
  const preview = await listUpcomingRechargeCandidates(7, now);
  assert.equal(preview.length, 4);
  const a = preview.find(row => row.cdk === "A")!;
  const b = preview.find(row => row.cdk === "B")!;
  const independent = preview.filter(row => !row.cdk);
  assert.equal(new Set(independent.map(row => row.record_ref)).size, 2);
  await createVoid({ cdk: "A", occurredAt: "2026-01-02T09:00", note: "" });
  await createReplace({ ...issue, oldCdk: "B", newCdk: "C", occurredAt: "2026-01-02T09:00" });
  await createIssueSelf({ ...issue, cdk: "A", occurredAt: "2026-01-03T09:00" });
  assert.equal((await listRechargeRecords(filters)).length, 3);
  assert.equal((await listRechargeRecords({ ...filters, status: "all" })).length, 5);
  assert.deepEqual((await listRechargeRecords({ ...filters, status: "void" })).map(row => row.id), [a.id]);
  assert.deepEqual((await listRechargeRecords({ ...filters, status: "replace", keyword: "B" })).map(row => row.id), [b.id]);
  assert.equal(await getRechargeRecord(a.id), undefined);
  assert.equal((await listUpcomingRechargeCandidates(30, now)).length, 3);
  await assert.rejects(createSelectedRechargeReminders([independent[0], a], now), /作废/);
  await assert.rejects(createSelectedRechargeReminders([b], now), /换新/);
  await assert.rejects(createSelectedRechargeReminders([{ ...independent[0], at: "stale" }], now), /时间/);
  assert.deepEqual(listReminders(getRemindersDB()), []);
  assert.deepEqual(await createSelectedRechargeReminders(independent, now), { created: 2, skipped: 0 });
});

test("退款不影响有效性，作废与出货发生及创建时间相同时按已作废处理", async (t) => {
  const db = setup(t);
  await createIssueSelf({ ...issue, cdk: "A" });
  const [source] = await listRechargeRecords(filters);
  db.prepare(`insert into events (id, event_type, source_event_id, cdk, occurred_at, package_code, refund_amount, cost_returned, fee_returned)
    values ('r', 'refund', ?, 'A', ?, 'plus', '1.00', '0.00', '0.00')`).run(source.id, shanghai("2026-01-02T10:00"));
  assert.equal((await getRechargeRecord(source.id))?.status, "active");
  await createVoid({ cdk: "A", occurredAt: issue.occurredAt, note: "" });
  db.prepare("update events set created_at=?").run(shanghai(issue.occurredAt));
  assert.equal(await getRechargeRecord(source.id), undefined);
  assert.equal((await listRechargeRecords({ ...filters, status: "all" }))[0].status, "void");
});

test("未来候选按下次提醒排序，包含窗口上界及超过 500 条后的旧出货", async (t) => {
  const db = setup(t);
  await createIssueSelf({ ...issue, cdk: "OLD", redeemedAt: "2026-01-18T12:00" });
  await createIssueSelf({ ...issue, cdk: "LATER", redeemedAt: "2026-02-18T12:01" });
  const insert = db.prepare(`insert into events (id, event_type, occurred_at, redeemed_at, package_code, platform_code, cdk)
    values (?, 'issue_self', ?, ?, 'plus', 'taobao', ?)`);
  db.transaction(() => {
    for (let i = 0; i < 502; i++) insert.run(String(i), shanghai(issue.occurredAt), shanghai("2026-03-15T10:00"), `BULK${i}`);
  })();
  const week = await listUpcomingRechargeCandidates(7, now);
  assert.equal(week.length, 503);
  assert.equal(week.at(-1)?.cdk, "OLD");
  assert.equal(week.at(-1)?.at, shanghai("2026-04-17T12:00"));
  assert.equal((await listUpcomingRechargeCandidates(30, now)).length, 504);
});

test("可选取消严格匹配原出货及单次计划，保留已发、改期、改文案、多计划、投递过和其他出货", async (t) => {
  setup(t);
  await createIssueSelf({ ...issue, cdk: "A" });
  const [record] = await listRechargeRecords(filters);
  const at = (month: number) => shanghai(`2026-${String(month).padStart(2, "0")}-14T10:00`);
  saveRechargeReminders([5, 6, 7, 8, 9, 10].map(month => ({ record, at: at(month) })), now);
  const db = getRemindersDB();
  const [sent, moved, edited, extra, fired, untouched] = listReminders(db);
  db.prepare("update reminder_schedules set sent=1 where reminder_id=?").run(sent.id);
  updateReminder(db, moved.id, { schedules: [{ kind: "once", at: at(11) }] }, now);
  updateReminder(db, edited.id, { text: "个人提醒" }, now);
  updateReminder(db, extra.id, { schedules: [{ kind: "once", at: at(7) }, { kind: "once", at: at(11) }] }, now);
  logFire(db, { scheduleId: fired.schedules[0].id, scheduledAt: at(6), status: "sent" });
  const event = { kind: "void" as const, cdk: " a ", occurredAt: "2026-01-02T09:00", note: "" };
  await createVoid(event);
  await createIssueSelf({ ...issue, cdk: "A", occurredAt: "2026-01-03T09:00" });
  const [second] = await listRechargeRecords(filters);
  saveRechargeReminders([{ record: second, at: at(5) }], now);
  await cancelShipmentReminders({ ...event, shipmentId: second.id }, now);
  assert.ok(listReminders(db).every(row => row.enabled));
  assert.match(await cancelShipmentReminders({ ...event, shipmentId: record.id }, now), /暂停 1 条/);
  assert.deepEqual(listReminders(db).filter(row => !row.enabled).map(row => row.id), [untouched.id]);
  const replace = { ...issue, oldCdk: "A", newCdk: "", occurredAt: "2026-01-04T09:00" };
  await createReplace(replace);
  assert.match(await cancelShipmentReminders({ kind: "replace", cdk: "A", occurredAt: replace.occurredAt }, now), /暂停 1 条/);
  assert.equal(listReminders(db).length, 7);
});

test("提醒推送关闭、无交集和配置可用分别反馈，提醒故障不影响已保存作废", async (t) => {
  setup(t);
  await createIssueSelf({ ...issue, cdk: "A" });
  await createSelectedRechargeReminders(await listUpcomingRechargeCandidates(7, now), now);
  const db = getRemindersDB();
  assert.match(rechargePushWarning(), /已关闭/);
  const policy = { enabled: true, bark: false, feishu: true, telegram: false };
  saveModulePolicy(db, "reminders", policy);
  assert.match(rechargePushWarning(), /暂无可用/);
  saveChannelConfig({ barkEnabled: true, barkUrl: "https://api.day.app", barkKey: "test-key" });
  assert.match(rechargePushWarning(), /暂无可用/);
  saveModulePolicy(db, "reminders", { ...policy, bark: true });
  assert.equal(rechargePushWarning(), "");
  const event = { kind: "void" as const, cdk: "A", occurredAt: "2026-01-02T09:00", note: "" };
  db.close();
  await createVoid(event);
  assert.match(await cancelShipmentReminders(event), /账务已保存/);
  assert.equal((await listRechargeRecords({ ...filters, status: "void" })).length, 1);
  assert.match(rechargePushWarning(), /无法读取/);
});

test("月末、闰年、跨月和跨年按上海时间计算", () => {
  assert.equal(nextRechargeReminder(shanghai("2025-01-31T23:15"), Date.parse(shanghai("2025-02-01T00:00"))), shanghai("2025-02-27T23:15"));
  assert.equal(nextRechargeReminder(shanghai("2024-01-31T08:00"), Date.parse(shanghai("2024-02-01T00:00"))), shanghai("2024-02-28T08:00"));
  assert.equal(nextRechargeReminder(shanghai("2025-12-01T09:00"), Date.parse(shanghai("2025-12-30T00:00"))), shanghai("2025-12-31T09:00"));
});
