import type { EventProfitSummary } from "@/lib/ledger/events";

type ProfitSummaryProps = {
  summary: EventProfitSummary;
};

function formatMoney(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return `${whole}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

export function ProfitSummary({ summary }: ProfitSummaryProps) {
  const rows = [
    { label: "净收入（扣退款）", value: summary.revenue },
    { label: "净商品成本", value: summary.product_cost },
    { label: "净平台手续费", value: summary.platform_fee },
    { label: "总成本", value: summary.total_cost },
    { label: "基础毛利", value: summary.gross_profit, emphasis: true },
  ];
  return (
    <section className="ui-panel" aria-live="polite">
      <h2>毛利汇总</h2>
      <p className="text-sm leading-6 text-muted">
        发货 {summary.issue_count} 条 · 退款/退回 {summary.refund_count} 条 · 已计算 {summary.priced_count} 条
      </p>
      <dl className="mt-3 grid gap-2">
        {rows.map(({ label, value, emphasis }) => (
          <div
            key={label}
            className={
              emphasis
                ? "flex items-baseline justify-between gap-3 border-t border-border pt-2 font-semibold text-foreground"
                : "flex items-baseline justify-between gap-3 text-foreground"
            }
          >
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="whitespace-nowrap tabular-nums">
              {formatMoney(value)} <span className="text-xs font-medium text-muted">元</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-6 text-muted">
        退款冲减收入，实际退回的成本和手续费冲减成本。作废和换新不自动冲销。
        {summary.void_count > 0 ? ` 当前筛选有 ${summary.void_count} 条作废记录，请核实是否已登记退款。` : ""}
        {summary.missing_price_count > 0
          ? ` 另有 ${summary.missing_price_count} 条缺少价格快照，未计入。`
          : ""}
      </p>
    </section>
  );
}
