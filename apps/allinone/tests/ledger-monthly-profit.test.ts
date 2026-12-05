import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { getDb, initLedgerSchemaIfNeeded } from "../src/lib/ledger/db.ts";
import { createIssueSelf, getEventProfitSummary, listEventDetailsPage, parseEventFilters } from "../src/lib/ledger/events.ts";
import { grossMarginPercent } from "../src/lib/ledger/money.ts";
import { saveRefund } from "../src/lib/ledger/refunds.ts";
import { getMonthDateRange } from "../src/lib/ledger/time.ts";

test("month ranges handle leap years, year-end and invalid month values", () => {
  assert.deepEqual(getMonthDateRange("2024-02"), { dateFrom: "2024-02-01", dateTo: "2024-02-29" });
  assert.deepEqual(getMonthDateRange("2025-02"), { dateFrom: "2025-02-01", dateTo: "2025-02-28" });
  assert.deepEqual(getMonthDateRange("2025-12"), { dateFrom: "2025-12-01", dateTo: "2025-12-31" });
  for (const value of ["", "2025-2", "2025-00", "2025-13", "0000-01", "2025-01-01"]) {
    assert.equal(getMonthDateRange(value), null);
  }
});

test("gross margins round percentages exactly and require positive net revenue", () => {
  assert.equal(grossMarginPercent("1.00", "3.00"), "33.33");
  assert.equal(grossMarginPercent("1.00", "32.00"), "3.13");
  assert.equal(grossMarginPercent("-1.00", "32.00"), "-3.13");
  assert.equal(grossMarginPercent("4503599627370496.50", "9007199254740993.00"), "50.00");
  assert.equal(grossMarginPercent("-2.00", "0.00"), null);
  assert.equal(grossMarginPercent("-2.00", "-10.00"), null);
});

test("monthly ledger totals cover Shanghai month boundaries and include refunds in the month they occurred", async () => {
  const previousDir = process.env.DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "ledger-month-"));
  process.env.DATA_DIR = dir;

  try {
    initLedgerSchemaIfNeeded();
    const db = getDb();
    db.prepare("update packages set cost_price='6.00', sale_price='20.00' where code='plus'").run();
    db.prepare("update sales_platforms set fee_fixed_amount='2.00' where code='taobao'").run();
    for (const [cdk, occurredAt] of [
      ["BEFORE", "2024-01-31T23:59"],
      ["FIRST", "2024-02-01T00:00"],
      ["LAST", "2024-02-29T23:59"],
      ["AFTER", "2024-03-01T00:00"],
    ]) {
      await createIssueSelf({ cdk, occurredAt, packageCode: "plus", platformCode: "taobao", note: "" });
    }
    const { id } = db.prepare("select id from events where cdk='BEFORE'").get() as { id: string };
    await saveRefund({ id: "feb-refund", sourceId: id, occurredAt: "2024-02-02T12:00", refundAmount: "10.00", costReturned: "2.00", feeReturned: "1.00", editing: false, note: "" });

    const filters = parseEventFilters({ ...getMonthDateRange("2024-02"), platformCode: "taobao" });
    const result = await listEventDetailsPage(filters, 1, 10);
    assert.deepEqual(result.items.map((item) => item.cdk), ["LAST", "BEFORE", "FIRST"]);
    const profit = await getEventProfitSummary(filters);
    assert.equal(profit.revenue, "30.00");
    assert.equal(profit.gross_profit, "17.00");
    assert.equal(profit.gross_margin, "56.67");
    assert.equal(profit.refund_count, 1);
    assert.equal((await getEventProfitSummary({ ...filters, eventType: "refund" })).gross_margin, null);
    assert.equal((await getEventProfitSummary({ ...filters, ...getMonthDateRange("2024-04") })).gross_margin, null);
  } finally {
    globalThis.__ledgerSqlite?.close();
    globalThis.__ledgerSqlite = undefined;
    globalThis.__ledgerSchemaReady = undefined;
    globalThis.__ledgerStatementCache = undefined;
    globalThis.__ledgerTransactionQueue = undefined;
    if (previousDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDir;
    rmSync(dir, { recursive: true, force: true });
  }
});
