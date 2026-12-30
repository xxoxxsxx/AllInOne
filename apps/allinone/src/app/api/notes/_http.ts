import { NotesError } from '@/lib/notes';

export const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export function failure(error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code;
  let message = '无法访问笔记，请检查 NAS 挂载和目录权限。';
  let status = 500;
  if (error instanceof NotesError) { message = error.message; status = error.status; }
  else if (code === 'EEXIST') { message = '已有同名笔记，请换一个名称。'; status = 409; }
  else if (code === 'ENOENT') { message = '文件或目录不存在，请检查挂载或刷新目录。'; status = 404; }
  else if (code === 'ELOOP' || code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    message = '没有访问权限，请检查文件、目录及挂载的读写权限。'; status = 403;
  }
  return Response.json({ error: message }, { status, headers });
}

export async function writeInput(request: Request, limit: number) {
  if (request.headers.get('content-type') !== 'application/json' || request.headers.get('x-notes') !== 'save'
    || (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) {
    throw new NotesError('笔记写操作需要有效的请求头和来源。', 403);
  }
  if (new URL(request.url).search) throw new NotesError('请只在 JSON 正文中指定操作目标。');
  if (Number(request.headers.get('content-length')) > limit) throw new NotesError('请求过大。', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new NotesError('缺少请求内容。');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw new NotesError('请求过大。', 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new NotesError('请求内容须为 JSON。'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new NotesError('请求内容须为 JSON 对象。');
  return input;
}
