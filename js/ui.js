// 共用的小工具
(function (root) {
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((k) => { if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k))); });
    return e;
  }

  function qrSvg(text, cell) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: cell || 6, margin: 2, scalable: true });
  }

  function makeCode() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    return c;
  }

  function landing(app) {
    const local = new URLSearchParams(location.search).has('local');
    const last = localStorage.getItem('xmas-last-host');
    app.innerHTML = '';
    app.append(el('div', { class: 'landing' },
      el('div', { class: 'big-emoji' }, '🎄'),
      el('h1', null, '聖誕派對遊戲'),
      el('p', { class: 'muted' }, '在大螢幕（電腦）上開啟派對，大家用手機掃 QR code 加入。'),
      el('button', { class: 'btn primary big', onclick: () => {
        const code = makeCode();
        localStorage.setItem('xmas-last-host', code);
        location.search = '?host=' + code + (local ? '&local=1' : '');
      } }, '🎉 開一場新派對'),
      last ? el('button', { class: 'btn', onclick: () => { location.search = '?host=' + last + (local ? '&local=1' : ''); } }, '↩️ 回到上一場派對（' + last + '）') : null,
      el('div', { class: 'join-box' },
        el('p', { class: 'muted' }, '用手機加入？輸入房號：'),
        el('form', { onsubmit: (e) => {
          e.preventDefault();
          const v = e.target.code.value.trim().toUpperCase();
          if (v) location.search = '?room=' + v + (local ? '&local=1' : '');
        } },
          el('input', { name: 'code', maxlength: 4, placeholder: 'ABCD', autocomplete: 'off', class: 'code-input' }),
          el('button', { class: 'btn' }, '加入'))
      )
    ));
  }

  function snow() {
    const s = document.getElementById('snow');
    if (!s) return;
    for (let i = 0; i < 30; i++) {
      const f = el('span', { class: 'flake' }, '❄');
      f.style.left = Math.random() * 100 + 'vw';
      f.style.animationDuration = 8 + Math.random() * 12 + 's';
      f.style.animationDelay = -Math.random() * 20 + 's';
      f.style.fontSize = 8 + Math.random() * 14 + 'px';
      f.style.opacity = 0.3 + Math.random() * 0.5;
      s.append(f);
    }
  }
  snow();

  function toast(msg) {
    const t = el('div', { class: 'toast' }, msg);
    document.body.append(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 2200);
  }

  function confetti(n) {
    const box = el('div', { class: 'confetti' });
    const items = ['🎉', '✨', '🎁', '⭐', '❄️', '🎊'];
    for (let i = 0; i < (n || 40); i++) {
      const c = el('span', null, items[i % items.length]);
      c.style.left = Math.random() * 100 + '%';
      c.style.animationDelay = Math.random() * 0.6 + 's';
      c.style.fontSize = 18 + Math.random() * 24 + 'px';
      box.append(c);
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 3500);
  }

  root.XUI = { h, el, qrSvg, landing, toast, confetti };
})(this);
