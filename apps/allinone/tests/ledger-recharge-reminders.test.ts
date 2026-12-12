import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, initLedgerSchemaIfNeeded } from "../src/lib/ledger/db.ts";
import { createIssueSelf } from "../src/lib/ledger/events.ts";
import { listRechargeRecords, nextRechargeReminder, saveRechargeReminders } from "../src/lib/ledger/recharge-reminders.ts";
import { getRemindersDB, resetRemindersDBForTest, updateReminder } from "../src/lib/reminders/store.ts";

const shanghai = (value: string) => new Date(`${value}:00+08:00`).toISOString();

test("兑换提醒从下一周期开始，并跳过已经过去的提醒", () => {
  assert.equal(nextRechargeReminder(shanghai("2026-01-15T10:30"), Date.parse(shanghai("2026-04-10T12:00"))), shanghai("2026-04-14T10:30"));
  assert.equal(nextRechargeReminder(shanghai("2026-01-15T10:30"), Date.parse(shanghai("2026-04-14T10:30"))), shanghai("2026-05-14T10:30"));
  assert.equal(nextRechargeReminder(shanghai("2026-04-15T10:30"), Date.parse(shanghai("2026-04-01T10:00"))), shanghai("2026-05-14T10:30"));
});

test("按兑换时间而非事件时间筛选，并组合套餐及备注", async () => {
  const previous = process.env.DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "recharge-filter-"));
  process.env.DATA_DIR = dir;
  try {
    initLedgerSchemaIfNeeded();
    getDb().prepare("update packages set cost_price='6.00', sale_price='20.00' where code='plus'").run();
    await createIssueSelf({ cdk: "A", occurredAt: "2026-01-01T09:00", redeemedAt: "2026-02-15T10:00", packageCode: "plus", platformCode: "taobao", note: "需要关注" });
    await createIssueSelf({ cdk: "B", occurredAt: "2026-02-15T09:00", redeemedAt: "2026-03-15T10:00", packageCode: "plus", platformCode: "taobao", note: "其他" });
    const rows = await listRechargeRecords({ from: "2026-02-01", to: "2026-02-28", packageCode: "plus", platformCode: "taobao", counterpartyCode: "", keyword: "关注" });
    assert.deepEqual(rows.map((row) => row.cdk), ["A"]);
    const now = Date.parse(shanghai("2026-04-10T12:00"));
    const at = nextRechargeReminder(rows[0].redeemed_at, now);
    const selection = [{ record: rows[0], at }];
    assert.deepEqual(saveRechargeReminders(selection, now), { created: 1, skipped: 0 });
    assert.deepEqual(saveRechargeReminders(selection, now), { created: 0, skipped: 1 });
    const db = getRemindersDB();
    const reminder = db.prepare("select id from reminders").get() as { id: number };
    updateReminder(db, reminder.id, { schedules: [{ kind: "once", at: shanghai("2026-05-20T10:00") }] }, now);
    assert.deepEqual(saveRechargeReminders(selection, now), { created: 1, skipped: 0 });
    assert.equal((db.prepare("select count(*) as count from reminders").get() as { count: number }).count, 2);
  } finally {
    resetRemindersDBForTest();
    globalThis.__ledgerSqlite?.close();
    globalThis.__ledgerSqlite = undefined; globalThis.__ledgerSchemaReady = undefined; globalThis.__ledgerStatementCache = undefined; globalThis.__ledgerTransactionQueue = undefined;
    if (previous === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("月末、闰年、跨月和跨年按上海时间计算", () => {
  assert.equal(nextRechargeReminder(shanghai("2025-01-31T23:15"), Date.parse(shanghai("2025-02-01T00:00"))), shanghai("2025-02-27T23:15"));
  assert.equal(nextRechargeReminder(shanghai("2024-01-31T08:00"), Date.parse(shanghai("2024-02-01T00:00"))), shanghai("2024-02-28T08:00"));
  assert.equal(nextRechargeReminder(shanghai("2025-12-01T09:00"), Date.parse(shanghai("2025-12-30T00:00"))), shanghai("2025-12-31T09:00"));
});
