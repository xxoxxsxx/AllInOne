"use client";

import { useEffect, useState } from "react";
import { OfflineTools } from './offline-tools';
import { Wallpaper } from './wallpaper';
import { clearAllPreferences, readFavorites, readRecent, writeTheme } from "@/lib/storage";

type Theme = "light" | "dark" | "system";

const THEME_OPTIONS: Array<{ value: Theme; label: string }> = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
];

function currentTheme(): Theme {
  if (typeof document === "undefined") return "system";
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
}

export default function PreferencesPage() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [cleared, setCleared] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => { setTheme(currentTheme()); }, []);

  const applyTheme = (next: Theme) => {
    setTheme(next);
    writeTheme(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = next;
    }
  };

  const handleClear = () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    clearAllPreferences();
    window.dispatchEvent(new Event('portal-wallpaper'));
    setTheme("system");
    document.documentElement.dataset.theme = "system";
    setCleared(true);
    setConfirming(false);
  };

  return (
    <div className="ui-settings">
      <header className="ui-heading ui-heading-stack">
        <h1>显示偏好</h1>
        <p className="ui-subtitle">偏好仅保存在当前设备浏览器中，不影响工具业务数据。</p>
      </header>

      <div className="pref-card">
        <h2>主题</h2>
        <div className="theme-options" role="group" aria-label="主题选择">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="category-chip"
              aria-pressed={theme === option.value}
              onClick={() => applyTheme(option.value)}
            >
              <span className="theme-preview" data-scheme={option.value} aria-hidden="true" />
              {option.label}
            </button>
          ))}
        </div>
        <p className="pref-hint">主题适用于工具箱和内置模块；地图、图片预览与导出内容保持原样。</p>
      </div>

      <Wallpaper />
      <OfflineTools />
      <div className="pref-card">
        <h2>本机数据</h2>
        <p className="pref-hint">点击导航栏的眼睛可遮挡敏感内容并暂停记录搜索。此功能仅用于防止旁观，不提供访问控制。</p>
        <p className="pref-hint">
          {theme && `当前收藏 ${readFavorites().length} 项，最近打开 ${readRecent().length} 项。`}清除偏好会重置收藏、最近打开、快捷入口、侧栏、隐私模式、主题和背景，并移除本机保存的背景图片。业务数据、模板、草稿和离线工具不受影响。
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="danger-button" onClick={handleClear}>
            {confirming ? "再点一次确认清除" : "清除本机偏好"}
          </button>
          {cleared ? <span className="status-item-detail">已清除。</span> : null}
        </div>
      </div>
    </div>
  );
}
