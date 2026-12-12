import Link from "next/link";

import { EventFiltersForm, EventMonthForm } from "@/components/ledger/event-filters";
import { EventList } from "@/components/ledger/event-list";
import { ProfitSummary } from "@/components/ledger/profit-summary";
import { listActiveConfigOptions } from "@/lib/ledger/config";
import {
  eventExportLimit,
  eventPageSizeOptions,
  getEventListTitle,
  getEventProfitSummary,
  getDashboardStats,
  listEventDetailsPage,
  parseEventPage,
  parseEventFilters,
  parseEventPageSize,
  shouldCalculateEventProfit,
} from "@/lib/ledger/events";
import { getCurrentShanghaiDateLocal, getMonthDateRange } from "@/lib/ledger/time";

export const dynamic = "force-dynamic";

type EventsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

type PageSearchParams = Record<string, string | string[] | undefined>;

function toSearchString(params: PageSearchParams) {
  const search = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(params)) {
    const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
    if (value) {
      search.set(key, value);
    }
  }

  return search.toString();
}

export default async function EventsPage({ searchParams }: EventsPageProps) {
  const [params, packages, platforms, resellers] = await Promise.all([
    searchParams ?? Promise.resolve<PageSearchParams>({}),
    listActiveConfigOptions("package"),
    listActiveConfigOptions("platform"),
    listActiveConfigOptions("reseller"),
  ]);

  const requestedMonth = (Array.isArray(params.month) ? params.month[0] : params.month) ?? "";
  const monthRange = getMonthDateRange(requestedMonth);
  const filters = parseEventFilters(monthRange ? { ...params, ...monthRange } : params);
  const { dateFrom, dateTo, ...otherFilters } = filters;
  const rangeMonth = dateFrom.slice(0, 7);
  const fullMonth = getMonthDateRange(rangeMonth);
  const selectedMonth = fullMonth?.dateFrom === dateFrom && fullMonth.dateTo === dateTo ? rangeMonth : "";
  const currentMonth = getCurrentShanghaiDateLocal().slice(0, 7);
  const previousMonthEnd = new Date(`${currentMonth}-01T00:00:00Z`);
  previousMonthEnd.setUTCDate(0);
  const previousMonth = previousMonthEnd.toISOString().slice(0, 7);
  const page = parseEventPage(params);
  const pageSize = parseEventPageSize(params);
  const calculateProfit = Boolean(monthRange) || shouldCalculateEventProfit(params);
  const [result, profitSummary, stats] = await Promise.all([
    listEventDetailsPage(filters, page, pageSize),
    calculateProfit ? getEventProfitSummary(filters) : Promise.resolve(null),
    getDashboardStats(),
  ]);
  const exportQuery = toSearchString({ dateFrom, dateTo, ...otherFilters });
  const monthFilterQuery = toSearchString({ pageSize: String(pageSize), ...otherFilters });
  const hasPreviousPage = result.page > 1;
  const hasNextPage = result.page < result.totalPages;
  const canExport = result.total > 0 && result.total <= eventExportLimit;
  const offset = (result.page - 1) * result.pageSize;
  const preview = result.items.find((item) => item.id === params.preview);

  function buildEventsHref(nextParams: PageSearchParams) {
    const query = toSearchString({
      ...params,
      ...nextParams,
    });

    return `/events${query ? `?${query}` : ""}`;
  }

  return (
    <main className="ledger-workspace">
      <div className="flex min-w-0 flex-col">
        <header className="ui-heading">
          <div>
            <h1>CDK 台账</h1>
            <p className="ui-subtitle">
              按日期、事件类型、CDK、备注、套餐、售卖平台和下游对象筛选，可按当前条件计算基础毛利；CSV 导出复用同一筛选条件。
            </p>
          </div>
          <div className="ui-actions">
            <Link href="/events/recharge" className="ui-button">
              兑换时间与提醒
            </Link>
            <Link href="/events/new" className="ui-button ui-primary">
              新增事件
            </Link>
            <Link href="/config" className="ui-button">
              基础配置
            </Link>
          </div>
        </header>

        <section className="ui-panel" aria-label="筛选与导出">
          <EventMonthForm
            key={selectedMonth || "custom"}
            month={selectedMonth}
            currentMonth={currentMonth}
            previousMonth={previousMonth}
            filterQuery={monthFilterQuery}
            invalidMonth={Boolean(requestedMonth && !monthRange)}
          />
          <EventFiltersForm
            key={exportQuery || "empty"}
            filters={filters}
            calculateProfit={calculateProfit}
            hiddenFields={
              <>
                <input type="hidden" name="pageSize" value={String(pageSize)} />
                <input type="hidden" name="page" value="1" />
              </>
            }
            packages={packages}
            platforms={platforms}
            resellers={resellers}
          />

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm text-muted">
            <span className="tabular-nums">
              当前结果：{result.total} 条
              {result.total > 0
                ? ` · 第 ${result.page}/${result.totalPages} 页`
                : ""}
            </span>
            {canExport ? (
              <a
                href={`/events/export${exportQuery ? `?${exportQuery}` : ""}`}
                className="ui-button ui-primary"
              >
                导出 CSV
              </a>
            ) : result.total > eventExportLimit ? (
              <span className="rounded-lg bg-(--ui-warning)/10 px-3 py-2 text-(--ui-warning)">
                当前结果超过 {eventExportLimit} 条，请缩小筛选范围后再导出
              </span>
            ) : (
              <span>没有可导出的数据</span>
            )}
          </div>
        </section>

        {profitSummary && <ProfitSummary summary={profitSummary} dateFrom={dateFrom} dateTo={dateTo} />}

        <div className="ui-split ledger-results mt-5">
          <EventList
            title={getEventListTitle(filters)}
            items={result.items}
            offset={offset}
            previewHref={(id) => buildEventsHref({ preview: id }) + "#event-preview"}
            emptyHint="当前筛选条件下没有匹配事件。"
            headerActions={
              result.total > 0 ? (
                <>
                  <div className="flex items-center gap-0.5 rounded-lg bg-(--ui-subtle) p-1 text-muted [--control-bg:transparent] [--control-border:transparent] [--control-hover:var(--ui-surface)] [--control-height:var(--ui-compact-height)] [--control-padding:4px_10px]">
                    <span className="px-1.5">每页</span>
                    {eventPageSizeOptions.map((size) => (
                      <Link
                        key={size}
                        href={buildEventsHref({
                          page: "1",
                          pageSize: String(size),
                        })}
                        className={
                          size === pageSize
                            ? "ui-button [--control-bg:var(--ui-surface)] [--control-border:var(--ui-border)]"
                            : "ui-button"
                        }
                      >
                        {size}
                      </Link>
                    ))}
                    <span className="px-1.5">条</span>
                  </div>

                  <span className="text-sm text-muted tabular-nums">
                    第 {result.page} / {result.totalPages} 页
                  </span>

                  {hasPreviousPage ? (
                    <Link
                      href={buildEventsHref({ page: String(result.page - 1) })}
                      className="ui-button"
                    >
                      上一页
                    </Link>
                  ) : (
                    <span className="ui-button" aria-disabled="true">
                      上一页
                    </span>
                  )}

                  {hasNextPage ? (
                    <Link
                      href={buildEventsHref({ page: String(result.page + 1) })}
                      className="ui-button"
                    >
                      下一页
                    </Link>
                  ) : (
                    <span className="ui-button" aria-disabled="true">
                      下一页
                    </span>
                  )}
                </>
              ) : null
            }
          />
          <aside className="ui-rail" aria-label="筛选结果摘要">
            <section className="ui-panel">
              <h2>筛选结果</h2>
              <p className="tabular-nums">共 {result.total} 条事件</p>
            </section>
            {preview && <section className="ui-panel scroll-mt-4" id="event-preview">
              <h2>事件详情</h2>
              <dl className="grid gap-1.5 text-sm">
                <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted">套餐</dt><dd className="min-w-0">{preview.package_name || preview.package_code || "未指定套餐"}</dd></div>
                <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted">CDK</dt><dd className="min-w-0 break-all">{preview.cdk || (preview.record_ref ? "暂无（待补填）" : "—")}</dd></div>
                {preview.record_ref && <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted">台账编号</dt><dd className="min-w-0 break-all">{preview.record_ref}</dd></div>}
                <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted">关联 CDK</dt><dd className="min-w-0 break-all">{preview.related_cdk || "—"}</dd></div>
                {preview.note && <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted">备注</dt><dd className="min-w-0">{preview.note}</dd></div>}
              </dl>
              <Link className="ui-button mt-3" href={"/events/" + preview.id}>打开完整详情</Link>
            </section>}
            <section className="ui-panel">
              <h2>台账概况</h2>
              <dl className="grid gap-1.5 text-sm tabular-nums">
                <div className="flex justify-between gap-3"><dt className="text-muted">当前有效</dt><dd>{stats.activeTotal}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">自营发货</dt><dd>{stats.issueSelfActive}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">下游代发</dt><dd>{stats.issueResellerActive}</dd></div>
                <div className="flex justify-between gap-3 border-t border-border pt-1.5"><dt className="text-muted">累计作废</dt><dd>{stats.voidCount}</dd></div>
              </dl>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
