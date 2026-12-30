import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./data-dir";
import { businessDate } from "./funding/dates";
import { isDate, isPeriod, periodRange, type Level, type Range } from "./plan-period";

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
  minimum: number | null;
  levels: Level[];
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
    current REAL NOT NULL, target REAL NOT NULL, minimum REAL, levels TEXT NOT NULL DEFAULT '[]', unit TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS plan_changes (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL,
    action TEXT NOT NULL, source TEXT NOT NULL, recorded_at TEXT NOT NULL,
    occurred_on TEXT NOT NULL, memo TEXT NOT NULL, progress INTEGER NOT NULL,
    before_json TEXT, after_json TEXT
  );
  CREATE INDEX IF NOT EXISTS plan_history ON plan_changes(plan_id, sequence);
  CREATE TABLE IF NOT EXISTS plan_requests (
    key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL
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
    if (!columns.some(column => column.name === "levels")) {
      connection.exec("ALTER TABLE plans ADD COLUMN levels TEXT NOT NULL DEFAULT '[]'");
    }
    if (!columns.some(column => column.name === "minimum")) {
      connection.exec("ALTER TABLE plans ADD COLUMN minimum REAL");
      // 旧接口只能把最低目标单独放在备注首行。只转换明确带单位的整行，保留其余备注。
      const rows = connection.prepare(`${selectPlan} WHERE mode='number' AND note LIKE '最低目标：%'`).all() as PlanRow[];
      for (const row of rows) {
        const line = /^最低目标：(\d+(?:\.\d+)?) ([^\r\n]+)\r?\n/.exec(row.note);
        if (!line || line[2] !== row.unit) continue;
        const minimum = Number(line[1]);
        if (!(minimum > 0 && minimum < row.target)) continue;
        const before = parsePlan(row);
        const after = { ...before, minimum, levels: legacyLevels(minimum, row.target), note: row.note.slice(line[0].length), version: row.version + 1 };
        connection.prepare("UPDATE plans SET minimum=?, note=?, version=? WHERE id=?")
          .run(minimum, after.note, after.version, row.id);
        record(connection, before, after, { source: "migration", memo: "将备注首行的最低目标转为分级目标" });
      }
    }
  }).immediate();
  db = connection;
  return db;
}

const selectPlan = `SELECT id,version,period,start_date AS start,end_date AS "end",title,category,due,note,mode,steps,current,target,minimum,levels,unit FROM plans`;
type PlanRow = Omit<Plan, "steps" | "levels"> & { steps: string; levels: string };

export function legacyLevels(minimum: number | null, target: number): Level[] {
  return minimum == null ? [] : [{ name: "最低目标", value: minimum }, { name: "最终目标", value: target }];
}

function parsePlan(row: PlanRow): Plan {
  const levels: Level[] = JSON.parse(row.levels);
  return { ...row, steps: JSON.parse(row.steps), levels: levels.length ? levels : legacyLevels(row.minimum, row.target) };
}

export function getPlan(id: number) {
  const row = plansDB().prepare(`${selectPlan} WHERE id = ?`).get(id) as PlanRow | undefined;
  if (!row) throw new PlanError("计划不存在", 404);
  return parsePlan(row);
}

export function listPlans(range: Range | null, today: string) {
  const rows = plansDB().prepare(`${selectPlan} WHERE (@period IS NULL OR (period = @period AND (period = 'custom' OR start_date = @start)))
    ORDER BY CASE WHEN end_date < @today THEN 2 WHEN start_date > @today THEN 1 ELSE 0 END,
      CASE WHEN end_date < @today THEN end_date END DESC, coalesce(nullif(due, ''), end_date), id DESC`)
    .all({ period: range?.period ?? null, start: range?.start ?? null, today }) as PlanRow[];
  return rows.map(parsePlan);
}

export class PlanError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

function text(value: string, limit: number, field: string) {
  if (typeof value !== "string" || value.trim().length > limit) throw new PlanError(`${field}最多填写 ${limit} 个字`);
  return value.trim();
}

function checkVersion(changes: number) {
  if (!changes) throw new PlanError("计划版本已变化，请重新读取后再提交", 409);
}

