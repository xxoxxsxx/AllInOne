import { isDate, isPeriod, periodRange, type Level } from "../plan-period";
import { addQuantity, deletePlan, getPlan, legacyLevels, PlanError, savePlan, validateLevels, type ChangeInfo, type Plan } from "../plans";

type Body = Record<string, unknown>;

export function object(value: unknown): Body {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanError("请传入 JSON 对象");
  return value as Body;
}

export function fields(body: Body, allowed: string[]) {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new PlanError(`不支持的字段 ${key}`);
  }
}

export function integer(value: unknown, name: string, min = 1, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new PlanError(`${name} 必须是有效整数`);
  }
  return value;
}

function parseStep(input: unknown) {
  const step = object(input);
  fields(step, ["text", "done"]);
  if (typeof step.text !== "string" || !step.text.trim()) throw new PlanError("步骤内容不能为空");
  if (step.done !== undefined && typeof step.done !== "boolean") throw new PlanError("done 必须是布尔值");
  return { text: step.text, done: step.done === true };
}

function withTarget(levels: Level[], target: number) {
  return levels.map((level, i) => i === levels.length - 1 ? { ...level, value: target } : level);
}

function edit(body: Body, today: string, old?: Plan): Plan {
  fields(body, ["title", "category", "note", "period", "date", "start", "end", "due", "mode", "steps", "current", "target", "minimum", "levels", "unit"]);
  if (!Object.keys(body).length) throw new PlanError("请提供计划字段");
  const period = body.period === undefined ? old?.period ?? "month" : body.period;
  if (!isPeriod(period)) throw new PlanError("无效的计划周期");
  const custom = period === "custom";
  if (custom ? "date" in body : "start" in body || "end" in body) throw new PlanError("自定义周期使用 start 和 end，其他周期使用 date");
  const anchor = custom ? body.start : body.date;
  const date = anchor === undefined ? old?.start ?? (custom ? undefined : today) : anchor;
  const end = body.end === undefined ? old?.end : body.end;
  if (!isDate(date) || (custom && !isDate(end))) throw new PlanError("请提供有效的周期日期 YYYY-MM-DD");
  const range = periodRange(period, date, isDate(end) ? end : undefined);
  const mode = body.mode === undefined ? old?.mode ?? "steps" : body.mode;
  if (mode !== "steps" && mode !== "number") throw new PlanError("mode 必须为 steps 或 number");
  if (mode === "number" && "steps" in body) throw new PlanError("数量计划不能设置步骤");
  if (mode === "steps" && ("target" in body || "unit" in body)) throw new PlanError("步骤计划不能设置目标值或单位");
  const existing = old?.mode === mode ? old : undefined;
  if ("minimum" in body && "levels" in body) throw new PlanError("minimum 与 levels 不能同时设置");
  if (body.steps !== undefined && !Array.isArray(body.steps)) throw new PlanError("steps 必须是数组");
  const steps = body.steps === undefined ? existing?.steps ?? [] : body.steps.map(parseStep);
  const current = body.current === undefined ? (body.steps === undefined ? existing?.current ?? 0 : 0) : body.current;
  if (mode === "steps" && (steps.length ? "current" in body : current !== 0 && current !== 1)) {
    throw new PlanError("有步骤时自动计算进度，无步骤时 current 只能为 0 或 1");
  }
  const supplied = "levels" in body ? validateLevels(body.levels, mode) : undefined;
  const target = mode === "steps" ? steps.length || 1 : body.target === undefined
    ? supplied?.at(-1)?.value ?? existing?.target : body.target;
  if (typeof current !== "number" || typeof target !== "number") throw new PlanError("请提供数字进度和目标值");
  let levels = supplied ?? withTarget(existing?.levels ?? [], target);
  if ("minimum" in body) {
    if (body.minimum !== null && (mode !== "number" || typeof body.minimum !== "number")) {
      throw new PlanError("仅数量计划可设置数值型 minimum，传 null 可清除");
    }
    if (body.minimum === null) levels = [];
    else if (levels.length) levels[0] = { ...levels[0], value: body.minimum };
    else levels = legacyLevels(body.minimum, target);
  }
  const due = old && old.due !== old.end ? old.due : range.end;
  function text(key: string, fallback = "") {
    const value = body[key];
    if (value === undefined) return fallback;
    if (typeof value !== "string") throw new PlanError(`${key} 必须是字符串`);
    return value;
  }
  return {
    ...range, id: old?.id ?? 0, version: old?.version ?? 0, mode, steps, current, levels,
    minimum: levels[0]?.value ?? null, target, unit: text("unit", existing?.unit),
    title: text("title", old?.title), category: text("category", old?.category), note: text("note", old?.note), due: text("due", due),
  };
}

