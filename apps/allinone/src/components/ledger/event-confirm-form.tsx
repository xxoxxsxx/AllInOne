"use client";

import { useEffect, useRef, useState } from "react";

import { eventTypeLabels, type EventType } from "@/lib/ledger/schema";
import { formatShanghaiDateTime, toShanghaiIsoString } from "@/lib/ledger/time";

type PriceOption = {
  code: string;
  cost_price?: string | null;
  fee_fixed_amount?: string | null;
  fee_rate_percent?: string | null;
  sale_price?: string | null;
};

type EventConfirmFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  children: React.ReactNode;
  packages?: PriceOption[];
  platforms?: PriceOption[];
  resellerPackagePrices?: Array<{ package_code: string; reseller_code: string; supply_price: string }>;
  initialValues?: Record<string, string>;
  kind: EventType;
  mode: "create" | "update";
};

type SummaryItem = {
  emphasis?: boolean;
  label: string;
  value: string;
};

// Mirrors applyCreatePriceOverrides on the server: blank fields fall back to the configured price,
// and the platform fee is recomputed from the effective base price unless entered manually.
function toCents(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

function formatMoney(cents: number) {
  return `${Math.trunc(cents / 100)}.${String(Math.abs(cents % 100)).padStart(2, "0")}`;
}

function resolveEffectivePrices(
  form: HTMLFormElement,
  kind: EventType,
  mode: "create" | "update",
  props: Pick<EventConfirmFormProps, "packages" | "platforms" | "resellerPackagePrices">,
  initialValues: Record<string, string>,
) {
  if (kind !== "issue_self" && kind !== "issue_reseller") return [];

  const isSelf = kind === "issue_self";
  const baseName = isSelf ? "salePrice" : "supplyPrice";
  const baseLabel = isSelf ? "售卖价" : "供货价";
  const read = (name: string) => getInputValue(form, name);
  const packageOption = props.packages?.find((item) => item.code === read("packageCode"));
  const platformOption = props.platforms?.find((item) => item.code === read("platformCode"));
  const resellerPrice = props.resellerPackagePrices?.find(
    (item) => item.package_code === read("packageCode") && item.reseller_code === read("counterpartyCode"),
  );

  // Update mode starts from the stored snapshot; create mode starts from the configured defaults.
  const fallback = (name: string, configured: string | null | undefined) =>
    mode === "update" ? initialValues[name] || "" : configured || "";
  const costPrice = read("costPrice") || fallback("costPrice", packageOption?.cost_price);
  const basePrice = read(baseName) || fallback(baseName, isSelf ? packageOption?.sale_price : resellerPrice?.supply_price);
  const rate = read("platformFeeRatePercent") || fallback("platformFeeRatePercent", platformOption?.fee_rate_percent);
  const fixed = read("platformFeeFixedAmount") || fallback("platformFeeFixedAmount", platformOption?.fee_fixed_amount);
  const manualFee = read("platformFeeAmount");
  const computedFee = basePrice && rate && fixed
    ? formatMoney(Math.round((toCents(basePrice) * Number(rate)) / 100) + toCents(fixed))
    : "";
  const storedFee = fallback("platformFeeAmount", null);
  // Downstream events may omit the sales platform. The server then stores no platform fee and the
  // ledger counts it as 0, so the preview must too instead of reporting an incomplete price.
  const noPlatformFee = !isSelf && !platformOption && !rate && !fixed ? "0.00" : "";
  const fee = manualFee || storedFee || computedFee || noPlatformFee;

  const money = (value: string) => value ? `${value} 元` : "未配置";
  const gross = costPrice && basePrice && fee ? toCents(basePrice) - toCents(costPrice) - toCents(fee) : null;

  return [
    { label: "成本价", value: money(costPrice), emphasis: true },
    { label: baseLabel, value: money(basePrice), emphasis: true },
    { label: "平台手续费", value: money(fee) },
    {
      label: "预计毛利",
      value: gross === null ? "价格不完整，无法计算" : `${formatMoney(gross)} 元`,
      emphasis: true,
    },
  ];
}

function getInputValue(form: HTMLFormElement, name: string) {
  const element = form.elements.namedItem(name);

  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    return element.value.trim();
  }

  return "";
}

function getSelectText(form: HTMLFormElement, name: string) {
  const element = form.elements.namedItem(name);

  if (!(element instanceof HTMLSelectElement)) {
    return "";
  }

  return element.selectedOptions[0]?.text.trim() ?? "";
}

function formatValue(value: string) {
  return value || "-";
}

function formatCreateTime(value: string) {
  return value ? formatShanghaiDateTime(new Date(value).toISOString()) : "提交时自动记录";
}

function toTrimmedString(value: unknown) {
  return typeof value === "string" ? value.trim() : String(value ?? "").trim();
}

// Stored values are ISO instants while the form uses datetime-local text; compare both as the
// same instant so an untouched field is not reported as a change.
function normalizeForCompare(field: { format?: (value: string) => string }, value: string) {
  return field.format ? field.format(value) : value;
}

