import Link from "next/link";
import type { ReactNode } from "react";
import { VoidShipmentButton } from "@/components/ledger/void-shipment-button";

import { eventTypeLabels, type EventType } from "@/lib/ledger/schema";
import { formatShanghaiDateTime } from "@/lib/ledger/time";

type EventListItem = {
  cdk: string | null;
  counterparty_code: string | null;
  counterparty_name: string | null;
  created_at: string;
  event_type: EventType;
  id: string;
  note: string | null;
  occurred_at: string;
  package_code: string | null;
  package_name: string | null;
  platform_code: string | null;
  platform_name: string | null;
  related_cdk: string | null;
  record_ref: string | null;
  updated_at: string | null;
};

type EventListProps = {
  emptyHint: string;
  headerActions?: ReactNode;
  items: EventListItem[];
  offset?: number;
  previewHref?: (id: string) => string;
  title: string;
};

function renderMetaLabel(item: EventListItem) {
  const parts = [
    item.package_name ?? item.package_code,
    item.platform_name ?? item.platform_code,
    item.counterparty_name ?? item.counterparty_code,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" / ") : "无额外配置";
}

export function EventList({
  emptyHint,
  headerActions,
  items,
  offset = 0,
  previewHref,
  title,
}: EventListProps) {
  return (
    <section className="ui-panel">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <h2>{title}</h2>
        {headerActions ? (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {headerActions}
          </div>
        ) : null}
      </div>

      <div className="mt-4 space-y-3">
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted">
            {emptyHint}
          </div>
        ) : null}

        {items.map((item, index) => {
          const isVoid = item.event_type === "void";

          return (
            <article
              key={item.id}
              className={
                isVoid
                  ? "rounded-xl border border-(--ui-danger)/35 bg-surface p-4"
                  : "rounded-xl border border-border bg-surface p-4"
              }
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-(--ui-subtle) px-2 py-0.5 text-xs font-medium tabular-nums text-muted">
                      #{offset + index + 1}
                    </span>
                    <h3 className="text-base font-semibold">{eventTypeLabels[item.event_type]}</h3>
                    <span className="rounded-md bg-(--ui-subtle) px-2 py-0.5 text-xs text-muted">
                      {renderMetaLabel(item)}
                    </span>
                    {isVoid ? (
                      <span className="rounded-md bg-(--ui-danger) px-2 py-0.5 text-xs font-semibold text-(--ui-on-danger)">
                        已作废
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-3 grid gap-x-4 gap-y-1 text-sm tabular-nums text-muted sm:grid-cols-2">
                    <p>事件时间：{formatShanghaiDateTime(item.occurred_at)}</p>
                    <p>创建时间：{formatShanghaiDateTime(item.created_at)}</p>
                    <p className="break-all">
                      {item.cdk ? `CDK：${item.cdk}` : item.record_ref ? `无 CDK · 台账编号：${item.record_ref}` : "CDK：-"}
                    </p>
                    <p className="break-all">关联 CDK：{item.related_cdk ?? "-"}</p>
                  </div>

                  {item.note ? (
                    <p className="mt-2 text-sm leading-6 text-foreground">{item.note}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 [--control-height:var(--ui-compact-height)] [--control-padding:4px_10px]">
                  {item.event_type === "issue_self" || item.event_type === "issue_reseller" ? (
                    item.cdk ? <VoidShipmentButton event={item} /> : <span className="text-xs text-muted">无 CDK · 不可作废</span>
                    ) : null}
                  {previewHref && <Link className="ui-button" href={previewHref(item.id)}>快速查看</Link>}
                  <Link href={`/events/${item.id}`} className="ui-button">
                    查看详情
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