function progress(plan: Plan, body: Body) {
  fields(body, ["delta", "current"]);
  if (plan.steps.length) throw new PlanError("请通过 steps 接口更新清单进度");
  if (("delta" in body) === ("current" in body)) throw new PlanError("delta 和 current 必须且只能传一个");
  let current = body.current;
  if ("delta" in body) {
    if (typeof body.delta !== "number" || !Number.isFinite(body.delta)) throw new PlanError("delta 必须为数字");
    current = addQuantity(plan.current, body.delta);
  }
  if (typeof current !== "number" || (plan.mode === "steps" && current !== 0 && current !== 1)) {
    throw new PlanError("数量须为数字，未拆分步骤的目标仅支持 0 或 1");
  }
  if (current === plan.current) throw new PlanError("进度没有变化");
  return { ...plan, current };
}

function changeStep(plan: Plan, body: Body) {
  if (plan.mode !== "steps") throw new PlanError("只有步骤计划可修改清单");
  const steps = [...plan.steps];
  if ("index" in body) {
    fields(body, ["index", "done", "text"]);
    const index = integer(body.index, "index", 0, steps.length - 1);
    if (!("done" in body || "text" in body)) throw new PlanError("请提供 done 或 text");
    const { index: _, ...patch } = body;
    steps[index] = parseStep({ ...steps[index], ...patch });
  } else {
    steps.push(parseStep(body));
  }
  return { ...plan, steps, levels: withTarget(plan.levels, steps.length) };
}

function mutate(operation: Body, source: string, today: string) {
  const { action, id, version, memo = "", occurredOn, ...body } = operation;
  if (typeof memo !== "string" || memo.length > 500) throw new PlanError("流水备注 memo 最多 500 字");
  if (occurredOn !== undefined && !isDate(occurredOn)) throw new PlanError("occurredOn 需要有效日期");
  const info: ChangeInfo = { source, memo: memo.trim(), occurredOn };
  if (action === "create") {
    if (id !== undefined || version !== undefined) throw new PlanError("新建时不能指定 id 或 version");
    return savePlan(edit(body, today), info);
  }
  const planId = integer(id, "id");
  const expected = integer(version, "version");
  if (action === "delete") {
    fields(body, []);
    deletePlan(planId, expected, info);
    return { id: planId, deleted: true };
  }
  const old = getPlan(planId);
  if (old.version !== expected) throw new PlanError("计划版本已变化，请重新读取后再提交", 409);
  switch (action) {
    case "update": return savePlan(edit(body, today, old), info);
    case "progress": return savePlan(progress(old, body), info);
    case "steps": return savePlan(changeStep(old, body), info);
    default: throw new PlanError("无效的批量操作类型");
  }
}

export function writePlans(action: string, id: number | undefined, body: Body, source: string, today: string) {
  if (action !== "batch") {
    if ("action" in body || "id" in body) throw new PlanError("单条操作通过 URL 指定目标和动作");
    return mutate({ ...body, action, id }, source, today);
  }
  fields(body, ["items"]);
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) {
    throw new PlanError("items 须包含 1 至 100 项操作");
  }
  return body.items.map((item, i) => {
    try { return mutate({ action: "create", ...object(item) }, source, today); }
    catch (error) {
      if (error instanceof PlanError) throw new PlanError(`items[${i}] ${error.message}`, error.status);
      throw error;
    }
  });
}
