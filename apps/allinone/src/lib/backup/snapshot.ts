import { createHash } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, open, opendir, rm } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import Database from "better-sqlite3";

const database = /\.(?:db|sqlite3?)$/i;
const sidecar = /\.(?:db|sqlite3?)-(?:wal|shm|journal)$/i;
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW;

// 逐目录、逐文件处理。拒绝链接和特殊文件，避免静默漏备份或读到卷外内容。
async function* files(root: string, ancestors: Set<string>, dir = ""): AsyncGenerator<{ name: string; size: number }> {
  // 数据卷及还原演练目录在运行时挂载，打包时不要跟踪本地目录。
  const current = path.join(/* turbopackIgnore: true */ root, dir);
  const info = await lstat(current);
  const identity = `${info.dev}:${info.ino}`;
  if (!info.isDirectory() || ancestors.has(identity)) throw new Error(`拒绝目录链接或循环挂载 ${current}`);
  ancestors.add(identity);
  for await (const entry of await opendir(current)) {
    const name = path.join(dir, entry.name);
    if (sidecar.test(name) && entry.isFile()) continue;
    const stat = await lstat(path.join(/* turbopackIgnore: true */ root, name));
    if (/[\r\n\\]/.test(name)) throw new Error(`不支持的校验清单路径 ${name}`);
    if (stat.isDirectory()) {
      yield* files(root, ancestors, name);
    } else if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(`拒绝链接或特殊文件 ${name}`);
    } else {
      yield { name, size: stat.size };
    }
  }
  ancestors.delete(identity);
}

const modules = new Map([
  ["cdk", "CDK 台账"], ["funding", "券商入金"], ["tickersentry", "股票提醒"],
  ["travel", "旅行攻略"], ["filmlog", "胶卷日志"], ["reminders", "提醒事项"],
  ["documents", "证件夹"], ["channels", "推送渠道"], ["plans", "年度计划"],
]);

// 只汇总可备份文件的元数据，不打开数据库，也不将未知目录名返回给页面。
export async function diskUsage(root: string, excluded: { dev: number; ino: number }[]) {
  const rows = new Map<string, { label: string; data: number; attachments: number }>();
  let bytes = 0;
  for await (const { name, size } of files(root, new Set(excluded.map(s => `${s.dev}:${s.ino}`)))) {
    const [module, folder] = name.split(path.sep);
    const label = modules.get(module) ?? "其他";
    const row = rows.get(label) ?? { label, data: 0, attachments: 0 };
    if (["attachments", "photos", "files"].includes(folder)) row.attachments += size;
    else row.data += size;
    rows.set(label, row);
    bytes += size;
  }
  return { bytes, rows: [...rows.values()].sort((a, b) => b.data + b.attachments - a.data - a.attachments) };
}

async function sqliteSnapshot(src: string, dest: string) {
  // SQLite 会自行打开这些文件，不能依赖目录遍历的先后顺序检查链接。
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const stat = await lstat(src + suffix).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error(`拒绝 SQLite 辅助文件链接 ${src + suffix}`);
  }
  const db = new Database(src, { readonly: true, fileMustExist: true });
  try {
    if (!db.pragma("page_count", { simple: true })) throw new Error(`SQLite 库为空 ${src}`);
    const deadline = Date.now() + 30 * 60_000;
    await db.backup(dest, {
      progress() {
        if (Date.now() > deadline) throw new Error(`SQLite 快照超时 ${src}`);
        return 100;
      },
    });
  } finally {
    db.close();
  }
}

// 附件在复制时计算源摘要，恢复后重新从磁盘读取并比对。
async function digest(src: string, dest?: string) {
  const file = await open(src, readFlags);
  try {
    const before = await file.stat();
    const hash = createHash("sha256");
    const stream = file.createReadStream({ autoClose: false });
    if (dest) {
      stream.on("data", chunk => hash.update(chunk));
      await pipeline(stream, createWriteStream(dest, { flags: "wx", mode: 0o600 }));
    } else {
      for await (const chunk of stream) hash.update(chunk);
    }
    const after = await file.stat();
    if (before.size !== after.size || before.ctimeMs !== after.ctimeMs) throw new Error(`复制期间文件变化 ${src}`);
    return hash.digest("hex");
  } finally {
    await file.close();
  }
}

