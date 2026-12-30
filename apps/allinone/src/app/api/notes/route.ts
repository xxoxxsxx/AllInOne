import { catalog, listVaults, multiVault, NotesError, notesRoot, readImage, readNote, saveNote, searchAll, searchNotes } from '@/lib/notes';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function failure(error: unknown) {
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

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const vault = params.get('vault');
    const query = params.get('q')?.trim();
    if (params.getAll('vault').length > 1) throw new NotesError('只能指定一个笔记库。');
    if (params.has('scope')) {
      if (!multiVault() || params.get('scope') !== 'all' || !query || vault !== null || params.has('file') || params.has('image')) {
        throw new NotesError('跨库搜索请只传 scope=all 和非空 q。');
      }
      return Response.json(await searchAll(query, request.signal), { headers });
    }
    if (multiVault() && vault === null && !query && !params.has('file') && !params.has('image')) {
      return Response.json({ vaults: await listVaults() }, { headers });
    }
    const root = notesRoot(vault);
    const source = vault ? { vault } : {};
    if (params.has('image')) {
      const { type, data } = await readImage(root, params.get('image')!);
      return new Response(new Uint8Array(data), { headers: { ...headers, 'Content-Type': type, 'Cross-Origin-Resource-Policy': 'same-origin' } });
    }
    if (params.has('file')) {
      const note = await readNote(root, params.get('file')!);
      if (params.has('download')) return new Response(note.text, { headers: {
        ...headers, 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment',
      } });
      return Response.json({ ...source, ...note }, { headers });
    }
    const data = query ? await searchNotes(root, query, request.signal) : await catalog(root);
    return Response.json({ ...source, ...data }, { headers });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get('content-type') !== 'application/json' || request.headers.get('x-notes') !== 'save'
      || (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) {
      throw new NotesError('请从笔记页面保存。', 403);
    }
    if (Number(request.headers.get('content-length')) > 13 * 1024 * 1024) throw new NotesError('请求过大。', 413);
    const input = await request.json().catch(() => null);
    if (!input) throw new NotesError('缺少笔记内容。');
    if (new URL(request.url).search) throw new NotesError('请只在 JSON 正文中指定保存目标。');
    const saved = await saveNote(notesRoot(input.vault), input);
    return Response.json({ vault: input.vault, ...saved }, { headers });
  } catch (error) { return failure(error); }
}
