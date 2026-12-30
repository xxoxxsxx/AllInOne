import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { showToast } from "@/components/action-toast";
import type { Plan } from "@/lib/plans";
import { isDate, periodLabel, periodRange, periods, planHref, type Period } from "@/lib/plan-period";
import { deletePlanAction, savePlanAction } from "./actions";

const emptyStep = { text: "", done: false };

export function PlanEditor({ plan, today, close }: { plan: Plan; today: string; close: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState(plan.mode);
  const [period, setPeriod] = useState(plan.period);
  const [date, setDate] = useState(plan.period !== "custom" && plan.start <= today && today <= plan.end ? today : plan.start);
  const [end, setEnd] = useState(plan.end);
  const [due, setDue] = useState(plan.due === plan.end ? "auto" : plan.due);
  const range = isDate(date) ? periodRange(period, date, end) : null;
  const deadline = due === "auto" ? range?.end ?? "" : due;
  const [steps, setSteps] = useState(plan.steps.length ? plan.steps : [emptyStep]);
  const stepCount = steps.filter(step => step.text.trim()).length;
  const [target, setTarget] = useState(String(plan.mode === "number" ? plan.target : 100));
  const [tiers, setTiers] = useState(() => {
    const rows = plan.levels.slice(0, -1).map(level => ({ name: level.name, value: String(level.value) }));
    return { number: plan.mode === "number" ? rows : [], steps: plan.mode === "steps" ? rows : [] };
  });
  const [finalNames, setFinalNames] = useState({
    number: (plan.mode === "number" && plan.levels.at(-1)?.name) || "最终目标",
    steps: (plan.mode === "steps" && plan.levels.at(-1)?.name) || "全部完成",
  });
  const tiersForMode = tiers[mode];
  const finalValue = mode === "steps" ? stepCount : Number(target);
  function updateTiers(rows: typeof tiersForMode) {
    setTiers({ ...tiers, [mode]: rows });
  }
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const existing = plan.id !== 0;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  function submit(data: FormData | null) {
    if (data && (!range || !isDate(range.end) || range.end < range.start)) return setError("请选择有效的计划周期");
    if (!data && !window.confirm("确认删除这个目标？删除后无法撤销，操作记录和进度流水会保留。")) return;
    if (data && existing && mode !== plan.mode && !window.confirm("切换进度方式会替换原有步骤或数量，确认保存？")) return;
    const levels = tiersForMode.map(row => ({ name: row.name, value: Number(row.value) })).sort((a, b) => a.value - b.value);
    if (levels.length) levels.push({ name: finalNames[mode], value: finalValue });
    setError("");
    start(async () => {
      try {
        const message = data ? await savePlanAction({
          ...plan, ...range, mode, steps,
          title: String(data.get("title")), category: String(data.get("category")),
          due: deadline, note: String(data.get("note")),
          current: mode === "number" ? Number(data.get("current")) : Number(data.has("done")),
          levels, minimum: levels[0]?.value ?? null,
          target: finalValue, unit: String(data.get("unit") ?? ""),
        }) : await deletePlanAction(plan.id, plan.version);
        if (message) return setError(message);
        close();
        if (data && range && (!existing || plan.period !== period || plan.start !== range.start || plan.end !== range.end)) {
          router.replace(planHref(period, range.start, plan.id));
        }
        showToast(data ? "目标已保存" : "目标已删除");
      } catch { setError("操作失败，请检查网络后重试"); }
    });
  }

  function changeStep(index: number, changes: Partial<Plan["steps"][number]>) {
    setSteps(steps.map((step, i) => i === index ? { ...step, ...changes } : step));
  }
  function addStep() {
    setSteps([...steps, emptyStep]);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>(`#step-${steps.length}`)?.focus());
  }

  return <dialog ref={dialog} className="plan-editor" aria-labelledby="plan-heading"
    onCancel={event => { event.preventDefault(); if (!pending) close(); }}>
    <form onSubmit={event => { event.preventDefault(); submit(new FormData(event.currentTarget)); }}>
      <h2 id="plan-heading">{existing ? "编辑计划" : "新建计划"}</h2>
      <fieldset disabled={pending}>
        <label>目标<input name="title" required autoFocus maxLength={100} defaultValue={plan.title} placeholder="想完成什么？" /></label>
        <div className="plan-fields">
          <label>计划周期<select value={period} onChange={event => {
            const next = event.target.value as Period;
            if (next === "custom" && range) { setDate(range.start); setEnd(range.end); }
            setPeriod(next);
          }}>
            {Object.entries(periods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {period === "year" ? <label>年份<input type="number" required min={1000} max={9999} value={date.split("-")[0]}
            onChange={event => setDate(`${event.target.value}-01-01`)} /></label>
            : period === "month" ? <label>月份<input type="month" required min="1000-01" max="9999-12" value={date.slice(0, 7)}
              onChange={event => setDate(event.target.value ? `${event.target.value}-01` : "")} /></label>
            : <label>{period === "custom" ? "开始日期" : period === "week" ? "选择周内任一天" : "日期"}
              <input type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>}
          {period === "custom" && <label>结束日期<input type="date" required min={date} value={end} onChange={event => setEnd(event.target.value)} /></label>}
        </div>
        {period === "week" && range && <p className="plan-hint">周一至周日 · {periodLabel(range)}</p>}
        <div className="plan-fields">
          <label>分类<input name="category" maxLength={24} defaultValue={plan.category} placeholder="学习、健康、旅行等" /></label>
          <label>截止日期（可选）<input type="date" min={range?.start} max={range?.end} value={deadline}
            onChange={event => setDue(event.target.value === range?.end ? "auto" : event.target.value)} /></label>
        </div>
        {range && deadline && (deadline < range.start || deadline > range.end) && <p className="plan-hint">
          原截止日期超出当前周期，请重新选择或清空。
        </p>}
        <div className="plan-modes">
          <label><input type="radio" name="mode" checked={mode === "steps"} onChange={() => setMode("steps")} />按步骤</label>
          <label><input type="radio" name="mode" checked={mode === "number"} onChange={() => setMode("number")} />按数量</label>
        </div>
        <fieldset hidden={mode !== "number"} disabled={mode !== "number"}>
          <div className="plan-fields plan-quantities">
            <label>已完成<input name="current" type="number" required min="0" step="any" defaultValue={plan.mode === "number" ? plan.current : 0} /></label>
            <label>单位<input name="unit" maxLength={12} placeholder="本、次、公里" defaultValue={plan.mode === "number" ? plan.unit : "%"} /></label>
            <label>最终目标<input name="target" type="number" required min="0" step="any" value={target} onChange={event => setTarget(event.target.value)} /></label>
          </div>
        </fieldset>
        {mode === "steps" && <div className="plan-step-list">
          {steps.map((step, i) => <div className="plan-step" key={i}>
            <input type="checkbox" disabled={!step.text.trim()} aria-label={`第 ${i + 1} 步已完成`} checked={step.done}
              onChange={event => changeStep(i, { done: event.target.checked })} />
            <input id={`step-${i}`} aria-label={`第 ${i + 1} 步`} value={step.text} maxLength={200} placeholder={`第 ${i + 1} 步要做什么？`}
              onChange={event => changeStep(i, { text: event.target.value })}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (i === steps.length - 1 && steps.length < 100) addStep();
                else dialog.current?.querySelector<HTMLInputElement>(`#step-${i + 1}`)?.focus();
              }} />
            <button type="button" className="ui-button" aria-label={`移除第 ${i + 1} 步`}
              onClick={() => setSteps(steps.filter((_, index) => index !== i))}>×</button>
          </div>)}
          <div className="plan-line">
            <button className="ui-button" type="button" disabled={steps.length >= 100} onClick={addStep}>＋ 添加步骤</button>
            {!steps.some(step => step.text.trim()) && <label className="plan-check">
              <input type="checkbox" name="done" defaultChecked={plan.mode === "steps" && !plan.steps.length && plan.current === 1} />直接标记完成
            </label>}
          </div>
          <p>勾选后自动计算进度。留空时可直接勾选整个目标。</p>
        </div>}
        <section className="plan-level-editor" key={mode} aria-label="多级目标">
          <div className="plan-line">
            <strong>多级目标</strong>
            <button type="button" className="ui-button" disabled={mode === "steps" && tiersForMode.length + 1 >= stepCount}
              onClick={() => updateTiers([...tiersForMode, { name: tiersForMode.length ? "" : "保底", value: "" }])}>＋ 添加档位</button>
          </div>
          <p className="plan-hint">{mode === "steps" ? "按完成的步骤数分档，至少需要两步。" : "例如跑步目标可分为保底、进阶、挑战。"}保存时按数值排序，达到首档后不再提示逾期。</p>
          {tiersForMode.map((tier, i) => <div className="plan-tier" key={i}>
            <input required aria-label={`第 ${i + 1} 档名称`} placeholder="档位名称" maxLength={24} value={tier.name}
              onChange={event => updateTiers(tiersForMode.map((row, j) => i === j ? { ...row, name: event.target.value } : row))} />
            <input required aria-label={`第 ${i + 1} 档数值`} placeholder={mode === "steps" ? "完成几项" : "目标值"} type="number"
              min="0" step={mode === "steps" ? 1 : "any"} value={tier.value}
              onChange={event => updateTiers(tiersForMode.map((row, j) => i === j ? { ...row, value: event.target.value } : row))} />
            <button type="button" className="ui-button" aria-label={`移除第 ${i + 1} 档`}
              onClick={() => updateTiers(tiersForMode.filter((_, j) => i !== j))}>×</button>
          </div>)}
          {tiersForMode.length > 0 && <div className="plan-tier">
            <input required maxLength={24} aria-label="最高档名称" placeholder="最高档名称" value={finalNames[mode]}
              onChange={event => setFinalNames({ ...finalNames, [mode]: event.target.value })} />
            <span data-sensitive>最高档 · {finalValue}{mode === "steps" ? " 项" : ""}</span>
          </div>}
        </section>
        <label>执行安排与复盘<textarea name="note" rows={3} maxLength={2000} defaultValue={plan.note}
          placeholder="下一步做什么、什么时候做？完成后记下收获。" /></label>
      </fieldset>
      <footer>
        {error && <p role="alert">{error}</p>}
        {existing && <button type="button" className="ui-button ui-danger" disabled={pending} onClick={() => submit(null)}>删除</button>}
        <button type="button" className="ui-button plan-cancel" disabled={pending} onClick={close}>取消</button>
        <button type="submit" className="ui-button ui-primary" disabled={pending}>{pending ? "处理中…" : "保存目标"}</button>
      </footer>
    </form>
  </dialog>;
}
