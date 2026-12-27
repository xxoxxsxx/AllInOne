(() => {
  const root = document.documentElement;
  const prefix = 'allinone:v1:';
  if (window.self !== window.top) root.dataset.embedded = '';

  function sync(event) {
    const key = event?.key ?? event?.detail;
    if (key && !key.startsWith(prefix)) return;
    try {
      if (!key || key === prefix + 'theme') {
        const theme = localStorage.getItem(prefix + 'theme');
        root.dataset.theme = theme === 'dark' || theme === 'light' ? theme : 'system';
      }
      if (root.hasAttribute('data-embedded')) return;
      if (!key || key === prefix + 'strength') {
        const strength = Number(localStorage.getItem(prefix + 'strength'));
        root.style.setProperty('--wall-strength', strength >= 10 && strength <= 75 ? strength / 100 : .48);
      }
      if (!key || key === prefix + 'wallpaper' || key === prefix + 'photo') {
        const mode = localStorage.getItem(prefix + 'wallpaper');
        const photo = localStorage.getItem(prefix + 'photo') || '';
        const valid = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo);
        root.toggleAttribute('data-has-photo', valid);
        root.style.setProperty('--wall-photo', valid ? `url("${photo}")` : 'none');
        root.dataset.wallpaper = mode === 'none' || (mode === 'custom' && valid) ? mode : 'default';
      }
    } catch {
      root.dataset.theme = 'system';
    }
  }
  sync();
  window.addEventListener('storage', sync);
  window.addEventListener('portal-wallpaper', sync);
})();
