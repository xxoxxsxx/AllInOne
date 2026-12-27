import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dayMs, isDate, periodLabel, periods, planHref, shiftDay, type Range } from "@/lib/plan-period";
import type { Plan } from "@/lib/plans";

export function PeriodNav({ range, today }: { range: Range | null; today: string }) {
  const router = useRouter();
  const active = range?.period ?? "all";
  const calendar = range && range.period !== "custom" ? range : null;
  const current = !calendar || (calendar.start <= today && today <= calendar.end);
  const anchor = current ? today : calendar.start;
  const previous = calendar && shiftDay(calendar.start, -1);
  const next = calendar && shiftDay(calendar.end, 1);
  return <div className="plan-line plan-navigation">
    <nav className="plan-filters" aria-label="计划周期">
      <Link href="/plans" className="ui-button" aria-current={active === "all" ? "page" : undefined}>总览</Link>
      {Object.entries(periods).map(([key, label]) => <Link key={key} className="ui-button"
        href={planHref(key as Range["period"], anchor)} aria-current={active === key ? "page" : undefined}>{label}</Link>)}
    </nav>
    {calendar && <nav className="plan-calendar" aria-label="切换日期">
      {isDate(previous) && <Link className="ui-button" aria-label="上一周期" href={planHref(active, previous)}>‹</Link>}
      <label className="plan-jump" title="选择日期跳转到对应周期">
        <strong>{periodLabel(calendar)}</strong>
        <input type="date" aria-label="选择日期跳转到对应周期" value={anchor} min="1000-01-01" max="9999-12-31"
          onChange={event => {
            const date = event.target.value;
            if (isDate(date)) router.push(planHref(active, date));
          }} />
      </label>
      {isDate(next) && <Link className="ui-button" aria-label="下一周期" href={planHref(active, next)}>›</Link>}
      {!current && <Link className="ui-button" href={planHref(active, today)}>回到当前</Link>}
    </nav>}
  </div>;
}

export function percent(ratio: number) {
  return ratio >= 1 ? 100 : Math.min(99, Math.round(100 * ratio));
}

function Progress({ label, value, caption }: { label: string; value: number; caption: string }) {
  return <div className="plan-stat">
    <div className="plan-line"><strong>{label}</strong><b>{value}%</b></div>
    <progress aria-label={label} max={100} value={value} />
    <p>{caption}</p>
  </div>;
}

function TimeProgress({ range, now }: { range: Range; now: number }) {
  const [clock, setClock] = useState(now);
  useEffect(() => {
    setClock(now);
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [now]);
  const start = Date.parse(`${range.start}T00:00:00+08:00`);
  const finish = Date.parse(`${range.end}T00:00:00+08:00`) + dayMs;
  const elapsed = Math.max(0, Math.min(finish, clock) - start);
  const span = finish - start;
  const caption = clock < start ? "尚未开始" : clock >= finish ? "周期已结束" : span === dayMs
    ? `已过 ${Math.floor(elapsed / 3600000)} 小时 ${Math.floor(elapsed / 60000) % 60} 分钟 · 北京时间`
    : `第 ${Math.floor(elapsed / dayMs) + 1} 天 · 共 ${span / dayMs} 天`;
  return <Progress label="时间进度" value={percent(elapsed / span)} caption={caption} />;
}

export function Overview({ range, now, plans }: { range: Range | null; now: number; plans: Plan[] }) {
  const timeline = range?.period === "custom"
    ? plans.length && plans.every(p => p.start === plans[0].start && p.end === plans[0].end) ? plans[0] : null
    : range;
  const completed = plans.filter(p => p.current >= p.target).length;
  const total = plans.reduce((sum, p) => sum + Math.min(p.current / p.target, 1), 0);
  return <section className="ui-panel plan-overview" aria-label="进度概览">
    <Progress label={range ? "目标总进度" : "所有周期的目标总进度"} value={plans.length ? percent(total / plans.length) : 0}
      caption={`已完成 ${completed} / ${plans.length} 个目标 · 各目标等权平均`} />
    {timeline && <TimeProgress range={timeline} now={now} />}
  </section>;
}
