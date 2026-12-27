// 照片文件服务：GET /api/travel/photos/<file>
// 私人行程照片不写入 HTTP 缓存，离线保存由用户显式下载。

import { contentTypeOf, readPhotoFile } from "@/lib/travel/photos";

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const data = readPhotoFile(file);
  if (!data) {
    return new Response("Not Found", { status: 404 });
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": contentTypeOf(file),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
