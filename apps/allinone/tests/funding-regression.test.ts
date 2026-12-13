import assert from "node:assert/strict";
import { test } from "node:test";
import { openFundingDB } from "../src/lib/funding/db.ts";
import { FundingStore } from "../src/lib/funding/store.ts";
import { fundingRequest } from "../src/lib/funding/api.ts";
import { businessDate, businessDateTime, dateRange } from "../src/lib/funding/dates.ts";
import { indexTransfers } from "../src/lib/funding/transfer-index.ts";
import type {
  Account,
  Batch,
  Transfer,
  Goal,
} from "../src/lib/funding/types.ts";

function setup() {
  const db = openFundingDB();
  const store = new FundingStore(db);
  const bank = store.mutate("POST", "accounts", undefined, undefined, {
    name: "汇丰",
    kind: "bank",
  }) as Account;
  const broker = store.mutate("POST", "accounts", undefined, undefined, {
    name: "券商 A",
    kind: "broker",
  }) as Account;
  const batch = store.mutate("POST", "batches", undefined, undefined, {
    accountId: bank.id,
    name: "香港资金",
    currency: "HKD",
    amount: "3000000",
    sourceStatus: "verified",
  }) as Batch;
  return { db, store, bank, broker, batch };
}

test("Shanghai historical dates include the full local day across daylight saving transitions", () => {
  const { start, end } = dateRange("1990-04-15", "1990-04-15");
  assert.equal(end - start + 1, 23 * 3600000);
  assert.equal(businessDate(new Date(start).toISOString()), "1990-04-15");
  assert.equal(businessDate(new Date(end).toISOString()), "1990-04-15");
  assert.equal(businessDate(new Date(end + 1).toISOString()), "1990-04-16");
});

test("Shanghai dates align the ledger, inclusive API filters and goal boundaries without truncating instants", async () => {
  const { db, store, broker } = setup();
  globalThis.__fundingSqlite = db;
  try {
    const midnight = "2026-05-31T16:00:00Z";
    const last = "2026-06-01T15:59:59.999Z";
    const next = "2026-06-01T16:00:00Z";
    assert.equal(businessDate(midnight), "2026-06-01");
    assert.equal(businessDate("2026-06-01"), "2026-06-01");
    assert.equal(businessDateTime(last), "2026-06-01 23:59:59.999");
    assert.equal(businessDate(next), "2026-06-02");
    const dates = ["2026-05-31T15:59:59.999Z", midnight, "2026-06-01", "2026-06-01T12:01:00+08:00", last, next];
    dates.forEach((confirmedAt, i) => store.mutate("POST", "transfers", undefined, undefined, {
      kind: "broker", historical: true, status: "confirmed", toAccountId: broker.id,
      occurredAt: "2026-05-10", confirmedAt, currency: "HKD", amount: String(2 ** i),
    }));
    const goal = (startDate: string, endDate: string, accountId?: string) =>
      store.mutate("POST", "goals", undefined, undefined, {
        startDate, endDate, accountId, currency: "HKD", amount: "1000",
      }) as Goal;
    goal("2026-06-01", "2026-06-01");
    goal(midnight, midnight, broker.id);
    goal("2026-06-01T04:01:00Z", "2026-06-01");
    goal("2026-06-01", "2026-06-01T04:00:59.999Z");
    goal("2026-06-01T12:01:00+08:00", "2026-06-01T04:01:00Z");
    assert.throws(() => goal(next, "2026-06-01"));
    assert.deepEqual(store.summary().goals.map((g) => g.actualAmount), ["8", "6", "24", "6", "30"]);
    const read = (startDate: string, endDate: string) => fundingRequest(
      new Request(`http://localhost/api/funding/v1/transfers?${new URLSearchParams({ startDate, endDate })}`),
      ["transfers"],
    );
    const matches = async (start: string, end: string) =>
      ((await (await read(start, end)).json()) as Transfer[]).map((t) => t.confirmedAt);
    assert.deepEqual(await matches("2026-06-01", "2026-06-01"), dates.slice(1, 5).reverse());
    assert.deepEqual(await matches(midnight, midnight), ["2026-06-01", midnight]);
    assert.deepEqual(await matches("2026-06-01T12:01:00+08:00", "2026-06-01T04:01:00Z"), [dates[3]]);
    assert.equal((await read(next, "2026-06-01")).status, 400);
    assert.equal((await read("2026-02-30", "2026-06-01")).status, 400);
  } finally {
    globalThis.__fundingSqlite = undefined;
    db.close();
  }
});

