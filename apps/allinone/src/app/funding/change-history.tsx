"use client";

import { useEffect, useState } from "react";
import { businessDateTime } from "@/lib/funding/dates";
import type { Change } from "@/lib/funding/types";

const pageSize = 50;

export default function ChangeHistory() {
  const [cursors, setCursors] = useState<number[]>([]);
  const [page, setPage] = useState<Change[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const before = cursors.at(-1);
    const query = new URLSearchParams({ order: "desc", limit: String(pageSize + 1) });
    if (before !== undefined) query.set("before", String(before));
    async function load() {
      const response = await fetch(`/api/funding/v1/changes?${query}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取修改记录失败");
      if (!controller.signal.aborted) setPage(result);
    }
    load().catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [cursors]);

  function navigate(next: number[]) {
    setPage(null);
    setError("");
    setCursors(next);
  }
  return (
    <section className="fund-card">
      <div className="fund-head">
        <h2>修改记录</h2>
        <div className="fund-actions">
          <button onClick={() => navigate([])}>最新记录</button>
          <button disabled={!cursors.length} onClick={() => navigate(cursors.slice(0, -1))}>上一页</button>
          <span>第 {cursors.length + 1} 页</span>
          <button disabled={!page || page.length <= pageSize}
            onClick={() => page && navigate([...cursors, page[pageSize - 1].sequence])}>下一页</button>
        </div>
      </div>
      <p className="fund-muted">按上海时间从新到旧显示。保存操作与数据快照，作废不会删除历史记录。</p>
      {error ? (
        <p className="fund-error" role="alert">{error}<button onClick={() => navigate([...cursors])}>重试</button></p>
      ) : !page ? <p role="status">正在读取修改记录…</p> : !page.length ? (
        <p className="fund-empty">暂无修改记录。</p>
      ) : page.slice(0, pageSize).map((c) => (
        <details key={c.sequence}>
          <summary>
            <time dateTime={c.at}>{businessDateTime(c.at)}</time> · {c.entity} · {c.action} · {c.source}
          </summary>
          {c.entity === "transfers" || c.entity === "batches" ? (
            <a href={`/funding?tab=${c.entity === "transfers" ? "transfers" : "funds"}&focus=${encodeURIComponent(c.entityId)}`}>
              {c.entity === "transfers" ? "查看流水" : "查看资金批次"}
            </a>
          ) : null}
          <pre data-sensitive className="fund-detail">{JSON.stringify({ before: c.before, after: c.data }, null, 2)}</pre>
        </details>
      ))}
    </section>
  );
}
