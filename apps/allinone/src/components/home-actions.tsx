"use client";

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Lake } from './lake';
import { ToolIcon } from './tool-icon';
import { readFavorites, readShortcuts, saveShortcuts, pushRecent } from '@/lib/storage';
import { toolHref } from '@/lib/tool-entry';
import type { ToolConfig } from '@/lib/types';
import type { QueueKind, TaskGroup } from '@/lib/home-queue';

const sections = [
  { id: 'action', name: '需要处理' }, { id: 'upcoming', name: '即将发生' }, { id: 'alert', name: '异常告警' },
] as const;

export function QuickCreate() {
  return <div className="quick-create">
    <button className="ui-button" onClick={() => window.dispatchEvent(new Event('portal-search'))}><ToolIcon icon="search" />全局搜索</button>
    <button className="ui-button ui-primary" onClick={() => window.dispatchEvent(new Event('portal-create'))}>＋ 快速新增</button>
  </div>;
}

export function HomeQueue({ groups, incomplete }: { groups: TaskGroup[]; incomplete: boolean }) {
  const [choice, setChoice] = useState<QueueKind | null>(null);
  const active = choice ?? (groups.some(g => g.kind === 'alert') ? 'alert' : groups.some(g => g.kind === 'action') ? 'action' : groups[0]?.kind ?? 'action');
  const counts = { action: 0, upcoming: 0, alert: 0 };
  for (const group of groups) counts[group.kind] += group.count;
  return <section className="home-queue" aria-label="工作台摘要">
    <header className="home-queue-header">
      <Lake />
      <h2>{sections.find(s => s.id === active)?.name}</h2>
      <p className="home-total"><strong>{counts[active]}</strong> 项</p>
      <p className="home-empty">{incomplete ? '仅统计可用模块' : counts[active] ? '查看下方明细' : '当前暂无此类事项'}</p>
    </header>
    <div role="group" className="queue-switch" aria-label="按事项类型筛选">
      {sections.map(s => <button key={s.id} data-kind={s.id} aria-pressed={s.id === active} onClick={() => setChoice(s.id)}>{s.name}<strong>{counts[s.id]}</strong></button>)}
    </div>
    {groups.length > 0 && <ul className="home-rows">
      {groups.filter(g => g.kind === active).map(({ label, count, tone, items, href }, index) => (
        <li key={label}><details open={index === 0}>
          <summary><span className="home-task-dot" data-tone={tone} aria-hidden="true" /><span>{label}</span><strong>{count}</strong><ToolIcon icon="chevron" /></summary>
          <div className="home-task-list">
            {items.map((item, i) => <Link href={item.href} prefetch={false} key={`${item.href}-${i}`}>
              <span data-record-title>{item.title}</span><span>{item.when}</span>
            </Link>)}
            <Link className="home-group-link" href={href} prefetch={false}>{count > items.length ? `已列出前 ${items.length} 项，进入模块` : '进入模块'} <ToolIcon icon="arrow" /></Link>
          </div>
        </details></li>
      ))}
    </ul>}
  </section>;
}

const defaults = ['funding', 'reminders', 'documents', 'framelab'];
const descriptions: Record<string, string> = {
  funding: '登记入金与汇款', reminders: '安排日程与定时提醒', documents: '查看证件有效期', framelab: '为照片添加边框',
  'cdk-ledger': '管理发货与兑换', tickersentry: '查看价格与触发记录', travel: '规划路线与行程', filmlog: '记录拍摄与冲洗', collage: '组合照片与排版', qrlab: '生成或识别二维码',
};

export function QuickLinks({ tools }: { tools: ToolConfig[] }) {
  const [ids, setIds] = useState(defaults);
  const [draft, setDraft] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const byId = new Map(tools.map(t => [t.id, t]));
  useEffect(() => {
    function sync() {
      const available = (id: string) => tools.some(t => t.id === id);
      const auto = Array.from(new Set([...readFavorites(), ...defaults])).filter(available).slice(0, 4);
      setIds(readShortcuts()?.filter(available) ?? auto);
    }
    sync();
    window.addEventListener('portal-preferences', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('portal-preferences', sync); window.removeEventListener('storage', sync); };
  }, [tools]);
  function move(index: number, offset: number) {
    const next = [...draft];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    setDraft(next);
  }
  if (!tools.length) return null;
  return <section className="home-tools" aria-label="快捷入口">
    <header><h2>快捷入口</h2><button onClick={() => { setDraft(ids); dialog.current?.showModal(); }}>自定义</button></header>
    <ul>{ids.map(id => {
      const tool = byId.get(id);
      return tool && <li key={id} data-tool={id}><Link href={toolHref(tool)} onClick={() => pushRecent(id)}>
        <ToolIcon icon={tool.icon} /><ToolIcon icon="arrow" /><strong>{tool.name}</strong><small>{descriptions[id] || tool.description}</small>
      </Link></li>;
    })}</ul>
    <dialog ref={dialog} className="shortcut-dialog" aria-label="自定义快捷入口">
      <header><strong>自定义快捷入口</strong><button aria-label="取消" onClick={() => dialog.current?.close()}>×</button></header>
      <ol>{[...draft, ...tools.map(t => t.id).filter(id => !draft.includes(id))].map((id, i) => {
        const name = byId.get(id)?.name;
        const checked = draft.includes(id);
        return <li key={id}><label><input type="checkbox" checked={checked} onChange={() => setDraft(checked ? draft.filter(item => item !== id) : [...draft, id])} />{name}</label>
          {checked && <><button disabled={!i} aria-label={`上移${name}`} onClick={() => move(i,-1)}>↑</button><button disabled={i === draft.length - 1} aria-label={`下移${name}`} onClick={() => move(i,1)}>↓</button></>}
        </li>;
      })}</ol>
      <footer><button className="ui-button" onClick={() => { saveShortcuts(null); dialog.current?.close(); }}>恢复收藏优先</button><button disabled={!draft.length} className="ui-button ui-primary" onClick={() => { saveShortcuts(draft); dialog.current?.close(); }}>保存</button></footer>
    </dialog>
  </section>;
}
