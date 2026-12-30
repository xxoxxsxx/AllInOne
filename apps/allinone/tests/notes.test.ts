import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NotesError, saveNote } from '../src/lib/notes.ts';
import { GET as catalog, POST as save } from '../src/app/api/notes/route.ts';
import { POST as remove } from '../src/app/api/notes/delete/route.ts';
import { GET as trash } from '../src/app/api/notes/trash/route.ts';
import { POST as restore } from '../src/app/api/notes/trash/restore/route.ts';

function withRoot(run: (root: string) => Promise<void>) {
  const root = mkdtempSync(path.join(tmpdir(), 'allinone-notes-test-'));
  return run(root).finally(() => rmSync(root, { recursive: true, force: true }));
}

test('new notes ignore a restrictive process umask and stay readable', () => withRoot(async root => {
  const old = process.umask(0o777);
  delete process.env.NOTES_FILE_MODE;
  try {
    await saveNote(root, { file: '示例.md', text: '# 示例', version: null });
  } finally { process.umask(old); }
  assert.equal(statSync(path.join(root, '示例.md')).mode & 0o777, 0o644);
  assert.equal(readFileSync(path.join(root, '示例.md'), 'utf8'), '# 示例');
}));

test('existing permissions survive saves and NOTES_FILE_MODE applies to new notes', () => withRoot(async root => {
  const old = process.umask(0o077);
  process.env.NOTES_FILE_MODE = '0660';
  try {
    const saved = await saveNote(root, { file: '共享.md', text: '初稿\r\n', version: null });
    const target = path.join(root, '共享.md');
    assert.equal(statSync(target).mode & 0o777, 0o660);
    chmodSync(target, 0o640);
    const edited = await saveNote(root, { file: '共享.md', text: '定稿\r\n', version: saved.version });
    assert.equal(statSync(target).mode & 0o777, 0o640);
    assert.equal(readFileSync(target, 'utf8'), '定稿\r\n');
    assert.ok(edited.version);
    await assert.rejects(saveNote(root, { file: '共享.md', text: '旧版', version: saved.version }), (error: Error) => {
      assert.ok(error instanceof NotesError);
      assert.equal(error.status, 409);
      return true;
    });
  } finally { process.umask(old); delete process.env.NOTES_FILE_MODE; }
}));

test('invalid NOTES_FILE_MODE is rejected before writing', () => withRoot(async root => {
  for (const value of ['0000', '000', '699', '7777']) {
    process.env.NOTES_FILE_MODE = value;
    try {
      await assert.rejects(saveNote(root, { file: '不创建.md', text: '正文', version: null }), (error: Error) => {
        assert.ok(error instanceof NotesError);
        assert.equal(error.status, 503);
        return true;
      });
    } finally { delete process.env.NOTES_FILE_MODE; }
  }
}));

function notesRequest(route = '', data?: object, crossSite = false) {
  return new Request('http://localhost/api/notes' + route, data && {
    method: 'POST', body: JSON.stringify(data), headers: {
      'Content-Type': 'application/json', 'X-Notes': 'save', 'Sec-Fetch-Site': crossSite ? 'cross-site' : 'same-origin',
    },
  });
}

test('trash HTTP routes protect versions, vault boundaries and existing files', () => withRoot(async root => {
  const env = process.env;
  process.env = { ...env, NOTES_DIR: root, NOTES_MODE: 'multi', NOTES_FILE_MODE: '0644' };
  try {
    mkdirSync(path.join(root, '示例甲', '草稿'), { recursive: true });
    mkdirSync(path.join(root, '示例乙'));
    const vault = '示例甲';
    const file = '草稿/示例.md';
    const original = { vault, file, text: '示例原文\r\n', version: null };
    const response = await save(notesRequest('', original));
    assert.equal(response.status, 200);
    const { version } = await response.json();
    chmodSync(path.join(root, vault, file), 0o640);
    assert.equal((await remove(notesRequest('/delete', { vault, file }))).status, 400);
    assert.equal((await remove(notesRequest('/delete', { vault, file, version }, true))).status, 403);
    assert.equal((await remove(notesRequest('/delete', { vault, file, version: '0'.repeat(64) }))).status, 409);
    assert.equal((await remove(notesRequest('/delete', { vault, file: '../示例乙/示例.md', version }))).status, 400);
    const removed = await remove(notesRequest('/delete', { vault, file, version }));
    assert.equal(removed.status, 200);
    const item = await removed.json();
    assert.equal(item.file, file);
    assert.equal(item.vault, vault);
    assert.equal(readFileSync(path.join(root, vault, item.trashPath), 'utf8'), original.text);
    assert.equal((await catalog(notesRequest(`?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`))).status, 404);
    assert.deepEqual((await (await catalog(notesRequest(`?vault=${encodeURIComponent(vault)}`))).json()).files, []);
    const trashUrl = `/trash?vault=${encodeURIComponent(vault)}`;
    assert.deepEqual((await trash(notesRequest(trashUrl)).json()).entries.map((entry: { id: string }) => entry.id), [item.id]);
    assert.equal((await restore(notesRequest('/trash/restore', { vault: '示例乙', id: item.id }))).status, 404);
    const target = path.join(root, vault, file);
    assert.equal((await save(notesRequest('', { ...original, text: '新文件' }))).status, 200);
    const restoreRequest = () => notesRequest('/trash/restore', { vault, id: item.id });
    assert.equal((await restore(restoreRequest())).status, 409);
    assert.equal(readFileSync(target, 'utf8'), '新文件');
    rmSync(target);
    assert.equal((await restore(restoreRequest())).status, 200);
    assert.equal(readFileSync(target, 'utf8'), original.text);
    assert.equal(statSync(target).mode & 0o777, 0o640);
    assert.deepEqual((await trash(notesRequest(trashUrl)).json()).entries, []);
  } finally { process.env = env; }
}));

test('trash rejects a symlink in place of the vault trash directory', () => withRoot(async root => {
  const env = process.env;
  process.env = { ...env, NOTES_DIR: root, NOTES_MODE: 'single', NOTES_FILE_MODE: '0644' };
  try {
    const file = '保留.md';
    const text = '示例';
    const { version } = await saveNote(root, { file, text, version: null });
    mkdirSync(path.join(root, '其他目录'));
    symlinkSync('其他目录', path.join(root, '.allinone-trash'));
    assert.equal(trash(notesRequest('/trash')).status, 403);
    assert.equal((await remove(notesRequest('/delete', { file, version }))).status, 403);
    assert.equal(readFileSync(path.join(root, file), 'utf8'), text);
  } finally { process.env = env; }
}));