function formatDateTimeValue(value: string) {
  if (!value) return "";
  try {
    return toShanghaiIsoString(value);
  } catch {
    // Already an ISO instant (stored snapshot) or an unparseable value; keep it as is.
    return value;
  }
}

function getCreateSummary(form: HTMLFormElement, kind: EventType) {
  const items: SummaryItem[] = [
    {
      label: "事件类型",
      value: eventTypeLabels[kind],
    },
    {
      label: "录入时间",
      value: formatCreateTime(getInputValue(form, "occurredAt")),
    },
  ];

  if (kind === "issue_self" || kind === "issue_reseller") {
    items.push({
      label: "兑换时间",
      value: formatCreateTime(getInputValue(form, "redeemedAt")),
    });
  }

  if (kind === "issue_self" || kind === "issue_reseller" || kind === "replace") {
    items.push({
      label: "套餐类型",
      value: formatValue(getSelectText(form, "packageCode")),
    });
  }

  if (kind === "issue_self" || kind === "replace") {
    items.push({
      label: "售卖平台",
      value: formatValue(getSelectText(form, "platformCode")),
    });
  }

  if (kind === "issue_reseller") {
    const platform = getSelectText(form, "platformCode");

    if (platform) {
      items.push({
        label: "售卖平台",
        value: platform,
      });
    }

    items.push({
      label: "下游对象",
      value: formatValue(getSelectText(form, "counterpartyCode")),
    });
  }

  if (kind === "replace") {
    items.push(
      {
        label: "旧 CDK",
        value: formatValue(getInputValue(form, "cdk")),
      },
      {
        label: "新 CDK",
        value: getInputValue(form, "relatedCdk") || "留空 — 仅作废旧 CDK",
      },
    );
  } else {
    const cdk = getInputValue(form, "cdk");
    items.push({
      label: "当前 CDK",
      value: cdk || (getInputValue(form, "noCdk") === "1" ? "暂无 — 保存后生成台账编号" : "-"),
    });
  }

  if (kind === "issue_self" || kind === "issue_reseller") {
    for (const field of [
      { label: "手续费比例（%）", name: "platformFeeRatePercent" },
      { label: "固定手续费", name: "platformFeeFixedAmount" },
      { label: "平台手续费（手动）", name: "platformFeeAmount" },
    ]) {
      const value = getInputValue(form, field.name);
      if (value) items.push({ label: field.label, value });
    }
  }

  if (kind === "void" || kind === "replace") {
    items.push({ label: "原出货充值提醒", value: new FormData(form).has("cancelReminders") ? "暂停未发送且未手动调整的提醒" : "保留" });
  }

  const note = getInputValue(form, "note");

  if (note) {
    items.push({
      label: "备注",
      value: note,
    });
  }

  return items;
}

function getUpdateSummary(
  form: HTMLFormElement,
  kind: EventType,
  initialValues: Record<string, string>,
) {
  const nextValues = {
    occurredAt: getInputValue(form, "occurredAt"),
    packageCode: getInputValue(form, "packageCode"),
    platformCode: getInputValue(form, "platformCode"),
    counterpartyCode: getInputValue(form, "counterpartyCode"),
    cdk: getInputValue(form, "cdk"),
    redeemedAt: getInputValue(form, "redeemedAt"),
    relatedCdk: getInputValue(form, "relatedCdk"),
    note: getInputValue(form, "note"),
    costPrice: getInputValue(form, "costPrice"),
    salePrice: getInputValue(form, "salePrice"),
    supplyPrice: getInputValue(form, "supplyPrice"),
    platformFeeRatePercent: getInputValue(form, "platformFeeRatePercent"),
    platformFeeFixedAmount: getInputValue(form, "platformFeeFixedAmount"),
    platformFeeAmount: getInputValue(form, "platformFeeAmount"),
  };

  const nextLabels = {
    packageCode: getSelectText(form, "packageCode"),
    platformCode: getSelectText(form, "platformCode"),
    counterpartyCode: getSelectText(form, "counterpartyCode"),
  };

  const fields: Array<{
    label: string;
    name: keyof typeof nextValues;
    textValue?: string;
    format?: (value: string) => string;
  }> = [
    { label: "日期时间", name: "occurredAt", format: formatDateTimeValue },
    ...(kind === "issue_self" || kind === "issue_reseller"
      ? [{ label: "兑换时间", name: "redeemedAt" as const, format: formatDateTimeValue }]
      : []),
    ...(kind === "issue_self" || kind === "issue_reseller" || kind === "replace"
      ? [{ label: "套餐类型", name: "packageCode" as const, textValue: nextLabels.packageCode }]
      : []),
    ...(kind === "issue_self" || kind === "issue_reseller" || kind === "replace"
      ? [{ label: "售卖平台", name: "platformCode" as const, textValue: nextLabels.platformCode }]
      : []),
    ...(kind === "issue_reseller"
      ? [
          {
            label: "下游对象",
            name: "counterpartyCode" as const,
            textValue: nextLabels.counterpartyCode,
          },
        ]
      : []),
    { label: kind === "replace" ? "旧 CDK" : "CDK", name: "cdk" },
    ...(kind === "replace" ? [{ label: "新 CDK", name: "relatedCdk" as const }] : []),
    { label: "备注", name: "note" },
  ];
  const items = fields
    .filter((field) => {
      const currentValue = normalizeForCompare(field, toTrimmedString(initialValues[field.name]));
      const nextValue = normalizeForCompare(field, toTrimmedString(nextValues[field.name]));
      return currentValue !== nextValue;
    })
    .map((field) => {
      const currentValue = normalizeForCompare(field, toTrimmedString(initialValues[field.name]));
      const nextValue = normalizeForCompare(field, toTrimmedString(nextValues[field.name]));

      return {
        label: field.label,
        value: `${formatValue(field.format ? formatShanghaiDateTime(currentValue) : currentValue)} -> ${formatValue(field.textValue ?? (field.format ? formatShanghaiDateTime(nextValue) : nextValue))}`
      };
    });

  if (items.length === 0) {
    return [
      {
        label: "变更内容",
        value: "未检测到字段变化。",
      },
    ];
  }

  return items;
}

