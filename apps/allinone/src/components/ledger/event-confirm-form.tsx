"use client";

import { useEffect, useRef, useState } from "react";

import { eventTypeLabels, type EventType } from "@/lib/ledger/schema";

type EventConfirmFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  children: React.ReactNode;
  initialValues?: Record<string, string>;
  kind: EventType;
  mode: "create" | "update";
};

type SummaryItem = {
  label: string;
  value: string;
};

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
  return value || "提交时自动记录";
}

function toTrimmedString(value: unknown) {
  return typeof value === "string" ? value.trim() : String(value ?? "").trim();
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
    items.push({
      label: "当前 CDK",
      value: formatValue(getInputValue(form, "cdk")),
    });
  }

  if (kind === "issue_self" || kind === "issue_reseller") {
    const priceFields = [
      { label: "成本价", name: "costPrice" },
      kind === "issue_self" ? { label: "售卖价", name: "salePrice" } : { label: "供货价", name: "supplyPrice" },
      { label: "手续费比例（%）", name: "platformFeeRatePercent" },
      { label: "固定手续费", name: "platformFeeFixedAmount" },
      { label: "平台手续费", name: "platformFeeAmount" },
    ];
    for (const field of priceFields) {
      const value = getInputValue(form, field.name);
      if (value) items.push({ label: field.label, value });
    }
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
  }> = [
    { label: "日期时间", name: "occurredAt" },
    ...(kind === "issue_self" || kind === "issue_reseller"
      ? [{ label: "兑换时间", name: "redeemedAt" as const }]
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
    ...(kind === "issue_self" || kind === "issue_reseller"
      ? [
          { label: "成本价", name: "costPrice" as const },
          ...(kind === "issue_self"
            ? [{ label: "售卖价", name: "salePrice" as const }]
            : [{ label: "供货价", name: "supplyPrice" as const }]),
          { label: "手续费比例", name: "platformFeeRatePercent" as const },
          { label: "固定手续费", name: "platformFeeFixedAmount" as const },
          { label: "平台手续费", name: "platformFeeAmount" as const },
        ]
      : []),
  ];

  const items = fields
    .filter((field) => {
      const currentValue = toTrimmedString(initialValues[field.name]);
      const nextValue = toTrimmedString(nextValues[field.name]);
      return currentValue !== nextValue;
    })
    .map((field) => {
      const currentValue = toTrimmedString(initialValues[field.name]);
      const nextValue = toTrimmedString(nextValues[field.name]);

      return {
        label: field.label,
        value: `${formatValue(currentValue)} -> ${formatValue(field.textValue ?? nextValue)}`,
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
          const nextItems =
            mode === "create"
              ? getCreateSummary(form, kind)
              : getUpdateSummary(form, kind, initialValues ?? {});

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
                    className="min-w-0 border-b border-border pb-3"
                  >
                    <dt className="text-xs font-medium text-muted">{item.label}</dt>
                    <dd className="mt-1 break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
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