export function validateLevels(input: unknown, mode: Plan["mode"]): Level[] {
  if (!Array.isArray(input) || input.length === 1) throw new PlanError("请至少设置两档，或清空分级");
  const names = new Set<string>();
  let previous = 0;
  return input.map((level, i) => {
    if (!level || typeof level !== "object" || Object.keys(level).some(k => k !== "name" && k !== "value")) {
      throw new PlanError(`第 ${i + 1} 档只接受名称和数值`);
    }
    const name = text(level.name, 24, "档位名称");
    if (!name || names.has(name)) throw new PlanError("档位名称不能为空或重复");
    names.add(name);
    const value = level.value;
    if (!Number.isFinite(value) || value <= previous) throw new PlanError(`第 ${i + 1} 档必须大于 ${previous}，请按数值从小到大填写`);
    if (mode === "steps" && !Number.isInteger(value)) throw new PlanError("步骤档位必须是整数");
    previous = value;
    return { name, value };
  });
}

function writePlan(plan: Plan) {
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
  const levels = validateLevels(plan.levels, mode);
  if (levels.length && levels.at(-1)!.value !== target) {
    throw new PlanError(mode === "steps" ? "最高档须等于全部步骤数" : "最高档须等于最终目标");
  }
  // 旧接口和首页待办继续使用第一档，统一从档位推导。
  const minimum = levels[0]?.value ?? null;
  const values = {
    year: Number(start.slice(0, 4)), period, start, end, title, category: text(plan.category, 24, "分类"), due, note: text(plan.note, 2000, "备注"),
    mode, steps: JSON.stringify(steps), current, target, minimum, levels: JSON.stringify(levels), unit: mode === "number" ? text(plan.unit, 12, "单位") : "",
  };
  if (id === 0) {
    const result = plansDB().prepare(`INSERT INTO plans (year,period,start_date,end_date,title,category,due,note,mode,steps,current,target,minimum,levels,unit)
      VALUES (@year,@period,@start,@end,@title,@category,@due,@note,@mode,@steps,@current,@target,@minimum,@levels,@unit)`).run(values);
    return Number(result.lastInsertRowid);
  } else {
    const result = plansDB().prepare(`UPDATE plans SET year=@year, period=@period, start_date=@start, end_date=@end,
      title=@title, category=@category, due=@due, note=@note,
      mode=@mode, steps=@steps, current=@current, target=@target, minimum=@minimum, levels=@levels, unit=@unit, version=version+1
      WHERE id=@id AND version=@version`).run({ ...values, id, version });
    checkVersion(result.changes);
    return id;
  }
}

// 进度累计和流水差值按输入的小数位取整，避免 100.1 - 100 显示为 0.09999999999999432。
export function addQuantity(a: number, b: number) {
  function places(n: number) {
    const [num, exponent] = String(n).split("e");
    return (num.split(".")[1]?.length ?? 0) - Number(exponent ?? 0);
  }
  const digits = Math.max(0, places(a), places(b));
  return digits > 100 ? a + b : Number((a + b).toFixed(digits));
}

export type ChangeInfo = { source: string; memo?: string; occurredOn?: string };

// 进度流水是操作记录的子集。保留原始快照，删除目标或修改单位后仍可复盘。
function record(connection: Database.Database, before: Plan | null, after: Plan | null, info: ChangeInfo) {
  const at = new Date().toISOString();
  const stepChanged = after && JSON.stringify(before?.steps ?? []) !== JSON.stringify(after.steps);
  const progress = after && (before ? stepChanged || before.current !== after.current || before.target !== after.target ||
    JSON.stringify(before.levels) !== JSON.stringify(after.levels) || before.unit !== after.unit || before.mode !== after.mode : after.current > 0);
  const action = !after ? "delete" : !before ? "create" : stepChanged ? "steps" : progress ? "progress" : "update";
  connection.prepare(`INSERT INTO plan_changes
    (plan_id,action,source,recorded_at,occurred_on,memo,progress,before_json,after_json)
    VALUES (?,?,?,?,?,?,?,?,?)`).run((after ?? before)!.id, action, info.source, at,
      info.occurredOn ?? businessDate(at), info.memo ?? "", Number(Boolean(progress)),
      before && JSON.stringify(before), after && JSON.stringify(after));
}

export function savePlan(plan: Plan, info: ChangeInfo = { source: "web" }) {
  return plansDB().transaction(() => {
    const before = plan.id === 0 ? null : getPlan(plan.id);
    const saved = getPlan(writePlan(plan));
    record(plansDB(), before, saved, info);
    return saved;
  }).immediate();
}

export function deletePlan(id: number, version: number, info: ChangeInfo = { source: "web" }) {
  plansDB().transaction(() => {
    const before = getPlan(id);
    checkVersion(plansDB().prepare("DELETE FROM plans WHERE id=? AND version=?").run(id, version).changes);
    record(plansDB(), before, null, info);
  }).immediate();
}