export function EventConfirmForm({
  action,
  children,
  packages,
  platforms,
  resellerPackagePrices,
  initialValues,
  kind,
  mode,
}: EventConfirmFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const skipConfirmRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SummaryItem[]>([]);

  useEffect(() => {
    if (!open) return;
    // onSubmit already runs before this effect, so the element that triggered the dialog is still focused.
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  useEffect(() => {
    if (open) return;
    // On first render nothing has been opened yet; only restore after a real close.
    const previous = lastFocusedRef.current;
    if (previous && previous.isConnected) previous.focus();
  }, [open]);

  return (
    <>
      <form
        ref={formRef}
        action={action}
        onSubmit={(event) => {
          if (skipConfirmRef.current) {
            skipConfirmRef.current = false;
            return;
          }

          event.preventDefault();

          const form = event.currentTarget;
          const baseItems =
            mode === "create"
              ? getCreateSummary(form, kind)
              : getUpdateSummary(form, kind, initialValues ?? {});
          // Prices always show their effective values, placed right after the CDK so they are easy to verify.
          const priceItems = resolveEffectivePrices(form, kind, mode, { packages, platforms, resellerPackagePrices }, initialValues ?? {});
          const cdkIndex = baseItems.findIndex((item) => item.label === "当前 CDK" || item.label === "旧 CDK");
          const insertAt = cdkIndex >= 0 ? cdkIndex + 1 : baseItems.length;
          const nextItems = [...baseItems.slice(0, insertAt), ...priceItems, ...baseItems.slice(insertAt)];

          setItems(nextItems);
          setOpen(true);
        }}
      >
        {children}
      </form>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#171d17]/45 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
          role="presentation"
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-labelledby="event-confirm-title"
            aria-describedby="event-confirm-description"
            className="flex h-[min(44rem,calc(100dvh-1rem-env(safe-area-inset-bottom)))] w-full max-w-[46rem] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_24px_80px_rgba(15,23,42,0.22)] outline-none sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-[28px]"
          >
            <div className="shrink-0 px-5 pt-5 sm:px-7 sm:pt-6">
              <h3 id="event-confirm-title" className="text-2xl font-semibold tracking-tight">
                {mode === "create" ? "确认提交事件" : "确认保存修改"}
              </h3>
              <p id="event-confirm-description" className="mt-2 text-sm leading-6 text-muted">
                {mode === "create"
                  ? "请再次确认本次录入内容，尤其是当前 CDK。"
                  : "请再次确认本次修改内容，高风险字段请重点核对。"}
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                {items.map((item, index) => (
                  <div
                    key={`${item.label}-${item.value}-${index}`}
                    className={`min-w-0 border-b border-border pb-3 ${item.emphasis ? "rounded-lg bg-(--ui-selection) px-3 pt-2 pb-3 border-b-0 font-semibold" : ""}`}
                  >
                    <dt className={`text-xs font-medium ${item.emphasis ? "text-foreground" : "text-muted"}`}>{item.label}</dt>
                    <dd className={`mt-1 break-words leading-6 [overflow-wrap:anywhere] ${item.emphasis ? "text-base text-foreground" : "text-sm text-foreground"}`}>
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="shrink-0 border-t border-border bg-surface px-5 py-4 sm:px-7">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="ui-button"
                >
                  返回检查
                </button>
                <button
                  type="button"
                  onClick={() => {
                    skipConfirmRef.current = true;
                    setOpen(false);
                    formRef.current?.requestSubmit();
                  }}
                  className="ui-button ui-primary"
                >
                  {mode === "create" ? "确认录入" : "确认保存"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
