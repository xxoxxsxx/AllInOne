"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { showToast } from "@/components/action-toast";
import type { Plan } from "@/lib/plans";
import { savePlanAction } from "./actions";
import { PlanEditor } from "./editor";

const filters = { all: "全部", open: "未完成", overdue: "已逾期", done: "已完成" };
type View = keyof typeof filters;

function blank(year: number): Plan {
  return { id: 0, version: 0, year, title: "", category: "", due: "", note: "",
    mode: "steps", steps: [], current: 0, target: 1, unit: "" };
}

function percent(ratio: number) {
  return ratio >= 1 ? 100 : Math.min(99, Math.round(100 * ratio));
}

function Progress({ label, value, caption }: { label: string; value: number; caption: string }) {
  return <div className="plan-stat">
    <div className="plan-line"><strong>{label}</strong><b>{value}%</b></div>
    <progress aria-label={label} max={100} value={value} />
    <p>{caption}</p>
  </div>;
}

function Overview({ year, today, plans }: { year: number; today: string; plans: Plan[] }) {
  const start = Date.UTC(year, 0, 1);
  const days = (Date.UTC(year + 1, 0, 1) - start) / 86400000;
  const elapsed = Math.min(days, Math.max(0, (Date.parse(today) - start) / 86400000));
  const completed = plans.filter(p => p.current >= p.target).length;
  const total = plans.reduce((sum, p) => sum + Math.min(p.current / p.target, 1), 0);
  return <section className="ui-panel plan-overview" aria-label={`${year} 年概览`}>
    <Progress label="目标总进度" value={plans.length ? percent(total / plans.length) : 0}
      caption={`已完成 ${completed} / ${plans.length} 个目标 · 各目标等权平均`} />
    <Progress label={`${year} 年时间进度`} value={percent(elapsed / days)}
      caption={elapsed === 0 ? (today.startsWith(String(year)) ? "今天是第一天" : "这一年还未开始") : `已过 ${elapsed} 天 · 全年 ${days} 天`} />
  </section>;
}

function status(plan: Plan, today: string) {
  if (plan.current >= plan.target) return "done";
  if (plan.due && plan.due < today) return "overdue";
  return "open";
}

function PlanCard({ plan, today, edit }: { plan: Plan; today: string; edit: () => void }) {
  const [pending, start] = useTransition();
  const state = status(plan, today);
  const value = percent(plan.current / plan.target);
  const numeric = plan.mode === "number";
  const unit = numeric ? plan.unit : "项";
  const due = plan.due === today ? "今天截止" : `${plan.due.slice(5).replace("-", "/")} 截止`;
  function update(changes: Partial<Plan>) {
    start(async () => {
      try {
        const error = await savePlanAction({ ...plan, ...changes });
        if (error) showToast(error, "error");
      } catch { showToast("进度未保存，请检查网络后重试", "error"); }
    });
  }
  return <article className="ui-panel plan-card" id={`plan-${plan.id}`} data-state={state} aria-busy={pending}>
    <header className="plan-line">
      <div className="plan-meta">
        {plan.category && <span data-sensitive>{plan.category}</span>}
        <strong>{state === "open" ? (plan.current ? "进行中" : "未开始") : filters[state]}</strong>
        {plan.due && <time dateTime={plan.due}>{due}</time>}
      </div>
      <button type="button" className="ui-button" disabled={pending} onClick={edit}>编辑</button>
    </header>
    <h2 data-sensitive>{plan.title}</h2>
    <div className="plan-line" data-sensitive>
      <span>{plan.current} / {plan.target} {unit}</span><b>{value}%</b>
    </div>
    <progress aria-label="目标进度" max={100} value={value} />
    {numeric ? <div className="plan-line plan-count">
      <span data-sensitive>{state === "done" ? "目标已达成" : `还差 ${Number((plan.target - plan.current).toPrecision(12))} ${unit}`}</span>
      <button className="ui-button" type="button" disabled={pending || state === "done"}
        onClick={() => update({ current: Math.min(plan.target, plan.current + 1) })}>
        {plan.target - plan.current < 1 && state !== "done" ? "完成剩余" : "+1"}
      </button>
    </div> : <div className="plan-tasks">
      {!plan.steps.length && <label>
        <input type="checkbox" disabled={pending} checked={state === "done"}
          onChange={event => update({ current: Number(event.target.checked) })} />标记完成
      </label>}
      {plan.steps.map((step, i) => <label key={i}>
        <input type="checkbox" disabled={pending} checked={step.done} onChange={() => update({
          steps: plan.steps.map((item, index) => index === i ? { ...item, done: !item.done } : item),
        })} />
        <span data-sensitive>{step.text}</span>
      </label>)}
    </div>}
    {plan.note && <p className="plan-note" data-sensitive>{plan.note}</p>}
  </article>;
}

