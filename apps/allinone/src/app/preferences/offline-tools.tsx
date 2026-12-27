"use client";

import { useEffect, useState } from 'react';

export function OfflineTools() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!navigator.serviceWorker || !window.caches) {
      setMessage('当前浏览器或连接不支持离线模式。请使用 HTTPS 或 localhost。');
      return;
    }
    navigator.serviceWorker.getRegistration('/').then(reg => {
      setEnabled(reg?.active?.scriptURL === new URL('/offline.js', location.href).href);
      setBusy(false);
    }).catch(() => setMessage('浏览器禁止离线存储。'));
  }, []);

  async function toggle() {
    setBusy(true);
    setMessage('');
    try {
      const service = navigator.serviceWorker;
      const reg = await service.getRegistration('/');
      if (reg && (reg.active ?? reg.installing ?? reg.waiting)?.scriptURL !== new URL('/offline.js', location.href).href) {
        setMessage('该站点已有其他离线应用，未替换现有设置。');
        return;
      }
      if (enabled) {
        await reg?.unregister();
        for (const key of await caches.keys()) if (key.startsWith('allinone-tools-')) await caches.delete(key);
        setEnabled(false);
        setMessage('已清除离线工具，请关闭已打开的工具箱标签页。');
      } else {
        const next = await service.register('/offline.js');
        const worker = next.installing ?? next.waiting ?? next.active;
        if (!worker) throw Error();
        await new Promise<void>((resolve, reject) => {
          const check = () => {
            if (worker.state === 'activated') resolve();
            if (worker.state === 'redundant') reject();
          };
          worker.addEventListener('statechange', check);
          check();
        });
        setEnabled(true);
        setMessage('离线工具已就绪。断网后从工作台地址打开。');
      }
    } catch { setMessage('操作失败，请检查网络和浏览器存储权限。'); }
    finally { setBusy(false); }
  }

  return <section className="pref-card">
    <h2>安装与离线使用</h2>
    <p className="pref-hint">在浏览器菜单中选择「安装应用」或「添加到主屏幕」。开启离线后，本机只缓存相机边框、摄影拼图和二维码工具的程序资源。行程请在详情页单独下载。</p>
    <div><button className="ui-button" disabled={busy} onClick={toggle}>{enabled ? '关闭并清理离线工具' : '启用离线工具'}</button></div>
    {message && <p className="pref-hint" role="status">{message}</p>}
  </section>;
}
