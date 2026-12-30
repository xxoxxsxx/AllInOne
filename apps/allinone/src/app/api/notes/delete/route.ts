import { notesRoot, trashNote } from '@/lib/notes';
import { failure, headers, writeInput } from '../_http';

export async function POST(request: Request) {
  try {
    const input = await writeInput(request, 64 * 1024);
    return Response.json({ vault: input.vault, ...trashNote(notesRoot(input.vault), input) }, { headers });
  } catch (error) { return failure(error); }
}
