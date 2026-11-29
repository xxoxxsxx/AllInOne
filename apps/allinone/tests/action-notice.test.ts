import assert from "node:assert/strict";
import { test } from "node:test";
import { actionNoticeHref } from "../src/lib/action-notice.ts";

const readUrl = (href: string) => new URL(href, "http://localhost");

test("identical stock settings results get different notice receipts", () => {
  const result = { result: "notification_policy_saved" };
  const first = readUrl(actionNoticeHref("/stocks/settings", result));
  const second = readUrl(actionNoticeHref("/stocks/settings", result));
  for (const url of [first, second]) {
    assert.equal(url.pathname, "/stocks/settings");
    assert.equal(url.searchParams.get("result"), result.result);
    assert.ok(url.searchParams.get("notice"));
  }
  assert.notEqual(first.searchParams.get("notice"), second.searchParams.get("notice"));
});

test("notice URLs preserve encoded errors and keep the form anchor", () => {
  const error = "保存失败：股价不能包含 ?、& 或 #";
  const url = readUrl(actionNoticeHref("/stocks/3", { error }, "level-7"));
  assert.equal(url.pathname, "/stocks/3");
  assert.equal(url.searchParams.get("error"), error);
  assert.ok(url.searchParams.has("notice"));
  assert.equal(url.hash, "#level-7");
});
