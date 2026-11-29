"use client";

import { useEffect, useRef, useState } from "react";

type ToastTone = "success" | "info" | "error";
const stacks = new WeakMap<HTMLElement, HTMLDivElement>();

export function showToast(text: string, tone: ToastTone = "success", host = document.body) {
  if (!text) return;
  let stack = stacks.get(host);
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "ui-toast-stack";
    host.append(stack);
    stacks.set(host, stack);
  }

  const item = document.createElement("div");
  item.className = `ui-toast is-${tone}`;
  const label = document.createElement("span");
  label.setAttribute("role", tone === "error" ? "alert" : "status");
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "关闭提示");
  close.textContent = "×";
  item.append(label, close);
  stack.append(item);
  // Insert the live region before its message so assistive technology can announce the update.
  window.requestAnimationFrame(() => { label.textContent = text; });

  const timeout = tone === "error" ? 9000 : 5000;
  let timer: number;
  const pause = () => window.clearTimeout(timer);
  const resume = () => {
    pause();
    if (!item.matches(":hover, :focus-within")) timer = window.setTimeout(dismiss, timeout);
  };
  function dismiss() {
    pause();
    item.remove();
  }
  close.addEventListener("click", dismiss);
  item.addEventListener("pointerenter", pause);
  item.addEventListener("pointerleave", resume);
  item.addEventListener("focusin", pause);
  item.addEventListener("focusout", () => window.requestAnimationFrame(resume));
  resume();
}

// Redirects supply a different receipt for each submission, even when the outcome is identical.
export function ActionFlash({ text, tone = "success", receipt, className }: {
  text: string;
  tone?: ToastTone;
  receipt?: string;
  className?: string;
}) {
  const [shown, setShown] = useState(false);
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (typeof text !== "string" || !text) {
      last.current = undefined;
      setShown(false);
      return;
    }
    const key = JSON.stringify([receipt, tone, text]);
    if (last.current === key) return;
    last.current = key;
    showToast(text, tone);
    setShown(true);
  }, [receipt, text, tone]);
  if (typeof text !== "string" || !text) return null;
  // Keep a visible inline fallback when JavaScript has not loaded.
  return <p className={className} role={tone === "error" ? "alert" : "status"} hidden={shown}>{text}</p>;
}
