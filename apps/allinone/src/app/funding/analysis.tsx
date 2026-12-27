import { useState } from "react";
import { businessDate } from "@/lib/funding/dates";
import type { Batch, Transfer } from "@/lib/funding/types";
import { category, display, routes, statusText, transferNumber } from "./ledger";

type Props = {
  transfers: Transfer[];
  accountName: (id: string | null) => string;
  batches: Map<string, Batch>;
};

function ratio(amount: bigint, base: bigint, places: number) {
  if (!base) return "—";
  const scale = 10n ** BigInt(places);
  const rounded = (amount * scale + base / 2n) / base;
  return `${rounded / scale}.${String(rounded % scale).padStart(places, "0")}`;
}

function summarize(rows: Transfer[], length: number) {
  const groups = new Map<string, {
    period: string; type: string; currency: string; received: string;
    count: number; amount: bigint; total: bigint; fee: bigint;
    brokers: Map<string, { count: number; total: bigint }>;
  }>();
  for (const t of rows) {
    if (t.status !== "confirmed") continue;
    const period = businessDate(t.confirmedAt || t.occurredAt).slice(0, length);
    const type = category(t);
    const key = [period, type, t.currency, t.receivedCurrency].join("/");
    let group = groups.get(key);
    if (!group) {
      group = { period, type, currency: t.currency, received: t.receivedCurrency,
        count: 0, amount: 0n, total: 0n, fee: 0n, brokers: new Map() };
      groups.set(key, group);
    }
    group.count++;
    group.amount += BigInt(t.amount);
    group.total += BigInt(t.receivedAmount);
    group.fee += BigInt(t.feeAmount);
    if (t.kind === "broker" && t.toAccountId) {
      const broker = group.brokers.get(t.toAccountId) ?? { count: 0, total: 0n };
      broker.count++;
      broker.total += BigInt(t.receivedAmount);
      group.brokers.set(t.toAccountId, broker);
    }
  }
  return [...groups].sort(([a], [b]) => b.localeCompare(a));
}

export function SummaryReport({ transfers, accountName }: Omit<Props, "batches">) {
  const [length, setLength] = useState(7);
  const groups = summarize(transfers, length);
  return (
    <section className="fund-card">
      <div className="fund-head">
        <h2>到账汇总</h2>
        <select className="fund-filter" aria-label="汇总周期" value={length} onChange={e => setLength(Number(e.target.value))}>
          <option value="7">按月</option><option value="4">按年</option><option value="0">全部期间</option>
        </select>
      </div>
      <p className="fund-muted">按上海到账日统计已确认流水。券商占比以同期同币种入金为基数。加权换汇成本为转出本金与另付手续费之和除以实际到账总额。</p>
      {!groups.length && <p className="fund-empty">暂无已到账流水。</p>}
      {groups.map(([key, g]) => (
        <article className="fund-report" key={key}>
          <h3>{g.period || "全部期间"} · {g.type} <span className="fund-count">{g.count} 笔</span></h3>
          <div className="fund-stats" data-sensitive>
            <span>转出<strong>{display(g.amount)} {g.currency}</strong></span>
            <span>到账<strong>{display(g.total)} {g.received}</strong></span>
            <span>另付手续费<strong>{display(g.fee)} {g.currency}</strong></span>
            {g.currency !== g.received && <span>加权换汇成本<strong>{ratio(g.amount + g.fee, g.total, 6)} {g.currency}/{g.received}</strong></span>}
          </div>
          {[...g.brokers].map(([id, b]) => (
            <div className="fund-head" key={id} data-sensitive>
              <strong>{accountName(id)}</strong>
              <span>{b.count} 笔（{ratio(BigInt(b.count) * 100n, BigInt(g.count), 2)}%）</span>
              <span>{display(b.total)} {g.received}（{ratio(b.total * 100n, g.total, 2)}%）</span>
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}

export function FlowMap({ transfers, accountName, batches }: Props) {
  const [selection, select] = useState<{ account?: string; path?: string }>({});
  const paths = routes(transfers);
  const selected = paths.find(([t]) => t.id === selection.path);
  const rows = selected ?? transfers.filter(t => t.status !== "void" && (!selection.account ||
    t.fromAccountId === selection.account || t.toAccountId === selection.account));
  const destination = (t: Transfer) => t.kind === "withdrawal" ? "台账外" : accountName(t.toAccountId);
  function node(id: string | null, label: string) {
    return id ? <button data-sensitive aria-pressed={selection.account === id} onClick={() => select({ account: id })}>{label}</button> : <span>{label}</span>;
  }
  return (
    <div className="fund-flow">
      <section className="fund-card">
        <h2>资金流向图</h2>
        <p className="fund-muted">点选账户查看收支，点选箭头查看路径。包含处理中和已到账流水。</p>
        {!paths.length && <p className="fund-empty">暂无有效流水。</p>}
        {paths.map(path => {
          const t = path[0];
          return (
            <div className="fund-edge" key={t.id}>
              {node(t.fromAccountId, accountName(t.fromAccountId))}
              <button aria-pressed={selected === path} onClick={() => select({ path: t.id })}>
                <span>{category(t)} · {path.length} 笔<br />{t.currency} → {t.receivedCurrency}</span>
              </button>
              {node(t.toAccountId, destination(t))}
            </div>
          );
        })}
      </section>
      <section className="fund-card">
        <div className="fund-head">
          <h2><span data-sensitive>{selection.account ? accountName(selection.account) : selected ? `${accountName(selected[0].fromAccountId)} → ${destination(selected[0])}` : "全部路径"}</span> · {rows.length} 笔</h2>
          <div className="fund-actions">
            {selection.account && <a className="fund-reference" href={`/funding?tab=transfers&account=${encodeURIComponent(selection.account)}`}>筛选或导出该账户流水 ↗</a>}
            <button onClick={() => select({})}>显示全部</button>
          </div>
        </div>
        {rows.map(t => (
          <article className="fund-report" key={t.id}>
            <a className="fund-reference" href={`/funding?tab=transfers&focus=${encodeURIComponent(t.id)}`}>
              {transferNumber(t) !== "—" ? transferNumber(t) : category(t)} · {businessDate(t.confirmedAt || t.occurredAt)} · {statusText[t.status]} ↗
            </a>
            <div data-sensitive>
              {accountName(t.fromAccountId)} {display(t.amount)} {t.currency} → {destination(t)} {t.status === "pending" && "预计 "}{display(t.receivedAmount)} {t.receivedCurrency}
            </div>
            <div className="fund-muted">手续费 <span data-sensitive>{display(t.feeAmount)} {t.currency}</span> · 路径{statusText[t.pathStatus]}</div>
            {!t.allocations.length && <small>尚未关联来源</small>}
            {t.allocations.map(a => {
              const batch = batches.get(a.batchId);
              return (
                <div key={a.batchId}>
                  来源 <a data-sensitive href={`/funding?tab=funds&focus=${encodeURIComponent(a.batchId)}`}>
                    {batch?.name || "查看批次"} · {display(a.amount)} {t.currency}
                  </a> · {statusText[batch?.sourceStatus ?? "unverified"]}
                </div>
              );
            })}
          </article>
        ))}
      </section>
    </div>
  );
}
