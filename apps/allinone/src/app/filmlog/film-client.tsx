"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { cost, expiry, Inventory, RollTimeline, Stats } from "./insights";
import { showToast } from "@/components/action-toast";
import type { FilmInput, FilmRoll } from "@/lib/filmlog/store";
import { advanceRollAction, deleteImageAction, deleteRollAction, saveRollAction, setImageCoverAction, uploadImageAction, type Result } from "./actions";

const stages = [
  { id: "stock", name: "在库", next: "装入相机" },
  { id: "shooting", name: "拍摄中", next: "拍摄完成" },
  { id: "shot", name: "已拍完", next: "送去冲洗" },
  { id: "developing", name: "冲洗中", next: "冲洗完成" },
  { id: "developed", name: "已冲洗", next: "" },
] as const;
const label = (status: string) => stages.find(s => s.id === status)?.name ?? status;
const photoUrl = (id: number, name: string) => `/filmlog/attachments/${id}/${encodeURIComponent(name)}`;


/** 编辑表单分组：胶卷信息 / 生命周期 / 冲洗与费用 / 备注。 */
const groups: Array<{ title: string; fields: Array<{ key: keyof FilmInput; label: string; type?: string; placeholder?: string; combo?: boolean; span?: boolean }> }> = [
  {
    title: "胶卷信息",
    fields: [
      { key: "brand", label: "品牌", placeholder: "例如 Kodak", combo: true },
      { key: "film", label: "胶卷型号", placeholder: "例如 Portra 400", combo: true },
      { key: "camera", label: "相机", placeholder: "例如 Nikon FM2", combo: true },
      { key: "iso", label: "感光度 ISO", placeholder: "例如 400", combo: true },
      { key: "format", label: "规格", placeholder: "例如 135、120", combo: true },
      { key: "frames", label: "张数", placeholder: "例如 36" },
      { key: "batch", label: "批次号", placeholder: "可选" },
    ],
  },
  {
    title: "生命周期",
    fields: [
      { key: "purchasedAt", label: "购买日期", type: "date" },
      { key: "expiresAt", label: "过期日期", type: "date" },
      { key: "openedAt", label: "开始拍摄", type: "date" },
      { key: "finishedAt", label: "拍摄完成", type: "date" },
      { key: "sentAt", label: "送洗日期", type: "date" },
      { key: "developedAt", label: "冲洗完成", type: "date" },
    ],
  },
  {
    title: "冲洗与费用",
    fields: [
      { key: "process", label: "冲洗工艺", placeholder: "例如 C-41、E-6、黑白", combo: true },
      { key: "lab", label: "冲洗店铺", placeholder: "店铺名称", combo: true },
      { key: "purchasePrice", label: "购入价格", type: "number" },
      { key: "developPrice", label: "冲扫费用", type: "number" },
    ],
  },
];

