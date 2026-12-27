"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { businessDate as dateValue, businessDateTime } from "@/lib/funding/dates";
import { indexTransfers } from "@/lib/funding/transfer-index";
import ChangeHistory from "./change-history";
import { FlowMap, SummaryReport } from "./analysis";
import { filterKeys, matches, readFilters, TransferFilters } from "./filters";
import { category, display, routes, statusText, transferNumber } from "./ledger";
import { showToast } from "@/components/action-toast";
import { ToolIcon } from "@/components/tool-icon";
import type {
  Account,
  Batch,
  Transfer,
  Goal,
  Summary,
} from "@/lib/funding/types";

const API = "/api/funding/v1";
const tabs = [
  ["overview", "入金与汇款"],
  ["transfers", "全部流水"],
  ["funds", "银行资金"],
  ["flow", "资金流向"],
  ["summary", "统计汇总"],
  ["settings", "目标与账户"],
  ["changes", "修改记录"],
] as const;
type Tab = (typeof tabs)[number][0];

// getRandomValues also works on plain HTTP LAN origins, unlike randomUUID.
function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
const today = () => dateValue();
function minor(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new Error("金额须为非负数，最多两位小数");
  const [a, b = ""] = value.split(".");
  return (BigInt(a) * 100n + BigInt(b.padEnd(2, "0"))).toString();
}
function decimal(value: string) {
  return display(value).replaceAll(",", "");
}
type Modal =
  | "account"
  | "batch"
  | "transfer"
  | "goal"
  | "verify"
  | "confirm"
  | "void"
  | "correct"
  | "remittance"
  | "allocate";
type Form = Record<string, string>;

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    cache: "no-store",
    ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "请求失败，请稍后重试");
  return data;
}

function setTab(tab: Tab, focus?: string, hash = "") {
  const url = new URL(window.location.href);
  if (tab !== "transfers" || focus) {
    for (const key of filterKeys) url.searchParams.delete(key);
  }
  url.searchParams.set("tab", tab);
  if (focus) url.searchParams.set("focus", focus);
  else url.searchParams.delete("focus");
  url.hash = hash;
  window.history.pushState(null, "", url);
}

