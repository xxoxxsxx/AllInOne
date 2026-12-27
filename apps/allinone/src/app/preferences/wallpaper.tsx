"use client";

import { useEffect, useRef, useState } from "react";
import "./wallpaper.css";

const prefix = "allinone:v1:";
const modes = { default: "远山云雾", custom: "我的图片", none: "纯色" };
type Mode = keyof typeof modes;

// 仅保留屏幕尺寸的静态副本，不保存原图和定位等 EXIF 信息。
async function resizePhoto(file: File) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("请选择 JPG、PNG 或 WebP 图片。");
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("无法读取这张图片，请换一张试试。");
  try {
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("图片处理失败，请换用较小的图片。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.86, .68, .48]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.startsWith("data:image/jpeg;") && data.length < 1_500_000) return data;
    }
    throw new Error("压缩后图片仍然过大，请换一张较小的图片。");
  } finally {
    image.close();
  }
}

export function Wallpaper() {
  const picker = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("default");
  const [hasPhoto, setHasPhoto] = useState(false);
  const [strength, setStrength] = useState(48);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    function sync() {
      const { dataset, style } = document.documentElement;
      setMode(dataset.wallpaper === "custom" || dataset.wallpaper === "none" ? dataset.wallpaper : "default");
      setHasPhoto(dataset.hasPhoto !== undefined);
      setStrength(Math.round(Number(style.getPropertyValue("--wall-strength") || .48) * 100));
    }
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("portal-wallpaper", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("portal-wallpaper", sync);
    };
  }, []);

  function save(next: Mode, photo?: string | null) {
    try {
      if (photo === null) localStorage.removeItem(prefix + "photo");
      if (photo) localStorage.setItem(prefix + "photo", photo);
      localStorage.setItem(prefix + "wallpaper", next);
      setMessage("");
    } catch {
      setMessage("保存失败，请检查浏览器的本机存储权限和剩余空间。");
    }
    window.dispatchEvent(new Event("portal-wallpaper"));
  }

  async function upload(file: File) {
    setBusy(true);
    try {
      const photo = await resizePhoto(file);
      if (picker.current) save("custom", photo);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "图片处理失败。");
    } finally {
      setBusy(false);
    }
  }

  return <section className="pref-card wallpaper">
    <h2>页面背景</h2>
    <div className="theme-options" role="group" aria-label="选择页面背景">
      {(Object.keys(modes) as Mode[]).map(value => {
        const empty = value === "custom" && !hasPhoto;
        return <button key={value} className="category-chip" disabled={busy} aria-pressed={mode === value}
          onClick={() => empty ? picker.current?.click() : save(value)}>
          <span aria-hidden="true" className="wall-swatch" data-mode={value}>{empty && "＋"}</span>
          {empty ? "选择图片" : modes[value]}
        </button>;
      })}
    </div>
    <input hidden type="file" ref={picker} accept="image/jpeg,image/png,image/webp" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void upload(file);
    }} />
    {hasPhoto && <div className="wall-actions">
      <button className="ui-button" disabled={busy} onClick={() => picker.current?.click()}>更换图片</button>
      <button className="ui-button" disabled={busy} onClick={() => save(mode === "custom" ? "default" : mode, null)}>移除图片</button>
    </div>}
    {mode !== "none" && <label className="wall-strength">背景浓度
      <input type="range" min="10" max="75" value={strength} onChange={event => {
        try {
          localStorage.setItem(prefix + "strength", event.target.value);
          window.dispatchEvent(new CustomEvent("portal-wallpaper", { detail: prefix + "strength" }));
          setMessage("");
        } catch { setMessage("无法保存背景浓度，请检查浏览器存储权限。"); }
      }} />
      <span>{strength}%</span>
    </label>}
    <p className="pref-hint">远山云雾随主题切换晨昏。自选图片支持 JPG、PNG、WebP，压缩后仅保存在当前浏览器。</p>
    {(busy || message) && <p role="status" className="pref-hint">{busy ? "正在处理图片…" : message}</p>}
  </section>;
}
