import { useEffect, useMemo, useState } from 'react';
import { ToolIcon } from '@/components/tool-icon';

export type Catalog = { files: string[]; pictures: string[]; folders: string[]; writable: boolean; skipped: number };
export type Vault = { name: string; writable: boolean };
type Matches = { results: { vault?: string; file: string; snippet: string }[]; unreadable: number; skipped: number };

export async function request<T>(query: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/notes' + query, { cache: 'no-store', ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '无法读取笔记。');
  return result;
}

export function title(file: string) { return file.split('/').pop()!.replace(/\.md$/i, ''); }
export function folder(file: string) { return file.split('/').slice(0, -1).join('/'); }
export function params(vault: string, fields: Record<string, string> = {}) {
  const query = new URLSearchParams(vault ? { vault, ...fields } : fields).toString();
  return query ? '?' + query : '';
}

function highlight(text: string, term: string) {
  const index = text.toLowerCase().indexOf(term.toLowerCase());
  if (!term || index < 0) return text;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + term.length)}</mark>{text.slice(index + term.length)}</>;
}

export function Library({ catalog, active, vault, vaults, onVault, onOpen, onNew, onRefresh }: {
  catalog: Catalog; active: string; vault: string; vaults: Vault[]; onVault: (name: string) => void;
  onOpen: (file: string, name: string) => void; onNew: () => void; onRefresh: () => void;
}) {
  // 目录只在客户端加载完成后挂载，同一标签页切换笔记保留检索词。
  const [query, setQuery] = useState(() => {
    try { return sessionStorage.getItem('allinone:notes:query') || ''; } catch { return ''; }
  });
  const [all, setAll] = useState(() => {
    try { return !!vault && sessionStorage.getItem('allinone:notes:scope') === 'all'; } catch { return false; }
  });
  const [matches, setMatches] = useState<Matches>();
  const [error, setError] = useState('');
  const term = query.trim();
  useEffect(() => {
    try {
      sessionStorage.setItem('allinone:notes:query', term);
      sessionStorage.setItem('allinone:notes:scope', all ? 'all' : 'current');
    } catch { /* 禁用存储时仅在本页搜索 */ }
    setMatches(undefined);
    setError('');
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const query = all ? params('', { scope: 'all', q: term }) : params(vault, { q: term });
        const data = await request<Matches>(query, { signal: controller.signal });
        if (!controller.signal.aborted) setMatches(data);
      } catch { if (!controller.signal.aborted) setError('搜索失败，请刷新后重试。'); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, catalog, all, vault]);

  const tree = useMemo(() => {
    const nodes = new Map<string, { dirs: string[]; notes: string[] }>();
    for (const dir of ['', ...catalog.folders]) nodes.set(dir, { dirs: [], notes: [] });
    for (const dir of catalog.folders) nodes.get(folder(dir))!.dirs.push(dir);
    for (const file of catalog.files) nodes.get(folder(file))!.notes.push(file);
    return nodes;
  }, [catalog]);

  function item(file: string, snippet?: string, source = vault) {
    const path = source ? `${source}/${file}` : file;
    return <button key={path} className="note-item" type="button" title={path} aria-current={active === file && source === vault ? 'page' : undefined} onClick={() => onOpen(file, source)}>
      <span>{highlight(title(file), term)}</span>
      {term && <small>{folder(path) || '根目录'}</small>}
      {snippet && <small>{highlight(snippet, term)}</small>}
    </button>;
  }
  function branch(dir: string): React.ReactNode {
    const { dirs, notes } = tree.get(dir)!;
    return <>{dirs.map(child => <details key={child} open={active.startsWith(child + '/') || undefined}>
      <summary>{child.split('/').pop()}</summary><div>{branch(child)}</div>
    </details>)}{notes.map(file => item(file))}
      {!dirs.length && !notes.length && <p>暂无笔记</p>}</>;
  }
  return <aside className="note-library">
    <div className="note-row"><ToolIcon icon="notebook" /><h1>笔记</h1>
      <button className="note-link" onClick={onRefresh} title="重新扫描仓库">刷新</button>
      {catalog.writable && <button className="ui-button ui-primary" onClick={onNew}>＋ 新建</button>}
    </div>
    {vault && <div className="note-vault">
      <select aria-label="切换笔记库" value={vault} onChange={e => onVault(e.target.value)}>
        {vaults.map(v => <option key={v.name} value={v.name}>{v.name}{v.writable ? '' : ' · 只读'}</option>)}
      </select>
      <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> 搜索全部库</label>
    </div>}
    <input type="search" value={query} aria-label="搜索标题和正文" placeholder="搜索标题和正文" maxLength={128} onChange={event => setQuery(event.target.value)} />
    <div className="note-count" role="status">{term ? error || (matches ? `找到 ${matches.results.length} 篇` : '正在搜索…') : `全部笔记 · ${catalog.files.length}`}
      {!catalog.writable && ' · 只读'}
      {!!(matches?.skipped ?? catalog.skipped) && ' · 部分目录不可读'}
      {!!matches?.unreadable && ` · ${matches.unreadable} 篇正文未读取`}
    </div>
    <nav aria-label="笔记目录">{term ? matches?.results.map(hit => item(hit.file, hit.snippet, hit.vault)) : branch('')}</nav>
  </aside>;
}
