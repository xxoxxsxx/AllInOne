import { createHash, randomUUID } from 'node:crypto';
import {
  accessSync, chmodSync, closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { access, link, lstat, open, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';

const maxNote = 2 * 1024 * 1024;
const defaultFileMode = 0o644;

function noteFileMode() {
  const value = process.env.NOTES_FILE_MODE;
  if (!value) return defaultFileMode;
  if (!/^0?[0-7]{3}$/.test(value) || parseInt(value, 8) === 0) {
    throw new NotesError('NOTES_FILE_MODE 须为三位八进制权限，例如 0664。', 503);
  }
  return parseInt(value, 8);
}

const images = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.webp', 'image/webp'],
  ['.gif', 'image/gif'], ['.avif', 'image/avif'], ['.bmp', 'image/bmp'],
]);

export class NotesError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function baseDir() {
  const root = process.env.NOTES_DIR;
  if (!root || !path.isAbsolute(root) || path.resolve(root) === path.parse(root).root) {
    throw new NotesError('请将 NOTES_DIR 设为笔记仓库的绝对路径。', 503);
  }
  if (!lstatSync(root).isDirectory()) throw new NotesError('笔记目录不可用。', 503);
  return path.resolve(root);
}

function visible(name: string) {
  return !!name && !name.startsWith('.') && !['@eaDir', '#recycle', '$RECYCLE.BIN'].includes(name)
    && !/[\\/\x00-\x1f]/.test(name);
}

export function multiVault() {
  const mode = process.env.NOTES_MODE || 'single';
  if (mode !== 'single' && mode !== 'multi') throw new NotesError('NOTES_MODE 仅支持 single 或 multi。', 503);
  return mode === 'multi';
}

async function writable(dir: string) {
  return access(dir, constants.W_OK).then(() => true, () => false);
}

export async function listVaults() {
  const root = baseDir();
  const entries = await readdir(root, { withFileTypes: true });
  const vaults = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !visible(entry.name)) continue;
    const dir = path.join(root, entry.name);
    const readable = await access(dir, constants.R_OK | constants.X_OK).then(() => true, () => false);
    if (readable) vaults.push({ name: entry.name, writable: await writable(dir) });
  }
  return vaults.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
}

// 多库模式禁止回退到父目录，包括未指定仓库的写请求。
export function notesRoot(vault: unknown) {
  const root = baseDir();
  if (!multiVault()) {
    if (vault != null) throw new NotesError('单库模式不接受 vault 参数。');
    return root;
  }
  if (typeof vault !== 'string' || !visible(vault)) throw new NotesError('请指定有效的笔记库名称。');
  const dir = path.join(root, vault);
  if (!lstatSync(dir).isDirectory()) throw new NotesError('笔记库不存在。', 404);
  return dir;
}

// 仅接受相对仓库的路径，各级目录都不能是符号链接。
function locate(root: string, file: string, image = false) {
  const parts = file.split('/');
  if (!(image ? parts.every(visible) : notePath(file))) throw new NotesError('笔记路径无效。');
  const name = parts.pop()!;
  for (const dir of parts) {
    root = path.join(root, dir);
    if (!lstatSync(root).isDirectory()) throw new NotesError('请选择仓库中的普通文件夹。');
  }
  return path.join(root, name);
}

function notePath(file: string) {
  return /\.md$/i.test(file) && file.split('/').every(visible);
}

async function readBytes(filename: string, limit: number) {
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new NotesError('只能打开普通文件。');
    if (info.size > limit) throw new NotesError(`文件超过 ${limit / 1024 / 1024} MiB。`, 413);
    return await handle.readFile();
  } finally { await handle.close(); }
}

export async function readImage(root: string, file: string) {
  const type = images.get(path.extname(file).toLowerCase());
  if (!type) throw new NotesError('不支持这种图片格式。');
  return { type, data: await readBytes(locate(root, file, true), 32 * 1024 * 1024) };
}

function version(filename: string, bytes: Buffer) {
  const hash = createHash('sha256');
  if (multiVault()) hash.update(filename).update('\0');
  return hash.update(bytes).digest('hex');
}

function decode(bytes: Buffer) {
  if (!isUtf8(bytes) || bytes.includes(0)) throw new NotesError('无法读取正文，请确认这是未加密的 UTF-8 Markdown 文件。', 422);
  return bytes.toString('utf8');
}

