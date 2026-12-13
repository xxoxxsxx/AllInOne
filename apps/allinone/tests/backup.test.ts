import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import Database from "better-sqlite3";
import { runBackup, startBackupScheduler } from "../src/lib/backup";
import { verifyRestore } from "../src/lib/backup/snapshot";

function fixture(t: TestContext) {
  const root = mkdtempSync(path.join(realpathSync(os.tmpdir()), "aio-backup-"));
  const dataDir = path.join(root, "data");
  const backupDir = path.join(root, "copies");
  const options = { dataDir, backupDir, keep: 1 };
  mkdirSync(path.join(dataDir, "documents"), { recursive: true });
  const db = new Database(path.join(dataDir, "documents/documents.db"));
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  db.pragma("journal_mode = WAL");
  db.pragma("wal_autocheckpoint = 0");
  db.exec("CREATE TABLE document_files(file TEXT); INSERT INTO document_files VALUES ('a.pdf')");
  function put(name: string, contents: string | Buffer) {
    const file = path.join(dataDir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
  put("documents/files/a.pdf", "document");
  return { root, options, dataDir, backupDir, db, put };
}

test("在线 WAL 快照包含已提交记录、各模块附件和配置，清单可检出损坏", async t => {
  const { dataDir, options, put, db } = fixture(t);
  assert.ok(existsSync(path.join(dataDir, "documents/documents.db-wal")));
  const names = ["travel/photos/a.png", "reminders/attachments/1/b.jpg", "filmlog/attachments/7/c.webp", "channels/.config", "other/空 格.txt"];
  for (const name of names) put(name, name);
  put("other/large", Buffer.alloc(1024 * 1024 + 17, 0xa5));
  const other = new Database(path.join(dataDir, "other/test.sqlite3"));
  other.exec("CREATE TABLE test(id INTEGER)");
  other.close();
  db.exec("BEGIN; INSERT INTO document_files VALUES ('uncommitted')");
  const result = await runBackup(options);
  assert.ok(result);
  assert.equal(result.databases, 2);
  const copy = path.join(result.directory, "data");
  assert.deepEqual(readdirSync(result.directory).sort(), ["SHA256SUMS", "SUCCESS", "data"]);
  assert.deepEqual(readdirSync(path.join(copy, "documents")).sort(), ["documents.db", "files"]);
  for (const name of names) assert.equal(readFileSync(path.join(copy, name), "utf8"), name);
  assert.deepEqual(readFileSync(path.join(copy, "other/large")), Buffer.alloc(1024 * 1024 + 17, 0xa5));
  const restored = new Database(path.join(copy, "documents/documents.db"), { readonly: true });
  try {
    assert.deepEqual(restored.prepare("SELECT file FROM document_files").all(), [{ file: "a.pdf" }]);
  } finally { restored.close(); }
  db.exec("ROLLBACK");
  writeFileSync(path.join(copy, "documents/files/a.pdf"), "tampered");
  await assert.rejects(verifyRestore(result.directory, result), /SHA-256/);
  const manifest = path.join(result.directory, "SHA256SUMS");
  writeFileSync(manifest, `${"0".repeat(64)}  data/../escape\n`);
  await assert.rejects(verifyRestore(result.directory, result), /清单路径/);
  assert.ok(!existsSync(path.join(result.directory, "escape")));
  assert.ok(!readdirSync(result.directory).some(name => name.startsWith(".restore-")));
  assert.equal(readFileSync(path.join(dataDir, "documents/files/a.pdf"), "utf8"), "document");
});

test("拒绝重叠目录、目录链接、文件链接和非法保留数，不写入源", async t => {
  const { root, options, dataDir, backupDir } = fixture(t);
  for (const target of [root, dataDir, path.join(dataDir, "child/nested")]) {
    await assert.rejects(runBackup({ ...options, backupDir: target }), /重叠/);
  }
  assert.ok(!existsSync(path.join(dataDir, "child")));
  await assert.rejects(runBackup({ ...options, keep: 0 }), /BACKUP_KEEP/);
  const alias = path.join(root, "alias");
  symlinkSync(dataDir, alias);
  await assert.rejects(runBackup({ ...options, backupDir: path.join(alias, "child") }), /链接/);
  assert.ok(!existsSync(path.join(dataDir, "child")));
  for (const dest of [dataDir, path.join(dataDir, "documents/files/a.pdf")]) {
    const link = path.join(dataDir, "link");
    symlinkSync(dest, link);
    await assert.rejects(runBackup(options), /链接/);
    rmSync(link);
  }
  symlinkSync(path.join(dataDir, "documents/files/a.pdf"), path.join(dataDir, "documents/documents.db-journal"));
  await assert.rejects(runBackup(options), /链接|备份文件失败/);
  assert.deepEqual(readdirSync(backupDir), []);
});

test("损坏数据库和附件缺失均阻止发布，重试成功后仅清理已完成备份", async t => {
  const { options, dataDir, backupDir, put, db } = fixture(t);
  const first = await runBackup(options);
  assert.ok(first);
  assert.equal(await runBackup(options, 86400000), null);
  put("bad.db", "");
  await assert.rejects(runBackup(options), /bad.db/);
  put("bad.db", "not SQLite");
  await assert.rejects(runBackup(options), /bad.db/);
  rmSync(path.join(dataDir, "bad.db"));
  db.exec("INSERT INTO document_files VALUES ('missing.pdf')");
  await assert.rejects(runBackup(options), /missing.pdf/);
  assert.deepEqual(readdirSync(backupDir), [path.basename(first.directory)]);
  put("documents/files/missing.pdf", "recovered");
  const unknown = path.join(backupDir, `allinone-1000000000000-${randomUUID()}`);
  mkdirSync(unknown);
  const link = path.join(backupDir, `allinone-1000000000001-${randomUUID()}`);
  symlinkSync(dataDir, link);
  const pending = runBackup(options);
  await assert.rejects(runBackup(options), /正在运行/);
  const second = await pending;
  assert.ok(second);
  assert.ok(!existsSync(first.directory));
  for (const name of [second.directory, unknown, link, dataDir]) assert.ok(existsSync(name));
});

test("恢复演练检查旅行、提醒和胶卷数据库中的附件引用", async t => {
  const { options, dataDir, put } = fixture(t);
  for (const [module, table, columns, values, name] of [
    ["travel", "place_photos", "file", "'a.png'", "photos/a.png"],
    ["reminders", "reminder_images", "reminder_id,stored_name", "1,'b.png'", "attachments/1/b.png"],
    ["filmlog", "film_images", "roll_id,stored_name", "2,'c.png'", "attachments/2/c.png"],
  ]) {
    mkdirSync(path.join(dataDir, module));
    const db = new Database(path.join(dataDir, module, `${module}.db`));
    db.exec(`CREATE TABLE ${table}(${columns}); INSERT INTO ${table} VALUES (${values})`);
    db.close();
    await assert.rejects(runBackup(options), (error: Error) => error.message.includes(name));
    put(`${module}/${name}`, "photo");
  }
  const result = await runBackup(options);
  assert.equal(result?.databases, 4);
});

test("未配置或 DISABLE_SCHEDULER=1 时跳过调度器", t => {
  const { dataDir, backupDir } = fixture(t);
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, DATA_DIR: dataDir, BACKUP_DIR: "", BACKUP_INTERVAL_HOURS: "invalid", DISABLE_SCHEDULER: "0" };
  startBackupScheduler();
  process.env.BACKUP_DIR = backupDir;
  process.env.DISABLE_SCHEDULER = "1";
  startBackupScheduler();
  process.env.DISABLE_SCHEDULER = "0";
  assert.throws(startBackupScheduler, /BACKUP_INTERVAL_HOURS/);
  assert.ok(!existsSync(backupDir));
});
