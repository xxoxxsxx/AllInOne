import Link from "next/link";
import type { ReactNode } from "react";

import type { ConfigOption } from "@/lib/ledger/config";
import type { EventFilters } from "@/lib/ledger/events";
import { getEventKindOptions } from "@/lib/ledger/events";

export function EventMonthForm({
  month,
  currentMonth,
  previousMonth,
  filterQuery,
  invalidMonth,
}: {
  month: string;
  currentMonth: string;
  previousMonth: string;
  filterQuery: string;
  invalidMonth: boolean;
}) {
  const filters = new URLSearchParams(filterQuery);
  function monthHref(value: string) {
    const query = new URLSearchParams(filters);
    query.set("month", value);
    return `/events?${query}`;
  }

  return (
    <form action="/events" method="get" className="mb-4 rounded-lg border border-border bg-background p-3">
      {[...filters].map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium">按月查询</span>
          <input
            type="month"
            name="month"
            min="0001-01"
            max="9999-12"
            pattern="(?!0000)[0-9]{4}-(0[1-9]|1[0-2])"
            placeholder="YYYY-MM"
            title="月份格式为 YYYY-MM，例如 2026-02"
            required
            defaultValue={month || currentMonth}
            className="min-w-0 rounded-lg border border-border px-3"
          />
        </label>
        <button type="submit" className="ui-button ui-primary">查询并计算</button>
        <div className="flex flex-wrap gap-2">
          <Link className="ui-button" href={monthHref(currentMonth)} aria-current={month === currentMonth ? "page" : undefined}>本月</Link>
          <Link className="ui-button" href={monthHref(previousMonth)} aria-current={month === previousMonth ? "page" : undefined}>上月</Link>
        </div>
      </div>
      {invalidMonth && <p className="mt-2 text-sm text-(--ui-danger)" role="alert">月份无效，请重新选择。</p>}
    </form>
  );
}

type EventFiltersProps = {
  filters: EventFilters;
  calculateProfit: boolean;
  hiddenFields?: ReactNode;
  packages: ConfigOption[];
  platforms: ConfigOption[];
  resellers: ConfigOption[];
};

export function EventFiltersForm({
  filters,
  calculateProfit,
  hiddenFields,
  packages,
  platforms,
  resellers,
}: EventFiltersProps) {
  const formKey = [
    filters.dateFrom,
    filters.dateTo,
    filters.eventType,
    filters.cdk,
    filters.noCdk,
    filters.note,
    filters.packageCode,
    filters.platformCode,
    filters.counterpartyCode,
  ].join("|");

  return (
    <form action="/events" method="get" key={formKey} className="space-y-3">
      {hiddenFields}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">开始日期</span>
          <input
            type="date"
            name="dateFrom"
            defaultValue={filters.dateFrom}
            className="h-11 w-full min-w-0 rounded-2xl border border-border bg-white px-4 text-[15px] outline-none transition focus:border-accent"
          />
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">结束日期</span>
          <input
            type="date"
            name="dateTo"
            defaultValue={filters.dateTo}
            className="h-11 w-full min-w-0 rounded-2xl border border-border bg-white px-4 text-[15px] outline-none transition focus:border-accent"
          />
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">事件类型</span>
          <select
            name="eventType"
            defaultValue={filters.eventType}
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm outline-none transition focus:border-accent"
          >
            <option value="">全部类型</option>
            {getEventKindOptions().map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-sm font-medium text-foreground">
            <label htmlFor="filter-cdk">CDK</label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" name="noCdk" value="1" defaultChecked={filters.noCdk === "1"} />
              仅看无 CDK
            </label>
          </div>
          <input
            id="filter-cdk"
            type="text"
            name="cdk"
            defaultValue={filters.cdk}
            placeholder="输入 CDK 或台账编号"
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm uppercase outline-none transition focus:border-accent"
          />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">备注内容</span>
          <input
            type="text"
            name="note"
            defaultValue={filters.note}
            placeholder="搜索备注内容"
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm outline-none transition focus:border-accent"
          />
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">套餐类型</span>
          <select
            name="packageCode"
            defaultValue={filters.packageCode}
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm outline-none transition focus:border-accent"
          >
            <option value="">全部套餐</option>
            {packages.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name} ({item.code})
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">售卖平台</span>
          <select
            name="platformCode"
            defaultValue={filters.platformCode}
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm outline-none transition focus:border-accent"
          >
            <option value="">全部平台</option>
            {platforms.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name} ({item.code})
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">下游对象</span>
          <select
            name="counterpartyCode"
            defaultValue={filters.counterpartyCode}
            className="h-11 rounded-2xl border border-border bg-white px-4 text-sm outline-none transition focus:border-accent"
          >
            <option value="">全部下游</option>
            {resellers.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name} ({item.code})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        {calculateProfit && <input type="hidden" name="calculate" value="1" />}
        <button type="submit" className="ui-button ui-primary">
          {calculateProfit ? "应用筛选并计算" : "应用筛选"}
        </button>
        {!calculateProfit && (
          <button type="submit" name="calculate" value="1" className="ui-button">
            计算毛利与毛利率
          </button>
        )}
        <Link href="/events" className="ui-button">清空筛选</Link>
      </div>
    </form>
  );
}
