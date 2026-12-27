import type { Trip } from "./db";
import { projectPoints, tripBlocks, type MapBlock } from "./export-image";
import { arrowGeometry } from "./routes";

function routeMap(block: MapBlock): string {
  const points = projectPoints(block.points, 800, 500);
  const lines = block.edges.map(edge => {
    const a = points[edge.fromIndex], b = points[edge.toIndex];
    const arrow = arrowGeometry(a, b, 14);
    const path = arrow ? `<polygon points="${arrow.map(p => `${p.x},${p.y}`).join(" ")}" fill="${edge.color}"/>` : "";
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${edge.color}" stroke-width="4"/>${path}`;
  });
  const pins = points.map(p => `<circle cx="${p.x}" cy="${p.y}" r="23" fill="#0f766e"/><text x="${p.x}" y="${p.y + 7}" font-size="20" text-anchor="middle" fill="white">${p.label}</text>`);
  return `<svg viewBox="0 0 800 500" role="img" aria-label="路线示意图">${lines.join("")}${pins.join("")}</svg>`;
}

async function embedPhoto(file: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(`/api/travel/photos/${encodeURIComponent(file)}`, { cache: "no-store", signal });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("照片读取失败，请检查连接后重试");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("照片转换失败"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

export async function offlineTrip(trip: Trip, signal: AbortSignal): Promise<Blob> {
  const parts: BlobPart[] = [`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
    <title>旅行攻略 · 离线版</title><style>
    body{margin:auto;max-width:720px;padding:16px;font:16px/1.6 system-ui;overflow-wrap:anywhere}
    p{margin:.35em 0;white-space:pre-wrap}img,svg{display:block;max-width:100%;margin:12px auto}svg{width:100%;background:#f1f5f9}
    </style><body>`];
  const line = document.createElement("p");
  for (const block of tripBlocks(trip)) {
    signal.throwIfAborted();
    if (block.kind === "text") {
      line.textContent = block.text || " ";
      line.style.color = block.color;
      line.style.fontSize = `${Math.max(14, Math.round(block.size * 0.58))}px`;
      parts.push(line.outerHTML);
    } else if (block.kind === "map") {
      parts.push(routeMap(block));
    } else {
      for (const file of block.files) {
        const image = document.createElement("img");
        image.alt = "行程照片";
        image.src = await embedPhoto(file, signal);
        parts.push(new Blob([image.outerHTML]));
      }
    }
  }
  parts.push("</body></html>");
  return new Blob(parts, { type: "text/html;charset=utf-8" });
}