test("multi-batch reservations, balances, correction and overlapping goals each read transfers once", (context) => {
  const { db, store, bank, broker, batch } = setup();
  try {
    const second = store.mutate("POST", "batches", undefined, undefined, {
      accountId: bank.id, currency: "HKD", amount: "600",
    }) as Batch;
    for (let i = 0; i < 8; i++) store.mutate("POST", "goals", undefined, undefined, {
      currency: "HKD", amount: "1000", accountId: i % 2 ? broker.id : null,
    });
    const input = {
      kind: "broker", fromAccountId: bank.id, toAccountId: broker.id,
      currency: "HKD", amount: "700", feeAmount: "50",
      allocations: [{ batchId: batch.id, amount: "200" }, { batchId: second.id, amount: "550" }],
    };
    const list = context.mock.method(store, "list");
    function once<T>(operation: () => T) {
      list.mock.resetCalls();
      const result = operation();
      assert.equal(list.mock.calls.filter((call) => call.arguments[0] === "transfers").length, 1);
      return result;
    }
    const pending = once(() => store.mutate("POST", "transfers", undefined, undefined, input)) as Transfer;
    assert.throws(() => store.mutate("POST", "transfers", undefined, undefined, input), /exceeds available/);
    assert.deepEqual(once(() => store.batches()).map((b) => b.availableAmount), ["50", "2999800"]);
    assert.equal(once(() => store.batch(second.id)).availableAmount, "50");
    const totals = once(() => store.summary());
    assert.equal(totals.currencies[0].bankAvailable, "2999850");
    assert.equal(totals.currencies[0].inTransit, "700");
    const corrected = once(() => store.mutate("POST", "transfers", pending.id, "correct", {
      ...input, status: "confirmed", receivedAmount: "675",
    })) as Transfer;
    const confirmed = once(() => store.summary());
    assert.equal(confirmed.currencies[0].bankAvailable, "2999850");
    assert.equal(confirmed.currencies[0].remainingAmount, "2600");
    assert.ok(confirmed.goals.every((g) => g.actualAmount === "675"));
    const index = indexTransfers(store.list("transfers"));
    for (const id of [batch.id, second.id])
      assert.deepEqual(index.byBatch.get(id)?.map((t) => t.id), [corrected.id, pending.id]);
    assert.equal(index.deposited.get("HKD"), 675n);
    store.mutate("POST", "transfers", corrected.id, "void", {});
    assert.equal(once(() => store.summary()).currencies[0].bankAvailable, "3000600");
  } finally {
    db.close();
  }
});

