// 用真实的 server.js 和全新的数据卷启动，检查 instrumentation 中每个动态导入。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const host = '127.0.0.1';
const listener = createServer().listen(0, host);
await once(listener, 'listening');
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const root = path.resolve(process.argv[2] ?? '.next/standalone');
const temp = await mkdtemp(path.join(await realpath(os.tmpdir()), 'allinone-startup-'));
try {
  const data = path.join(temp, 'data');
  await mkdir(data);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: ['ignore', 'inherit', 'pipe'],
    env: {
      PATH: process.env.PATH, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
      HOSTNAME: host, PORT: String(port), DISABLE_SCHEDULER: '0',
      DATA_DIR: data, BACKUP_DIR: path.join(temp, 'backups'), PORTAL_CONFIG_DIR: path.join(root, 'config'),
    },
  });
  // 部分 Next 启动错误会留下监听端口的进程，每个请求都返回相同的 500。
  let startupError = false;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', text => {
    process.stderr.write(text);
    if (/ChunkLoadError|Failed to prepare server|Failed to preload entries/.test(text)) startupError = true;
  });
  const closed = once(child, 'close');
  const url = `http://${host}:${port}`;
  try {
    const deadline = Date.now() + 120_000;
    for (;;) {
      assert.equal(child.exitCode, null, `服务启动失败，退出码 ${child.exitCode}`);
      assert.equal(child.signalCode, null, `服务意外退出 ${child.signalCode}`);
      assert.ok(Date.now() < deadline, '等待服务或自动备份超时');
      const response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      assert.ok(!startupError, '生产服务加载模块失败');
      if (response) {
        assert.ok(response.ok && (await response.text()).trim() === 'ok', `存活检查失败 ${response.status}`);
        const status = await fetch(`${url}/api/tools/status`, { signal: AbortSignal.timeout(15000) });
        assert.ok(status.ok, `读取任务状态失败 ${status.status}`);
        const { jobs } = await status.json();
        assert.deepEqual(jobs.map(j => j.job).sort(), ['backup', 'documents', 'reminders', 'stocks']);
        for (const job of jobs) {
          assert.ok(job.checkedAt && !job.failed, `${job.label}启动异常 ${job.result}`);
        }
        if (jobs.find(j => j.job === 'backup').result === '恢复校验通过') break;
      }
      await delay(300);
    }
    console.log('生产服务启动通过，行情、证件、提醒和自动备份均已加载');
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { await closed; } finally { clearTimeout(kill); }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
