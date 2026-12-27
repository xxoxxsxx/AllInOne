import { useState, useTransition } from "react";
import type { Trip } from "@/lib/travel/db";
import { dayDateLabel } from "@/lib/travel/planning";
import { bookingTypes, emptyPreparation, estimate, estimateNote, spending } from "@/lib/travel/preparation";
import { savePreparationAction } from "./actions";

export function TripPlan({ trip }: { trip: Trip }) {
  const [plan, setPlan] = useState(trip.preparation ?? emptyPreparation);
  const [pending, start] = useTransition();
  const [status, setStatus] = useState("");
  const { bookings, packing, expenses } = plan;
  const change = (patch: Partial<typeof plan>) => {
    setStatus("尚未保存");
    setPlan({ ...plan, ...patch });
  };
  return <div className="trip-plan t-day" data-sensitive>
    <details>
      <summary>每日路线总览 · {trip.days.length} 天</summary>
      <p>{estimateNote}</p>
      {trip.days.map((day, index) => <section key={day.id}>
        <strong>{day.title}　{dayDateLabel(trip.startDate, index)}</strong>
        {!day.places.length && <p>暂无地点</p>}
        {day.places.map((place, i) => <div key={place.id}>
          {i > 0 && <p>↓ {estimate(day.places[i - 1], place)}</p>}
          <a href={`#place-${place.id}`}>{place.timeLabel} {place.name}</a>
        </div>)}
      </section>)}
    </details>
    <details>
      <summary>预订 · 行李 {packing.filter(item => item.packed).length}/{packing.length} · 预算与支出</summary>
      <form onSubmit={event => {
        event.preventDefault();
        start(async () => {
          try {
            const result = await savePreparationAction(trip.id, plan);
            setStatus(result.ok ? "已保存" : result.error);
          } catch { setStatus("保存失败，请重试"); }
        });
      }}>
        <fieldset disabled={pending}>
          <strong>预订汇总</strong>
          <p>每行一条，可填写日期、班次或酒店、订单号与预订状态。</p>
          {bookingTypes.map(type => <label key={type}>{type}
            <textarea className="input" rows={2} maxLength={4000} value={bookings[type]}
              onChange={e => change({ bookings: { ...bookings, [type]: e.target.value } })} />
          </label>)}
          <strong>行李清单</strong>
          {packing.map((item, i) => <div className="trip-plan-row" key={i}>
            <input type="checkbox" aria-label={`已装包 ${item.name}`} checked={item.packed}
              onChange={e => change({ packing: packing.map((row, j) => j === i ? { ...row, packed: e.target.checked } : row) })} />
            <input className="input" required maxLength={100} aria-label="行李名称" placeholder="物品名称" value={item.name}
              onChange={e => change({ packing: packing.map((row, j) => j === i ? { ...row, name: e.target.value } : row) })} />
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => change({ packing: packing.filter((_, j) => j !== i) })}>移除</button>
          </div>)}
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => change({ packing: [...packing, { name: "", packed: false }] })}>＋ 行李</button>
          <strong>预算与实际花费</strong>
          <p>按人民币记录实付金额。地点与交通的参考费用不自动计入。</p>
          <label>总预算（元）<input className="input" type="number" min="0" max="999999999.99" step="0.01" value={plan.budget} onChange={e => change({ budget: e.target.value })} /></label>
          {expenses.map((item, i) => <div className="trip-plan-row" key={i}>
            <input className="input" required maxLength={100} aria-label="支出项目" placeholder="支出项目" value={item.name}
              onChange={e => change({ expenses: expenses.map((row, j) => j === i ? { ...row, name: e.target.value } : row) })} />
            <input className="input" required type="number" min="0" max="999999999.99" step="0.01" aria-label="实付金额" placeholder="实付金额" value={item.amount}
              onChange={e => change({ expenses: expenses.map((row, j) => j === i ? { ...row, amount: e.target.value } : row) })} />
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => change({ expenses: expenses.filter((_, j) => j !== i) })}>移除</button>
          </div>)}
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => change({ expenses: [...expenses, { name: "", amount: "" }] })}>＋ 支出</button>
          <output>{spending(plan)}</output>
          <button type="submit" className="btn btn-primary btn-sm">{pending ? "保存中…" : "保存行前信息"}</button>
          <span role="status">{status}</span>
        </fieldset>
      </form>
    </details>
  </div>;
}
