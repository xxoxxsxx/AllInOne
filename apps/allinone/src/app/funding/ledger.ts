import type { Transfer } from "@/lib/funding/types";

export function display(value: string | bigint = "0") {
  const n = BigInt(value);
  return `${(n / 100n).toLocaleString("zh-CN")}.${(n % 100n).toString().padStart(2, "0")}`;
}

export const statusText: Record<string, string> = {
  pending: "处理中",
  confirmed: "已到账",
  void: "已作废",
  unverified: "未核实",
  partial: "部分核实",
  verified: "已核实",
  bank: "银行转账",
  broker: "券商入金",
  exchange: "换汇",
  withdrawal: "移出台账",
};

export function transferNumber(t: Transfer) {
  if (!t.number || (t.kind !== "broker" && !t.crossBorder)) return "—";
  return (t.kind === "broker" ? "入金 #" : "汇款 #") + String(t.number).padStart(2, "0");
}

export function category(t: Transfer) {
  return t.crossBorder ? "跨境汇款" : statusText[t.kind];
}

export function routes(rows: Transfer[]) {
  const paths = new Map<string, Transfer[]>();
  for (const t of rows) {
    if (t.status === "void") continue;
    const key = JSON.stringify([t.fromAccountId, t.toAccountId, category(t), t.currency, t.receivedCurrency]);
    const path = paths.get(key);
    if (path) path.push(t);
    else paths.set(key, [t]);
  }
  return [...paths.values()].sort((a, b) => b.length - a.length);
}
