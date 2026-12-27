// 二维码工具：生成（qrcode-generator）+ 识别（jsQR），全部本地运行。
(function () {
  "use strict";

  // qrcode-generator 默认按单字节切字符串；切到内置 UTF-8 以支持中文。
  if (window.qrcode && window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs["UTF-8"]) {
    window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs["UTF-8"];
  }

  function $(id) { return document.getElementById(id); }

  // —— Tab 切换 ——
  var tabs = [{ btn: $("tab-gen"), panel: $("panel-gen") }, { btn: $("tab-read"), panel: $("panel-read") }];
  tabs.forEach(function (t, i) {
    t.btn.addEventListener("click", function () {
      tabs.forEach(function (o, j) {
        o.btn.classList.toggle("active", o === t);
        o.btn.setAttribute("aria-selected", o === t ? "true" : "false");
        o.panel.hidden = o !== t;
      });
    });
  });

  function setHint(el, msg, isErr) {
    el.textContent = msg;
    el.classList.toggle("err", !!isErr);
  }

  // ============ 生成 ============
  var genCanvas = $("qr-canvas");
  var genHint = $("gen-hint");
  var genDownload = $("gen-download");

  function utf8Len(s) { return new TextEncoder().encode(s).length; }

  const mode = $('gen-mode');
  const input = $('gen-input');
  const preview = $('batch-preview');
  const templateKey = 'allinone:qr:templates';
  let templates = [];
  try {
    const stored = JSON.parse(localStorage.getItem(templateKey) || '[]');
    if (Array.isArray(stored)) templates = stored.filter(t => typeof t?.name === 'string' && typeof t.text === 'string');
  } catch { /* 本机存储可能被禁用 */ }

  function saveTemplates(next) {
    try { localStorage.setItem(templateKey, JSON.stringify(next)); }
    catch { setHint(genHint, '模板保存失败，请检查本机存储权限。', true); return; }
    templates = next;
    showTemplates();
    setHint(genHint, '已更新本机模板。');
  }
  function showTemplates() {
    $('template-list').replaceChildren();
    templates.forEach(t => {
      const row = document.createElement('div');
      row.className = 'actions';
      const apply = document.createElement('button');
      const remove = document.createElement('button');
      apply.className = remove.className = 'btn';
      apply.textContent = t.name;
      remove.textContent = '删除';
      apply.onclick = () => { input.value = t.text; $('template-name').value = t.name; reset(); input.focus(); };
      remove.onclick = () => { if (confirm('删除模板「' + t.name + '」？')) saveTemplates(templates.filter(x => x !== t)); };
      row.append(apply, remove);
      $('template-list').append(row);
    });
  }
  $('save-template').onclick = () => {
    const name = $('template-name').value.trim();
    if (!name || !input.value.trim()) return setHint(genHint, '请填写模板名称和内容。', true);
    if (templates.some(t => t.name === name) && !confirm('覆盖同名模板？')) return;
    saveTemplates([{ name, text: input.value }, ...templates.filter(t => t.name !== name)]);
  };
  showTemplates();

  function reset() {
    $('gen-wifi').hidden = mode.value !== 'wifi';
    $('gen-text').hidden = mode.value === 'wifi';
    $('wifi-password').disabled = $('wifi-auth').value === 'nopass';
    $('qr-templates').hidden = mode.value !== 'text';
    $('gen-preview').hidden = true;
    genCanvas.width = 0;
    preview.replaceChildren();
    genDownload.disabled = true;
    genDownload.textContent = mode.value === 'batch' ? '下载整页 PNG' : '下载 PNG';
    setHint(genHint, mode.value === 'batch' ? '每行一个，最多 30 个。可逐张下载或保存整页。' : '按 Ctrl / ⌘ + Enter 生成二维码。');
  }
  $('panel-gen').addEventListener('input', e => { if (e.target.id !== 'template-name') reset(); });
  mode.onchange = () => { $('wifi-password').value = ''; reset(); };
  $('panel-gen').addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); generate(); }
  });
  function wifi() {
    const escape = s => s.replace(/[\\;,:\"]/g, '\\$&');
    const auth = $('wifi-auth').value;
    const ssid = $('wifi-name').value;
    const pwd = $('wifi-password').value;
    if (!ssid || (auth !== 'nopass' && !pwd)) return '';
    return `WIFI:T:${auth};S:${escape(ssid)};${auth === 'nopass' ? '' : 'P:' + escape(pwd) + ';'}H:${$('wifi-hidden').checked};;`;
  }

  function render(canvas, text) {
      var size = Number($('gen-size').value);
      var qr = window.qrcode(0, $('gen-ecc').value);
      qr.addData(text);
      qr.make();
      var count = qr.getModuleCount();
      var quiet = 4; // 静区（白边），提高扫码兼容性
      var cell = Math.max(1, Math.floor(size / (count + quiet * 2)));
      var px = cell * (count + quiet * 2);
      canvas.width = px;
      canvas.height = px;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, px, px);
      ctx.fillStyle = "#111111";
      for (var r = 0; r < count; r++) {
        for (var c = 0; c < count; c++) {
          if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
        }
      }
      return px;
  }
  function generate() {
    reset();
    const batch = mode.value === 'batch';
    const contents = batch ? input.value.split(/\r?\n/).filter(line => line.trim()) : [mode.value === 'wifi' ? wifi() : input.value];
    if (!contents[0]) return setHint(genHint, '请先填写完整内容。', true);
    if (contents.length > 30) return setHint(genHint, '每批最多 30 个，请分批生成。', true);
    let current = 0;
    try {
      genCanvas.hidden = batch;
      for (const text of contents) {
        current++;
        const canvas = batch ? document.createElement('canvas') : genCanvas;
        const size = render(canvas, text);
        if (batch) {
          const link = document.createElement('a');
          link.href = canvas.toDataURL('image/png');
          link.download = `qrcode-${current}.png`;
          link.append(canvas, `下载第 ${current} 个`);
          preview.append(link);
        } else setHint(genHint, `${size} × ${size} px · ${utf8Len(text)} 字节`);
      }
      if (batch) setHint(genHint, `已生成 ${current} 个二维码。`);
      $('gen-preview').hidden = false;
      genDownload.disabled = false;
    } catch {
      reset();
      setHint(genHint, `${batch ? '第 ' + current + ' 个' : ''}生成失败。请缩短内容或降低纠错级别。`, true);
    }
  }

  $("gen-btn").addEventListener("click", generate);
  genDownload.addEventListener("click", function () {
    var a = document.createElement("a");
    const codes = preview.querySelectorAll('canvas');
    if (codes.length) {
      const cell = Math.min(640, Number($('gen-size').value));
      const cols = Math.min(5, Math.ceil(Math.sqrt(codes.length)));
      genCanvas.width = cols * cell;
      genCanvas.height = Math.ceil(codes.length / cols) * cell;
      const ctx = genCanvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, genCanvas.width, genCanvas.height);
      ctx.imageSmoothingEnabled = false;
      codes.forEach((code, i) => {
        const size = Math.min(cell, code.width);
        const d = Math.floor((cell - size) / 2);
        ctx.drawImage(code, i % cols * cell + d, Math.floor(i / cols) * cell + d, size, size);
      });
    }
    a.href = genCanvas.toDataURL('image/png');
    a.download = codes.length ? 'qrcodes.png' : 'qrcode.png';
    a.click();
  });

  // ============ 识别 ============
  var readCanvas = $("read-canvas");
  var readHint = $("read-hint");
  var readOut = $("read-out");
  var readText = $("read-text");
  var readOpen = $("read-open");
  var lastObjectUrl = null;

  function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { setHint(readHint, "请选择图片文件（PNG / JPEG / WebP）。", true); return; }
    if (lastObjectUrl) URL.revokeObjectURL(lastObjectUrl);
    lastObjectUrl = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () { URL.revokeObjectURL(lastObjectUrl); decodeImage(img); };
    img.onerror = function () { setHint(readHint, "图片读取失败，请换一张试试。", true); };
    img.src = lastObjectUrl;
  }

  function decodeImage(img) {
    var maxDim = 2000;
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    if (!w || !h) { setHint(readHint, "图片尺寸异常。", true); return; }
    var scale = Math.min(1, maxDim / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    readCanvas.width = w;
    readCanvas.height = h;
    var ctx = readCanvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    var data = ctx.getImageData(0, 0, w, h);
    var code = window.jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" });
    $("read-preview").hidden = false;
    if (code && code.data) {
      readOut.hidden = false;
      readText.value = code.data;
      var isUrl = /^https?:\/\//i.test(code.data);
      readOpen.hidden = !isUrl;
      if (isUrl) readOpen.href = code.data;
      setHint(readHint, "识别成功（内容 " + utf8Len(code.data) + " 字节）。");
    } else {
      readOut.hidden = true;
      setHint(readHint, "未在图片中识别到二维码。可尝试更清晰、完整的截图（保留四角定位框）。", true);
    }
  }

  $("read-drop").addEventListener("click", function () { $("read-file").click(); });
  $("read-drop").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("read-file").click(); } });
  $("read-file").addEventListener("change", function (e) { handleFile(e.target.files && e.target.files[0]); });

  var drop = $("read-drop");
  ["dragenter", "dragover"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handleFile(f);
  });

  // 粘贴截图直接识别（无需切换焦点，页面内任意位置粘贴）
  document.addEventListener("paste", function (e) {
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (/^image\//.test(items[i].type)) {
        $('tab-read').click();
        handleFile(items[i].getAsFile());
        break;
      }
    }
  });

  $("read-copy").addEventListener("click", function () {
    var btn = $("read-copy");
    if (!navigator.clipboard) { readText.select(); setHint(readHint, '已选中内容，请手动复制。'); return; }
    navigator.clipboard.writeText(readText.value).then(function () {
      btn.textContent = "已复制 ✓";
      setTimeout(function () { btn.textContent = "复制内容"; }, 1500);
    }, function () {
      setHint(readHint, "复制失败：请手动全选复制。", true);
    });
  });
})();
