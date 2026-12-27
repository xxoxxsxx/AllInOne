window.setupStudio = function ({key, label, snapshot, restore, preset, apply, notify, onEdit, busy, download, quality}) {
  const get = id => document.getElementById(id);
  const bar = get('studio');
  bar.innerHTML = `<div class="studio-row"><button id="undo" title="撤销 Ctrl/⌘ Z">撤销</button><button id="redo" title="重做 Ctrl/⌘ Shift Z">重做</button><small>Ctrl/⌘ Z · ⇧ Z · S 导出</small></div>
    <div class="studio-row"><select id="saved-styles" aria-label="${label}"></select><button id="apply-style">应用</button><button id="save-style">保存</button><button id="delete-style">删除</button></div>`;
  const menu = get('saved-styles');
  function styles() {
    try {
      const list = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(list)) return list;
    } catch {}
    return [];
  }
  function updateMenu(list, index = '') {
    menu.replaceChildren(new Option(label, ''), ...list.map(({name}, i) => new Option(name, i)));
    menu.value = index;
    get('apply-style').disabled = get('delete-style').disabled = menu.value === '';
  }
  function store(list, index) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      updateMenu(list, index);
      notify('已更新本机' + label);
    } catch { notify('本机存储不可用，请检查浏览器设置或空间。'); }
  }
  updateMenu(styles());
  menu.onchange = () => {
    get('apply-style').disabled = get('delete-style').disabled = menu.value === '';
  };
  get('apply-style').onclick = () => {
    const item = styles()[menu.value];
    if (item) apply(item.data);
  };
  get('save-style').onclick = () => {
    const name = prompt('保存' + label + '，请输入名称')?.trim();
    if (!name) return;
    const list = styles();
    const i = list.findIndex(item => item.name === name);
    if (i >= 0 && !confirm(`覆盖「${name}」？`)) return;
    const index = i < 0 ? list.length : i;
    list[index] = {name, data: preset()};
    store(list, index);
  };
  get('delete-style').onclick = () => {
    const list = styles();
    if (menu.value === '' || !confirm(`删除「${menu.selectedOptions[0].text}」？`)) return;
    list.splice(Number(menu.value), 1);
    store(list);
  };

  const jpeg = get('jpeg-quality');
  jpeg.replaceChildren(...[80, 90, quality, 100].map(n => new Option(`JPEG ${n}%`, n / 100)));
  jpeg.value = quality / 100;
  function formatChanged() { jpeg.hidden = get('format').value !== 'image/jpeg'; }
  formatChanged();
  get('format').addEventListener('change', formatChanged);

  const entries = [];
  let index = -1, timer;
  function buttons() {
    get('undo').disabled = index <= 0;
    get('redo').disabled = index >= entries.length - 1;
    formatChanged();
  }
  function reset() {
    clearTimeout(timer);
    entries.length = 0;
    entries.push(JSON.stringify(snapshot()));
    index = 0;
    buttons();
  }
  function record() {
    clearTimeout(timer);
    if (busy()) return;
    const next = JSON.stringify(snapshot());
    if (entries[index] === next) return;
    entries.splice(index + 1, Infinity, next);
    if (entries.length > 51) entries.shift();
    index = entries.length - 1;
    buttons();
    onEdit?.();
  }
  function step(delta) {
    if (busy()) return;
    record();
    if (!entries[index + delta]) return;
    index += delta;
    restore(JSON.parse(entries[index]));
    buttons();
    onEdit?.();
  }
  get('undo').onclick = () => step(-1);
  get('redo').onclick = () => step(1);
  document.addEventListener('input', e => {
    clearTimeout(timer);
    if (e.target.type !== 'range') timer = setTimeout(record, 400);
  });
  for (const type of ['change', 'click', 'pointerup', 'pointercancel', 'lostpointercapture', 'keyup']) {
    document.addEventListener(type, e => {
      if (type === 'keyup' && e.target.matches('textarea,input[type=text],input[type=number]')) return;
      record();
    });
  }
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    if (key === 's') { e.preventDefault(); if (!busy()) get(download).click(); return; }
    if (e.target.matches('textarea,input[type=text],input[type=number],[contenteditable]')) return;
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    step(key === 'y' || e.shiftKey ? 1 : -1);
  });
  reset();
  return {reset, record};
};
