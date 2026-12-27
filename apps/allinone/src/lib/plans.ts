import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./data-dir";
import { isDate, isPeriod, periodRange, type Range } from "./plan-period";

export type Plan = Range & {
  id: number;
  version: number;
  title: string;
  category: string;
  due: string;
  note: string;
  mode: "steps" | "number";
  steps: { text: string; done: boolean }[];
  current: number;
  target: number;
  unit: string;
};

let db: Database.Database | undefined;
export function plansDB() {
  if (db) return db;
  const dir = path.join(/* turbopackIgnore: true */ dataDir(), "plans");
  fs.mkdirSync(dir, { recursive: true });
  const connection = new Database(path.join(dir, "plans.db"));
  connection.pragma("journal_mode = WAL");
  connection.exec(`CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL DEFAULT 1,
    year INTEGER NOT NULL, period TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
    title TEXT NOT NULL, category TEXT NOT NULL, due TEXT NOT NULL,
    note TEXT NOT NULL, mode TEXT NOT NULL, steps TEXT NOT NULL,
    current REAL NOT NULL, target REAL NOT NULL, unit TEXT NOT NULL
  )`);
  // 旧版只有 year。保留原字段和记录，补齐年度起止日期。
  connection.transaction(() => {
    const columns = connection.pragma("table_info(plans)") as { name: string }[];
    if (!columns.some(column => column.name === "period")) {
      connection.exec(`ALTER TABLE plans ADD COLUMN period TEXT NOT NULL DEFAULT 'year';
        ALTER TABLE plans ADD COLUMN start_date TEXT NOT NULL DEFAULT '';
        ALTER TABLE plans ADD COLUMN end_date TEXT NOT NULL DEFAULT '';
        UPDATE plans SET start_date = year || '-01-01', end_date = year || '-12-31'`);
    }
  }).immediate();
  db = connection;
  return db;
}

export function listPlans(range: Range | null, today: string) {
  const rows = plansDB().prepare(`SELECT id,version,period,start_date AS start,end_date AS "end",title,category,due,note,mode,steps,current,target,unit
    FROM plans WHERE (@period IS NULL OR (period = @period AND (period = 'custom' OR start_date = @start)))
    ORDER BY CASE WHEN end_date < @today THEN 2 WHEN start_date > @today THEN 1 ELSE 0 END,
      CASE WHEN end_date < @today THEN end_date END DESC, coalesce(nullif(due, ''), end_date), id DESC`)
    .all({ period: range?.period ?? null, start: range?.start ?? null, today }) as (Omit<Plan, "steps"> & { steps: string })[];
  return rows.map((row): Plan => ({ ...row, steps: JSON.parse(row.steps) }));
}

export class PlanError extends Error {}

function text(value: string, limit: number, field: string) {
  if (typeof value !== "string" || value.trim().length > limit) throw new PlanError(`${field}最多填写 ${limit} 个字`);
  return value.trim();
}

function checkVersion(changes: number) {
  if (!changes) throw new PlanError("这条计划已被修改或删除，请刷新页面后重试");
}

export function savePlan(plan: Plan) {
  const { period, start, end, mode, due, id, version } = plan;
  if (!isPeriod(period) || !isDate(start) || !isDate(end) || end < start) throw new PlanError("请选择有效的计划周期");
  const range = periodRange(period, start, end);
  if (start !== range.start || end !== range.end) throw new PlanError("日期与所选周期不符");
  const title = text(plan.title, 100, "目标");
  if (!title) throw new PlanError("请填写目标");
  if (due !== "" && (!isDate(due) || due < start || due > end)) {
    throw new PlanError("截止日期须在计划周期内");
  }
  if (mode !== "steps" && mode !== "number") throw new PlanError("请选择进度方式");
  if (!Array.isArray(plan.steps) || plan.steps.length > 100) throw new PlanError("每个目标最多添加 100 个步骤");
  const steps = mode === "steps" ? plan.steps.map(step => ({
    text: text(step.text, 200, "步骤"), done: step.done === true,
  })).filter(step => step.text) : [];
  // 清单的分子、分母只能由实际勾选情况产生，未拆分的目标可以直接勾选完成。
  let { current, target } = plan;
  if (mode === "steps") {
    target = steps.length || 1;
    current = steps.length ? steps.filter(step => step.done).length : Number(current === 1);
  }
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(current) || current < 0) {
    throw new PlanError("目标值应大于 0，已完成量不能为负数");
  }
  const values = {
    year: Number(start.slice(0, 4)), period, start, end, title, category: text(plan.category, 24, "分类"), due, note: text(plan.note, 2000, "备注"),
    mode, steps: JSON.stringify(steps), current, target, unit: mode === "number" ? text(plan.unit, 12, "单位") : "",
  };
  if (id === 0) {
    plansDB().prepare(`INSERT INTO plans (year,period,start_date,end_date,title,category,due,note,mode,steps,current,target,unit)
      VALUES (@year,@period,@start,@end,@title,@category,@due,@note,@mode,@steps,@current,@target,@unit)`).run(values);
  } else {
    const result = plansDB().prepare(`UPDATE plans SET year=@year, period=@period, start_date=@start, end_date=@end,
      title=@title, category=@category, due=@due, note=@note,
      mode=@mode, steps=@steps, current=@current, target=@target, unit=@unit, version=version+1
      WHERE id=@id AND version=@version`).run({ ...values, id, version });
    checkVersion(result.changes);
  }
}

export function deletePlan(id: number, version: number) {
  checkVersion(plansDB().prepare("DELETE FROM plans WHERE id=? AND version=?").run(id, version).changes);
}
