"use server";

import { revalidatePath } from "next/cache";
import { getRechargeRecord, nextRechargeReminder, saveRechargeReminders } from "@/lib/ledger/recharge-reminders";

export async function createRechargeReminders(items: { id: string; at: string }[]): Promise<{ ok: true; created: number; skipped: number } | { ok: false; error: string }> {
  try {
    if (!Array.isArray(items) || items.length < 1 || items.length > 500 || items.some((item) => !item || typeof item.id !== "string" || typeof item.at !== "string") || new Set(items.map((item) => item.id)).size !== items.length) throw new Error("选择的记录无效，请刷新后重试。");
    const now = Date.now();
    const records = await Promise.all(items.map(async (item) => {
      const record = await getRechargeRecord(item.id);
      if (!record) throw new Error("部分记录已不存在或没有兑换时间，请刷新后重试。");
      const at = nextRechargeReminder(record.redeemed_at, now);
      if (at !== item.at) throw new Error("部分提醒时间已发生变化，请刷新后重新确认。");
      return { record, at };
    }));
    const result = saveRechargeReminders(records, now);
    revalidatePath("/reminders");
    revalidatePath("/events/recharge");
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "创建提醒失败" };
  }
}
