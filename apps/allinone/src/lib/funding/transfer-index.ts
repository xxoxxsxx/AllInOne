import type { Transfer } from "./types";

export function indexTransfers(transfers: Transfer[]) {
  const byBatch = new Map<string, Transfer[]>();
  const deposits: Transfer[] = [];
  const remittances: Transfer[] = [];
  const pendingPaths: Transfer[] = [];
  const deposited = new Map<string, bigint>();
  function link(batchId: string, transfer: Transfer) {
    const entries = byBatch.get(batchId);
    if (entries) entries.push(transfer);
    else byBatch.set(batchId, [transfer]);
  }
  for (const t of transfers) {
    // Preserve voided transfers in the path history only.
    if (t.resultBatchId) link(t.resultBatchId, t);
    for (const a of t.allocations) link(a.batchId, t);
    if (t.status === "void") continue;
    if (t.pathStatus !== "verified" ||
        (t.kind === "broker" && t.historical && !t.allocations.length))
      pendingPaths.push(t);
    if (t.status !== "confirmed") continue;
    if (t.crossBorder) remittances.push(t);
    if (t.kind === "broker") {
      deposits.push(t);
      deposited.set(t.receivedCurrency,
        (deposited.get(t.receivedCurrency) ?? 0n) + BigInt(t.receivedAmount));
    }
  }
  return { byBatch, deposits, remittances, pendingPaths, deposited };
}
