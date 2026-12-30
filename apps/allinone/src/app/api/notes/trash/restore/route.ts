import { notesRoot, restoreNote } from '@/lib/notes';
import { failure, headers, writeInput } from '../../_http';

export async function POST(request: Request) {
  try {
    const input = await writeInput(request, 64 * 1024);
    return Response.json({ vault: input.vault, ...restoreNote(notesRoot(input.vault), input.id) }, { headers });
  } catch (error) { return failure(error); }
}
