'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ToolIcon } from '@/components/tool-icon';
import { Library, folder, params, request, title, type Catalog, type Vault } from './library';
import { renderNote } from './markdown';

type Note = { file: string; text: string; version: string | null };
type Draft = Note & { name: string; dir: string };
const blank: Note = { file: '', text: '', version: null };
const compare = new Intl.Collator('zh-CN', { numeric: true }).compare;

function sortCatalog(data: Catalog) {
  data.files.sort(compare);
  data.folders.sort(compare);
  return data;
}

export function Notebook({ initialFile, create, vault, vaults }: {
  initialFile: string; create: boolean; vault: string; vaults: Vault[];
}) {
  const router = useRouter();
  const [catalog, setCatalog] = useState<Catalog>();
  const [note, setNote] = useState<Note>(blank);
  const [draft, setDraft] = useState<Draft>();
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showList, setShowList] = useState(!initialFile && !create);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState(false);
  const draftKey = 'allinone:notes:draft:' + JSON.stringify([vault, create ? null : initialFile]);
  const home = '/notes' + params(vault);
  const newNote = (name: string) => '/notes' + params(name, { create: 'note' });
  const dirty = !!draft && (draft.text !== note.text || !!draft.name || draft.version !== note.version);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const data = await request<Catalog>(params(vault), { signal });
        if (signal.aborted) return;
        setCatalog(sortCatalog(data));
        let saved: Draft | undefined;
        try {
          const value = sessionStorage.getItem(draftKey);
          if (value) saved = JSON.parse(value);
        } catch { setStorageError(true); }
        if (saved && (create || initialFile)) {
          setDraft(saved);
          setNotice('已恢复此标签页未保存的草稿。');
        }
        if (create && !saved) {
          if (data.writable) setDraft({ ...blank, dir: '', name: '' });
          else setError('仓库为只读，请在 NAS 上开放写入后再新建。');
        } else if (initialFile && !create) {
          const current = await request<Note>(params(vault, { file: initialFile }), { signal });
          if (signal.aborted) return;
          setNote(current);
          if (saved?.file && saved.version !== current.version) setError('原笔记有更新，请另存副本或取消编辑查看最新内容。');
          if (!saved && location.hash) {
            const id = 'note-' + decodeURIComponent(location.hash.slice(1));
            requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
          }
        }
      } catch (e) { if (!signal.aborted) setError((e as Error).message); }
    }
    void load();
    return () => controller.abort();
  }, [create, initialFile, draftKey, vault]);

  useEffect(() => {
    if (!draft) return;
    try {
      if (dirty) sessionStorage.setItem(draftKey, JSON.stringify(draft));
      else sessionStorage.removeItem(draftKey);
    } catch { setStorageError(true); }
    if (!dirty) return;
    function beforeUnload(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [draft, draftKey, dirty]);

  const text = draft?.text ?? note.text;
  const file = draft && !draft.file ? [draft.dir, draft.name || '未命名.md'].filter(Boolean).join('/') : note.file;
  const html = useMemo(() => catalog && (!draft || preview) ? renderNote(text, file, catalog.files, catalog.pictures, vault) : '', [text, file, draft, preview, catalog, vault]);

  function clearDraft() {
    try { sessionStorage.removeItem(draftKey); } catch { setStorageError(true); }
    setDraft(undefined);
    setPreview(false);
    setNotice('');
    setError('');
  }

  function navigate(url: string) {
    if (saving || (dirty && !confirm(storageError ? '无法暂存草稿，离开会丢失修改。确定离开吗？' : '当前草稿会保留在原笔记库的本标签页中。确定离开吗？'))) return;
    router.push(url);
  }

  async function save() {
    if (!draft || saving || !catalog?.writable) return;
    const name = draft.name.trim().replace(/\.md$/i, '');
    if (!draft.file && (!name || /[\\/]/.test(name) || name.startsWith('.'))) {
      setError('请输入笔记名称，不能以点开头或包含路径分隔符。');
      return;
    }
    const target = draft.file || [draft.dir, name + '.md'].filter(Boolean).join('/');
    const content = note.text.includes('\r\n') ? draft.text.replace(/\r?\n/g, '\r\n') : draft.text;
    setSaving(true);
    setError('');
    try {
      const result = await request<Pick<Note, 'file' | 'version'>>('', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Notes': 'save' },
        body: JSON.stringify({ vault: vault || undefined, file: target, text: content, version: draft.version }),
      });
      clearDraft();
      setNote({ ...result, text: content });
      setNotice('已保存');
      if (target !== initialFile) router.replace('/notes' + params(vault, { file: target }));
      else setCatalog({ ...catalog });
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!draft || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || e.isComposing) return;
      e.preventDefault();
      void save();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  if (!catalog) return <main className="notes-setup"><h1>笔记</h1><p role="status">{error || '正在读取仓库…'}</p>
    {error && <button className="ui-button" onClick={() => location.reload()}>重试</button>}</main>;

  return <main className="notebook" data-list={showList}>
    <Library catalog={catalog} active={note.file} onRefresh={() => location.reload()}
      vault={vault} vaults={vaults} onVault={name => navigate('/notes' + params(name))}
      onNew={() => { if (create) setShowList(false); else navigate(newNote(vault)); }}
      onOpen={(path, name) => {
        if (path === initialFile && name === vault && !create) setShowList(false);
        else navigate('/notes' + params(name, { file: path }));
      }} />
    <section className="note-panel">
      <div className="note-row note-actions">
        <button className="note-link note-back" onClick={() => setShowList(true)}>‹ 目录</button>
        <span className="note-path" title={[vault, file].filter(Boolean).join('/')}>{vault && `${vault} / `}{draft && !draft.file ? '新建笔记' : file || '笔记仓库'}</span>
        {draft ? <>
          <button className="note-link" disabled={saving} onClick={() => {
            if (dirty && !confirm('确定放弃未保存的修改吗？')) return;
            clearDraft();
            if (create || !note.file) router.replace(home);
            else location.reload();
          }}>取消</button>
          <button className="ui-button" onClick={() => setPreview(!preview)}>{preview ? '编辑' : '预览'}</button>
          <button className="ui-button ui-primary" title="Ctrl / ⌘ + S" onClick={save} disabled={saving || !catalog.writable}>{saving ? '保存中' : '保存'}</button>
        </> : note.file && <>
          <a className="note-link" download={note.file.split('/').pop()} href={'/api/notes' + params(vault, { download: '1', file: note.file })}>下载</a>
          {catalog.writable && <button className="ui-button ui-primary" onClick={() => {
            setNotice(''); setDraft({ ...note, dir: folder(note.file), name: '' });
          }}>编辑</button>}
        </>}
      </div>
      {error && <div role="alert" className="note-error">{error} {draft?.file && <button className="ui-button" disabled={saving} onClick={() => {
        setDraft({ ...draft, file: '', name: title(draft.file) + ' 副本', version: null });
        setError(''); setPreview(false);
      }}>另存副本</button>}</div>}
      {draft && !draft.file && <div className="note-fields">
        {create && vault && <select aria-label="保存到笔记库" value={vault} disabled={saving || dirty} title="请在输入名称和正文前选择笔记库" onChange={e => navigate(newNote(e.target.value))}>
          {vaults.map(v => <option key={v.name} value={v.name} disabled={!v.writable}>{v.name}{v.writable ? '' : ' · 只读'}</option>)}
        </select>}
        <select aria-label="保存目录" value={draft.dir} disabled={saving} onChange={e => setDraft({ ...draft, dir: e.target.value })}>
          <option value="">根目录</option>{catalog.folders.map(dir => <option key={dir}>{dir}</option>)}
        </select>
        <input aria-label="笔记名称" autoFocus placeholder="笔记名称" disabled={saving} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
      </div>}
      {draft && !preview ? <textarea className="note-source" autoFocus={!!draft.file} aria-label="Markdown 正文" placeholder="用 Markdown 开始记录…" spellCheck={false} readOnly={saving}
        value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} />
        : note.file || draft ? <div className="note-scroll"><article className="note-article" dangerouslySetInnerHTML={{ __html: html }} />
          {!text && <p className="note-empty">这篇笔记还是空的</p>}</div>
        : <div className="note-empty"><ToolIcon icon="notebook" />
          <h2>{initialFile ? error ? '未能打开笔记' : '正在打开…' : catalog.files.length ? '从目录选择一篇笔记' : '还没有 Markdown 笔记'}</h2>
          {!initialFile && <p>可以按标题或正文查找，也可以输入标签名称。</p>}
          {catalog.writable && !initialFile && <button className="ui-button" onClick={() => navigate(newNote(vault))}>新建笔记</button>}
        </div>}
      {(note.file || draft) && <footer role="status"><span>{storageError && draft ? '浏览器无法暂存草稿，请及时保存' : notice || (dirty ? '未保存' : draft ? 'Markdown' : '阅读')}</span>
        <span>{text.length.toLocaleString()} 字符</span></footer>}
    </section>
  </main>;
}