export function Plans({ year, today, plans, view }: { year: number; today: string; plans: Plan[]; view: View }) {
  const [editing, setEditing] = useState<Plan | null>(null);
  const params = useSearchParams();
  useEffect(() => {
    if (params.get("create") !== "plan") return;
    setEditing(blank(year));
    const url = new URL(window.location.href);
    url.searchParams.delete("create");
    window.history.replaceState(null, "", url);
  }, [params, year]);
  const currentYear = Number(today.slice(0, 4));
  const shown = plans.filter(plan => view === "all" || (view === "open" ? plan.current < plan.target : status(plan, today) === view));
  const href = `/plans?year=${year}`;
  return <main className="plans">
    <header className="ui-heading">
      <div><h1>年度计划</h1><p className="ui-subtitle">把目标拆成具体步骤，或按完成数量记录进度。</p></div>
      <div className="ui-actions">
        <nav className="plan-year" aria-label="切换年份">
          {year > 1000 && <Link className="ui-button" aria-label="上一年" href={`/plans?year=${year - 1}`}>‹</Link>}
          <strong>{year} 年</strong>
          {year < 9999 && <Link className="ui-button" aria-label="下一年" href={`/plans?year=${year + 1}`}>›</Link>}
        </nav>
        {year !== currentYear && <Link className="ui-button" href="/plans">今年</Link>}
        <button className="ui-button ui-primary" onClick={() => setEditing(blank(year))}>＋ 新建目标</button>
      </div>
    </header>
    <Overview year={year} today={today} plans={plans} />
    {plans.length > 0 && <nav className="plan-filters" aria-label="目标状态">
      {Object.entries(filters).map(([key, title]) => <Link className="ui-button" key={key} scroll={false}
        aria-current={key === view ? "page" : undefined} href={key === "all" ? href : `${href}&view=${key}`}>{title}</Link>)}
    </nav>}
    {!plans.length ? <section className="ui-panel plan-empty">
      <h2>写下 {year} 年的第一个目标</h2>
      <p>可以从空白开始，也可以选一个例子，改成自己的计划后再保存。</p>
      <div>
        <button className="ui-button" onClick={() => setEditing({ ...blank(year), title: "读完 24 本书", category: "学习",
          mode: "number", target: 24, unit: "本", note: "每月选 2 本书，读完后记下最有用的一句话。" })}>读完 24 本书 · 按数量</button>
        <button className="ui-button" onClick={() => setEditing({ ...blank(year), title: "制作年度相册", category: "摄影",
          steps: ["按月份整理照片", "精选 60 张照片", "完成排版和校对", "下单印刷并收货"].map(text => ({ text, done: false })) })}>制作年度相册 · 按步骤</button>
      </div>
    </section> : !shown.length ? <div className="ui-panel plan-empty">没有符合条件的目标。<Link href={href}>查看全部</Link></div> :
      <div className="plan-grid">{shown.map(plan => <PlanCard key={plan.id} plan={plan} today={today} edit={() => setEditing(plan)} />)}</div>}
    {editing && <PlanEditor plan={editing} close={() => setEditing(null)} />}
  </main>;
}
