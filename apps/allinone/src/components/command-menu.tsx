"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { searchRecords, type RecordMatch } from "@/lib/record-search";
import { matchesQuery } from "@/lib/search";
import { pushRecent } from "@/lib/storage";
import { toolHref } from "@/lib/tool-entry";
import type { ToolConfig } from "@/lib/types";
import { ToolIcon } from "./tool-icon";

const actions = [
  ["reminders", "新建提醒", "/reminders?create=reminder"],
  ["plans", "新建计划", "/plans?create=plan"],
  ["notes", "新建笔记", "/notes?create=note"],
  ["funding", "登记入金 / 转账", "/funding?create=transfer"],
  ["filmlog", "记录胶卷", "/filmlog?create=roll"],
  ["documents", "新增证件", "/documents?create=document"],
  ["travel", "新建行程", "/travel?create=trip"],
  ["cdk-ledger", "新增台账事件", "/events/new"],
];

const detailPages = [
  [/^\/travel\/\d+$/, "行程"], [/^\/stocks\/\d+$/, "股票"], [/^\/events\/(?!new$|recharge$)[\w-]+$/, "台账事件"],
  [/^\/documents\?focus=\d+$/, "证件"], [/^\/funding\?tab=(?:transfers|funds)&focus=[\w-]+$/, "资金记录"],
  [/^\/reminders#reminder-\d+$/, "提醒"], [/^\/filmlog#roll-\d+$/, "胶卷"],
  [/^\/plans\?period=(?:custom|(?:day|week|month|year)&date=\d{4}-\d{2}-\d{2})#plan-\d+$/, "计划"],
] as const;

export function CommandMenu({ tools, privacy, onNavigate }: { tools: ToolConfig[]; privacy: boolean; onNavigate: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"all" | "create" | null>(null);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<RecordMatch[]>([]);
  const [records, setRecords] = useState<RecordMatch[]>([]);
  const [message, setMessage] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    function open(event: Event) {
      if (event instanceof KeyboardEvent) {
        if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
        event.preventDefault();
      }
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      setMode(event.type === "portal-create" ? "create" : "all");
      setIndex(0);
      dialog.current?.showModal();
      dialog.current?.querySelector("input")?.focus();
    }
    window.addEventListener("keydown", open);
    window.addEventListener("portal-create", open);
    window.addEventListener("portal-search", open);
    return () => {
      window.removeEventListener("keydown", open);
      window.removeEventListener("portal-create", open);
      window.removeEventListener("portal-search", open);
    };
  }, []);

  useEffect(() => {
    if (privacy) { setRecent([]); return; }
    function remember(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (!link || link.origin !== location.origin || event.ctrlKey || event.metaKey) return;
      const href = link.pathname + link.search + link.hash;
      const match = detailPages.find(([pattern]) => pattern.test(href));
      if (!match) return;
      const title = link.querySelector('[data-record-title]')?.textContent || link.innerText.split('\n')[0] || match[1];
      setRecent(old => [{ href, title: title.slice(0, 42), module: match[1] }, ...old.filter(r => r.href !== href)].slice(0, 6));
    }
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, [privacy]);

  const term = query.trim();
  useEffect(() => {
    setRecords([]);
    setMessage("");
    if (!term || mode !== "all" || privacy) return;
    let current = true;
    setMessage("正在查找记录…");
    const timer = setTimeout(async () => {
      try {
        const result = await searchRecords(term);
        if (!current) return;
        setRecords(result.results);
        setMessage(result.unavailable.length ? `暂时无法查询${result.unavailable.join('、')}` : "");
      } catch { if (current) setMessage("记录查询失败，请稍后重试。"); }
    }, 280);
    return () => { current = false; clearTimeout(timer); };
  }, [term, mode, privacy]);

  const entries = actions.flatMap(([id, title, href]) => {
    const tool = tools.find(t => t.id === id && t.lifecycle === 'active' && t.integration === 'path');
    return tool && (title + tool.name).toLowerCase().includes(term.toLowerCase()) ? [{ title, href, module: '新增', icon: tool.icon, id }] : [];
  });
  if (mode === 'all') {
    const results = privacy ? [] : term ? records : recent;
    entries.unshift(...results.map(r => ({ ...r, module: term ? r.module : `最近 · ${r.module}`, icon: 'arrow', id: '' })));
    entries.push(...tools.filter(t => t.lifecycle === 'active' && t.openMode === 'same-tab' && t.integration === 'path' && matchesQuery({ ...t, tags: t.tags ?? [], aliases: t.aliases ?? [] }, term))
      .map(t => ({ title: t.name, href: toolHref(t), module: '打开工具', icon: t.icon, id: t.id })));
  }
  const selected = Math.min(index, entries.length - 1);
  return (
    <dialog ref={dialog} className="command-menu" aria-label="全局搜索与快捷操作" onClose={() => { setMode(null); setQuery(''); }}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <section>
        <header>
          <ToolIcon icon="search" />
          <input type="search" autoComplete="off" aria-label="搜索内容" maxLength={80} placeholder={mode === 'create' ? '快速新增' : privacy ? '搜索工具与操作，隐私模式已开启' : '查找记录、工具或操作'}
            value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }} onKeyDown={e => {
              if (e.nativeEvent.isComposing || !entries.length) return;
              const links = dialog.current!.querySelectorAll('a');
              if (e.key === 'Enter') { e.preventDefault(); links[selected]?.click(); }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next = (selected + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
                setIndex(next);
                links[next]?.scrollIntoView({ block: 'nearest' });
              }
            }} />
          <button onClick={() => dialog.current?.close()} aria-label="关闭搜索"><ToolIcon icon="close" /></button>
        </header>
        <div className="command-list">
          {(message || !entries.length) && <p role="status">{message || '没有匹配的结果'}</p>}
          {entries.map(({ title, module, href, icon, id }, i) => (
            <Link key={href} href={href} prefetch={false} data-selected={i === selected} onClick={() => {
              if (id) pushRecent(id);
              dialog.current?.close();
              onNavigate();
            }}><ToolIcon icon={icon} /><span data-record-title>{title}</span><small>{module}</small></Link>
          ))}
        </div>
      </section>
    </dialog>
  );
}
