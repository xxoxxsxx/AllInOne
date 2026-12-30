import { listTrash, NotesError, notesRoot } from '@/lib/notes';
import { failure, headers } from '../_http';

export function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.getAll('vault').length > 1) throw new NotesError('只能指定一个笔记库。');
    const vault = params.get('vault');
    return Response.json({ vault: vault ?? undefined, ...listTrash(notesRoot(vault)) }, { headers });
  } catch (error) { return failure(error); }
}
