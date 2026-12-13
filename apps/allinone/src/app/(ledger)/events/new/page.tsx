import Link from "next/link";

import { createEventAction } from "@/app/(ledger)/events/new/actions";
import { EventEntryHistory } from "@/components/ledger/event-entry-history";
import { EventConfirmForm } from "@/components/ledger/event-confirm-form";
import { CdkPasteBox } from "@/components/ledger/cdk-paste-box";
import { EventEditFields } from "@/components/ledger/event-edit-fields";
import { toEventEditValues } from "@/lib/ledger/event-form";
import {
  buildEventHistoryEntry,
  getEventFormDefaults,
  getEventKindOptions,
  isEventKind,
  listEventFormOptions,
  listRecentEvents,
} from "@/lib/ledger/events";
import { eventTypeLabels, type EventType } from "@/lib/ledger/schema";
import { formatShanghaiDateTime } from "@/lib/ledger/time";

export const dynamic = "force-dynamic";

type EventPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

type PageSearchParams = Record<string, string | string[] | undefined>;

function getSingleValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function getEventKind(value: string | undefined): EventType {
  if (value !== "refund" && isEventKind(value ?? "")) {
    return value as EventType;
  }

  return "issue_self";
}

export default async function EventNewPage({
  searchParams,
}: EventPageProps) {
  const [options, params, recentEntries] = await Promise.all([
    listEventFormOptions(),
    searchParams ?? Promise.resolve<PageSearchParams>({}),
    listRecentEvents(3, "created"),
  ]);

  const selectedType = getSingleValue(params.type);
  const kind = getEventKind(selectedType);
  const values = getEventFormDefaults(kind, options.defaults);
  const historyItems = recentEntries.map((event) =>
    buildEventHistoryEntry(event.event_type, {
      occurredAt: formatShanghaiDateTime(event.occurred_at),
      redeemedAt: event.redeemed_at
        ? formatShanghaiDateTime(event.redeemed_at)
        : undefined,
      packageCode: event.package_code ?? undefined,
      platformCode: event.platform_code ?? undefined,
      counterpartyCode: event.counterparty_code ?? undefined,
      cdk: event.cdk ?? undefined,
      oldCdk: event.cdk ?? undefined,
      newCdk: event.related_cdk ?? undefined,
    }),
  );

  return (
    <main className="mx-auto w-full max-w-5xl">
        <header className="ui-heading">
          <div>
            <h1>新增事件</h1>
            <p className="ui-subtitle">记录发货、作废或换新。退款和成本退回可在原记录详情页录入。</p>
          </div>
          <nav className="ui-actions" aria-label="台账导航">
            <Link href="/ledger" className="ui-button">返回台账</Link>
            <Link href="/config" className="ui-button">基础配置</Link>
          </nav>
        </header>

        <section className="ui-panel">
          <div className="flex flex-wrap gap-2">
            {getEventKindOptions().filter((item) => item.value !== "refund").map((item) => (
              <Link
                key={item.value}
                href={`/events/new?type=${item.value}`}
                className="ui-button"
                aria-current={item.value === kind ? "page" : undefined}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="mt-6">
            <h2 className="text-2xl font-semibold tracking-tight">
              {eventTypeLabels[kind]}
            </h2>
            <p className="mt-2 text-sm leading-7 text-muted">
              {kind === "issue_self"
                ? "记录一条由自己直接发出的有效 CDK。"
                : null}
              {kind === "issue_reseller"
                ? "记录一条发给下游对象的有效 CDK。"
                : null}
              {kind === "void"
                ? "记录某条 CDK 的作废事件。"
                : null}
              {kind === "replace"
                ? "记录旧 CDK 失效；新 CDK 选填，留空表示仅作废旧 CDK。"
                : null}
            </p>
          </div>

          <EventConfirmForm action={createEventAction} kind={kind} mode="create" packages={options.packages} platforms={options.platforms} resellerPackagePrices={options.resellerPackagePrices}>
            <div className="mt-6 space-y-6">
              <input type="hidden" name="kind" value={kind} />

              <CdkPasteBox kind={kind} />

              <EventEditFields
                kind={kind}
                packages={options.packages}
                platforms={options.platforms}
                resellers={options.resellers}
                resellerPackagePrices={options.resellerPackagePrices}
                useSubmitTimeDefaults
                values={toEventEditValues({
                  occurredAt: values.occurredAt,
                  redeemedAt: values.redeemedAt,
                  packageCode: values.packageCode,
                  platformCode: values.platformCode,
                  counterpartyCode: values.counterpartyCode,
                  cdk: kind === "replace" ? values.oldCdk : values.cdk,
                  relatedCdk: values.newCdk,
                  note: values.note,
                })}
              />

              {(kind === "void" || kind === "replace") && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="cancelReminders" value="1" />
                  取消原出货未发送的充值提醒（暂停并保留记录，跳过手动调整的提醒）
                </label>
              )}

              <div className="ui-panel sticky bottom-4 z-10">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-foreground">录入完成后直接提交</p>
                    <p className="mt-1 text-sm text-muted">
                      提交前会先弹出确认窗，重点核对当前 CDK。
                    </p>
                  </div>
                  <button
                    type="submit"
                    className="ui-button ui-primary w-full sm:w-auto sm:min-w-36"
                  >
                    提交事件
                  </button>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-border px-4 py-4 text-sm text-muted">
                  <p className="text-sm font-medium text-foreground">当前校验规则</p>
                  <ul className="list-disc space-y-1 pl-5">
                    <li>自营发货和下游代发不能重复登记当前有效 CDK。</li>
                    <li>换新要求旧 CDK 已存在且当前有效；新 CDK 选填，填写时不能当前有效。</li>
                    <li>作废要求 CDK 在历史中至少出现过一次。</li>
                    <li>默认配置会自动带出套餐类型、自营/换新的售卖平台和默认下游对象。</li>
                    <li>套餐类型和下游对象必须从启用配置中选择；售卖平台仅自营和换新需要选择。</li>
                    <li>正式提交前会弹出确认弹窗，重点核对当前 CDK。</li>
                  </ul>
                </div>

                <EventEntryHistory items={historyItems} />
              </div>
            </div>
          </EventConfirmForm>
        </section>
    </main>
  );
}
