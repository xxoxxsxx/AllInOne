import { revalidatePath } from "next/cache";
import { businessDate } from "../funding/dates";
import { PlanError, plansDB } from "../plans";
import { integer, object, writePlans } from "./mutations";
import { readPlans } from "./queries";

function json(data: unknown, status = 200, replay = false) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (replay) headers.set("Idempotency-Replayed", "true");
  return Response.json(data, { status, headers });
}

function route(method: string, path: string[]) {
  if (method === "POST" && !path.length) return { action: "create" };
  if (method === "POST" && path.length === 1 && path[0] === "batch") return { action: "batch" };
  if (/^[1-9]\d*$/.test(path[0])) {
    const id = integer(Number(path[0]), "id");
    if (path.length === 1 && method === "PATCH") return { action: "update", id };
    if (path.length === 1 && method === "DELETE") return { action: "delete", id };
    if (path.length === 2 && method === "POST" && (path[1] === "steps" || path[1] === "progress")) return { action: path[1], id };
  }
  throw new PlanError("接口不存在", 404);
}

function checkOrigin(request: Request) {
  const headers = request.headers;
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  const host = headers.get("x-forwarded-host") || headers.get("host") || new URL(request.url).host;
  if (site && site !== "same-origin" && site !== "none") throw new PlanError("不允许跨站写入", 403);
  if (origin) {
    let url: URL;
    try { url = new URL(origin); } catch { throw new PlanError("无效的 Origin", 403); }
    const protocol = headers.get("x-forwarded-proto") || new URL(request.url).protocol.slice(0, -1);
    if (url.host !== host || url.protocol !== `${protocol}:`) throw new PlanError("不允许跨站写入", 403);
  }
}

async function readBody(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new PlanError("Content-Type 须为 application/json", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new PlanError("请提供 JSON 请求体");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 262144) {
        await reader.cancel();
        throw new PlanError("请求体不能超过 256 KiB", 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let data: unknown;
  try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new PlanError("无效的 JSON"); }
  return object(data);
}

// 对象字段顺序不影响重试，批次和步骤的数组顺序有意义。
function canonical(value: unknown, depth = 0): string {
  if (depth > 10) throw new PlanError("请求嵌套过深");
  if (Array.isArray(value)) return `[${value.map(v => canonical(v, depth + 1)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(object(value)[key], depth + 1)}`).join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new PlanError("数字超出范围");
  return JSON.stringify(value);
}

export async function plansRequest(request: Request, path: string[]) {
  try {
    const query = new URL(request.url).searchParams;
    const today = businessDate();
    if (request.method === "GET" || request.method === "HEAD") return json(readPlans(path, query, today));
    const { action, id } = route(request.method, path);
    if (query.size) throw new PlanError("写操作不接受查询参数");
    checkOrigin(request);
    const key = request.headers.get("Idempotency-Key")?.trim();
    const source = request.headers.get("X-Plans-Source")?.trim() ?? "api";
    if (!key || key.length > 200) throw new PlanError("请提供 1 至 200 字符的 Idempotency-Key");
    if (!source || source.length > 64) throw new PlanError("X-Plans-Source 长度应为 1 至 64 字符");
    const body = await readBody(request);
    const fingerprint = canonical([request.method, path, body, source]);
    const db = plansDB();
    // 在检查版本之前回放已提交的结果，避免删除重试变成 404 或累计两次进度。
    const result = db.transaction(() => {
      const cached = db.prepare("SELECT fingerprint,response FROM plan_requests WHERE key=?").get(key) as
        { fingerprint: string; response: string } | undefined;
      if (cached) {
        if (cached.fingerprint !== fingerprint) throw new PlanError("幂等键已用于其他请求", 409);
        return { data: JSON.parse(cached.response), replay: true };
      }
      const data = writePlans(action, id, body, source, today);
      db.prepare("INSERT INTO plan_requests (key,fingerprint,response) VALUES (?,?,?)").run(key, fingerprint, JSON.stringify(data));
      return { data, replay: false };
    }).immediate();
    if (!result.replay) {
      revalidatePath("/plans");
      revalidatePath("/");
    }
    return json(result.data, action === "create" ? 201 : 200, result.replay);
  } catch (error) {
    if (error instanceof PlanError) return json({ error: error.message }, error.status);
    console.error("计划接口调用失败", error);
    return json({ error: "服务器内部错误" }, 500);
  }
}
