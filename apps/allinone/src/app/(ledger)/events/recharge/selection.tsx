"use client";

import { useState, useTransition } from "react";
import { createRechargeReminders } from "./actions";

type Item = { id: string; active: boolean; label: string; details: string; redeemed: string; reminder: string; at: string };

export function RechargeSelection({ items }: { items: Item[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const eligible = items.filter((item) => item.active);
  const chosen = eligible.filter((item) => selected.includes(item.id));
  const allSelected = eligible.length > 0 && chosen.length === eligible.length;
  function submit() {
    startTransition(async () => {
      const result = await createRechargeReminders(chosen.map(({ id, at }) => ({ id, at })));
      if (result.ok) {
        setMessage(`已创建 ${result.created} 条提醒${result.skipped ? `，${result.skipped} 条已存在，未重复创建` : ""}。${result.warning}`);
        setSelected([]); setConfirming(false);
      } else setMessage(result.error);
    });
  }
  return <section className="ui-panel mt-5">
    <div className="flex flex-wrap items-center gap-3">
      <h2>兑换记录（{items.length} 条）</h2>
      <button className="ui-button" type="button" onClick={() => { setSelected(allSelected ? [] : eligible.map((item) => item.id)); setConfirming(false); }} disabled={!eligible.length || pending}>{allSelected ? "取消全选" : "全选有效出货"}</button>
      <span className="text-sm text-muted">已选 {chosen.length} 条</span>
      <button className="ui-button ui-primary" type="button" disabled={!chosen.length || pending} onClick={() => { setMessage(""); setConfirming(true); }}>预览并设置提醒</button>
    </div>
    {message && <p role="status" className="mt-3">{message} <a href="/reminders" className="underline">查看提醒事项</a> · <a href="/channels" className="underline">全局推送渠道</a></p>}
    {confirming && chosen.length > 0 && <div className="mt-4 rounded-xl border border-border p-4" role="region" aria-label="确认提醒">
      <h3>确认创建 {chosen.length} 条单次提醒</h3>
      <p className="my-2 text-sm text-muted">按上海时间，在下一个兑换周期前一天的同一时刻提醒。已创建的相同提醒会跳过。</p>
      <ul className="my-3 space-y-1 text-sm">{chosen.map((item) => <li key={item.id}>{item.label} · {item.reminder}</li>)}</ul>
      <div className="flex flex-wrap gap-2"><button className="ui-button ui-primary" type="button" disabled={pending} onClick={submit}>{pending ? "正在创建…" : "确认创建"}</button><button className="ui-button" type="button" disabled={pending} onClick={() => setConfirming(false)}>返回选择</button></div>
    </div>}
    <div className="mt-4 space-y-2">{items.length === 0 && <p className="text-muted">当前筛选条件下没有兑换记录。</p>}{items.map((item) => <label key={item.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3">
      <input type="checkbox" className="mt-1" checked={item.active && selected.includes(item.id)} disabled={!item.active || pending} onChange={(event) => { setSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id)); setConfirming(false); }} />
      <span className="min-w-0 text-sm"><strong className="break-all">{item.label}</strong><span className="block text-muted">{item.details}</span><span className="block">兑换：{item.redeemed} · {item.active ? `提醒：${item.reminder}` : "不可设置提醒"}</span></span>
    </label>)}</div>
  </section>;
}
