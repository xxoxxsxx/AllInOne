"use server";

import { revalidatePath } from "next/cache";
import { createBackup, setBackupAlerts } from "@/lib/backup";

export async function backupAction() {
  const result = await createBackup();
  revalidatePath("/backups");
  if (result === "执行失败") return "备份失败，请检查存储空间、目录权限和数据完整性。";
  return result === "恢复校验通过" ? "已创建备份，恢复校验通过。" : result;
}

export async function alertAction(_: string, form: FormData) {
  const enabled = form.get("enabled") === "1";
  try {
    if (!await setBackupAlerts(enabled)) return "请先在推送渠道中配置并启用至少一个渠道。";
  } catch {
    return "设置保存失败，请检查渠道配置和数据目录。";
  }
  revalidatePath("/backups");
  return enabled ? "已开启失败推送。" : "已关闭失败推送。";
}
