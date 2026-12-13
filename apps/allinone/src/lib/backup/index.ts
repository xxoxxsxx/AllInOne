import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, opendir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../data-dir";
import { recordJob } from "../scheduler-health";
import { capture, verifyRestore } from "./snapshot";

export interface BackupOptions {
  dataDir: string;
  backupDir: string;
  keep?: number;
}

const defaultKeep = 7;
const backupName = /^allinone-(\d{13})-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

type Identity = { dev: number; ino: number };

async function directory(root: string, source?: Identity) {
  let current = path.parse(root).root;
  for (const part of root.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (source) {
      await mkdir(current, { mode: 0o700 }).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "EEXIST") throw e;
      });
    }
    const info = await lstat(current);
    if (!info.isDirectory()) throw new Error(`目录不存在或为链接 ${current}`);
    if (source && source.dev === info.dev && source.ino === info.ino) throw new Error("数据卷与备份卷重叠");
  }
  return lstat(root);
}

async function roots(options: BackupOptions) {
  const source = path.resolve(options.dataDir);
  const target = path.resolve(options.backupDir);
  const keep = options.keep ?? defaultKeep;
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw new Error("BACKUP_KEEP 必须是 1 至 365 的整数");
  if (!options.dataDir.trim() || !options.backupDir.trim() || source === target ||
      source.startsWith(target + path.sep) || target.startsWith(source + path.sep) ||
      source === path.parse(source).root || target === path.parse(target).root) {
    throw new Error("数据目录与备份目录必须独立，不能重叠");
  }
  const src = await directory(source);
  const dest = await directory(target, src);
  return { source, src, target, dest, keep };
}

// 只管理本程序发布的目录，校验与目录名绑定的成功标记。忽略临时目录、链接和无关文件。
async function* completed(target: string, src: Identity) {
  for await (const entry of await opendir(target)) {
    const match = backupName.exec(entry.name);
    if (!entry.isDirectory() || !match || Number(match[1]) > Date.now()) continue;
    const dir = path.join(target, entry.name);
    const marker = path.join(dir, "SUCCESS");
    try {
      if (!(await lstat(dir)).isDirectory()) continue;
      const data = await lstat(path.join(dir, "data"));
      if (!data.isDirectory() || (src.dev === data.dev && src.ino === data.ino)) continue;
      if (!(await lstat(path.join(dir, "SHA256SUMS"))).isFile()) continue;
      const stat = await lstat(marker);
      if (!stat.isFile() || stat.size !== entry.name.length) continue;
      const file = await open(marker, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        if (await file.readFile("utf8") !== entry.name) continue;
      } finally {
        await file.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    yield entry.name;
  }
}

async function prune(target: string, current: string, keep: number, src: Identity) {
  const retained: string[] = [];
  for await (const name of completed(target, src)) {
    if (name === current || name > current) continue;
    retained.push(name);
    retained.sort();
    if (retained.length >= keep) await rm(path.join(target, retained.shift()!), { recursive: true });
  }
}

let running = false;

/** 手动运行时始终创建新快照。调度器可传入最小间隔，重启后复用磁盘上的成功时间。 */
export async function runBackup(options: BackupOptions, minIntervalMs = 0) {
  if (running) throw new Error("备份正在运行");
  running = true;
  try {
    const { source, src, target, dest, keep } = await roots(options);
    if (minIntervalMs > 0) {
      for await (const name of completed(target, src)) {
        if (Date.now() - Number(backupName.exec(name)![1]) < minIntervalMs) return null;
      }
    }
    const stage = await mkdtemp(path.join(target, ".pending-"));
    let published = false;
    try {
      const totals = await capture(source, stage, dest);
      await verifyRestore(stage, totals);
      const name = `allinone-${Date.now()}-${randomUUID()}`;
      await writeFile(path.join(stage, "SUCCESS"), name, { flag: "wx", mode: 0o600 });
      const directory = path.join(target, name);
      await rename(stage, directory);
      published = true;
      try {
        await prune(target, name, keep, src);
      } catch (error) {
        console.error("[backup] 已发布，清理旧备份失败", error);
      }
      return { directory, ...totals };
    } finally {
      if (!published) await rm(stage, { recursive: true, force: true }).catch(error => console.error("[backup] 清理临时目录失败", stage, error));
    }
  } finally {
    running = false;
  }
}

let timer: NodeJS.Timeout | undefined;

export function startBackupScheduler() {
  const backupDir = process.env.BACKUP_DIR?.trim();
  if (timer || !backupDir || process.env.DISABLE_SCHEDULER === "1") return;
  const options = { dataDir: dataDir(), backupDir, keep: Number(process.env.BACKUP_KEEP ?? defaultKeep) };
  const hours = Number(process.env.BACKUP_INTERVAL_HOURS ?? 24);
  if (!Number.isInteger(hours) || hours < 1 || hours > 8760) throw new Error("BACKUP_INTERVAL_HOURS 必须是 1 至 8760 的整数");
  const tick = async () => {
    if (running || process.env.DISABLE_SCHEDULER === "1") return;
    try {
      const result = await runBackup(options, hours * 3_600_000);
      recordJob('backup', result ? '恢复校验通过' : '未到备份时间');
      if (result) console.info("[backup] 恢复验证通过，已发布", result);
    } catch (error) {
      recordJob('backup', '执行失败');
      console.error("[backup] 自动备份失败", error);
    }
  };
  recordJob('backup', '已启动');
  timer = setInterval(tick, 15 * 60_000);
  timer.unref();
  void tick();
}
