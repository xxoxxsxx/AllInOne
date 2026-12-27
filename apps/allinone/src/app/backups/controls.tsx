"use client";

import { useActionState } from "react";
import { alertAction, backupAction } from "./actions";

export function CreateButton({ configured, running }: { configured: boolean; running: boolean }) {
  const [message, action, pending] = useActionState(backupAction, "");
  return <form action={action}>
    <button disabled={!configured || running || pending}>{pending || running ? "正在备份与校验…" : "立即创建备份"}</button>
    {!pending && message && <p role="status">{message}</p>}
  </form>;
}

export function AlertButton({ enabled }: { enabled: boolean }) {
  const [message, action, pending] = useActionState(alertAction, "");
  return <form action={action}>
    <input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
    <button className="backup-secondary" disabled={pending}>{pending ? "保存中…" : enabled ? "关闭失败推送" : "开启失败推送"}</button>
    {!pending && message && <p role="status">{message}</p>}
  </form>;
}