test("audit pages reach the oldest record across sequence gaps and concurrent inserts, preserving after", async () => {
  const { db, store, bank } = setup();
  globalThis.__fundingSqlite = db;
  try {
    db.exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x < 1050)
      INSERT INTO funding_changes(entity, entity_id, action, at, data)
      SELECT 'accounts', 'a', 'created', '2026-06-01', '{}' FROM n;
      DELETE FROM funding_changes WHERE sequence IN (588, 951);`);
    const get = (query: string) => fundingRequest(
      new Request(`http://localhost/api/funding/v1/changes?${query}`), ["changes"],
    );
    const sequences = async (query: string) =>
      ((await (await get(query)).json()) as { sequence: number }[]).map((c) => c.sequence);
    const expected = (db.prepare("SELECT sequence FROM funding_changes ORDER BY sequence DESC").pluck().all()) as number[];
    const result = await sequences("order=desc&limit=50");
    assert.deepEqual(result, expected.slice(0, 50));
    store.mutate("PATCH", "accounts", bank.id, undefined, { name: "新名称" });
    while (result.length <= expected.length) {
      const next = await sequences(`before=${result.at(-1)}&limit=50`);
      if (!next.length) break;
      result.push(...next);
    }
    assert.deepEqual(result, expected);
    assert.deepEqual(await sequences("after=1&limit=2"), [2, 3]);
    assert.equal((await sequences("after=0")).length, 1000);
    for (const invalid of ["after=1&before=5", "order=desc&after=0", "before=-2", "limit=0", "limit=1001", "order=x"])
      assert.equal((await get(invalid)).status, 400);
  } finally {
    globalThis.__fundingSqlite = undefined;
    db.close();
  }
});

test("confirmed creation, actual receipts and partial bank funds share one accounting path", () => {
  const { db, store, bank, broker, batch } = setup();
  try {
    assert.equal(batch.sourceStatus, "verified");
    const input = {
      kind: "broker",
      fromAccountId: bank.id,
      toAccountId: broker.id,
      currency: "HKD",
      amount: "2000000",
      receivedAmount: "1999900",
      status: "confirmed",
      occurredAt: "2026-06-01",
      confirmedAt: "2026-06-02",
      allocations: [{ batchId: batch.id, amount: "2000000" }],
    };
    const deposit = store.mutate(
      "POST",
      "transfers",
      undefined,
      undefined,
      input,
      "confirmed-deposit",
    ) as Transfer;
    assert.equal(deposit.status, "confirmed");
    assert.equal(store.summary().currencies[0].brokerConfirmed, "1999900");
    assert.equal(store.summary().currencies[0].bankAvailable, "1000000");
    assert.deepEqual(
      store.mutate(
        "POST",
        "transfers",
        undefined,
        undefined,
        input,
        "confirmed-deposit",
      ),
      deposit,
    );
    const pending = store.mutate("POST", "transfers", undefined, undefined, {
      ...input,
      amount: "1000000",
      receivedAmount: "1000000",
      status: "pending",
      allocations: [{ batchId: batch.id, amount: "1000000" }],
    }) as Transfer;
    store.mutate("POST", "transfers", pending.id, "confirm", {
      receivedAmount: "999900",
      confirmedAt: "2026-06-03",
    });
    assert.equal(store.summary().currencies[0].brokerConfirmed, "2999800");
    assert.equal(store.summary().currencies[0].inTransit, "0");
  } finally {
    db.close();
  }
});

test("historical source attachment and correction do not double-count confirmed deposits", () => {
  const { db, store, bank, broker, batch } = setup();
  try {
    const input = {
      kind: "broker",
      historical: true,
      toAccountId: broker.id,
      currency: "HKD",
      amount: "2000000",
      status: "confirmed",
      occurredAt: "2026-06-01",
    };
    const t = store.mutate(
      "POST",
      "transfers",
      undefined,
      undefined,
      input,
    ) as Transfer;
    const allocated = store.mutate("POST", "transfers", t.id, "allocations", {
      fromAccountId: bank.id,
      allocations: [{ batchId: batch.id, amount: "2000000" }],
    }) as Transfer;
    assert.equal(store.summary().currencies[0].brokerConfirmed, "2000000");
    const corrected = store.mutate("POST", "transfers", t.id, "correct", {
      ...allocated,
      receivedAmount: "1999900",
      status: "confirmed",
    }) as Transfer;
    assert.equal(corrected.correctionOf, t.id);
    assert.equal(store.summary().currencies[0].brokerConfirmed, "1999900");
    assert.equal(store.batches()[0].availableAmount, "1000000");
  } finally {
    db.close();
  }
});

