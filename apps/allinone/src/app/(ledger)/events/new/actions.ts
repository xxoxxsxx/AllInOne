"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createIssueReseller,
  createIssueSelf,
  createReplace,
  createVoid,
  isEventKind,
  toEventSuccessMessage,
} from "@/lib/ledger/events";
import { cancelShipmentReminders } from "@/lib/ledger/recharge-reminders";
import type { EventType } from "@/lib/ledger/schema";
import { getCurrentShanghaiDateTimeLocal } from "@/lib/ledger/time";

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function buildSearch(input: Record<string, string | undefined>) {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(input)) {
    if (value) {
      search.set(key, value);
    }
  }

  return search.toString();
}

function redirectToForm(
  kind: EventType,
  status: {
    error?: string;
    message?: string;
  },
) {
  const query = buildSearch({
    type: kind,
    error: status.error,
    message: status.message,
  });

  redirect(`/events/new?${query}`);
}

function getKind(formData: FormData) {
  const value = getString(formData, "kind");

  if (!isEventKind(value) || value === "refund") {
    throw new Error("不支持的事件类型。");
  }

  return value;
}

export async function createEventAction(formData: FormData) {
  const kind = getKind(formData);
  const savedAt = getCurrentShanghaiDateTimeLocal();
  const occurredAt = getString(formData, "occurredAt") || savedAt;
  const redeemedAt = getString(formData, "redeemedAt") || savedAt;
  const priceOverrides = {
    costPrice: getString(formData, "costPrice"),
    salePrice: getString(formData, "salePrice"),
    supplyPrice: getString(formData, "supplyPrice"),
    platformFeeRatePercent: getString(formData, "platformFeeRatePercent"),
    platformFeeFixedAmount: getString(formData, "platformFeeFixedAmount"),
    platformFeeAmount: getString(formData, "platformFeeAmount"),
  };
  let errorMessage: string | undefined;

  try {
    if (kind === "issue_self") {
      await createIssueSelf({
        ...priceOverrides,
        occurredAt,
        redeemedAt,
        packageCode: getString(formData, "packageCode"),
        platformCode: getString(formData, "platformCode"),
        cdk: getString(formData, "cdk"),
        noCdk: getString(formData, "noCdk") === "1",
        note: getString(formData, "note"),
      });
    }

    if (kind === "issue_reseller") {
      await createIssueReseller({
        ...priceOverrides,
        occurredAt,
        redeemedAt,
        counterpartyCode: getString(formData, "counterpartyCode"),
        packageCode: getString(formData, "packageCode"),
        platformCode: getString(formData, "platformCode"),
        cdk: getString(formData, "cdk"),
        noCdk: getString(formData, "noCdk") === "1",
        note: getString(formData, "note"),
      });
    }

    if (kind === "void") {
      await createVoid({
        occurredAt,
        cdk: getString(formData, "cdk"),
        note: getString(formData, "note"),
      });
    }

    if (kind === "replace") {
      await createReplace({
        occurredAt,
        packageCode: getString(formData, "packageCode"),
        platformCode: getString(formData, "platformCode"),
        oldCdk: getString(formData, "cdk"),
        newCdk: getString(formData, "relatedCdk"),
        note: getString(formData, "note"),
      });
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "提交失败。";
  }

  if (errorMessage) {
    redirectToForm(kind, { error: errorMessage });
  }

  let message = toEventSuccessMessage(kind);
  if ((kind === "void" || kind === "replace") && getString(formData, "cancelReminders") === "1") {
    message += await cancelShipmentReminders({ kind, cdk: getString(formData, "cdk"), occurredAt });
    revalidatePath("/reminders");
  }
  revalidatePath("/events/recharge");
  revalidatePath("/events/new");
  revalidatePath("/");
  redirectToForm(kind, { message });
}
