// 单应用内的工具健康状态（v2：所有工具同进程，改为内省式检查）。
// - 数据库工具：检查 SQLite 表结构可读、文件和目录的写权限及写事务可用性。
// - framelab：public/framelab/index.html 存在；
// - external 工具：未监测。
// 结果内存缓存 30 秒；任何失败不抛错，返回 unknown/未监测。
import fs from "node:fs";
import Database from "better-sqlite3";
import path from "node:path";
import type { HealthState, ToolStatus } from "./types";
import { configDir } from "./tools";
import { dataDir } from "./data-dir";

export const STATUS_LABEL: Record<HealthState, string> = {
  ok: "可访问",
  unreachable: "暂不可用",
  unknown: "未知",
  unmonitored: "未监测",
};

const CHECK_INTERVAL_MS = 30_000;

interface CacheEntry {
  state: HealthState;
  reason?: ToolStatus["reason"];
  checkedAt: string;
}

const cache = new Map<string, CacheEntry>();

const stores = new Map([
  ['cdk-ledger', 'cdk/cdk.db'], ['tickersentry', 'tickersentry/ticker.db'],
  ['travel','travel/travel.db'], ['documents','documents/documents.db'], ['funding','funding/funding.db'],
  ['reminders','reminders/reminders.db'], ['filmlog','filmlog/filmlog.db'], ['plans','plans/plans.db'],
]);

export function databaseStatus(file: string): HealthState {
  let db: Database.Database | undefined;
  try {
    fs.accessSync(file, fs.constants.R_OK | fs.constants.W_OK);
    fs.accessSync(path.dirname(file), fs.constants.W_OK);
    db = new Database(file, { fileMustExist: true, timeout: 50 });
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get()) return 'unknown';
    db.exec('BEGIN IMMEDIATE; ROLLBACK');
    return 'ok';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'SQLITE_BUSY' ? 'unknown' : 'unreachable';
  } finally { db?.close(); }
}

function checkTool(id: string): ToolStatus {
  const now = new Date().toISOString();
  const data = dataDir();
  let state: HealthState;
  let reason: ToolStatus["reason"];
  const store = stores.get(id);
  if (store) {
    state = databaseStatus(path.join(/* turbopackIgnore: true */ data, store));
    reason = state === 'ok' ? undefined : 'status';
  } else if (id === "framelab") {
    const p = path.join(process.cwd(), "public", "framelab", "index.html");
    state = fs.existsSync(p) ? "ok" : "unknown";
    reason = state === "ok" ? undefined : "status";
  } else if (id === "qrlab" || id === "collage") {
    const p = path.join(process.cwd(), "public", id, "index.html");
    state = fs.existsSync(p) ? "ok" : "unknown";
    reason = state === "ok" ? undefined : "status";

  } else {
    state = "unmonitored";
    reason = "no-entry";
  }
  return { id, state, checkedAt: state === "unmonitored" ? null : now, reason };
}

export async function getStatuses(): Promise<ToolStatus[]> {
  // 从工具清单拿 id 集合（不经 tools.ts，避免与页面模块循环引用）。
  const toolsFile = path.join(configDir(), "tools.json");
  let ids: string[] = [];
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(toolsFile, "utf8"));
    if (Array.isArray(parsed)) {
      ids = parsed
        .filter((t): t is { id: string } => typeof t === "object" && t !== null && typeof (t as { id?: unknown }).id === "string")
        .map((t) => t.id);
    }
  } catch {
    return [];
  }

  const out: ToolStatus[] = [];
  for (const id of ids) {
    const cached = cache.get(id);
    if (
      cached &&
      cached.state !== "unknown" &&
      Date.now() - new Date(cached.checkedAt).getTime() < CHECK_INTERVAL_MS
    ) {
      out.push({ id, state: cached.state, checkedAt: cached.checkedAt, reason: cached.reason });
      continue;
    }
    const result = checkTool(id);
    cache.set(id, {
      state: result.state,
      reason: result.reason,
      checkedAt: result.checkedAt ?? new Date().toISOString(),
    });
    out.push(result);
  }
  return out;
}