export async function readNote(root: string, file: string) {
  const filename = locate(root, file);
  const data = await readBytes(filename, maxNote);
  return { file, text: decode(data), version: version(filename, data) };
}

export async function catalog(root: string) {
  const files: string[] = [], folders: string[] = [], pictures: string[] = [];
  let skipped = 0;
  async function walk(dir: string) {
    const entries = await readdir(path.join(root, dir), { withFileTypes: true });
    for (const entry of entries) {
      if (!visible(entry.name)) continue;
      const file = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        folders.push(file);
        try { await walk(file); } catch { skipped++; }
      } else if (entry.isFile()) {
        if (/\.md$/i.test(file)) files.push(file);
        else if (images.has(path.extname(file).toLowerCase())) pictures.push(file);
      }
    }
  }
  await walk('');
  return { files, folders, pictures, writable: await writable(root), skipped };
}

export async function searchNotes(root: string, query: string, signal: AbortSignal) {
  const { files, skipped } = await catalog(root);
  const term = query.toLowerCase();
  const results: { file: string; snippet: string }[] = [];
  let unreadable = 0;
  // 分批读取，避免大仓库同时占用大量文件句柄。正文不会持久化到另一份存储。
  for (let i = 0; i < files.length && !signal.aborted; i += 8) {
    const batch = await Promise.all(files.slice(i, i + 8).map(async file => {
      const titleHit = path.basename(file).toLowerCase().includes(term);
      try {
        const text = decode(await readBytes(locate(root, file), maxNote));
        const index = text.toLowerCase().indexOf(term);
        if (index >= 0 || titleHit) return { file, snippet: text.slice(Math.max(0, index - 26), index + 80).trim() };
      } catch {
        unreadable++;
        if (titleHit) return { file, snippet: '' };
      }
    }));
    for (const hit of batch) if (hit) results.push(hit);
  }
  return { results, unreadable, skipped };
}

export async function searchAll(query: string, signal: AbortSignal) {
  const results: { vault: string; file: string; snippet: string }[] = [];
  let unreadable = 0, skipped = 0;
  for (const { name } of await listVaults()) {
    if (signal.aborted) break;
    try {
      const hits = await searchNotes(notesRoot(name), query, signal);
      for (const hit of hits.results) results.push({ vault: name, ...hit });
      unreadable += hits.unreadable;
      skipped += hits.skipped;
    } catch { skipped++; }
  }
  return { results, unreadable, skipped };
}

// 同一进程中版本核对和随后的移动不让出事件循环。
function requireVersion(target: string, expected: string) {
  const conflict = () => new NotesError('原笔记已被修改或移走，请重新读取。', 409);
  let fd: number;
  try { fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) {
    if (['ENOENT', 'ELOOP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw conflict();
    throw error;
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxNote || version(target, readFileSync(fd)) !== expected) throw conflict();
  } finally { closeSync(fd); }
}

const trashName = '.allinone-trash';
const trashId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type TrashEntry = { id: string; file: string; deletedAt: string; trashPath: string };

function trashRoot(root: string, create = false) {
  const dir = path.join(root, trashName);
  if (create) {
    try { mkdirSync(dir, { mode: 0o700 }); chmodSync(dir, 0o700); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return null;
  if (!info.isDirectory()) throw new NotesError('回收站目录无效。', 403);
  return dir;
}

function trashEntry(dir: string, id: string): TrashEntry {
  const entry = path.join(dir, id);
  if (!lstatSync(entry, { throwIfNoEntry: false })?.isDirectory()) throw new NotesError('回收站条目不存在。', 404);
  const payload = path.join(entry, 'note.md');
  if (!lstatSync(payload, { throwIfNoEntry: false })?.isFile()) throw new NotesError('回收站笔记不存在。', 404);
  const fd = openSync(path.join(entry, 'entry.json'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 64 * 1024) throw new NotesError('回收站记录无效。');
    const data = JSON.parse(readFileSync(fd, 'utf8'));
    if (typeof data?.file !== 'string' || !notePath(data.file) || typeof data.deletedAt !== 'string') {
      throw new NotesError('回收站记录无效。');
    }
    return { id, file: data.file, deletedAt: data.deletedAt, trashPath: `${trashName}/${id}/note.md` };
  } finally { closeSync(fd); }
}

export function listTrash(root: string) {
  const dir = trashRoot(root);
  const entries: TrashEntry[] = [];
  let skipped = 0;
  if (dir) for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (!item.isDirectory() || !trashId.test(item.name)) continue;
    try { entries.push(trashEntry(dir, item.name)); }
    catch { skipped++; }
  }
  return { entries: entries.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)), skipped };
}

