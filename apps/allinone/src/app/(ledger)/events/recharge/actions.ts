"use server";

import { revalidatePath } from "next/cache";
import { createSelectedRechargeReminders, rechargePushWarning } from "@/lib/ledger/recharge-reminders";

export async function createRechargeReminders(items: { id: string; at: string }[]): Promise<{ ok: true; created: number; skipped: number; warning: string } | { ok: false; error: string }> {
  try {
    if (!Array.isArray(items) || items.length < 1 || items.length > 500 || items.some((item) => !item || typeof item.id !== "string" || typeof item.at !== "string") || new Set(items.map((item) => item.id)).size !== items.length) throw new Error("选择的记录无效，请刷新后重试。");
    const result = await createSelectedRechargeReminders(items);
    revalidatePath("/reminders");
    revalidatePath("/events/recharge");
    return { ok: true, ...result, warning: rechargePushWarning() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "创建提醒失败" };
  }
}
