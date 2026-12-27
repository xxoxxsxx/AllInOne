import { businessDate } from "@/lib/funding/dates";
import type { Account, Transfer } from "@/lib/funding/types";

export const filterKeys = ["start", "end", "account", "bank", "broker", "currency", "status"] as const;
type Key = typeof filterKeys[number];
type Filters = Partial<Record<Key, string>>;

export function readFilters(search: URLSearchParams): Filters {
  const filters: Filters = {};
  if (search.get("focus")) return filters;
  for (const key of filterKeys) filters[key] = search.get(key) || "";
  return filters;
}

export function matches(t: Transfer, f: Filters) {
  const date = businessDate(t.confirmedAt || t.occurredAt);
  return (!f.start || date >= f.start) && (!f.end || date <= f.end) &&
    (!f.account || t.fromAccountId === f.account || t.toAccountId === f.account) &&
    (!f.bank || t.fromAccountId === f.bank || t.toAccountId === f.bank) &&
    (!f.broker || t.toAccountId === f.broker) &&
    (!f.currency || t.currency === f.currency || t.receivedCurrency === f.currency) &&
    (!f.status || t.status === f.status);
}

export function TransferFilters({ filters, accounts, transfers }: {
  filters: Filters; accounts: Account[]; transfers: Transfer[];
}) {
  function update(key?: Key, value = "") {
    const url = new URL(window.location.href);
    if (!key || url.searchParams.has("focus")) {
      for (const name of filterKeys) url.searchParams.delete(name);
    }
    url.searchParams.delete("focus");
    if (key && value) url.searchParams.set(key, value);
    else if (key) url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
  }
  const currencies = [...new Set(transfers.flatMap(t => [t.currency, t.receivedCurrency]))].sort();
  return (
    <div className="fund-filters">
      {filters.account && (
        <button className="fund-account-filter" onClick={() => update("account")}>
          相关账户 · <span data-sensitive>{accounts.find(a => a.id === filters.account)?.name || "未知账户"}</span> × 清除
        </button>
      )}
      <label>起始日期<input type="date" value={filters.start || ""} max={filters.end} onChange={e => update("start", e.target.value)} /></label>
      <label>结束日期<input type="date" value={filters.end || ""} min={filters.start} onChange={e => update("end", e.target.value)} /></label>
      {(["bank", "broker"] as const).map(kind => (
        <label key={kind}>{kind === "bank" ? "银行" : "券商"}
          <select data-sensitive value={filters[kind] || ""} onChange={e => update(kind, e.target.value)}>
            <option value="">全部</option>
            {accounts.filter(a => a.kind === kind).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      ))}
      <label>币种<select value={filters.currency || ""} onChange={e => update("currency", e.target.value)}>
        <option value="">全部</option>
        {currencies.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>状态<select value={filters.status || ""} onChange={e => update("status", e.target.value)}>
        <option value="">全部</option><option value="pending">处理中</option>
        <option value="confirmed">已到账</option><option value="void">已作废</option>
      </select></label>
      <button onClick={() => update()}>重置</button>
    </div>
  );
}