export function FilmClient({ rolls, today, options }: { rolls: FilmRoll[]; today: string; options: Record<string, string[]> }) {
  const router = useRouter();
  const [editing, setEditing] = useState<FilmRoll | "new" | null>(null);
  const params = useSearchParams();
  const status = params.get("status");
  const view = status === "expired" || status === "expiring" || status === "stock" ? status : "";
  useEffect(() => {
    if (params.get("create") !== "roll") return;
    setEditing("new");
    const url = new URL(window.location.href);
    url.searchParams.delete("create");
    window.history.replaceState(null, "", url);
  }, [params]);
  useEffect(() => {
    if (editing) document.querySelector(".fl-editor")?.scrollIntoView({ block: "start" });
  }, [editing]);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const execute = (operation: () => Promise<Result>, after?: () => void) => {
    setError(""); start(async () => { try { const result = await operation(); if (!result.ok) { setError(result.error); return; } after?.(); router.refresh(); } catch { setError("操作失败，请重试"); } });
  };
  const query = filter.trim().toLowerCase();
  const stock = rolls.filter(r => r.status === "stock");
  const expired = stock.filter(r => expiry(r.expiresAt, today)?.status === "expired");
  const expiring = stock.filter(r => expiry(r.expiresAt, today)?.status === "expiring");
  const views = { "": rolls, stock, expired, expiring };
  const visible = views[view].filter(r => [r.brand,r.film,r.camera,r.lab,r.note,r.batch].some(v => v.toLowerCase().includes(query)));
  const tabs = [["", "全部"], ["stock", "库存"], ["expired", "已过期"], ["expiring", "半年内到期"]] as const;
  return <>
    <header className="fl-hero ui-heading">
      <div className="fl-hero-text">
        <h1>胶卷日志</h1>
        <p className="fl-sub ui-subtitle">记录胶卷的库存、拍摄、冲洗和费用。</p>
      </div>
      <button className="fl-btn fl-primary" onClick={() => { setError(""); setEditing("new"); }}>＋ 记录一卷</button>
    </header>

    <Stats rolls={rolls} today={today} />
    <Inventory stock={visible.filter(r => r.status === "stock")} today={today} />
    {(expired.length > 0 || expiring.length > 0) && <p className="fl-alert">库存中 {expired.length} 卷已过期，{expiring.length} 卷将在半年内到期。过期胶卷仍可继续记录和拍摄。</p>}
    {!editing && error && <p className="fl-alert fl-alert-error" role="alert">{error}</p>}

    {editing && <section className="fl-editor" aria-label={editing === "new" ? "新增胶卷" : "编辑胶卷"}>
      <div className="fl-editor-head"><h2>{editing === "new" ? "记录一卷胶卷" : "编辑胶卷"}</h2><button className="fl-btn fl-ghost" onClick={() => {setEditing(null);setError("");}}>关闭 ✕</button></div>
      <p className="fl-hint">只需填写型号；日期和其他信息可随时补充。价格按你的记账币种填写。</p>
      <form key={editing === "new" ? "new" : editing.id} onSubmit={e => { e.preventDefault(); const el = e.currentTarget; const fd = new FormData(el);
        // 新选项确认：填写值不在下拉选项中时，询问是否保存供日后选择（取消则仅本次使用）。
        const novel: Record<string, string[]> = {};
        for (const group of groups) for (const f of group.fields.filter(x => x.combo)) {
          const value = String(fd.get(f.key) ?? "").trim();
          if (!value || (options[f.key] ?? []).includes(value)) continue;
          (novel[f.key] ??= []).push(value);
        }
        const names = Object.entries(novel).map(([field, values]) => `${groups.flatMap(g => g.fields).find(x => x.key === field)?.label ?? field}：${values.join("、")}`);
        if (names.length) {
          if (window.confirm(`是否保存这些新选项，方便日后下拉选择？\n${names.join("\n")}\n（选「取消」仅本次使用，不保存选项）`)) {
            fd.set("new_options", JSON.stringify(novel));
          } else {
            fd.delete("new_options");
          }
        }
        execute(() => saveRollAction(fd), () => {
          setEditing(null);
          showToast(fd.has("new_options") ? "胶卷和新选项已保存。" : "胶卷已保存。");
        }); }}>
        {editing !== "new" && <input type="hidden" name="id" value={editing.id} />}
        <div className="fl-form-grid">
          {groups.map(group => <fieldset key={group.title} className="fl-fieldset"><legend>{group.title}</legend>
            {group.fields.map(f => { const list = f.combo ? options[f.key] ?? [] : []; return <label key={f.key} className={f.span ? "fl-span" : ""}>{f.label}
              <input name={f.key} data-sensitive={f.type === "number" ? true : undefined} type={f.type ?? "text"} list={f.combo ? `film-opt-${f.key}` : undefined} placeholder={f.placeholder} defaultValue={editing === "new" ? "" : editing[f.key]} required={f.key === "film"} {...(f.type === "number" ? { min:0, step:"0.01" } : {})}/>
              {f.combo ? <datalist id={`film-opt-${f.key}`}>{list.map(o => <option key={o} value={o} />)}</datalist> : null}
            </label>; })}
            {group.title === "生命周期" && <label className="fl-span">当前状态<select name="status" defaultValue={editing === "new" ? "stock" : editing.status}>{stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          </fieldset>)}
          <fieldset className="fl-fieldset fl-fieldset-note"><legend>备注</legend><label className="fl-span"><textarea data-sensitive name="note" rows={4} placeholder="这卷拍了什么？记录地点、故事或冲洗细节。" defaultValue={editing === "new" ? "" : editing.note} /></label>
          </fieldset>
        </div>
        {error && <p className="fl-alert fl-alert-error" role="alert">{error}</p>}
        <div className="fl-editor-foot"><button type="button" className="fl-btn fl-ghost" onClick={() => { setEditing(null); setError(""); }}>取消</button><button type="submit" className="fl-btn fl-primary" disabled={pending}>{pending ? "保存中…" : "保存胶卷"}</button></div>
      </form>
    </section>}

    <section className="fl-collection"><div className="fl-collection-head"><h2>我的胶卷</h2><input className="fl-search" type="search" placeholder="搜索型号、相机、店铺或备注" value={filter} onChange={e => setFilter(e.target.value)} aria-label="搜索胶卷" /></div>
    <nav className="fl-tabs" aria-label="筛选胶卷">
      {tabs.map(([key, name]) => <button key={key} className={`fl-btn ${view === key ? "fl-primary" : "fl-ghost"}`}
        aria-pressed={view === key} onClick={() => window.history.pushState(null, "", key ? `?status=${key}` : window.location.pathname)}>
        {name} {views[key].length}
      </button>)}
    </nav>
    {visible.length === 0 ? <p className="fl-empty">{rolls.length ? "没有找到匹配的胶卷。" : "还没有记录。点击「记录一卷」，从你的第一卷开始。"}</p> : stages.map(stage => { const group = visible.filter(r => r.status === stage.id); if (!group.length) return null; return <div className="fl-stage" key={stage.id}><h3><span className="fl-stage-name">{stage.name}</span><span className="fl-stage-count">{group.length} 卷</span></h3><div className="fl-grid">{group.map(r => {const exp=expiry(r.expiresAt,today); const covers = r.images.filter(img => img.cover); const amount = cost(r); const nowIndex = stages.findIndex(s => s.id === r.status); return <article id={`roll-${r.id}`} className="fl-card" key={r.id}>
      <div className="fl-sprocket" aria-hidden="true" />
      {covers.length > 0 && <div className="fl-covers" data-sensitive>{covers.map(img =>
        <a key={img.id} href={photoUrl(r.id,img.filename)} target="_blank" rel="noreferrer">
          <img src={photoUrl(r.id,img.filename)} alt={img.name} loading="lazy" />
        </a>)}
      </div>}
      <div className="fl-card-body">
      <div className="fl-card-head"><div>{r.brand && <p className="fl-brand">{r.brand}</p>}<h4>{r.film}</h4></div><span className={`fl-status fl-status-${r.status}`}>{label(r.status)}</span></div>
      <p className="fl-meta">{[r.iso && `ISO ${r.iso}`,r.format,r.frames && `${r.frames} 张`,r.batch && `批次 ${r.batch}`].filter(Boolean).join(" · ") || "规格待补充"}</p>
      {r.status === "stock" && exp && <span className={`fl-expiry fl-expiry-${exp.status}`}>{exp.text}</span>}
      <ol className="fl-flow">{stages.map((s, i) => <li key={s.id} className={i === nowIndex ? "is-now" : i < nowIndex ? "is-done" : ""}><i aria-hidden="true" /><span>{s.name}</span></li>)}</ol>
      <RollTimeline roll={r} />
      <dl className="fl-dates">{[["过期",r.expiresAt],["相机",r.camera],["工艺",r.process],["店铺",r.lab]].filter(([,v]) => !!v).map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {r.purchasePrice && <div><dt>购入价格</dt><dd data-sensitive>{r.purchasePrice}</dd></div>}
        {r.developPrice && <div><dt>冲扫费用</dt><dd data-sensitive>{r.developPrice}</dd></div>}
        {amount.complete && <div><dt>本卷成本</dt><dd data-sensitive>{amount.total.toFixed(2)}</dd></div>}
        {amount.complete && Number(r.frames) > 0 && <div><dt>平均每张</dt><dd data-sensitive>{(amount.total / Number(r.frames)).toFixed(2)}</dd></div>}
      </dl>
      {r.note && <p className="fl-note" data-sensitive>{r.note}</p>}
      {r.images.length > 0 && <div className="fl-images">{r.images.map(img => <div key={img.id}>
        <a data-sensitive href={photoUrl(r.id,img.filename)} target="_blank" rel="noreferrer"><img src={photoUrl(r.id,img.filename)} alt={img.name} loading="lazy" /></a>
        <button type="button" className="fl-cover-btn" aria-label={`封面 ${img.name}`} disabled={pending} aria-pressed={img.cover} onClick={() => execute(() => setImageCoverAction(r.id, img.id, !img.cover))}>{img.cover ? "取消封面" : "设为封面"}</button>
        <button type="button" className="fl-remove" disabled={pending} aria-label={`删除图片 ${img.name}`} onClick={() => {if (window.confirm("删除这张图片？")) execute(() => deleteImageAction(r.id,img.id));}}>×</button></div>)}</div>}
      <div className="fl-actions">{stage.next && <button className="fl-btn fl-primary" disabled={pending} onClick={() => execute(() => advanceRollAction(r.id))}>{stage.next} →</button>}<button className="fl-btn fl-ghost" onClick={() => {setError("");setEditing(r);}}>编辑</button><button className="fl-btn fl-danger" disabled={pending} onClick={() => { if (window.confirm("确定删除这卷胶卷及其图片？")) execute(() => deleteRollAction(r.id)); }}>删除</button></div>
      <form className="fl-upload" onSubmit={e => {e.preventDefault(); const el=e.currentTarget; const fd=new FormData(el); execute(() => uploadImageAction(r.id,fd), () => el.reset());}}><label>扫描图或小票 <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required /></label><button className="fl-btn fl-ghost" disabled={pending}>上传图片</button></form>
      </div>
    </article>; })}</div></div>; })}</section>
  </>;
}
