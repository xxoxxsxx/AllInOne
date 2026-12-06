import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { getDb, initLedgerSchemaIfNeeded } from "../src/lib/ledger/db.ts";
import {
  createIssueReseller,
  createIssueSelf,
  generateRecordRef,
  getDashboardStats,
  getEventDetail,
  getEventProfitSummary,
  listEventDetailsPage,
  updateEvent,
} from "../src/lib/ledger/events.ts";
import { LEDGER_LATEST_VERSION } from "../src/lib/ledger/migrations.ts";

function resetLedger(dir?: string) {
  globalThis.__ledgerSqlite?.close();
  globalThis.__ledgerSqlite = undefined;
  globalThis.__ledgerSchemaReady = undefined;
  globalThis.__ledgerStatementCache = undefined;
  globalThis.__ledgerTransactionQueue = undefined;
  if (dir) process.env.DATA_DIR = dir;
  else delete process.env.DATA_DIR;
}

function withLedger<T>(run: () => Promise<T>) {
  const previousDir = process.env.DATA_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), "ledger-nocdk-"));
  process.env.DATA_DIR = dir;
  return run().finally(() => {
    resetLedger(previousDir);
    rmSync(dir, { recursive: true, force: true });
  });
}

const filters = { cdk: "", counterpartyCode: "", dateFrom: "", dateTo: "", eventType: "" as const, note: "", packageCode: "", platformCode: "" };

test("record refs are unique, readable and stable in shape", () => {
  const refs = new Set(Array.from({ length: 200 }, () => generateRecordRef()));
  assert.equal(refs.size, 200);
  for (const ref of refs) {
    assert.match(ref, /^REC-\d{6}-[A-HJKMNP-Z2-9]{6}$/);
  }
});

test("shipments can be recorded without a CDK, get a record ref, and accept a CDK later", () =>
  withLedger(async () => {
    initLedgerSchemaIfNeeded();
    getDb().prepare("update packages set cost_price='10.00', sale_price='20.00' where code='plus'").run();

    await createIssueSelf({ noCdk: true, cdk: "", occurredAt: "2025-03-01T10:00", packageCode: "plus", platformCode: "taobao", note: "" });
    const created = (await listEventDetailsPage(filters, 1, 10)).items[0];
    assert.equal(created.cdk, null);
    assert.match(created.record_ref ?? "", /^REC-\d{6}-[A-Z2-9]{6}$/);

    // Counted in profit but not as an active CDK, since there is no code to activate.
    const profit = await getEventProfitSummary(filters);
    assert.equal(profit.issue_count, 1);
    assert.equal(profit.revenue, "20.00");
    assert.equal((await getDashboardStats()).activeTotal, 0);

    // Filling the CDK in later keeps the record ref and makes it an active CDK.
    assert.equal(await updateEvent({
      id: created.id, cdk: "LATER-CDK", occurredAt: "2025-03-01T18:00", redeemedAt: "2025-03-01T18:00",
      packageCode: "plus", platformCode: "taobao", counterpartyCode: "", relatedCdk: "", note: "",
      costPrice: "10.00", salePrice: "20.00", supplyPrice: "", platformFeeRatePercent: "0", platformFeeFixedAmount: "0", platformFeeAmount: "0",
    }), true);
    const updated = (await getEventDetail(created.id))!;
    assert.equal(updated.cdk, "LATER-CDK");
    assert.equal(updated.record_ref, created.record_ref);
    assert.equal((await getDashboardStats()).activeTotal, 1);

    // Once a CDK exists it cannot be cleared again, and the same CDK cannot be reused elsewhere.
    await assert.rejects(updateEvent({ id: created.id, cdk: "", occurredAt: "2025-03-01T18:00", redeemedAt: "2025-03-01T18:00",
      packageCode: "plus", platformCode: "taobao", counterpartyCode: "", relatedCdk: "", note: "",
      costPrice: "10.00", salePrice: "20.00", supplyPrice: "", platformFeeRatePercent: "0", platformFeeFixedAmount: "0", platformFeeAmount: "0" }), /不能清空 CDK/);
  }));

