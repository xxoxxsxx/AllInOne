import { lstat } from "node:fs/promises";
import path from "node:path";
import { getChannelsDb, loadChannelConfig } from "../channels/center";
import { enabledChannels, sendChannel } from "../../modules/stocks/notify";

// 备份可能正因链接检查失败而告警。打开渠道库（含旧配置迁移）前也要检查路径。
async function safeDatabase(root: string, folder: string, name: string) {
  const dir = path.join(root, folder);
  const file = path.join(dir, name);
  try {
    if (!(await lstat(dir)).isDirectory()) throw new Error("渠道目录不可用");
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const info = await lstat(file + suffix).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!info && !suffix) return false;
      if (info && (!info.isFile() || info.nlink !== 1)) throw new Error("渠道文件不可用");
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function settings(root: string) {
  if (!await safeDatabase(root, "channels", "channels.db")) return null;
  const db = getChannelsDb();
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='backup_alert'").get()) return null;
  return db;
}

export async function alertsEnabled(root: string) {
  return (await settings(root))?.prepare("SELECT enabled FROM backup_alert WHERE id=1").pluck().get() === 1;
}

async function channels(root: string) {
  await safeDatabase(root, "documents", "documents.db");
  await safeDatabase(root, "tickersentry", "ticker.db");
  return loadChannelConfig();
}

export async function configureAlerts(root: string, enabled: boolean) {
  if (!await safeDatabase(root, "channels", "channels.db")) return false;
  if (enabled) {
    const config = await channels(root);
    if (!config || !enabledChannels(config).length) return false;
  }
  const db = getChannelsDb();
  db.exec(`CREATE TABLE IF NOT EXISTS backup_alert (
    id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT 0
  )`);
  db.prepare(`INSERT INTO backup_alert(id,enabled) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled`).run(Number(enabled));
  return true;
}

export async function reportBackup(root: string, success: boolean) {
  const db = await settings(root);
  if (!db) return;
  if (success) {
    db.prepare("UPDATE backup_alert SET notified=0 WHERE notified=1").run();
    return;
  }
  if (!db.prepare("SELECT 1 FROM backup_alert WHERE enabled=1 AND notified=0").get()) return;
  const config = await channels(root);
  if (!config) return;
  const names = enabledChannels(config);
  // 先原子占位，避免并发、重启或网络超时导致重复投递。明确全部失败时允许下次重试。
  if (!names.length || !db.prepare("UPDATE backup_alert SET notified=1 WHERE enabled=1 AND notified=0").run().changes) return;
  const results = await Promise.allSettled(names.map(name => sendChannel(config, name,
    "自动告警 · 备份失败", "未能发布新的备份，请检查备份设置、存储空间和服务状态。")));
  if (results.every(result => result.status === "fulfilled" && result.value.status === "失败")) {
    db.prepare("UPDATE backup_alert SET notified=0").run();
  }
}
