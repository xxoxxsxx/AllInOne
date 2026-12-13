import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import config from '../next.config.ts';

// 模拟精简 Docker 上下文和带大量本地文件的开发目录。旧过滤逻辑在前者
// 会把 better-sqlite3 的链接移到 scheduler.js，在后者会留下越界索引。
for (const removed of [1, 65]) {
  test(`过滤 ${removed} 个文件后，调度器代码、依赖链接和文件哈希仍一一对应`, async t => {
    const projectDir = await mkdtemp(path.join(os.tmpdir(), 'aio-nft-'));
    t.after(() => rm(projectDir, { recursive: true, force: true }));
    const distDir = path.join(projectDir, '.next');
    const manifest = path.join(distDir, 'server', 'instrumentation.js.nft.json');
    await mkdir(path.dirname(manifest), { recursive: true });
    const files = [
      ...Array.from({ length: removed }, (_, i) => `../../data/${i}.db`),
      '../../node_modules/better-sqlite3', 'chunks/scheduler.js', '../node_modules/bindings',
    ];
    const target = '../../node_modules/.pnpm/better-sqlite3/node_modules/better-sqlite3';
    const trace = { version: 1, files, fileHashes: files.map((_, i) => `hash-${i}`),
      symlinks: [[0,'../../data/discard'], [removed,target], [removed+2,'bindings',0]] };
    await writeFile(manifest, JSON.stringify(trace));
    await config.compiler!.runAfterProductionCompile!({ projectDir, distDir });
    const filtered = JSON.parse(await readFile(manifest, 'utf8'));
    assert.deepEqual(filtered.files, files.slice(removed));
    assert.deepEqual(filtered.fileHashes, trace.fileHashes.slice(removed));
    assert.deepEqual(filtered.symlinks, [[0,target], [2,'bindings',0]]);
    assert.equal(filtered.version, 1);
  });
}