test("goals respect account/date scope and reject impossible dates and enum objects", () => {
  const { db, store, bank, broker, batch } = setup();
  try {
    const other = store.mutate("POST", "accounts", undefined, undefined, {
      name: "券商 B",
      kind: "broker",
    }) as Account;
    const goal = store.mutate("POST", "goals", undefined, undefined, {
      accountId: broker.id,
      currency: "HKD",
      amount: "10000",
      floorAmount: "8000",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    }) as Goal;
    const t = store.mutate("POST", "transfers", undefined, undefined, {
      kind: "broker",
      historical: true,
      toAccountId: other.id,
      currency: "HKD",
      amount: "10000",
      status: "confirmed",
      occurredAt: "2026-06-01",
    }) as Transfer;
    assert.equal(
      store.summary().goals.find((g) => g.id === goal.id)?.actualAmount,
      "0",
    );
    assert.equal(store.summary().currencies[0].remainingAmount, "10000");
    assert.throws(() =>
      store.mutate("POST", "transfers", t.id, "verify", {
        pathStatus: ["verified"],
      }),
    );
    assert.throws(() =>
      store.mutate("POST", "batches", batch.id, "verify", {
        sourceStatus: ["verified"],
      }),
    );
    assert.throws(() =>
      store.mutate("POST", "batches", undefined, undefined, {
        accountId: bank.id,
        currency: "HKD",
        amount: "100",
        occurredAt: "2026-02-30",
      }),
    );
  } finally {
    db.close();
  }
});

test("optimistic edits reject stale versions and audit captures before/after and source", () => {
  const { db, store, bank } = setup();
  try {
    const input = { name: "汇丰香港", expectedUpdatedAt: bank.updatedAt };
    const edited = store.mutate(
      "PATCH",
      "accounts",
      bank.id,
      undefined,
      input,
      "edit",
      "assistant",
    ) as Account;
    assert.notEqual(edited.updatedAt, bank.updatedAt);
    assert.deepEqual(
      store.mutate(
        "PATCH",
        "accounts",
        bank.id,
        undefined,
        input,
        "edit",
        "assistant",
      ),
      edited,
    );
    assert.throws(() =>
      store.mutate("PATCH", "accounts", bank.id, undefined, {
        name: "旧页面修改",
        expectedUpdatedAt: bank.updatedAt,
      }),
    );
    const change = store.changes().at(-1)!;
    assert.equal(change.source, "assistant");
    assert.equal((change.before as Account).name, "汇丰");
    assert.equal((change.data as Account).name, "汇丰香港");
  } finally {
    db.close();
  }
});

test("HTTP API supports unauthenticated local JSON, rejects cross-site writes and exposes spec", async () => {
  const db = openFundingDB();
  globalThis.__fundingSqlite = db;
  try {
    const url = "http://localhost:3000/api/funding/v1/accounts";
    const write = (headers: Record<string, string>) =>
      new Request(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "测试银行", kind: "bank" }),
      });
    assert.equal(
      (
        await fundingRequest(
          write({
            "content-type": "application/json",
            origin: "https://other.example",
          }),
          ["accounts"],
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await fundingRequest(write({ "content-type": "text/plain" }), [
          "accounts",
        ])
      ).status,
      415,
    );
    const response = await fundingRequest(
      write({
        "content-type": "application/json",
        "X-Funding-Source": "assistant",
      }),
      ["accounts"],
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).name, "测试银行");
    const spec = await fundingRequest(
      new Request("http://localhost:3000/api/funding/v1/openapi.json"),
      ["openapi.json"],
    );
    assert.equal(spec.status, 200);
    assert.equal((await spec.json()).openapi, "3.1.0");
  } finally {
    globalThis.__fundingSqlite = undefined;
    db.close();
  }
});