test("reseller shipments without a CDK are searchable by record ref and blocked from duplicate CDKs", () =>
  withLedger(async () => {
    initLedgerSchemaIfNeeded();
    const db = getDb();
    db.prepare("update packages set cost_price='10.00', sale_price='20.00' where code='plus'").run();
    db.prepare("insert into resellers (code, name) values ('r1', 'R1')").run();
    db.prepare("insert into reseller_package_prices (reseller_code, package_code, supply_price) values ('r1', 'plus', '15.00')").run();

    await createIssueReseller({ noCdk: true, cdk: "", occurredAt: "2025-03-05T10:00", packageCode: "plus", counterpartyCode: "r1", note: "" });
    const created = (await listEventDetailsPage(filters, 1, 10)).items[0];
    const byRef = await listEventDetailsPage({ ...filters, cdk: created.record_ref! }, 1, 10);
    assert.equal(byRef.total, 1);
    assert.equal(byRef.items[0].id, created.id);

    await createIssueSelf({ noCdk: true, cdk: "", occurredAt: "2025-03-05T12:00", packageCode: "plus", platformCode: "taobao", note: "" });
    const other = (await listEventDetailsPage(filters, 1, 10)).items.find((item) => item.event_type === "issue_self")!;
    assert.notEqual(other.record_ref, created.record_ref);

    await updateEvent({ id: other.id, cdk: "SHARED-CDK", occurredAt: "2025-03-05T12:00", redeemedAt: "2025-03-05T12:00",
      packageCode: "plus", platformCode: "taobao", counterpartyCode: "", relatedCdk: "", note: "",
      costPrice: "10.00", salePrice: "20.00", supplyPrice: "", platformFeeRatePercent: "0", platformFeeFixedAmount: "0", platformFeeAmount: "0" });
    await assert.rejects(updateEvent({ id: created.id, cdk: "SHARED-CDK", occurredAt: "2025-03-05T10:00", redeemedAt: "2025-03-05T10:00",
      packageCode: "plus", platformCode: "", counterpartyCode: "r1", relatedCdk: "", note: "",
      costPrice: "10.00", salePrice: "", supplyPrice: "15.00", platformFeeRatePercent: "0", platformFeeFixedAmount: "0", platformFeeAmount: "0" }), /有效成功记录|后续关联事件/);
  }));

test("existing ledgers migrate to the new shape and keep their rows", () =>
  withLedger(async () => {
    initLedgerSchemaIfNeeded();
    const db = getDb();

    // Rebuild the table exactly as a pre-migration database would look: no record_ref, CDK mandatory.
    const legacySql = (db.prepare("select sql from sqlite_master where type='table' and name='events'").get() as { sql: string }).sql
      .replace(/\n\s*--[^\n]*\n\s*record_ref text null,/, "")
      .replace(/,\n\s*--[^\n]*\n\s*constraint events_identity_valid check \([\s\S]*?\n  \),/, ",")
      .replace(/(event_type = 'issue_self'[\s\S]*?and platform_code is not null)\n(\s*and related_cdk is null)/, "$1\n      and cdk is not null\n$2")
      .replace(/(event_type = 'issue_reseller'[\s\S]*?and package_code is not null)\n(\s*and related_cdk is null)/, "$1\n      and cdk is not null\n$2");
    assert.ok(!legacySql.includes("record_ref"), "legacy DDL should not have record_ref");
    db.exec("drop table events");
    db.exec(legacySql);
    db.exec("insert into events (id, event_type, occurred_at, redeemed_at, package_code, platform_code, cdk, cost_price, sale_price, platform_fee_rate_percent, platform_fee_fixed_amount, platform_fee_amount, note, created_at) values ('legacy-1', 'issue_self', '2025-02-01T02:00:00.000Z', '2025-02-01T02:00:00.000Z', 'plus', 'taobao', 'LEGACY-CDK', '10.00', '20.00', '0.0000', '0.00', '0.00', 'legacy', '2025-02-01T02:00:00.000Z')");
    assert.throws(() => db.prepare("insert into events (id, event_type, occurred_at, package_code, platform_code, cdk, record_ref) values ('x', 'issue_self', '2025-02-02T02:00:00.000Z', 'plus', 'taobao', null, 'REC-000000-AAAAAA')").run());
    db.pragma("user_version = 8");
    resetLedger(process.env.DATA_DIR);

    initLedgerSchemaIfNeeded();
    assert.equal(getDb().pragma("user_version", { simple: true }), LEDGER_LATEST_VERSION);
    const migrated = (await listEventDetailsPage(filters, 1, 10)).items;
    assert.equal(migrated.length, 1);
    assert.equal(migrated[0].cdk, "LEGACY-CDK");
    assert.equal(migrated[0].record_ref, "legacy-1");

    // The rebuilt table accepts CDK-less shipments and still rejects shape violations.
    getDb().prepare("update packages set cost_price='10.00', sale_price='20.00' where code='plus'").run();
    await createIssueSelf({ noCdk: true, cdk: "", occurredAt: "2025-02-03T10:00", packageCode: "plus", platformCode: "taobao", note: "" });
    assert.equal((await listEventDetailsPage(filters, 1, 10)).total, 2);
    assert.throws(() => getDb().prepare("insert into events (id, event_type, occurred_at, cdk, record_ref) values ('bad', 'void', '2025-02-02T02:00:00.000Z', null, 'REC-000000-AAAAAA')").run());
  }));
