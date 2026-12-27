"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ToolIcon } from "@/components/tool-icon";
import { matchesQuery } from "@/lib/search";
import { CommandMenu } from './command-menu';
import { pushRecent, readFavorites, readFlag, readRecent, saveFlag, toggleFavorite } from "@/lib/storage";
import { toolHref } from "@/lib/tool-entry";
import type { CategoryConfig, ToolConfig } from "@/lib/types";

const siteLinks = [
  { href: "/", label: "工作台概览", icon: "dashboard" },
  { href: "/status", label: "服务状态", icon: "pulse" },
  { href: "/backups", label: "备份中心", icon: "box" },
  { href: "/preferences", label: "显示偏好", icon: "sliders" },
  { href: "/channels", label: "推送渠道", icon: "send" },
];

export function Sidebar({ tools, categories }: { tools: ToolConfig[]; categories: CategoryConfig[] }) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const sync = () => {
      setFavorites(readFavorites());
      setRecent(readRecent());
      setCollapsed(readFlag('collapsed'));
      const masked = readFlag('privacy');
      setPrivacy(masked);
      document.documentElement.dataset.privacy = String(masked);
    };
    sync();
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select"))) return;
      event.preventDefault();
      saveFlag('collapsed', false);
      setExpanded(Boolean(menuButton.current?.getClientRects().length));
      requestAnimationFrame(() => search.current?.focus());
    }
    window.addEventListener("keydown", focusSearch);
    window.addEventListener("storage", sync);
    window.addEventListener("portal-preferences", sync);
    return () => {
      window.removeEventListener("keydown", focusSearch);
      window.removeEventListener("storage", sync);
      window.removeEventListener("portal-preferences", sync);
    };
  }, []);

  const searching = Boolean(query.trim());
  const filtered = tools.filter((tool) => matchesQuery({
    name: tool.name,
    description: tool.description,
    tags: tool.tags ?? [],
    aliases: tool.aliases ?? [],
  }, query));
  const knownCategories = new Set(categories.map((category) => category.id));
  const groups = categories.map((category) => ({
    ...category,
    tools: filtered.filter((tool) => tool.category === category.id),
  }));
  const uncategorized = filtered.filter((tool) => !knownCategories.has(tool.category));
  const activeTool = tools.find((tool) => {
    const entry = tool.entry.replace(/\/+$/, "");
    if (tool.id === "cdk-ledger" && /^\/(events|config)(?:\/|$)/.test(pathname)) return true;
    return pathname === "/tools/" + tool.id || (entry && (pathname === entry || pathname.startsWith(entry + "/")));
  });

  function closeMenu() {
    if (menuButton.current?.getClientRects().length) menuButton.current.focus();
    setExpanded(false);
    setQuery("");
  }

  function toolLink(tool: ToolConfig) {
    const href = toolHref(tool);
    const newTab = tool.openMode === "new-tab" && tool.lifecycle !== "maintenance";
    const active = tool.id === activeTool?.id;
    const onClick = () => {
      closeMenu();
      if (tool.lifecycle !== "maintenance") pushRecent(tool.id);
    };
    const label = <><ToolIcon icon={tool.icon} /><span>{tool.name}</span>{newTab && <span aria-label="新标签页">↗</span>}</>;
    const props = { className: "portal-link", title: collapsed ? tool.name : tool.description, "aria-label": newTab ? `${tool.name}（新标签页）` : tool.name, onClick, "aria-current": active ? "page" as const : undefined };
    return newTab || (tool.integration !== "path" && tool.lifecycle !== "maintenance")
      ? <a href={href} {...props} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}>{label}</a>
      : <Link href={href} {...props} prefetch={false}>{label}</Link>;
  }

  function shortcuts(ids: string[], title: string) {
    const items = ids.map((id) => tools.find((tool) => tool.id === id)).filter((tool) => tool !== undefined);
    return items.length > 0 && (
      <details className="portal-shortcuts">
        <summary>{title}</summary>
        <ul>{items.map((tool) => <li key={tool.id}>{toolLink(tool)}</li>)}</ul>
      </details>
    );
  }

  return (
    <>
    <CommandMenu tools={tools} privacy={privacy} onNavigate={closeMenu} />
    <aside className="portal-sidebar" data-collapsed={collapsed} onKeyDown={(event) => {
      if (event.key === "Escape") closeMenu();
    }}>
      <div className="portal-brand-row">
        <Link href="/" className="portal-brand" onClick={closeMenu} aria-label="我的工具箱">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path fill="currentColor" d="M16 3 30 10 16 17 2 10Z" />
            <path fill="currentColor" opacity=".72" d="m2 16 4-2 10 5 10-5 4 2-14 7Z" />
            <path fill="currentColor" opacity=".45" d="m2 22 4-2 10 5 10-5 4 2-14 7Z" />
          </svg>
          <span>我的工具箱</span>
        </Link>
        <button type="button" className="portal-fold" aria-expanded={!collapsed} aria-controls="portal-menu"
          title={collapsed ? "展开侧栏" : "收起侧栏"} onClick={() => { saveFlag('collapsed', !collapsed); setQuery(""); }}>
          <ToolIcon icon="panel" />
        </button>
        <button type="button" className="portal-command" title="全局搜索 (Ctrl / ⌘ K)" aria-label="全局搜索" onClick={() => window.dispatchEvent(new Event('portal-search'))}><ToolIcon icon="search" /></button>
        <button type="button" className="portal-privacy" aria-pressed={privacy} aria-label={privacy ? '关闭隐私模式' : '开启隐私模式'} title={privacy ? '关闭隐私模式' : '开启隐私模式'} onClick={() => saveFlag('privacy', !privacy)}><ToolIcon icon={privacy ? 'shield' : 'eye'} /></button>
        <button ref={menuButton} type="button" className="portal-menu-button" aria-expanded={expanded}
          aria-label={expanded ? "收起菜单" : "工具菜单"} aria-controls="portal-menu" onClick={() => setExpanded(!expanded)}>
          <ToolIcon icon={expanded ? "close" : "menu"} />
        </button>
      </div>
      <nav id="portal-menu" aria-label="工具箱导航" className="portal-menu" data-expanded={expanded}>
        <div className="portal-search">
          <ToolIcon icon="search" />
          <input type="search" ref={search} aria-label="搜索工具" placeholder="搜索工具" aria-keyshortcuts="/"
            value={query} onChange={(event) => setQuery(event.target.value)} />
          {!query && <button className="command-key" type="button" title="全局搜索 (Ctrl / ⌘ K)" aria-label="全局搜索" onClick={() => window.dispatchEvent(new Event('portal-search'))}>⌘ K</button>}
        </div>
        {!searching && <Link href="/" className="portal-link" onClick={closeMenu} title={siteLinks[0].label}
          aria-current={pathname === "/" ? "page" : undefined}><ToolIcon icon={siteLinks[0].icon} /><span>{siteLinks[0].label}</span></Link>}
        {!searching && shortcuts(favorites, "收藏")}
        {!searching && shortcuts(recent, "最近打开")}
        {filtered.length === 0 && <p className="portal-empty" role="status">{searching ? "没有匹配的工具" : "暂无可用工具"}</p>}
        {[...groups, { id: "other", name: "其他工具", tools: uncategorized }].filter((group) => group.tools.length).map((group) => (
          <section key={group.id} aria-label={group.name} className="portal-group">
            <h2>{group.name}</h2>
            <ul>{group.tools.map((tool) => (
              <li className="portal-tool" key={tool.id}>
                {toolLink(tool)}
                <button type="button" className="portal-favorite" aria-pressed={favorites.includes(tool.id)}
                  aria-label={(favorites.includes(tool.id) ? "取消收藏 " : "收藏 ") + tool.name}
                  onClick={() => toggleFavorite(tool.id)}><ToolIcon icon="star" /></button>
              </li>
            ))}</ul>
          </section>
        ))}
        {!searching && (
          <section className="portal-group portal-system" aria-label="系统设置">
            <ul>{siteLinks.slice(1).map(({ href, label, icon }) => (
              <li key={href}><Link className="portal-link" href={href} title={label} onClick={closeMenu}
                aria-current={pathname === href ? "page" : undefined}><ToolIcon icon={icon} /><span>{label}</span></Link></li>
            ))}</ul>
          </section>
        )}
      </nav>
    </aside>
    </>
  );
}
