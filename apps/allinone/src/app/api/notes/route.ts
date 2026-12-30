import { catalog, listVaults, multiVault, NotesError, notesRoot, readImage, readNote, saveNote, searchAll, searchNotes } from '@/lib/notes';

import { failure, headers, writeInput } from './_http';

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
    const input = await writeInput(request, 13 * 1024 * 1024);
    const saved = await saveNote(notesRoot(input.vault), input);
    return Response.json({ vault: input.vault, ...saved }, { headers });
  } catch (error) { return failure(error); }
}