export function trashNote(root: string, input: { file: string; version: string }): TrashEntry {
  const { file, version: expected } = input;
  if (typeof file !== 'string' || typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) {
    throw new NotesError('删除需要笔记路径和读取时返回的版本。');
  }
  const target = locate(root, file);
  accessSync(root, constants.W_OK);
  const id = randomUUID();
  const dir = trashRoot(root, true);
  if (!dir) throw new NotesError('无法创建回收站。', 503);
  const entry = path.join(/* turbopackIgnore: true */ dir, id);
  const metadata = path.join(entry, 'entry.json');
  const deletedAt = new Date().toISOString();
  mkdirSync(entry, { mode: 0o700 });
  try {
    chmodSync(entry, 0o700);
    const fd = openSync(metadata, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ file, deletedAt }));
      fchmodSync(fd, 0o600);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    requireVersion(target, expected);
    // 移动原文件保留内容和权限，回收站条目每次都用新目录。
    renameSync(target, path.join(entry, 'note.md'));
  } catch (error) {
    try { unlinkSync(metadata); } catch { /* 未创建或无法清理 */ }
    try { rmdirSync(entry); } catch { /* 保留无法清理的目录 */ }
    throw error;
  }
  return { id, file, deletedAt, trashPath: `${trashName}/${id}/note.md` };
}

export function restoreNote(root: string, id: unknown) {
  if (typeof id !== 'string' || !trashId.test(id)) throw new NotesError('回收站条目 ID 无效。');
  accessSync(root, constants.W_OK);
  const dir = trashRoot(root);
  if (!dir) throw new NotesError('回收站条目不存在。', 404);
  const { file } = trashEntry(dir, id);
  const target = locate(root, file);
  const entry = path.join(/* turbopackIgnore: true */ dir, id);
  const payload = path.join(entry, 'note.md');
  // 硬链接以原路径发布完整文件，即使有 WebDAV 客户端同时创建，也不覆盖。
  try { linkSync(payload, target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const current = lstatSync(target);
    const saved = lstatSync(payload);
    // 上次恢复后若清理失败，只在目标确实是同一个文件时重试清理。
    if (current.dev !== saved.dev || current.ino !== saved.ino) {
      throw new NotesError('原路径已有文件，请处理同名文件后再恢复。', 409);
    }
  }
  unlinkSync(payload);
  try { unlinkSync(path.join(entry, 'entry.json')); rmdirSync(entry); } catch { /* 原文件已经恢复 */ }
  return { id, file };
}

export async function saveNote(root: string, input: { file: string; text: string; version: string | null }) {
  const { file, text, version: expected } = input;
  if (typeof file !== 'string' || typeof text !== 'string' || (expected !== null && typeof expected !== 'string')) {
    throw new NotesError('笔记名称、正文或版本无效。');
  }
  const target = locate(root, file);
  await access(root, constants.W_OK);
  if (expected === null && (!path.basename(file).slice(0, -3).trim() || /[:*?"<>|]/.test(path.basename(file)))) {
    throw new NotesError('请使用有效的文件名，避免特殊符号。');
  }
  const data = Buffer.from(text);
  if (data.length > maxNote || data.includes(0)) throw new NotesError('正文必须是 2 MiB 以内的 Markdown 文本。');
  const configuredMode = noteFileMode();
  const temp = path.join(path.dirname(target), `.notes-${randomUUID()}.tmp`);
  const info = expected === null ? null : await lstat(target).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') throw new NotesError('原笔记已被移走，请另存副本。', 409);
    throw err;
  });
  if (info && !info.isFile()) throw new NotesError('不能修改此文件。');
  if (info) await access(target, constants.W_OK);
  const handle = await open(temp, 'wx');
  try {
    try {
      await handle.writeFile(data);
      // 显式 chmod，避免异常 umask 创建出 000 文件；保留已有有效权限。
      await handle.chmod(info ? (info.mode & 0o777) || configuredMode : configuredMode);
      await handle.sync();
    } finally { await handle.close(); }
    // 硬链接发布完整的新文件，目标已存在时绝不覆盖。
    if (expected === null) await link(temp, target);
    else {
      requireVersion(target, expected);
      renameSync(temp, target);
    }
  } finally { await unlink(temp).catch(() => {}); }
  return { file, version: version(target, data) };
}