export default function FundingClient() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [revision, setRevision] = useState(0);
  const search = useSearchParams();
  const tab = tabs.find(([id]) => id === search.get("tab"))?.[0] ?? "overview";
  const focus = tab === "transfers" || tab === "funds" ? search.get("focus") : null;
  const focusedRow = useRef<HTMLTableRowElement>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const reviewPanel = useRef<HTMLDetailsElement>(null);
  const [form, setForm] = useState<Form>({});
  const [allocations, setAllocations] = useState<
    { batchId: string; amount: string }[]
  >([]);
  const filters = useMemo(() => readFilters(search), [search]);
  const [idempotency, setIdempotency] = useState("");
  const bankFlow = form.kind === "bank" || form.kind === "exchange";
  const crossBorder = bankFlow && form.crossBorder === "true";
  const historical = (form.kind === "broker" || crossBorder) && form.historical === "true";
  const historicalRemittance = crossBorder && historical;
  const showDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const load = useCallback(async () => {
    const [a, b, t, g, s] = await Promise.all([
      api<Account[]>("/accounts"),
      api<Batch[]>("/batches"),
      api<Transfer[]>("/transfers"),
      api<Goal[]>("/goals"),
      api<Summary>("/summary"),
    ]);
    setAccounts(a);
    setBatches(b);
    setTransfers(t);
    setGoals(g);
    setSummary(s);
    setRevision((current) => current + 1);
  }, []);
  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [load]);
  const accountName = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name || "未关联账户";
  const field = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setIdempotency(requestKey());
  };
  function open(kind: Modal, values: Form = {}, source?: Transfer) {
    const existing = values.id
      ? [...accounts, ...batches, ...transfers, ...goals].find(
          (item) => item.id === values.id,
        )
      : undefined;
    setForm({
      expectedUpdatedAt: existing?.updatedAt || "",
      currency: "HKD",
      receivedCurrency: "HKD",
      amount: "",
      receivedAmount: "",
      feeAmount: "0",
      occurredAt: today(),
      confirmedAt: today(),
      status: "confirmed",
      kind: "broker",
      sourceStatus: "unverified",
      ...values,
    });
    setAllocations(
      source
        ? source.allocations.map((a) => ({ ...a, amount: decimal(a.amount) }))
        : [],
    );
    setModal(kind);
    setError("");
    setIdempotency(requestKey());
  }
  useEffect(() => {
    if (!revision || search.get("create") !== "transfer") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("create") !== "transfer") return;
    url.searchParams.delete("create");
    window.history.replaceState(null, "", url);
    open("transfer");
  }, [revision, search]);
  function dismissModal() {
    if (busy) return;
    setModal(null);
    setError("");
  }
  function switchTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = (index - 1 + tabs.length) % tabs.length; break;
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setTab(tabs[next][0]);
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
  }
  function changeAllocations(next: typeof allocations) {
    setAllocations(next);
    setIdempotency(requestKey());
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      let endpoint = "";
      let method = "POST";
      let payload: Record<string, unknown> = {};
      if (modal === "account") {
        endpoint = form.id ? `/accounts/${form.id}` : "/accounts";
        method = form.id ? "PATCH" : "POST";
        payload = {
          name: form.name,
          kind: form.kind,
          institution: form.institution || "",
          note: form.note || "",
        };
      }
      if (modal === "batch") {
        endpoint = "/batches";
        payload = {
          accountId: form.accountId,
          name: form.name,
          currency: form.currency,
          amount: minor(form.amount),
          occurredAt: form.occurredAt,
          sourceStatus: form.sourceStatus,
          sourceNote: form.sourceNote || "",
          note: form.note || "",
        };
      }
      if (modal === "transfer" || modal === "correct") {
        endpoint =
          modal === "correct" ? `/transfers/${form.id}/correct` : "/transfers";
        payload = {
          kind: form.kind,
          fromAccountId: form.fromAccountId || null,
          toAccountId:
            form.kind === "withdrawal" ? null : form.toAccountId || null,
          currency: form.currency,
          amount: minor(form.amount),
          receivedCurrency: form.kind === "exchange" ? form.receivedCurrency : form.currency,
          receivedAmount: minor(form.receivedAmount || form.amount),
          feeAmount: historical ? "0" : minor(form.feeAmount || "0"),
          allocations: (historicalRemittance ? [] : allocations)
            .filter((a) => a.batchId)
            .map((a) => ({ batchId: a.batchId, amount: minor(a.amount) })),
          crossBorder,
          historical,
          status: historicalRemittance ? "confirmed" : form.status,
          occurredAt: form.occurredAt,
          confirmedAt: historicalRemittance || form.status === "confirmed" ? form.confirmedAt : null,
          note: form.note || "",
        };
      }
      if (modal === "goal") {
        endpoint = form.id ? `/goals/${form.id}` : "/goals";
        method = form.id ? "PATCH" : "POST";
        payload = {
          name: form.name,
          accountId: form.accountId || null,
          currency: form.currency,
          amount: minor(form.amount),
          floorAmount: minor(form.floorAmount || "0"),
          startDate: form.startDate || null,
          endDate: form.endDate || null,
          note: form.note || "",
        };
      }
      if (modal === "verify") {
        endpoint = `/${form.entity}/${form.id}/verify`;
        payload = {
          sourceStatus: form.sourceStatus,
          sourceNote: form.sourceNote || "",
          pathStatus: form.sourceStatus,
          pathNote: form.sourceNote || "",
          note: form.sourceNote || "",
        };
      }
      if (modal === "confirm") {
        endpoint = `/transfers/${form.id}/confirm`;
        payload = {
          confirmedAt: form.confirmedAt,
          receivedAmount: minor(form.receivedAmount),
          note: form.note || "",
        };
      }
      if (modal === "void") {
        endpoint = `/${form.entity}/${form.id}/void`;
        payload = { note: form.note || "" };
      }
      if (modal === "allocate") {
        endpoint = `/transfers/${form.id}/allocations`;
        method = "POST";
        payload = {
          fromAccountId: form.fromAccountId || null,
          allocations: allocations
            .filter((a) => a.batchId)
            .map((a) => ({ batchId: a.batchId, amount: minor(a.amount) })),
        };
      }
      if (modal === "remittance") {
        endpoint = `/transfers/${form.id}/remittance`;
        payload = { crossBorder: form.crossBorder === "true" };
      }
      if (form.expectedUpdatedAt)
        payload.expectedUpdatedAt = form.expectedUpdatedAt;
      await api(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotency,
          "X-Funding-Source": "web",
        },
        body: JSON.stringify(payload),
      });
      setModal(null);
      showToast(modal === "account" ? "账户已保存。" : modal === "goal" ? "目标已保存。" : "已保存。");
      await load().catch(() => setError("已保存，但列表刷新失败，请重新加载。"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  function exportCsv(entries: Transfer[], scope: string) {
    const rows = [
      [
        "序号",
        "日期",
        "类型",
        "转出",
        "转入",
        "转出币种",
        "转出金额",
        "收到币种",
        "收到金额",
        "另付手续费（转出币种）",
        "状态",
        "路径核实",
        "来源核实",
        "发起日期",
        "到账日期",
        "备注",
      ],
      ...entries.map((t) => [
        transferNumber(t),
        dateValue(t.confirmedAt || t.occurredAt),
        t.crossBorder ? `${category(t)} · ${statusText[t.kind]}` : category(t),
        accountName(t.fromAccountId),
        t.kind === "withdrawal" ? "台账外" : accountName(t.toAccountId),
        t.currency,
        decimal(t.amount),
        t.receivedCurrency,
        decimal(t.receivedAmount),
        decimal(t.feeAmount),
        statusText[t.status],
        statusText[t.pathStatus],
        t.allocations.map(a => {
          const batch = batchMap.get(a.batchId);
          return `${batch?.name || a.batchId} ${statusText[batch?.sourceStatus || "unverified"]}`;
        }).join(" / ") || "尚未关联来源",
        dateValue(t.occurredAt),
        t.confirmedAt ? dateValue(t.confirmedAt) : "",
        t.note,
      ]),
    ];
    const csv =
      "\ufeff" +
      rows
        .map((r) =>
          r
            .map(
              (v) =>
                `"${String(v)
                  .replace(/^\s*[=+@-]/, "'$&")
                  .replaceAll('"', '""')}"`,
            )
            .join(","),
        )
        .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `券商入金-${scope}-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const input = (
    key: string,
    label: string,
    type = "text",
    required = false,
  ) => (
    <label>
      {label}
      <input
        type={type}
        data-sensitive={type === "number" || key === "name" || key === "institution" || undefined}
        required={required}
        value={type === "date" ? dateValue(form[key] || "") : form[key] || ""}
        onChange={(e) => field(key, e.target.value)}
        step={type === "number" ? "0.01" : undefined}
        min={type === "number" ? "0" : undefined}
      />
    </label>
  );
  const accountSelect = (
    key: string,
    label: string,
    kind?: "bank" | "broker",
    required = false,
  ) => (
    <label>
      {label}
      <select
        required={required}
        data-sensitive
        value={form[key] || ""}
        onChange={(e) => field(key, e.target.value)}
      >
        <option value="">{required ? "请选择" : "不指定"}</option>
        {accounts
          .filter((a) => !a.archived && (!kind || a.kind === kind))
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
      </select>
    </label>
  );
  const verificationFields = (
    <>
      <label>
        核实状态
        <select
          value={form.sourceStatus}
          onChange={(e) => field("sourceStatus", e.target.value)}
        >
          <option value="unverified">未核实</option>
          <option value="partial">部分核实</option>
          <option value="verified">已核实</option>
        </select>
      </label>
      <label className="wide">
        待核实事项 / 核实说明
        <textarea
          data-sensitive
          value={form.sourceNote || ""}
          onChange={(e) => field("sourceNote", e.target.value)}
        />
      </label>
    </>
  );
  const allocationFields = (
    <div className="wide">
      <h3>关联银行资金</h3>
      <p className="fund-muted">
        分配金额以转出币种计。可合并多笔资金；手续费另外占用转出资金。
      </p>
      {allocations.map((a, i) => (
        <div className="fund-actions" key={i} style={{ marginBottom: 8 }}>
          <select
            data-sensitive
            aria-label="来源资金"
            className="fund-filter"
            value={a.batchId}
            onChange={(e) =>
              changeAllocations(
                allocations.map((v, j) =>
                  j === i ? { ...v, batchId: e.target.value } : v,
                ),
              )
            }
          >
            <option value="">选择资金</option>
            {batches
              .filter(
                (b) =>
                  !b.voided &&
                  (!form.fromAccountId || b.accountId === form.fromAccountId) &&
                  b.currency === form.currency,
              )
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {accountName(b.accountId)} · {b.name} · 可用{" "}
                  {display(b.availableAmount)} {b.currency}
                </option>
              ))}
          </select>
          <input
            style={{ width: 130 }}
            data-sensitive
            aria-label="分配金额"
            placeholder="分配金额"
            required
            type="number"
            min="0.01"
            step="0.01"
            value={a.amount}
            onChange={(e) =>
              changeAllocations(
                allocations.map((v, j) =>
                  j === i ? { ...v, amount: e.target.value } : v,
                ),
              )
            }
          />
          <button
            type="button"
            onClick={() =>
              changeAllocations(allocations.filter((_, j) => j !== i))
            }
          >
            移除
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          changeAllocations([...allocations, { batchId: "", amount: "" }])
        }
      >
        ＋ 添加来源
      </button>
    </div>
  );
  const visibleTransfers = useMemo(() => tab === "transfers"
    ? transfers.filter(t => matches(t, filters)) : transfers, [tab, transfers, filters]);
  const templates = useMemo(() => {
    const active = new Set(accounts.filter(a => !a.archived).map(a => a.id));
    return routes(transfers).filter(([t]) => t.fromAccountId && active.has(t.fromAccountId) &&
      (!t.toAccountId || active.has(t.toAccountId)));
  }, [accounts, transfers]);
  const principal = modal === "transfer" && /^\d+(\.\d{1,2})?$/.test(form.amount) ? minor(form.amount) : null;
  const duplicate = principal && transfers.find(t =>
    t.status !== "void" && t.kind === form.kind &&
    t.fromAccountId === (form.fromAccountId || null) &&
    t.toAccountId === (form.kind === "withdrawal" ? null : form.toAccountId || null) &&
    t.currency === form.currency.trim().toUpperCase() && t.amount === principal &&
    dateValue(t.occurredAt) === dateValue(form.occurredAt));
  const pendingBatches = batches.filter(
    (b) => !b.voided && b.sourceStatus !== "verified",
  );
  const { byBatch, deposits, remittances, pendingPaths, deposited } = useMemo(
    () => indexTransfers(transfers), [transfers],
  );
  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  useEffect(() => {
    if (loading || !focus) return;
    const row = focusedRow.current;
    if (!row) return;
    const details = row.querySelector("details");
    if (details) details.open = true;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "center", inline: "nearest" });
  }, [loading, focus, tab, transfers, batches]);
  useEffect(() => {
    function revealReview() {
      if (loading || window.location.hash !== "#fund-review") return;
      if (tab !== "overview") {
        setTab("overview", undefined, "#fund-review");
        return;
      }
      const panel = reviewPanel.current;
      if (panel) {
        panel.open = true;
        panel.scrollIntoView();
      }
    }
    if (tab === "overview") revealReview();
    window.addEventListener("hashchange", revealReview);
    return () => window.removeEventListener("hashchange", revealReview);
  }, [loading, tab]);

  const reviewCount = pendingBatches.length + pendingPaths.length;
  const ledger = (title: string, id: string, rows: Transfer[], remittance = false) => {
    const day = (t: Transfer) => dateValue(remittance ? t.occurredAt : t.confirmedAt || t.occurredAt);
    const sorted = [...rows].sort((left, right) => day(right).localeCompare(day(left)) || (right.number ?? 0) - (left.number ?? 0));
    return (
      <section className="fund-card" id={id}>
        <div className="fund-head fund-ledger-head">
          <h2><ToolIcon icon={remittance ? "map" : "chart"} />{title}<span className="fund-count">{rows.length} 笔</span></h2>
          <button onClick={() => open("transfer", remittance
            ? { kind: "exchange", crossBorder: "true", historical: "true", currency: "CNY", receivedCurrency: "HKD" }
            : { kind: "broker" })}>
            {remittance ? "＋ 补录汇款" : "＋ 登记入金"}
          </button>
        </div>
        {!rows.length ? (
          <p className="fund-ledger-empty fund-muted">{remittance
            ? "暂无已到账的跨境汇款。可补录，或在「全部流水」标记已有汇款。"
            : "暂无已到账的券商入金。"}</p>
        ) : (
          <>
            <div className="fund-ledger-labels" aria-hidden="true">
              <span>序号</span><span>资金路径</span><span>{remittance ? "汇出 / 到账" : "到账金额"}</span>
            </div>
            <ul className="fund-ledger">
              {sorted.map((t) => (
                <li key={t.id}>
                  <a className="fund-reference" href={`/funding?tab=transfers&focus=${encodeURIComponent(t.id)}`}>{transferNumber(t)}</a>
                  <div>
                    <div className="fund-route" data-sensitive>
                      <span>{accountName(t.fromAccountId)}</span>
                      <span className="fund-route-arrow">→</span>
                      <strong>{accountName(t.toAccountId)}</strong>
                    </div>
                    <time dateTime={day(t)}>{day(t)}</time>
                  </div>
                  <div className="fund-ledger-amount" data-sensitive>
                    <strong>{display(remittance ? t.amount : t.receivedAmount)} <span>{remittance ? t.currency : t.receivedCurrency}</span></strong>
                    {remittance && <small>到账 {display(t.receivedAmount)} {t.receivedCurrency}</small>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    );
  };

  return (
    <>
      <header className="desk-heading fund-title">
        <h1>券商入金</h1>
        <div className="fund-actions">
          <button onClick={() => open("batch")}>登记银行资金</button>
          <button className="primary" onClick={() => open("transfer")}>
            <span aria-hidden="true">＋</span> 登记入金 / 转账
          </button>
        </div>
      </header>
      <div className="fund-tabs" role="tablist" aria-label="台账页面">
        {tabs.map(([id, label], index) => (
          <button
            key={id}
            id={`fund-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="fund-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => switchTab(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && !modal && (
        <div className="fund-error" role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              load().catch((e) => setError(e.message));
            }}
          >
            重新加载
          </button>
        </div>
      )}
      <div className="fund-panel" id="fund-panel" key={tab} role="tabpanel" aria-labelledby={`fund-tab-${tab}`} tabIndex={0}>
        {loading && <p className="fund-empty" role="status">正在读取台账…</p>}
        {!loading && (
          <>
          {focus && !(tab === "transfers" ? transfers : batches).some((item) => item.id === focus) && (
            <p className="fund-muted" role="status">未找到链接指定的{tab === "transfers" ? "流水" : "资金批次"}，已显示全部记录。</p>
          )}
          {tab === "overview" && (
            <>
              <section className="fund-snapshot" aria-label="台账摘要">
                <a className="fund-metric fund-metric-main" href="#fund-deposits">
                  <h2>券商实际入金</h2>
                  <span className="fund-metric-arrow" aria-hidden="true">↓</span>
                  {deposited.size > 0 ? (
                    <ul data-sensitive className="fund-totals" aria-label="分币种到账合计">
                      {[...deposited].sort(([left], [right]) => left.localeCompare(right)).map(([currency, amount]) => (
                        <li key={currency}>{display(amount.toString())} <span>{currency}</span></li>
                      ))}
                    </ul>
                  ) : <p className="fund-metric-note">暂无到账金额</p>}
                  <p className="fund-metric-note">已到账 {deposits.length} 笔</p>
                </a>
                <a className="fund-metric" href="#fund-remittances">
                  <h2>内地转账到香港</h2>
                  <span className="fund-metric-arrow" aria-hidden="true">↓</span>
                  <p className="fund-number"><strong>{remittances.length}</strong> 笔</p>
                  <p className="fund-metric-note">已确认到账</p>
                </a>
                <a className="fund-metric fund-metric-review" href="#fund-review" onClick={() => {
                  if (reviewPanel.current) reviewPanel.current.open = true;
                }}>
                  <h2>待核实</h2>
                  <span className="fund-metric-arrow" aria-hidden="true">↓</span>
                  <p className="fund-number"><strong>{reviewCount}</strong> 项</p>
                  <p className="fund-metric-note">资金来源与转账路径</p>
                </a>
              </section>
              <div className="funding-workspace">
                <div className="fund-ledgers">
                  {ledger("入金明细", "fund-deposits", deposits)}
                  {ledger("汇款明细", "fund-remittances", remittances, true)}
                </div>
                <aside className="fund-rail" aria-label="资金进度与待办">
                  <section className="fund-card">
                    <div className="fund-head">
                      <h2>目标进度</h2>
                      <button onClick={() => open("goal")}>添加目标</button>
                    </div>
                    <div className="fund-grid">
                      {goals.map((g) => {
                        const extra = g as Goal & {
                          floorAmount?: string;
                          startDate?: string | null;
                          endDate?: string | null;
                        };
                        const total = BigInt(
                          summary?.goals.find((p) => p.id === g.id)?.actualAmount ||
                            "0",
                        );
                        const target = BigInt(g.amount);
                        const percent =
                          target > 0n ? Number((total * 10000n) / target) / 100 : 0;
                        const progress = Math.min(percent, 100);
                        const floor = BigInt(extra.floorAmount || "0");
                        return (
                          <div key={g.id} data-sensitive>
                            <h3>
                              {g.name} · {g.currency}
                            </h3>
                            <div>
                              {display(total.toString())} / {display(g.amount)}{" "}
                              <strong>（{percent}%）</strong>
                            </div>
                            <div
                              className="fund-progress"
                              role="progressbar"
                              aria-label={`${g.name}完成率`}
                              aria-valuenow={progress}
                              style={{ background: `linear-gradient(to right, var(--accent) ${progress}%, var(--surface-2) ${progress}%)` }}
                            />
                            <p className="fund-muted">
                              {g.accountId ? accountName(g.accountId) : "全部券商"}{" "}
                              · {extra.startDate ? businessDateTime(extra.startDate) : "不限起始"} —{" "}
                              {extra.endDate ? businessDateTime(extra.endDate) : "不限结束"}
                              <br />
                              底线 {display(floor.toString())} ·{" "}
                              {total >= floor
                                ? "已达底线"
                                : `还差 ${display((floor - total).toString())}`}
                              <br />
                              距离目标还差{" "}
                              {display(
                                (target > total ? target - total : 0n).toString(),
                              )}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                    {!goals.length && (
                      <p className="fund-muted">
                        尚未设置目标。可以分别设置 HKD / CNY 的目标与底线。
                      </p>
                    )}
                  </section>
                  {summary && <section className="fund-card">
                    <h2>银行待入金</h2>
                    <div className="fund-stats" data-sensitive>
                      {summary.currencies.map((s) => (
                        <div key={s.currency} className="fund-muted">
                          {s.currency} <strong>{display(s.bankAvailable)}</strong>
                          处理中 {display(s.inTransit)}
                        </div>
                      ))}
                    </div>
                  </section>}
                  <details className="fund-card" id="fund-review" ref={reviewPanel}>
                    <summary>
                      <span>来源与路径</span>{" "}
                      <span className="fund-count">{reviewCount} 项待核实</span>
                    </summary>
                    <h3>来源核实待办 · {pendingBatches.length}</h3>
                    {pendingBatches.map((b) => (
                      <div
                        className="fund-head"
                        key={b.id}
                        style={{ marginBottom: 12 }}
                      >
                        <div data-sensitive>
                          <strong>{b.name}</strong> · {display(b.amount)}{" "}
                          {b.currency}
                          <div className="fund-muted">
                            {accountName(b.accountId)} ·{" "}
                            {b.sourceNote || "尚未补充来源说明"}
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            open("verify", {
                              id: b.id,
                              entity: "batches",
                              sourceStatus: b.sourceStatus,
                              sourceNote: b.sourceNote,
                            })
                          }
                        >
                          核实来源
                        </button>
                      </div>
                    ))}
                    {!pendingBatches.length && (
                      <p className="fund-muted">暂无银行资金来源待办。</p>
                    )}
                    <h3>路径与历史入金待核实</h3>
                    {pendingPaths.map((t) => (
                        <div
                          className="fund-head"
                          key={t.id}
                          style={{ marginBottom: 12 }}
                        >
                          <div data-sensitive>
                            {transferNumber(t) !== "—" && `${transferNumber(t)} · `}
                            {dateValue(t.confirmedAt || t.occurredAt)} · {accountName(t.toAccountId)} ·{" "}
                            {display(t.receivedAmount)} {t.receivedCurrency}
                            <div className="fund-muted">
                              {t.historical && !t.allocations.length
                                ? "历史入金尚未关联来源"
                                : "转账路径待核实"}
                            </div>
                          </div>
                          <button
                            onClick={() => setTab("transfers", t.id)}
                          >
                            查看流水
                          </button>
                        </div>
                      ))}
                  </details>
                </aside>
              </div>
            </>
          )}
          {tab === "flow" && <FlowMap transfers={transfers} batches={batchMap} accountName={accountName} />}
          {tab === "summary" && <SummaryReport transfers={transfers} accountName={accountName} />}
          {tab === "transfers" && (
            <section className="fund-card">
              <div className="fund-head">
                <h2>全部流水 <span className="fund-count">{visibleTransfers.length} / {transfers.length} 笔</span></h2>
                <div className="fund-actions">
                  <button disabled={!visibleTransfers.length} onClick={() => exportCsv(visibleTransfers, "当前筛选")}>导出当前筛选 CSV</button>
                  <button disabled={!transfers.length} onClick={() => exportCsv(transfers, "全部流水")}>导出全部流水 CSV</button>
                </div>
              </div>
              <TransferFilters filters={filters} accounts={accounts} transfers={transfers} />
              <p className="fund-muted">按到账日筛选，未到账按发起日。银行与币种匹配转出或转入任一端。</p>
              <div className="fund-table">
                <table>
                  <thead>
                    <tr>
                      <th>序号 / 日期</th>
                      <th>资金路径</th>
                      <th>金额</th>
                      <th>状态</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTransfers.map((t) => (
                      <tr key={t.id} ref={focus === t.id ? focusedRow : undefined}
                        data-focused={focus === t.id || undefined} tabIndex={focus === t.id ? -1 : undefined}>
                        <td>
                          <strong className="fund-reference">{transferNumber(t) === "—" ? category(t) : transferNumber(t)}</strong>
                          <small>{dateValue(t.confirmedAt || t.occurredAt)}</small>
                        </td>
                        <td data-sensitive>
                          {accountName(t.fromAccountId)} →{" "}
                          {t.kind === "withdrawal"
                            ? "台账外"
                            : accountName(t.toAccountId)}
                          <small>{t.note}</small>
                          <details>
                            <summary>来源与详情</summary>
                            <small>
                              记录 ID：{t.id}
                              <br />
                              发起（上海）：{businessDateTime(t.occurredAt)}
                              <br />
                              {t.confirmedAt && <>到账（上海）：{businessDateTime(t.confirmedAt)}<br /></>}
                              手续费：{display(t.feeAmount)} {t.currency}
                              <br />
                              {t.allocations.length ? t.allocations.map((a) => (
                                <a key={a.batchId} href={`/funding?tab=funds&focus=${encodeURIComponent(a.batchId)}`}>
                                  {batchMap.get(a.batchId)?.name || a.batchId}：{display(a.amount)} {t.currency} · {statusText[batchMap.get(a.batchId)?.sourceStatus || "unverified"]}<br />
                                </a>
                              )) : "尚未关联来源"}
                            </small>
                          </details>
                        </td>
                        <td data-sensitive>
                          {display(t.receivedAmount)} {t.receivedCurrency}
                          <small>
                            转出 {display(t.amount)} {t.currency}
                          </small>
                        </td>
                        <td>
                          <span className="fund-badge" data-status={t.status}>
                            {statusText[t.status]}
                          </span>
                          <small>
                            {
                              statusText[
                                (t as Transfer & { pathStatus?: string })
                                  .pathStatus || "unverified"
                              ]
                            }
                          </small>
                        </td>
                        <td>
                          {t.status !== "void" && (
                            <div className="fund-actions">
                              {t.status === "pending" && (
                                <button
                                  onClick={() =>
                                    open("confirm", {
                                      id: t.id,
                                      receivedAmount: decimal(t.receivedAmount),
                                      note: t.note,
                                    })
                                  }
                                >
                                  确认到账
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  open("verify", {
                                    id: t.id,
                                    entity: "transfers",
                                    sourceStatus:
                                      (t as Transfer & { pathStatus?: string })
                                        .pathStatus || "unverified",
                                    sourceNote:
                                      (t as Transfer & { pathNote?: string })
                                        .pathNote || "",
                                  })
                                }
                              >
                                核实路径
                              </button>
                              {t.kind === "broker" && t.historical && !t.allocations.length && (
                                <button
                                  onClick={() =>
                                    open(
                                      "allocate",
                                      {
                                        id: t.id,
                                        currency: t.currency,
                                        fromAccountId: t.fromAccountId || "",
                                      },
                                      t,
                                    )
                                  }
                                >
                                  补充来源
                                </button>
                              )}
                              {(t.kind === "bank" || t.kind === "exchange") && !t.historical && (
                                <button onClick={() => open("remittance", {
                                  id: t.id,
                                  crossBorder: String(!t.crossBorder),
                                })}>
                                  {t.crossBorder ? "取消跨境标记" : "标记内地汇款"}
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  open(
                                    "correct",
                                    {
                                      id: t.id,
                                      kind: t.kind,
                                      fromAccountId: t.fromAccountId || "",
                                      toAccountId: t.toAccountId || "",
                                      currency: t.currency,
                                      receivedCurrency: t.receivedCurrency,
                                      amount: decimal(t.amount),
                                      receivedAmount: decimal(t.receivedAmount),
                                      feeAmount: decimal(t.feeAmount),
                                      status: t.status,
                                      occurredAt: t.occurredAt,
                                      confirmedAt: t.confirmedAt || today(),
                                      historical: String(t.historical),
                                      crossBorder: String(!!t.crossBorder),
                                      note: t.note,
                                    },
                                    t,
                                  )
                                }
                              >
                                更正
                              </button>
                              <button
                                onClick={() =>
                                  open("void", {
                                    id: t.id,
                                    entity: "transfers",
                                  })
                                }
                              >
                                作废
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!visibleTransfers.length && (
                <p className="fund-empty">暂无符合条件的流水。</p>
              )}
            </section>
          )}
          {tab === "funds" && (
            <section className="fund-card">
              <h2>银行资金</h2>
              <p className="fund-muted">
                仅包含登记用于入金的资金，不代表银行完整余额。银行转账到账后会自动生成目的银行资金。
              </p>
              <div className="fund-table">
                <table>
                  <thead>
                    <tr>
                      <th>资金 / 银行</th>
                      <th>登记金额</th>
                      <th>剩余可用</th>
                      <th>来源核实</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => (
                      <tr key={b.id} ref={focus === b.id ? focusedRow : undefined}
                        data-focused={focus === b.id || undefined} tabIndex={focus === b.id ? -1 : undefined}>
                        <td data-sensitive>
                          {b.name}
                          <small>
                            {accountName(b.accountId)} · {dateValue(b.occurredAt)}
                            <br />
                            {b.note}
                          </small>
                          <details>
                            <summary>资金路径</summary>
                            <small>批次 ID：{b.id}</small>
                            <small>到账（上海）：{businessDateTime(b.occurredAt)}</small>
                            {byBatch.get(b.id)?.map((t) => (
                              <small key={t.id}>
                                <a href={`/funding?tab=transfers&focus=${encodeURIComponent(t.id)}`}>
                                  {transferNumber(t) !== "—" && `${transferNumber(t)} · `}
                                  {dateValue(t.confirmedAt || t.occurredAt)} {accountName(t.fromAccountId)}{" "}
                                  → {accountName(t.toAccountId)} ·{" "}
                                  {display(t.receivedAmount)}{" "}
                                  {t.receivedCurrency} · {statusText[t.status]}
                                </a>
                              </small>
                            ))}
                          </details>
                        </td>
                        <td data-sensitive>
                          {display(b.amount)} {b.currency}
                        </td>
                        <td data-sensitive>
                          {b.voided
                            ? "已作废"
                            : `${display(b.availableAmount)} ${b.currency}`}
                        </td>
                        <td>
                          {statusText[b.sourceStatus]}
                          <small data-sensitive>{b.sourceNote}</small>
                        </td>
                        <td>
                          {!b.voided && (
                            <div className="fund-actions">
                              <button
                                onClick={() => {
                                  open("transfer", {
                                    fromAccountId: b.accountId,
                                    currency: b.currency,
                                    receivedCurrency: b.currency,
                                    amount: decimal(b.availableAmount),
                                  });
                                  setAllocations([
                                    {
                                      batchId: b.id,
                                      amount: decimal(b.availableAmount),
                                    },
                                  ]);
                                }}
                                disabled={b.availableAmount === "0"}
                              >
                                登记入金
                              </button>
                              <button
                                onClick={() =>
                                  open("verify", {
                                    id: b.id,
                                    entity: "batches",
                                    sourceStatus: b.sourceStatus,
                                    sourceNote: b.sourceNote,
                                  })
                                }
                              >
                                核实
                              </button>
                              <button
                                onClick={() =>
                                  open("void", { id: b.id, entity: "batches" })
                                }
                              >
                                作废
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!batches.length && (
                <p className="fund-empty">尚未登记银行资金。</p>
              )}
            </section>
          )}
          {tab === "settings" && (
            <>
              <section className="fund-card">
                <div className="fund-head">
                  <h2>银行与券商</h2>
                  <button onClick={() => open("account", { kind: "bank" })}>
                    添加账户
                  </button>
                </div>
                {accounts.map((a) => (
                  <p key={a.id}>
                    <a data-sensitive className="fund-reference" href={`/funding?tab=transfers&account=${encodeURIComponent(a.id)}`}>{a.name}</a> ·{" "}
                    {a.kind === "bank" ? "银行" : "券商"}{" "}
                    <span className="fund-muted" data-sensitive>
                      {a.institution} {a.note}
                    </span>{" "}
                    <button
                      onClick={() =>
                        open("account", {
                          id: a.id,
                          name: a.name,
                          kind: a.kind,
                          institution: a.institution,
                          note: a.note,
                        })
                      }
                    >
                      编辑
                    </button>
                  </p>
                ))}
                {!accounts.length && (
                  <p className="fund-empty">先添加常用银行和券商。</p>
                )}
              </section>
              <section className="fund-card">
                <div className="fund-head">
                  <h2>入金目标</h2>
                  <button onClick={() => open("goal")}>添加目标</button>
                </div>
                {goals.map((g) => {
                  const x = g as Goal & {
                    floorAmount?: string;
                    startDate?: string | null;
                    endDate?: string | null;
                  };
                  return (
                    <div
                      className="fund-head"
                      key={g.id}
                      style={{ marginTop: 12 }}
                    >
                      <div data-sensitive>
                        {g.name} · {display(g.amount)} {g.currency}
                        <small className="fund-muted">
                          {" "}
                          ·{" "}
                          {g.accountId ? accountName(g.accountId) : "全部券商"}
                        </small>
                      </div>
                      <button
                        onClick={() =>
                          open("goal", {
                            id: g.id,
                            name: g.name,
                            accountId: g.accountId || "",
                            currency: g.currency,
                            amount: decimal(g.amount),
                            floorAmount: decimal(x.floorAmount || "0"),
                            startDate: x.startDate || "",
                            endDate: x.endDate || "",
                            note: g.note,
                          })
                        }
                      >
                        编辑
                      </button>
                    </div>
                  );
                })}
              </section>
              <p className="fund-muted">
                助手接口：
                <a
                  href={`${API}/openapi.json`}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看 API 说明 ↗
                </a>{" "}
                · 金额按最小货币单位传输，网页按元展示。
              </p>
            </>
          )}
          {tab === "changes" && <ChangeHistory key={revision} />}
          </>
        )}
      </div>
      {modal && (
        <dialog
          ref={showDialog}
          className="fund-dialog"
          aria-labelledby="fund-dialog-title"
          onCancel={(event) => {
            event.preventDefault();
            dismissModal();
          }}
        >
          <header className="fund-dialog-heading">
            <h2 id="fund-dialog-title">
              {
                {
                  account: "添加银行 / 券商",
                  batch: "登记银行资金",
                  transfer: "登记入金 / 转账",
                  goal: "设置入金目标",
                  verify: "核实信息",
                  confirm: "确认实际到账",
                  void: "作废记录",
                  correct: "更正流水",
                  allocate: "补充历史入金来源",
                  remittance: form.crossBorder === "true" ? "标记为内地转账到香港" : "取消内地汇款标记",
                }[modal]
              }
            </h2>
            <button className="fund-dialog-close" type="button" aria-label="关闭" disabled={busy} onClick={dismissModal}>×</button>
          </header>
          <form className="fund-form" onSubmit={submit}>
            <div className="fund-fields">
              {error && <div className="wide fund-error" role="alert">{error}</div>}
              {modal === "account" && (
                <>
                  {input("name", "账户名称", "text", true)}
                  <label>
                    账户类型
                    <select
                      disabled={!!form.id}
                      value={form.kind}
                      onChange={(e) => field("kind", e.target.value)}
                    >
                      <option value="bank">银行</option>
                      <option value="broker">券商</option>
                    </select>
                  </label>
                  {input("institution", "机构 / 所在地区")}
                </>
              )}
              {modal === "batch" && (
                <>
                  {input("name", "资金名称", "text", true)}
                  {accountSelect("accountId", "所在银行", "bank", true)}
                  {input("currency", "币种（如 HKD、CNY）", "text", true)}
                  {input("amount", "登记金额", "number", true)}
                  {input("occurredAt", "银行到账日期", "date", true)}
                  {verificationFields}
                </>
              )}
              {modal === "transfer" && templates.length > 0 && (
                <label className="wide">常用路径模板（按使用次数排序，套用后清空来源分配）
                  <select data-sensitive value="" onChange={event => {
                    const t = templates[Number(event.target.value)][0];
                    setForm({ ...form, kind: t.kind, fromAccountId: t.fromAccountId || "",
                      toAccountId: t.toAccountId || "", currency: t.currency, receivedCurrency: t.receivedCurrency,
                      crossBorder: String(!!t.crossBorder), historical: "false" });
                    changeAllocations([]);
                  }}>
                    <option value="" disabled>选择已有路径</option>
                    {templates.map((path, index) => {
                      const t = path[0];
                      return (
                        <option key={t.id} value={index}>
                          {category(t)} · {accountName(t.fromAccountId)} {t.currency} → {t.toAccountId ? accountName(t.toAccountId) : "台账外"} {t.receivedCurrency} · {path.length} 次
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}
              {(modal === "transfer" || modal === "correct") && (
                <>
                  <label>
                    流转类型
                    <select
                      value={form.kind}
                      onChange={(e) => field("kind", e.target.value)}
                    >
                      <option value="broker">券商入金</option>
                      <option value="bank">银行间转账</option>
                      <option value="exchange">换汇</option>
                      <option value="withdrawal">移出台账</option>
                    </select>
                  </label>
                  <label>
                    到账状态
                    <select
                      value={historicalRemittance ? "confirmed" : form.status}
                      disabled={historicalRemittance}
                      onChange={(e) => field("status", e.target.value)}
                    >
                      <option value="confirmed">已到账</option>
                      <option value="pending">处理中</option>
                    </select>
                  </label>
                  {accountSelect(
                    "fromAccountId",
                    "转出银行",
                    "bank",
                    form.kind !== "broker" || !historical,
                  )}
                  {form.kind !== "withdrawal" &&
                    accountSelect(
                      "toAccountId",
                      "收款账户",
                      form.kind === "broker" ? "broker" : "bank",
                      true,
                    )}
                  {input("currency", "转出币种", "text", true)}
                  {input("amount", "转出本金", "number", true)}
                  {form.kind === "exchange" && input("receivedCurrency", "收到币种", "text", true)}
                  {input(
                    "receivedAmount",
                    form.kind === "exchange" ? "到账金额" : "实际 / 预计收到金额（默认等于本金）",
                    "number",
                    form.kind === "exchange",
                  )}
                  {!historical && input("feeAmount", "另付手续费（转出币种）", "number")}
                  {input("occurredAt", "发起日期", "date", true)}
                  {(historicalRemittance || form.status === "confirmed") &&
                    input("confirmedAt", "到账日期", "date", true)}
                  {bankFlow && (
                    <label>
                      汇款范围
                      <select value={form.crossBorder || "false"} onChange={(e) => field("crossBorder", e.target.value)}>
                        <option value="false">其他银行转账</option>
                        <option value="true">内地转账到香港</option>
                      </select>
                    </label>
                  )}
                  {(form.kind === "broker" || crossBorder) && (
                    <label>
                      历史补录
                      <select
                        value={form.historical || "false"}
                        onChange={(e) => field("historical", e.target.value)}
                      >
                        <option value="false">关联银行资金</option>
                        <option value="true">{crossBorder ? "仅补录流水，不改变银行余额" : "历史入金，允许来源暂缺"}</option>
                      </select>
                    </label>
                  )}
                  {!historicalRemittance && (!historical || allocations.length > 0) && allocationFields}
                  {modal === "correct" && (
                    <p className="wide fund-muted">
                      更正将保留旧记录并生成替代流水；存在已使用的下游资金时需先处理下游。
                    </p>
                  )}
                </>
              )}
              {modal === "goal" && (
                <>
                  {input("name", "目标名称", "text", true)}
                  {accountSelect(
                    "accountId",
                    "券商范围（不指定即全部）",
                    "broker",
                  )}
                  {input("currency", "币种", "text", true)}
                  {input("amount", "目标金额", "number", true)}
                  {input("floorAmount", "底线金额", "number")}
                  {input("startDate", "起始日期（可选）", "date")}
                  {input("endDate", "结束日期（可选）", "date")}
                </>
              )}
              {modal === "verify" && verificationFields}
              {modal === "confirm" && (
                <>
                  {input("confirmedAt", "实际到账日期", "date", true)}
                  {input("receivedAmount", "实际到账金额", "number", true)}
                </>
              )}
              {modal === "allocate" && (
                <>
                  {accountSelect("fromAccountId", "转出银行", "bank", true)}
                  {allocationFields}
                </>
              )}
              {modal === "void" && (
                <p className="wide">
                  作废后将撤销该记录对金额和进度的影响，原记录仍保留。已经被后续转账使用的资金不能直接作废。
                </p>
              )}
              {modal === "remittance" && (
                <p className="wide fund-muted">
                  只更改统计归类，不改变银行余额。请确认这笔款由内地银行汇到香港银行。
                </p>
              )}
              {modal !== "verify" && modal !== "allocate" && modal !== "remittance" && (
                <label className="wide">
                  {modal === "void" ? "作废原因" : "备注"}
                  <textarea
                    data-sensitive
                    required={modal === "void"}
                    value={form.note || ""}
                    onChange={(e) => field("note", e.target.value)}
                  />
                </label>
              )}
              {duplicate && (
                <label className="wide fund-duplicate" role="alert">
                  <input key={duplicate.id} type="checkbox" required />
                  同日已有相同路径、币种和本金的流水（{transferNumber(duplicate) === "—" ? category(duplicate) : transferNumber(duplicate)} · {statusText[duplicate.status]}），确认仍要登记
                </label>
              )}
            </div>
            <footer>
              <button type="button" disabled={busy} onClick={dismissModal}>取消</button>
              <button className="primary" disabled={busy} type="submit">
                {busy ? "保存中…" : "保存"}
              </button>
            </footer>
          </form>
        </dialog>
      )}
    </>
  );
}
