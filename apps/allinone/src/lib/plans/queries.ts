import { isDate, isPeriod, levelProgress, matchesStatus, percent, planStatus, planTotals } from "../plan-period";
import { addQuantity, getPlan, legacyLevels, listPlans, PlanError, plansDB, type Plan } from "../plans";
import { integer } from "./mutations";

function parameters(query: URLSearchParams, allowed: string[]) {
  for (const key of query.keys()) {
    if (!allowed.includes(key) || query.getAll(key).length !== 1) throw new PlanError(`无效或重复的参数 ${key}`);
  }
  const start = query.get("startDate"), end = query.get("endDate");
  if ((start !== null && !isDate(start)) || (end !== null && !isDate(end)) || (start && end && start > end)) {
    throw new PlanError("无效的日期区间");
  }
  return { start, end };
}

function numberParam(query: URLSearchParams, key: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  const value = query.get(key);
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new PlanError(`${key} 必须为整数`);
  return integer(Number(value), key, min, max);
}

type Change = {
  sequence: number; planId: number; action: string; source: string; recordedAt: string;
  occurredOn: string; memo: string; before_json: string | null; after_json: string | null;
};

function history(query: URLSearchParams, id: number | undefined, progress: boolean) {
  const { start, end } = parameters(query, ["startDate", "endDate", "after", "limit", ...(id ? [] : ["planId"])]);
  const planId = id ?? numberParam(query, "planId", 0, 1);
  const rows = plansDB().prepare(`SELECT sequence,plan_id AS planId,action,source,recorded_at AS recordedAt,
    occurred_on AS occurredOn,memo,before_json,after_json FROM plan_changes
    WHERE sequence > @after AND (@planId=0 OR plan_id=@planId) AND progress>=@progress
      AND (@start IS NULL OR occurred_on>=@start) AND (@end IS NULL OR occurred_on<=@end)
    ORDER BY sequence LIMIT @limit`).all({
      start, end, planId, progress: Number(progress), after: numberParam(query, "after", 0, 0), limit: numberParam(query, "limit", 50, 1, 100),
    }) as Change[];
  return rows.map(({ before_json, after_json, ...entry }) => {
    const before: Plan | null = before_json ? JSON.parse(before_json) : null;
    const after: Plan | null = after_json ? JSON.parse(after_json) : null;
    if (!progress || !after) return { ...entry, before, after };
    const comparable = !before || (before.mode === after.mode && before.unit === after.unit);
    return { ...entry, title: after.title, previous: before?.current ?? 0, current: after.current,
      delta: comparable ? addQuantity(after.current, -(before?.current ?? 0)) : null,
      previousMinimum: before?.minimum ?? null, minimum: after.minimum ?? null,
      previousLevels: before ? before.levels ?? legacyLevels(before.minimum, before.target) : [],
      levels: after.levels ?? legacyLevels(after.minimum, after.target),
      target: after.target, unit: after.unit, mode: after.mode, version: after.version,
      steps: after.steps, previousSteps: before?.steps ?? [] };
  });
}

function describe(plan: Plan, today: string) {
  return { ...plan, ...levelProgress(plan), status: planStatus(plan, today), percent: percent(plan.current / plan.target) };
}

function summary(plans: Plan[], today: string) {
  const count = (status: string) => plans.filter(p => matchesStatus(p, status, today)).length;
  const groups = new Map<string, Plan[]>();
  for (const p of plans) {
    if (!groups.has(p.category)) groups.set(p.category, []);
    groups.get(p.category)!.push(p);
  }
  return {
    today, ...planTotals(plans), open: count("open"), overdue: count("overdue"), upcoming: count("upcoming"),
    categories: Array.from(groups, ([category, group]) => ({ category, ...planTotals(group) })),
  };
}

export function readPlans(path: string[], query: URLSearchParams, today: string) {
  const [resource, action] = path;
  if (path.length === 1 && (resource === "changes" || resource === "progress")) {
    return history(query, undefined, resource === "progress");
  }
  if (path.length && /^[1-9]\d*$/.test(resource)) {
    const id = integer(Number(resource), "id");
    if (path.length === 2 && (action === "changes" || action === "progress")) return history(query, id, action === "progress");
    if (path.length !== 1) throw new PlanError("接口不存在", 404);
    parameters(query, []);
    return describe(getPlan(id), today);
  }
  const totals = path.length === 1 && resource === "summary";
  if (path.length && !totals) throw new PlanError("接口不存在", 404);
  const { start, end } = parameters(query, ["period", "category", "status", "date", "startDate", "endDate", "q"]);
  const period = query.get("period"), date = query.get("date"), category = query.get("category");
  const status = query.get("status") ?? "all";
  const q = query.get("q")?.trim().toLowerCase();
  if (period !== null && !isPeriod(period)) throw new PlanError("无效的计划周期");
  if (date !== null && (!isDate(date) || start || end)) throw new PlanError("请单独使用 date 或起止日期");
  if (!["all", "open", "minimum", "done", "overdue", "upcoming"].includes(status)) throw new PlanError("无效的状态");
  const plans = listPlans(null, today).filter(p =>
    (period === null || p.period === period) && (category === null || p.category === category) &&
    (!date || (p.start <= date && p.end >= date)) && (!start || p.end >= start) && (!end || p.start <= end) &&
    (!q || p.title.toLowerCase().includes(q)) && matchesStatus(p, status, today));
  return totals ? summary(plans, today) : plans.map(p => describe(p, today));
}
