export const periods = { day: "日", week: "周", month: "月", year: "年", custom: "自定义" };
export type Period = keyof typeof periods;
export type Range = { period: Period; start: string; end: string };
export const dayMs = 86_400_000;

export function percent(ratio: number) {
  return ratio >= 1 ? 100 : Math.min(99, Math.round(100 * ratio));
}

export type Level = { name: string; value: number };

type Goal = { current: number; target: number; minimum: number | null; due: string };

export function levelProgress({ current, levels }: { current: number; levels: Level[] }) {
  const reached = levels.filter(level => level.value <= current);
  return { currentLevel: reached.at(-1) ?? null, nextLevel: levels[reached.length] ?? null };
}

function atMinimum(plan: Goal) {
  return plan.minimum !== null && plan.current >= plan.minimum && plan.current < plan.target;
}

export function planStatus(plan: Goal, today: string) {
  if (plan.current >= plan.target) return "done";
  if (atMinimum(plan)) return "minimum";
  if (plan.due && plan.due < today) return "overdue";
  return "open";
}

export function matchesStatus(plan: Goal, view: string, today: string) {
  if (view === "all") return true;
  const status = planStatus(plan, today);
  if (view === "open") return status === "open" || status === "overdue";
  if (view === "upcoming") return status === "open" && plan.due >= today && plan.due < shiftDay(today, 7);
  return status === view;
}

export function planTotals(plans: Goal[]) {
  const completed = plans.filter(p => p.current >= p.target).length;
  const total = plans.reduce((sum, p) => sum + Math.min(p.current / p.target, 1), 0);
  const minimumReached = plans.filter(atMinimum).length;
  return { total: plans.length, completed, minimumReached, percent: plans.length ? percent(total / plans.length) : 0 };
}

export function isPeriod(value: unknown): value is Period {
  return typeof value === "string" && Object.hasOwn(periods, value);
}

export function isDate(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function shiftDay(date: string, offset: number) {
  return new Date(Date.parse(date) + offset * dayMs).toISOString().split("T")[0];
}

// 日历日期只按整天计算，周一至周日可以横跨月份和年份。
export function periodRange(period: Period, date: string, end = date): Range {
  const [year, month] = date.split("-").map(Number);
  switch (period) {
    case "year": return { period, start: `${year}-01-01`, end: `${year}-12-31` };
    case "month": return { period, start: `${date.slice(0, 7)}-01`, end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
    case "week": {
      const start = shiftDay(date, -((new Date(date).getUTCDay() + 6) % 7));
      return { period, start, end: shiftDay(start, 6) };
    }
    case "day": return { period, start: date, end: date };
    case "custom": return { period, start: date, end };
  }
}

export function periodLabel({ period, start, end }: Range) {
  if (period === "year") return `${start.slice(0, 4)} 年`;
  if (period === "month") return `${start.slice(0, 4)} 年 ${Number(start.slice(5, 7))} 月`;
  if (start === end) return start;
  return `${start} 至 ${start.slice(0, 4) === end.slice(0, 4) ? end.slice(5) : end}`;
}

export function planHref(period: Period | "all", date: string, id?: number) {
  const query = period === "custom" || period === "all" ? `period=${period}` : `period=${period}&date=${date}`;
  return `/plans?${query}${id ? `#plan-${id}` : ""}`;
}
