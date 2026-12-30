import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NotesError, saveNote } from '../src/lib/notes.ts';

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