export async function capture(source: string, stage: string, backup: { dev: number; ino: number }) {
  const manifest = await open(path.join(stage, "SHA256SUMS"), "wx", 0o600);
  let count = 0;
  let databases = 0;
  try {
    // 先固定数据库版本，再收集附件。若并发删除了仍被引用的附件，恢复检查会失败。
    for (const isDb of [true, false]) {
      for await (const { name } of files(source, new Set([`${backup.dev}:${backup.ino}`]))) {
        if (database.test(name) !== isDb) continue;
        const src = path.join(source, name);
        const dest = path.join(stage, "data", name);
        await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
        try {
          if (isDb) {
            await sqliteSnapshot(src, dest);
            databases++;
          }
          const hash = isDb ? await digest(dest) : await digest(src, dest);
          await manifest.writeFile(`${hash}  data/${name}\n`);
          count++;
        } catch (cause) {
          throw new Error(`备份文件失败 ${name}`, { cause });
        }
      }
    }
    if (!databases) throw new Error("未发现 SQLite 数据库，拒绝发布空备份");
    return { count, databases };
  } finally {
    await manifest.close();
  }
}

const attachments = new Map([
  ["documents/documents.db", ["document_files", "'files/' || file"]],
  ["travel/travel.db", ["place_photos", "'photos/' || file"]],
  ["reminders/reminders.db", ["reminder_images", "'attachments/' || reminder_id || '/' || stored_name"]],
  ["filmlog/filmlog.db", ["film_images", "'attachments/' || roll_id || '/' || stored_name"]],
]);

async function checkDatabase(root: string, name: string) {
  const file = path.join(/* turbopackIgnore: true */ root, name);
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const result = db.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(`SQLite 完整性检查失败 ${name} ${result}`);
    const spec = attachments.get(name);
    if (!spec) return;
    const [table, expression] = spec;
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) return;
    for (const relative of db.prepare(`SELECT ${expression} FROM ${table}`).pluck().iterate()) {
      if (typeof relative !== "string" || path.normalize(relative) !== relative || path.isAbsolute(relative) || relative.startsWith("../")) {
        throw new Error(`无效附件路径 ${name}`);
      }
      if (!(await lstat(path.join(path.dirname(file), relative))).isFile()) throw new Error(`附件无效 ${relative}`);
    }
  } finally {
    db.close();
  }
}

// 仅在本次新建的隔离目录里演练，绝不打开生产库做恢复。
export async function verifyRestore(stage: string, expected: { count: number; databases: number }) {
  if (!(await lstat(stage)).isDirectory()) throw new Error("拒绝恢复目录链接");
  let stagedCount = 0;
  for await (const _ of files(path.join(stage, "data"), new Set())) stagedCount++;
  if (stagedCount !== expected.count) throw new Error("备份文件数量不符");
  const isolated = await mkdtemp(path.join(stage, ".restore-"));
  try {
    await restoreFiles(stage, isolated, expected);
  } finally {
    await rm(isolated, { recursive: true });
  }
}

async function restoreFiles(stage: string, isolated: string, expected: { count: number; databases: number }) {
  const manifest = await open(path.join(stage, "SHA256SUMS"), readFlags);
  let count = 0;
  let databases = 0;
  try {
    const lines = createInterface({ input: manifest.createReadStream(), crlfDelay: Infinity });
    for await (const line of lines) {
      const match = /^([a-f0-9]{64})  data\/(.+)$/.exec(line);
      if (!match || match[2].split("/").some(part => !part || part === "." || part === "..")) throw new Error("校验清单路径无效");
      const [, hash, name] = match;
      const dest = path.join(isolated, name);
      await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
      if (await digest(path.join(stage, "data", name), dest) !== hash || await digest(dest) !== hash) {
        throw new Error(`SHA-256 校验失败 ${name}`);
      }
      count++;
    }
    for await (const { name } of files(isolated, new Set())) {
      if (database.test(name)) {
        await checkDatabase(isolated, name);
        databases++;
      }
    }
    if (count !== expected.count || databases !== expected.databases) throw new Error("恢复文件数量不符");
  } finally {
    await manifest.close();
  }
}
