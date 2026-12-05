import type { EventProfitSummary } from "@/lib/ledger/events";

type ProfitSummaryProps = {
  summary: EventProfitSummary;
  dateFrom: string;
  dateTo: string;
};

function formatMoney(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return `${whole}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

export function ProfitSummary({ summary, dateFrom, dateTo }: ProfitSummaryProps) {
  const rows = [
    { label: "净收入（扣退款）", value: formatMoney(summary.revenue), unit: "元" },
    { label: "净商品成本", value: formatMoney(summary.product_cost), unit: "元" },
    { label: "净平台手续费", value: formatMoney(summary.platform_fee), unit: "元" },
    { label: "总成本", value: formatMoney(summary.total_cost), unit: "元" },
    { label: "基础毛利", value: formatMoney(summary.gross_profit), unit: "元", emphasis: true },
    { label: "基础毛利率", value: summary.gross_margin ?? "—", unit: summary.gross_margin === null ? "" : "%", emphasis: true },
  ];
  return (
    <section className="ui-panel mt-5" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2>毛利汇总</h2>
        <p className="text-sm text-muted tabular-nums">
          {dateFrom && dateTo ? `${dateFrom} 至 ${dateTo}` : dateFrom ? `自 ${dateFrom} 起` : dateTo ? `截至 ${dateTo}` : "全部日期"}
        </p>
      </div>
      <p className="text-sm leading-6 text-muted">
        发货 {summary.issue_count} 条 · 退款/退回 {summary.refund_count} 条 · 已计算 {summary.priced_count} 条
      </p>
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2">
        {rows.map(({ label, value, unit, emphasis }) => (
          <div
            key={label}
            className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg border border-border px-3 py-2 ${emphasis ? "bg-(--ui-selection) font-semibold" : "bg-background"}`}
          >
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="ml-auto min-w-0 max-w-full text-right tabular-nums [overflow-wrap:anywhere]">
              {value}{unit === "%" ? "%" : unit && <span className="text-xs text-muted">&nbsp;元</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-6 text-muted">
        毛利率 = 基础毛利 ÷ 净收入。按事件日期汇总，退款冲减收入，实际退回的成本和手续费冲减成本。仅筛选发货时不含退款，作废和换新不自动冲销。
        {summary.gross_margin === null ? " 净收入为零或负数时，毛利率显示为 —。" : ""}
        {summary.void_count > 0 ? ` 当前筛选有 ${summary.void_count} 条作废记录，请核实是否已登记退款。` : ""}
        {summary.missing_price_count > 0
          ? ` 另有 ${summary.missing_price_count} 条缺少价格快照，未计入。`
          : ""}
      </p>
    </section>
  );
}
