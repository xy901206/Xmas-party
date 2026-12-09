// 手機（玩家）畫面
(function (root) {
  const { el, toast, confetti } = root.XUI;
  const D = root.XDATA;
  const T = D.TEAMS;

  function start(app, code) {
    const local = XNET.LOCAL;
    const store = local ? sessionStorage : localStorage;
    let pid = store.getItem('xmas-pid');
    if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); store.setItem('xmas-pid', pid); }

    let view = null, offset = 0, curKey = null, cur = null, status = 'connecting';
    app.innerHTML = '';
    app.className = 'phone';
    const top = el('div', { class: 'ptop' });
    const body = el('div', { class: 'pbody' });
    const conn = el('div', { class: 'pconn' });
    app.append(top, body, conn);

    const net = new XNET.PlayerNet(code, pid, {
      onMessage: (m) => {
        if (!m) return;
        if (m.now) offset = Date.now() - m.now;
        if (m.t === 'view') { view = m.v; render(); }
      },
      onStatus: (s) => { status = s; showConn(); },
    });
    const act = (a) => net.act(a);
    function showConn() {
      conn.textContent = { online: '', connecting: '🟡 連線中…', nohost: '🔴 找不到房間，確認大螢幕已開啟，自動重試中…' }[status] || '';
      conn.style.display = conn.textContent ? 'block' : 'none';
      if (!view && status !== 'online') {
        body.innerHTML = '';
        body.append(el('div', { class: 'center' }, el('div', { class: 'big-emoji spin' }, '🎄'), el('p', null, '正在連到房間 ' + code + '…')));
      }
    }
    showConn();
    setTimeout(() => { if (!view && status === 'online') { view = { phase: 'join' }; render(); } }, 2500);

    // 防止螢幕休眠
    let wake = null;
    const keepAwake = async () => { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.onrelease = () => { wake = null; }; } } catch (e) {} };
    document.addEventListener('click', keepAwake);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

    const hostTime = (t) => t + offset;
    setInterval(() => {
      document.querySelectorAll('[data-deadline]').forEach((n) => {
        const s = Math.max(0, Math.ceil((hostTime(+n.dataset.deadline) - Date.now()) / 1000));
        n.textContent = '⏱️ ' + s + ' 秒';
        n.classList.toggle('hurry', s <= 10);
      });
    }, 250);

    function keyOf(v) {
      if (v.phase === 'join') return 'join';
      if (v.phase === 'race') return ['race', v.inRace, v.stage === 'over' ? 'over' + v.place : ''].join('|');
      const g = [v.phase, v.stage];
      if (v.phase === 'sorting') g.push((v.answers || []).filter((x) => x === 0 || x === 1).length);
      if (v.phase === 'undercover') g.push(v.round, v.myVote || '', v.alive);
      if (v.phase === 'telephone') g.push(v.step, v.submitted);
      if (v.phase === 'spectrum') g.push(v.round, v.isGiver, v.myGuess != null && v.stage === 'reveal');
      if (v.phase === 'gift') g.push(v.myTurn, v.myTurn ? (v.gifts || []).map((x) => x.id + x.ok).join() : '', !!v.got);
      if (v.phase === 'teams') g.push(v.me.team && v.me.team.id);
      return g.join('|');
    }

    function render() {
      const v = view;
      if (!v) return;
      if (v.me) {
        const t = v.me.team;
        top.innerHTML = '';
        top.append(el('span', { class: 'me' }, v.me.avatar + ' ' + v.me.name),
          t ? el('span', { class: 'ptag ' + t.id }, t.emoji + ' ' + t.name) : '',
          el('span', { class: 'score' }, '⭐ ' + v.me.score));
        top.style.display = 'flex';
      } else top.style.display = 'none';
      const k = keyOf(v);
      if (k !== curKey) {
        curKey = k;
        body.innerHTML = '';
        cur = (screens[v.phase] || screens.wait)(v);
        body.append(cur.el || cur);
        window.scrollTo(0, 0);
      } else if (cur && cur.update) cur.update(v);
    }

    const wait = (emoji, msg, sub) => el('div', { class: 'center' }, el('div', { class: 'big-emoji' }, emoji), el('h2', null, msg), sub ? el('p', { class: 'muted' }, sub) : null);

    function cluesForm(v, title) {
      const clues = (v.me && v.me.clues) || ['', '', ''];
      const inputs = [0, 1, 2].map((i) => el('input', { maxlength: 20, value: clues[i] || '', placeholder: ['例：軟軟的', '例：冬天用得到', '例：可以吃'][i] }));
      const saved = el('span', { class: 'saved' }, clues.some(Boolean) ? '✅ 已儲存' : '');
      return el('div', { class: 'panel' },
        el('h3', null, title || '🎁 寫下你帶來的禮物的 3 個線索'),
        el('p', { class: 'muted' }, '不要太明顯，讓大家猜猜看！抽禮物時只會看到線索。'),
        ...inputs,
        el('button', { class: 'btn primary', onclick: () => { act({ type: 'clues', clues: inputs.map((x) => x.value) }); saved.textContent = '✅ 已儲存'; toast('線索已儲存'); } }, '儲存線索'), saved);
    }

    const screens = {
      wait: () => wait('⏳', '請稍候…'),
      kicked: () => wait('👋', '你已被移出這場派對'),

      join: () => {
        let avatar = store.getItem('xmas-avatar') || D.AVATARS[Math.floor(Math.random() * 8)];
        const name = el('input', { maxlength: 12, placeholder: '你的名字', value: localStorage.getItem('xmas-name') || '' });
        const grid = el('div', { class: 'avatar-grid' });
        D.AVATARS.forEach((a) => {
          const b = el('button', { class: 'av-btn' + (a === avatar ? ' sel' : ''), onclick: () => { avatar = a; grid.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); } }, a);
          grid.append(b);
        });
        return el('form', { class: 'panel', onsubmit: (e) => {
          e.preventDefault();
          const n = name.value.trim();
          if (!n) { toast('請輸入名字'); return; }
          localStorage.setItem('xmas-name', n); store.setItem('xmas-avatar', avatar);
          act({ type: 'join', name: n, avatar });
          keepAwake();
        } }, el('h1', null, '🎄 加入聖誕派對'), el('p', { class: 'muted' }, '房號 ' + code), name, el('p', null, '選一個頭像'), grid, el('button', { class: 'btn primary big' }, '加入！'));
      },

      lobby: (v) => el('div', null, wait('🎉', '你已加入！', '看大螢幕，等主持人開始'), cluesForm(v)),
      menu: (v) => el('div', null, wait('🎮', '主持人正在選遊戲…', '看大螢幕'), cluesForm(v, '🎁 禮物線索（還可以修改）')),

      sorting: (v) => {
        const a = v.answers || [];
        const i = D.SORT_QUESTIONS.findIndex((_, k) => a[k] !== 0 && a[k] !== 1);
        if (i < 0) return wait('✅', '答完了！', '等大家答完，看大螢幕揭曉分組');
        const q = D.SORT_QUESTIONS[i];
        return el('div', { class: 'center' }, el('p', { class: 'muted' }, `第 ${i + 1} / ${D.SORT_QUESTIONS.length} 題`), el('h2', null, '你比較喜歡？'),
          el('div', { class: 'choice2' },
            el('button', { class: 'btn choice', onclick: () => act({ type: 'sort', i, v: 0 }) }, q[0]),
            el('div', { class: 'or' }, 'or'),
            el('button', { class: 'btn choice', onclick: () => act({ type: 'sort', i, v: 1 }) }, q[1])));
      },

      teams: (v) => {
        const t = v.me.team;
        if (!t) return wait('⏳', '分組中…');
        confetti(25);
        return el('div', { class: 'center team-reveal ' + t.id }, el('div', { class: 'big-emoji' }, t.emoji), el('h1', null, '你是 ' + t.name + '！'),
          el('p', null, '隊友：'), el('div', { class: 'mates' }, (v.mates || []).map((m) => el('span', { class: 'ptag ' + t.id }, m))));
      },

      undercover: (v) => {
        if (v.sub === 'spectator') return wait('👀', '這局你是觀眾', '下一局就能加入');
        const wordCard = () => {
          const w = el('div', { class: 'word-card hidden' }, el('small', null, '你的詞（點一下顯示／隱藏）'), el('b', null, v.word));
          w.onclick = () => w.classList.toggle('hidden');
          return w;
        };
        if (v.stage === 'over') {
          const won = (v.winner === 'uc') === v.wasUc;
          if (won) confetti();
          return el('div', { class: 'center' }, el('div', { class: 'big-emoji' }, won ? '🎉' : '😭'),
            el('h1', null, v.winner === 'civ' ? '平民獲勝！' : '臥底獲勝！'),
            el('p', null, v.wasUc ? '你是臥底！' : '你是平民'),
            el('p', null, `平民：${v.civWord}　臥底：${v.ucWord}`));
        }
        if (!v.alive) return el('div', { class: 'center' }, wait('👻', '你已出局', '繼續看大家演戲吧'), wordCard());
        if (v.stage === 'vote') {
          if (v.myVote) return el('div', { class: 'center' }, wait('🗳️', '已投票', '等其他人投完'), wordCard());
          return el('div', { class: 'center' }, el('h2', null, '🗳️ 誰是臥底？'), wordCard(),
            el('div', { class: 'vote-list' }, (v.candidates || []).map((c) => el('button', { class: 'btn', onclick: () => act({ type: 'uc_vote', target: c.pid }) }, c.label))));
        }
        return el('div', { class: 'center' }, el('h2', null, `🕵️ 第 ${v.round} 輪`), wordCard(),
          el('p', null, '照大螢幕的順序，用一句話描述你的詞。'), el('p', { class: 'muted' }, '小心！你可能就是臥底 😏'));
      },

      telephone: (v) => {
        if (v.stage === 'spectator') return wait('👀', '這局你是觀眾');
        if (v.stage === 'reveal' || v.stage === 'over') return wait('📺', '看大螢幕！', '一起看看題目變成什麼了');
        if (v.submitted) return wait('✅', '已送出！', '等其他人完成這一回合');
        const timer = el('div', { class: 'timer', 'data-deadline': v.deadline });
        const head = el('p', { class: 'muted' }, `第 ${v.step + 1} / ${v.R} 回合`);
        if (v.kind === 'prompt' || v.kind === 'guess') {
          const inp = el('input', { maxlength: 40, placeholder: v.kind === 'prompt' ? '寫一個好笑又能畫的題目' : '這是在畫什麼？' });
          const kids = [head, timer];
          if (v.kind === 'prompt') {
            kids.push(el('h2', null, '✍️ 寫一個題目'), inp,
              el('button', { class: 'btn ghost', type: 'button', onclick: () => { inp.value = D.TELEPHONE_PROMPTS[Math.floor(Math.random() * D.TELEPHONE_PROMPTS.length)]; } }, '🎲 隨機題目'));
          } else {
            kids.push(el('h2', null, '🤔 這是在畫什麼？'),
              v.prev && v.prev.data ? el('img', { class: 'guess-img', src: v.prev.data }) : el('div', { class: 'blank' }, '（上一位沒畫，自由發揮！）'), inp);
          }
          kids.push(el('button', { class: 'btn primary big', type: 'submit' }, '送出'));
          return el('form', { class: 'panel center', onsubmit: (e) => { e.preventDefault(); act({ type: 'tel_submit', text: inp.value || '（空白）' }); } }, kids);
        }
        // 畫圖
        const pad = drawPad();
        return el('div', { class: 'center' }, head, timer, el('h2', null, '🎨 請畫出：'), el('div', { class: 'to-draw' }, v.prev ? v.prev.data : ''),
          pad.el, el('button', { class: 'btn primary big', onclick: () => act({ type: 'tel_submit', img: pad.export() }) }, '畫好了，送出'));
      },

      spectrum: (v) => {
        const T2 = T[v.activeTeam];
        const labels = el('div', { class: 'sp-labels' }, el('span', null, '⬅️ ' + v.pair[0]), el('span', null, v.pair[1] + ' ➡️'));
        if (v.stage === 'over') return wait('🌈', '光譜猜心結束！', '看大螢幕的結果');
        if (v.stage === 'reveal') {
          return el('div', { class: 'center' }, el('h2', null, '🎯 答案是 ' + v.target), labels,
            el('div', { class: 'sp-bar small' }, el('div', { class: 'target', style: { left: v.target + '%' } }, '🎯'),
              v.myGuess != null ? el('div', { class: 'guess me', style: { left: v.myGuess + '%' } }, '🙋') : null),
            v.myGuess != null ? el('p', null, `你猜 ${v.myGuess}，差了 ${Math.abs(v.myGuess - v.target)}`) : null,
            el('p', { class: 'muted' }, '看大螢幕的得分'));
        }
        if (v.isGiver) {
          if (v.stage !== 'clue') return el('div', { class: 'center' }, el('h2', null, '你的提示：「' + v.clue + '」'), el('p', null, '目標位置：' + v.target), el('p', { class: 'muted' }, '不能說話提示喔！等隊友猜'));
          const inp = el('input', { maxlength: 30, placeholder: '輸入一個提示詞' });
          return el('form', { class: 'panel center', onsubmit: (e) => { e.preventDefault(); if (inp.value.trim()) act({ type: 'sp_clue', text: inp.value }); } },
            el('h2', null, '🎤 你是出題者！'), el('p', null, '目標在光譜的這個位置：'), labels,
            el('div', { class: 'sp-bar small' }, el('div', { class: 'target', style: { left: v.target + '%' } }, '🎯')),
            el('p', { class: 'muted' }, `給一個詞，讓隊友猜到 🎯 在哪。例如光譜是「冷 ↔ 熱」，目標偏右，你可以說「溫泉」。`),
            inp, el('button', { class: 'btn primary big' }, '送出提示'));
        }
        if (v.stage === 'clue') return wait('💭', `${v.giverName} 正在想提示…`, `${T2.emoji} ${T2.name} 的回合，第 ${v.round} / ${v.total} 題`);
        const mine = v.me.team && v.me.team.id === v.activeTeam;
        const slider = el('input', { type: 'range', min: 0, max: 100, value: v.myGuess != null ? v.myGuess : 50, class: 'sp-slider' });
        const val = el('div', { class: 'sp-val' }, slider.value);
        slider.oninput = () => { val.textContent = slider.value; };
        const sent = el('p', { class: 'saved' }, v.myGuess != null ? '✅ 已送出（可以再改）' : '');
        return el('div', { class: 'center' }, el('p', { class: 'muted' }, mine ? '你們隊的回合！猜準每人最多 +120' : '對手的回合，猜得準可以偷分（最多 +60）'),
          el('div', { class: 'clue' }, '「' + v.clue + '」'), labels, slider, val,
          el('button', { class: 'btn primary big', onclick: () => { act({ type: 'sp_guess', v: +slider.value }); sent.textContent = '✅ 已送出（可以再改）'; } }, '送出我的猜測'), sent);
      },

      race: (v) => {
        if (!v.inRace) return wait('👀', '這場你是觀眾', '下一場就能加入');
        if (v.stage === 'over') { if (v.place <= 3) confetti(); return wait(['', '🥇', '🥈', '🥉'][v.place] || '🏁', `你是第 ${v.place} 名！`, '看大螢幕'); }
        const bar = el('div', { class: 'progress' }, el('div', { class: 'fill' }));
        const msg = el('h1', { class: 'race-msg' });
        const tap = el('button', { class: 'btn tap' }, '👆 搖不動？狂點這裡');
        let pending = 0, lastMag = 0, lastShake = 0;
        tap.addEventListener('pointerdown', (e) => { e.preventDefault(); pending += 0.6; });
        const onMotion = (e) => {
          const a = e.accelerationIncludingGravity || e.acceleration;
          if (!a) return;
          const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
          const now = Date.now();
          if (Math.abs(mag - lastMag) > 12 && now - lastShake > 90) { pending += 1; lastShake = now; if (navigator.vibrate) navigator.vibrate(10); }
          lastMag = mag;
        };
        const enable = el('button', { class: 'btn primary big', onclick: async () => {
          try { if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch (e) {}
          window.addEventListener('devicemotion', onMotion);
          enable.remove(); toast('準備好了！');
          keepAwake();
        } }, '✋ 準備好了（啟用搖晃）');
        const sendT = setInterval(() => {
          if (!document.body.contains(bar)) { clearInterval(sendT); window.removeEventListener('devicemotion', onMotion); return; }
          if (pending > 0 && box.v.stage === 'go' && !box.v.place) { act({ type: 'race', n: Math.round(pending * 10) / 10 }); }
          pending = 0;
        }, 200);
        const update = (nv) => {
          box.v = nv;
          bar.firstChild.style.width = Math.min(100, nv.progress / nv.goal * 100) + '%';
          msg.textContent = nv.place ? `🏁 第 ${nv.place} 名抵達！` : { ready: '等主持人按開始', countdown: '準備……', go: '搖！搖！搖！🦌' }[nv.stage] || '';
          if (nv.stage === 'countdown') {
            const left = Math.ceil((hostTime(nv.startAt) - Date.now()) / 1000);
            if (left > 0) msg.textContent = '準備…… ' + left;
          }
          tap.style.display = nv.stage === 'go' && !nv.place ? 'block' : 'none';
        };
        const box = { el: el('div', { class: 'center race-phone' }, msg, el('div', { class: 'big-emoji' }, '🦌'), bar, enable, tap), update, v: v };
        update(v);
        const cd = setInterval(() => { if (!document.body.contains(bar)) return clearInterval(cd); if (box.v.stage === 'countdown') update(box.v); }, 200);
        return box;
      },

      gift: (v) => {
        if (v.stage === 'setup') return el('div', null, wait('🎁', '交換禮物要開始了！'), cluesForm(v, '🎁 最後確認你的禮物線索'));
        const gotBox = v.got ? el('div', { class: 'panel got' }, el('h2', null, '🎁 你拿到的禮物'), el('p', null, `#${v.got.num}，是 ${v.got.fromAvatar} ${v.got.from} 送的！`),
          el('ul', null, v.got.clues.map((c) => el('li', null, c)))) : null;
        if (v.stage === 'done') { if (v.got) confetti(); return el('div', null, wait('🎄', '聖誕快樂！'), gotBox); }
        if (v.myTurn) {
          if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
          return el('div', { class: 'center' }, el('h1', null, '🎉 輪到你選了！'), el('p', { class: 'muted' }, '只能看線索，選一個你最想要的'),
            el('div', { class: 'pick-list' }, (v.gifts || []).map((gf) => el('button', {
              class: 'gift-btn' + (gf.ok ? '' : ' no'), disabled: !gf.ok,
              onclick: () => { if (confirm(`確定選 #${gf.num}？`)) act({ type: 'gift_pick', gift: gf.id }); },
            }, el('b', null, '#' + gf.num), el('ul', null, (gf.clues.length ? gf.clues : ['（神秘禮物）']).map((c) => el('li', null, c))), gf.ok ? null : el('small', null, '（為了讓最後一位不會拿到自己的，這個先保留）')))));
        }
        const box = el('div', null);
        const line = el('h2', null);
        const sub = el('p', { class: 'muted' });
        const update = (nv) => {
          line.textContent = nv.got ? '已選好！' : `現在輪到 ${nv.pickerName} 選`;
          sub.textContent = nv.got ? '看大家揭曉吧' : (nv.turnsAway > 0 ? `你是第 ${nv.position} 位，再等 ${nv.turnsAway} 人` : '');
        };
        update(v);
        box.append(el('div', { class: 'center' }, el('div', { class: 'big-emoji' }, '🎁'), line, sub), gotBox);
        return { el: box, update };
      },
    };

    // 畫板
    function drawPad() {
      const size = 320;
      const c = el('canvas', { width: size, height: size, class: 'pad' });
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      let color = '#222', width = 5, drawing = false, last = null;
      const history = [];
      const pos = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * size / r.width, (e.clientY - r.top) * size / r.height]; };
      c.addEventListener('pointerdown', (e) => {
        e.preventDefault(); c.setPointerCapture(e.pointerId);
        history.push(ctx.getImageData(0, 0, size, size)); if (history.length > 20) history.shift();
        drawing = true; last = pos(e);
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(last[0], last[1], width / 2, 0, Math.PI * 2); ctx.fill();
      });
      c.addEventListener('pointermove', (e) => {
        if (!drawing) return;
        e.preventDefault();
        const p = pos(e);
        ctx.strokeStyle = color; ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
        last = p;
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { drawing = false; }));
      const colors = ['#222', '#e63946', '#2a9d8f', '#1d70d1', '#f4a261', '#8e44ad', '#8b5a2b', '#fff'];
      const tools = el('div', { class: 'pad-tools' });
      colors.forEach((col) => {
        const b = el('button', { class: 'swatch' + (col === color ? ' sel' : ''), style: { background: col }, title: col === '#fff' ? '橡皮擦' : '' }, col === '#fff' ? '🧽' : '');
        b.onclick = () => { color = col; width = col === '#fff' ? 18 : width === 18 ? 5 : width; tools.querySelectorAll('.swatch').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); };
        tools.append(b);
      });
      const sizes = el('div', { class: 'pad-tools' },
        el('button', { class: 'btn ghost small', onclick: () => { width = 3; } }, '細'),
        el('button', { class: 'btn ghost small', onclick: () => { width = 7; } }, '中'),
        el('button', { class: 'btn ghost small', onclick: () => { width = 14; } }, '粗'),
        el('button', { class: 'btn ghost small', onclick: () => { const h = history.pop(); if (h) ctx.putImageData(h, 0, 0); } }, '↩️ 復原'),
        el('button', { class: 'btn ghost small', onclick: () => { history.push(ctx.getImageData(0, 0, size, size)); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size); } }, '🗑️ 清除'));
      return { el: el('div', { class: 'padbox' }, c, tools, sizes), export: () => c.toDataURL('image/jpeg', 0.6) };
    }
  }

  root.XPLAYER = { start };
})(this);
