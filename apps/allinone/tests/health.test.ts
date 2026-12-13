import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { databaseStatus } from '../src/lib/health.ts';
import { recordJob, schedulerHealth } from '../src/lib/scheduler-health.ts';

test('数据库探针不创建文件，能区分未初始化、正常、锁占用和损坏', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'aio-health-'));
  try {
    const file = path.join(root, 'probe.db');
    assert.equal(databaseStatus(file), 'unknown');
    assert.equal(existsSync(file), false);
    const db = new Database(file);
    try {
      db.exec('CREATE TABLE fixture(id INTEGER)');
      assert.equal(databaseStatus(file), 'ok');
      db.exec('BEGIN IMMEDIATE');
      assert.equal(databaseStatus(file), 'unknown');
      db.exec('ROLLBACK');
    } finally { db.close(); }
    writeFileSync(file, 'corrupt');
    assert.equal(databaseStatus(file), 'unreachable');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('后台检查区分未启动、失败、正常、超时和主动停用', () => {
  const prev = process.env.DISABLE_SCHEDULER;
  const status = (now = 0) => schedulerHealth(now).find(x => x.job === 'reminders')!;
  try {
    process.env.DISABLE_SCHEDULER = '0';
    assert.equal(status().result, '未启动');
    recordJob('reminders', '执行失败', 0);
    assert.equal(status().failed, true);
    recordJob('reminders', '正常', 1);
    assert.equal(status(1000).failed, false);
    assert.equal(status(91000).result, '检查超时');
    process.env.DISABLE_SCHEDULER = '1';
    assert.equal(status().result, '未启用');
  } finally {
    if (prev === undefined) delete process.env.DISABLE_SCHEDULER;
    else process.env.DISABLE_SCHEDULER = prev;
  }
});
