"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { showToast } from "@/components/action-toast";
import type { Plan } from "@/lib/plans";
import { savePlanAction } from "./actions";
import { PlanEditor } from "./editor";
import { Overview, PeriodNav } from "./overview";
import { matchesStatus, percent, periodLabel, periodRange, periods, planHref, planStatus, shiftDay, type Range } from "@/lib/plan-period";

const filters = { all: "全部", open: "未完成", upcoming: "7 天内截止", overdue: "已逾期", minimum: "已达最低目标", done: "已完成" };
type View = keyof typeof filters;

function blank(range: Range | null, today: string): Plan {
  const dates = range?.period === "custom" ? periodRange("custom", today, shiftDay(today, 6)) : range ?? periodRange("month", today);
  return { id: 0, version: 0, ...dates, title: "", category: "", due: dates.end, note: "",
    mode: "steps", steps: [], current: 0, minimum: null, target: 1, unit: "" };
}

const quantity = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 15 });

function PlanCard({ plan, today, edit }: { plan: Plan; today: string; edit: () => void }) {
  const [pending, start] = useTransition();
  const state = planStatus(plan, today);
  const value = percent(plan.current / plan.target);
  const numeric = plan.mode === "number";
  const unit = numeric ? plan.unit : "项";
  const { minimum, current, target } = plan;
  const next = minimum !== null && current < minimum ? minimum : target;
  const remaining = quantity.format(Number((next - current).toPrecision(12)));
  const nextLabel = minimum === null ? "" : next === minimum ? "距最低目标" : "距最终目标";
  const due = plan.due === today ? "今天截止" : `${plan.due} 截止`;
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
    <p className="plan-hint">{periods[plan.period]}计划 · {periodLabel(plan)}{plan.end < today ? " · 周期已结束" : ""}</p>
    <h2 data-sensitive>{plan.title}</h2>
    <div className="plan-line" data-sensitive>
      <span>{quantity.format(current)} / {quantity.format(target)} {unit}</span><b>{value}%</b>
    </div>
    <div className="plan-meter">
      <progress aria-label="目标进度" max={target} value={Math.min(current, target)} />
      {minimum !== null && <i aria-hidden="true" style={{ left: `${minimum / target * 100}%` }} />}
    </div>
    {minimum !== null && <div className="plan-thresholds" data-sensitive>
      <span data-met={current >= minimum}>{current >= minimum && "✓ "}最低 {quantity.format(minimum)} {unit}</span>
      <span data-met={current >= target}>{current >= target && "✓ "}最终 {quantity.format(target)} {unit}</span>
    </div>}
    {numeric ? <div className="plan-line plan-count">
      <span data-sensitive>{state === "done" ? "目标已达成" : `${nextLabel}还差 ${remaining} ${unit}`}</span>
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

export function Plans({ range, today, now, plans, view }: {
  range: Range | null; today: string; now: number; plans: Plan[]; view: View;
}) {
  const [editing, setEditing] = useState<Plan | null>(null);
  const params = useSearchParams();
  useEffect(() => {
    if (params.get("create") !== "plan") return;
    setEditing(blank(range, today));
    const url = new URL(window.location.href);
    url.searchParams.delete("create");
    window.history.replaceState(null, "", url);
  }, [params, range, today]);
  const shown = plans.filter(plan => matchesStatus(plan, view, today));
  const href = planHref(range?.period ?? "all", range?.start ?? today);
  const draft = blank(range, today);
  const pages = { day: 20, week: 100, month: 400, year: 4800, custom: 50 }[draft.period];
  return <main className="plans">
    <header className="ui-heading">
      <div><h1>计划</h1><p className="ui-subtitle">选择计划周期，按步骤或数量记录进度。</p></div>
      <button className="ui-button ui-primary" onClick={() => setEditing(draft)}>＋ 新建计划</button>
    </header>
    <PeriodNav range={range} today={today} />
    <Overview range={range} now={now} plans={plans} />
    {plans.length > 0 && <nav className="plan-filters" aria-label="目标状态">
      {Object.entries(filters).map(([key, title]) => <Link className="ui-button" key={key} scroll={false}
        aria-current={key === view ? "page" : undefined} href={key === "all" ? href : `${href}&view=${key}`}>{title}</Link>)}
    </nav>}
    {!plans.length ? <section className="ui-panel plan-empty">
      <h2>{range ? `还没有${periods[range.period]}计划` : "写下第一个计划"}</h2>
      <p>可以从空白开始，也可以选一个例子，改成自己的计划后再保存。</p>
      <div>
        <button className="ui-button" onClick={() => setEditing({ ...draft, title: `阅读 ${pages} 页`, category: "学习",
          mode: "number", target: pages, unit: "页", note: "睡前阅读，记下最有用的一句话。" })}>阅读 {pages} 页 · 按数量</button>
        <button className="ui-button" onClick={() => setEditing({ ...draft, title: "整理照片", category: "摄影",
          steps: ["导入照片", "挑选喜欢的照片", "调整色彩并导出", "备份原片"].map(text => ({ text, done: false })) })}>整理照片 · 按步骤</button>
      </div>
    </section> : !shown.length ? <div className="ui-panel plan-empty">没有符合条件的目标。<Link href={href}>查看全部</Link></div> :
      <div className="plan-grid">{shown.map(plan => <PlanCard key={plan.id} plan={plan} today={today} edit={() => setEditing(plan)} />)}</div>}
    {editing && <PlanEditor plan={editing} today={today} close={() => setEditing(null)} />}
  </main>;
}
