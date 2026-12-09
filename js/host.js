// 大螢幕（主持）畫面
(function (root) {
  const { h, el, qrSvg, toast, confetti } = root.XUI;
  const D = root.XDATA;
  const T = D.TEAMS;

  function start(app, code) {
    const key = 'xmas-host-' + code;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    const party = new XLOGIC.Party(code, saved);
    localStorage.setItem('xmas-last-host', code);
    const local = XNET.LOCAL;
    const joinUrl = location.origin + location.pathname + '?room=' + code + (local ? '&local=1' : '');
    const known = new Set(party.s.order);
    const lastSent = {};
    let status = 'connecting';
    let lastGiftAnim = party.s.game && party.s.game.last ? party.s.game.last.at : 0;

    const net = new XNET.HostNet(code, {
      onMessage: (pid, a) => { known.add(pid); party.handle(pid, a); },
      onPresence: (pid, on, hello) => {
        known.add(pid);
        if (hello) delete lastSent[pid];
        party.setOnline(pid, on);
      },
      onStatus: (s) => { status = s; setTimeout(render, 0); },
    });

    let saveT = null, frame = null;
    party.changed = () => {
      broadcast();
      if (!frame) frame = requestAnimationFrame(() => { frame = null; render(); });
      clearTimeout(saveT);
      saveT = setTimeout(() => { try { localStorage.setItem(key, JSON.stringify(party.s)); } catch (e) {} }, 400);
    };

    function broadcast(force) {
      const now = Date.now();
      known.forEach((pid) => {
        const v = party.viewFor(pid);
        const js = JSON.stringify(v);
        if (!force && lastSent[pid] === js) return;
        lastSent[pid] = js;
        net.send(pid, { t: 'view', v, now });
      });
    }
    setInterval(() => { party.tick(Date.now()); }, 300);
    // 心跳：讓手機知道主機還在
    setInterval(() => { known.forEach((pid) => net.send(pid, { t: 'ping', now: Date.now() })); }, 5000);
    // 計時器畫面更新
    setInterval(() => { document.querySelectorAll('[data-deadline]').forEach((n) => {
      const s = Math.max(0, Math.ceil((+n.dataset.deadline - Date.now()) / 1000));
      n.textContent = s + ' 秒';
      n.classList.toggle('hurry', s <= 10);
    }); }, 250);

    // ---------- 版面 ----------
    app.innerHTML = '';
    app.className = 'host';
    const header = el('header', { class: 'host-head' });
    const stage = el('main', { class: 'stage' });
    const side = el('aside', { class: 'side' });
    const controls = el('footer', { class: 'controls' });
    app.append(header, el('div', { class: 'host-body' }, stage, side), controls);

    const btn = (label, fn, cls) => el('button', { class: 'btn ' + (cls || ''), onclick: fn }, label);
    const pl = (pid) => party.s.players[pid] || { name: '?', avatar: '❔' };
    const tag = (pid) => { const p = pl(pid); return `<span class="ptag ${p.team || ''}">${h(p.avatar)} ${h(p.name)}</span>`; };

    function render() {
      const s = party.s, g = s.game;
      const ts = party.teamScores();
      header.innerHTML = `
        <div class="brand"><span class="script">Merry Christmas</span> 聖誕派對 <span class="code">房號 ${h(code)}</span></div>
        ${s.teamsFormed ? `<div class="teamscore"><span class="cat">${T.cat.emoji} ${T.cat.name} ${ts.cat}</span><span class="dog">${T.dog.emoji} ${T.dog.name} ${ts.dog}</span></div>` : ''}
        <div class="net ${status}">${{ ready: '🟢 連線正常', connecting: '🟡 連線中…', reconnecting: '🟠 重新連線中…' }[status] || status}${local ? '（本機測試模式）' : ''}</div>`;
      renderSide();
      controls.innerHTML = '';
      stage.innerHTML = '';
      const fn = ({ lobby, sorting, teams, menu, undercover, telephone, spectrum, race, gift })[s.phase];
      if (fn) fn(g);
      if (!['lobby', 'menu', 'sorting', 'teams'].includes(s.phase)) controls.append(btn('🏠 回遊戲選單', () => { if (confirm('確定回到選單？目前這局會結束。')) party.goMenu(); }, 'ghost'));
    }

    function renderSide() {
      const s = party.s;
      const showQr = s.phase !== 'lobby';
      side.innerHTML = (showQr ? `<div class="mini-qr">${qrSvg(joinUrl, 4)}<div>掃描加入 · ${h(code)}</div></div>` : '') +
        '<h3>玩家 (' + party.players.length + ')</h3>';
      const list = el('ol', { class: 'plist' });
      party.ranking().forEach((p) => {
        const on = party.online[p.pid] !== false && party.online[p.pid] !== undefined;
        const li = el('li', { class: (p.team || '') + (on ? '' : ' off'), title: '點一下可以調整分數或移除玩家' },
          el('span', { class: 'dot' }), `${p.avatar} ${p.name}`, el('b', null, String(p.score || 0)));
        li.onclick = () => playerMenu(p);
        list.append(li);
      });
      side.append(list);
    }

    function playerMenu(p) {
      const v = prompt(`${p.name}：輸入要加減的分數（例如 50 或 -50）。\n輸入「移除」可以把這位玩家移出派對。`, '');
      if (v == null) return;
      if (v.trim() === '移除') { if (confirm('確定移除 ' + p.name + '？')) party.kick(p.pid); return; }
      const n = parseInt(v, 10);
      if (!isNaN(n)) party.adjust(p.pid, n);
    }

    // ---------- 各階段 ----------
    function lobby() {
      stage.innerHTML = `
        <div class="lobby">
          <div class="qr-big">${qrSvg(joinUrl, 8)}</div>
          <div class="lobby-info">
            <h1>📱 用手機掃 QR code 加入！</h1>
            <p class="muted url">${h(joinUrl)}</p>
            <p>加入後，記得在手機上寫下你帶來的禮物的 <b>3 個線索</b>（最後抽禮物會用到）。</p>
            <div class="avatars">${party.players.map((p) => `<div class="av">${h(p.avatar)}<small>${h(p.name)}</small>${p.clues.some(Boolean) ? '<i>🎁</i>' : ''}</div>`).join('') || '<p class="muted">等待玩家加入…</p>'}</div>
          </div>
        </div>`;
      controls.append(btn('🐱🐶 開始分組測驗', () => party.startSorting(), 'primary'),
        btn('跳過分組，直接到遊戲選單', () => party.goMenu(), 'ghost'));
    }

    function sorting() {
      const nq = D.SORT_QUESTIONS.length;
      stage.innerHTML = `
        <div class="center">
          <h1>🐱 貓派 還是 🐶 狗派？</h1>
          <p class="lead">在手機上回答 ${nq} 題二選一，系統會把喜好相近的人分在同一隊！</p>
          <div class="qs">${D.SORT_QUESTIONS.map((q) => `<span>${h(q[0])} <i>vs</i> ${h(q[1])}</span>`).join('')}</div>
          <h2>已完成 ${party.sortProgress()} / ${party.players.length}</h2>
          <div class="avatars">${party.players.map((p) => {
            const a = party.s.sortAnswers[p.pid] || [];
            const done = a.filter((x) => x === 0 || x === 1).length >= nq;
            return `<div class="av ${done ? 'done' : 'wait'}">${h(p.avatar)}<small>${h(p.name)}</small></div>`;
          }).join('')}</div>
        </div>`;
      controls.append(btn('✨ 揭曉分組', () => { party.revealTeams(); confetti(); }, 'primary'));
    }

    function teams() {
      const col = (t) => `<div class="teamcol ${t}"><h2>${T[t].emoji} ${T[t].name}</h2>${party.players.filter((p) => p.team === t).map((p) => `<button class="member" data-pid="${h(p.pid)}">${h(p.avatar)} ${h(p.name)}</button>`).join('')}</div>`;
      stage.innerHTML = `<div class="center"><h1>分組結果出爐！</h1><div class="teams">${col('cat')}<div class="vs">VS</div>${col('dog')}</div><p class="muted">主持人可以點名字把人換到另一隊。</p></div>`;
      stage.querySelectorAll('.member').forEach((b) => { b.onclick = () => party.swapTeam(b.dataset.pid); });
      controls.append(btn('🎮 前往遊戲選單', () => party.goMenu(), 'primary'));
    }

    function menu() {
      const done = party.s.done || {};
      const games = [
        ['undercover', '🕵️', '誰是臥底', '每人拿到一個詞，只有臥底不一樣。描述、投票、抓出臥底！', () => party.startUndercover()],
        ['telephone', '🎨', '畫畫傳話', '寫題目 → 畫出來 → 猜是什麼 → 再畫…最後看看變成什麼！', () => party.startTelephone(Date.now())],
        ['spectrum', '🌈', '光譜猜心', '隊友給一個提示，大家猜目標在光譜上的位置。貓狗兩隊對決！', () => party.startSpectrum(6)],
        ['race', '🦌', '搖搖馴鹿賽跑', '瘋狂搖手機，讓你的馴鹿衝第一！', () => party.startRace()],
      ];
      const wrap = el('div', { class: 'menu' }, el('h1', null, '選一個遊戲'));
      const grid = el('div', { class: 'cards' });
      games.forEach(([id, emo, name, desc, go]) => {
        grid.append(el('button', { class: 'card game', onclick: () => {
          const err = go();
          if (err === 'need3') toast('至少要 3 位玩家');
          if (err === 'needTeams') toast('需要先分組，而且每隊至少 2 人');
        } }, el('div', { class: 'emo' }, emo), el('h2', null, name), el('p', null, desc), done[id] ? el('span', { class: 'badge' }, '✓ 玩過 ' + done[id] + ' 次') : null));
      });
      grid.append(el('button', { class: 'card game gift', onclick: () => party.startGiftSetup() },
        el('div', { class: 'emo' }, '🎁'), el('h2', null, '交換禮物：線索盲選'), el('p', null, '分數越高越早選！只能看線索挑禮物，選完才揭曉是誰送的。')));
      wrap.append(grid, scoreboard());
      stage.append(wrap);
      controls.append(btn('📋 回大廳（大 QR code）', () => { party.s.phase = 'lobby'; party.emit(); }, 'ghost'));
      if (!party.s.teamsFormed) controls.append(btn('🐱🐶 進行分組測驗', () => party.startSorting(), 'ghost'));
    }

    function scoreboard() {
      const r = party.ranking().slice(0, 10);
      return el('div', { class: 'scoreboard' }, el('h3', null, '🏆 目前排名（決定選禮物順序）'),
        el('ol', null, r.map((p) => el('li', { class: p.team || '' }, `${p.avatar} ${p.name}`, el('b', null, String(p.score || 0))))));
    }

    // 誰是臥底
    function undercover(g) {
      const alive = g.alive;
      if (g.stage === 'words') {
        stage.innerHTML = `<div class="center"><h1>🕵️ 誰是臥底 · 第 ${g.round} 輪</h1>
          <p class="lead">看手機上的詞，依照順序<b>用一句話描述</b>，不要直接說出來！</p>
          <ol class="order">${alive.map((p) => `<li>${tag(p)}</li>`).join('')}</ol>
          ${g.out.length ? `<p class="muted">已出局：${g.out.map(tag).join(' ')}</p>` : ''}</div>`;
        controls.append(btn('🗳️ 開始投票', () => party.ucStartVote(), 'primary'));
      } else if (g.stage === 'vote') {
        const n = Object.keys(g.votes).length;
        stage.innerHTML = `<div class="center"><h1>🗳️ 投票中… (${n}/${alive.length})</h1>
          <p class="lead">在手機上投給你覺得是臥底的人</p>
          <div class="avatars">${alive.map((p) => `<div class="av ${g.votes[p] ? 'done' : 'wait'}">${h(pl(p).avatar)}<small>${h(pl(p).name)}</small></div>`).join('')}</div></div>`;
        controls.append(btn('📢 直接開票', () => party.ucReveal(), 'primary'));
      } else if (g.stage === 'result') {
        const tally = g.tally || {};
        stage.innerHTML = `<div class="center">${g.tie ? '<h1>⚖️ 平手！沒有人出局</h1><p class="lead">再描述一輪吧</p>' :
          `<h1>${tag(g.lastOut)} 被投出局</h1><p class="lead big">他……<b>不是臥底</b> 😱</p><p>還剩 ${alive.length} 人，臥底還在你們之中！</p>`}
          <div class="tally">${Object.keys(tally).map((p) => `<div>${tag(p)} <b>${tally[p]} 票</b></div>`).join('')}</div></div>`;
        controls.append(btn('▶️ 下一輪描述', () => party.ucNextRound(), 'primary'));
      } else if (g.stage === 'over') {
        stage.innerHTML = `<div class="center"><h1>${g.winner === 'civ' ? '🎉 平民獲勝！' : '😈 臥底獲勝！'}</h1>
          <p class="lead big">臥底是 ${tag(g.uc)}</p>
          <div class="words"><div>平民的詞<br><b>${h(g.civWord)}</b></div><div>臥底的詞<br><b>${h(g.ucWord)}</b></div></div>
          <p>${g.winner === 'civ' ? '每位平民 +100 分' : '臥底 +300 分'}</p></div>`;
        controls.append(btn('🔁 再玩一局', () => party.startUndercover(), 'primary'), btn('🎮 回選單', () => party.goMenu()));
        if (!g._confetti) { g._confetti = 1; confetti(); }
      }
    }

    // 畫畫傳話
    function telephone(g) {
      if (g.stage === 'play') {
        const label = g.step === 0 ? '✍️ 寫一個題目' : g.step % 2 === 1 ? '🎨 把收到的題目畫出來' : '🤔 猜猜這張圖在畫什麼';
        const submitted = g.players.filter((p) => { const t = party.telTaskFor(p); return t && t.submitted; });
        stage.innerHTML = `<div class="center"><h1>🎨 畫畫傳話 · 第 ${g.step + 1} / ${g.R} 回合</h1>
          <p class="lead big">${label}</p>
          <div class="timer" data-deadline="${g.deadline}"></div>
          <h2>已交 ${submitted.length} / ${g.N}</h2>
          <div class="avatars">${g.players.map((p) => `<div class="av ${submitted.includes(p) ? 'done' : 'wait'}">${h(pl(p).avatar)}<small>${h(pl(p).name)}</small></div>`).join('')}</div></div>`;
        controls.append(btn('⏭️ 時間到，下一回合', () => party.telAdvance(Date.now()), 'primary'));
      } else if (g.stage === 'reveal' || g.stage === 'over') {
        const c = g.stage === 'over' ? g.N - 1 : g.reveal.c;
        const upto = g.stage === 'over' ? g.R - 1 : g.reveal.i;
        const chain = g.chains[c];
        const wrap = el('div', { class: 'chain-wrap' }, el('h1', null, `🎨 作品 ${c + 1} / ${g.N}：${pl(chain[0].pid).avatar} ${pl(chain[0].pid).name} 的題目`));
        const row = el('div', { class: 'chain' });
        chain.slice(0, upto + 1).forEach((it, i) => {
          const who = el('div', { class: 'who' }, `${pl(it.pid).avatar} ${pl(it.pid).name}`);
          let body;
          if (it.kind === 'img') body = it.data ? el('img', { src: it.data, alt: '畫' }) : el('div', { class: 'blank' }, '（沒畫）');
          else body = el('div', { class: 'txt' }, it.data);
          row.append(el('div', { class: 'chain-item' + (i === upto ? ' newest' : '') }, who, body));
        });
        wrap.append(row);
        stage.append(wrap);
        setTimeout(() => { row.scrollLeft = row.scrollWidth; }, 30);
        if (g.stage === 'reveal') {
          controls.append(btn('⬅️ 上一步', () => party.telRevealPrev()), btn('➡️ 下一步', () => party.telRevealNext(), 'primary'));
        } else {
          stage.append(el('p', { class: 'lead center' }, '全部看完了！每人 +80 分。主持人可以點右邊名字，給最佳作品加分 🏅'));
          controls.append(btn('🎮 回選單', () => party.goMenu(), 'primary'));
        }
      }
    }

    // 光譜猜心
    function spectrum(g) {
      if (g.stage === 'over') {
        stage.innerHTML = `<div class="center"><h1>🌈 光譜猜心結束！</h1>
          <table class="hist"><tr><th>隊伍</th><th>光譜</th><th>提示</th><th>答案</th><th>猜</th><th>得分</th></tr>
          ${g.history.map((r) => `<tr class="${r.team}"><td>${T[r.team].emoji}</td><td>${h(r.pair[0])} ↔ ${h(r.pair[1])}</td><td>${h(r.clue)}</td><td>${r.target}</td><td>${r.mine == null ? '-' : r.mine}</td><td>+${r.gainMine}</td></tr>`).join('')}</table></div>`;
        controls.append(btn('🎮 回選單', () => party.goMenu(), 'primary'));
        return;
      }
      const team = T[g.team];
      let bar = `<div class="spectrum"><div class="sp-labels"><span>⬅️ ${h(g.pair[0])}</span><span>${h(g.pair[1])} ➡️</span></div><div class="sp-bar">`;
      if (g.stage === 'reveal') {
        bar += `<div class="zone z2" style="left:${g.target - 18}%;width:36%"></div><div class="zone z3" style="left:${g.target - 10}%;width:20%"></div><div class="zone z4" style="left:${g.target - 4}%;width:8%"></div><div class="target" style="left:${g.target}%">🎯</div>`;
        if (g.result.mine != null) bar += `<div class="guess ${g.team}" style="left:${g.result.mine}%">${team.emoji}</div>`;
        const other = g.team === 'cat' ? 'dog' : 'cat';
        if (g.result.theirs != null) bar += `<div class="guess ${other} small" style="left:${g.result.theirs}%">${T[other].emoji}</div>`;
      }
      bar += '</div></div>';
      const head = `<h1>🌈 光譜猜心 · 第 ${g.round + 1} / ${g.total} 題</h1><p class="lead">輪到 <span class="ptag ${g.team}">${team.emoji} ${team.name}</span>，出題者：${tag(g.giver)}</p>`;
      if (g.stage === 'clue') {
        stage.innerHTML = `<div class="center">${head}${bar}<h2 class="pulse">💭 ${h(pl(g.giver).name)} 正在想提示…</h2><p class="muted">出題者的手機上會看到目標位置，要給一個讓隊友猜到位置的提示詞。</p></div>`;
        controls.append(btn('跳過（主持人口頭出題）', () => party.spSkipClue(), 'ghost'));
      } else if (g.stage === 'guess') {
        const n = Object.keys(g.guesses).length;
        stage.innerHTML = `<div class="center">${head}<div class="clue">「${h(g.clue)}」</div>${bar}
          <p class="lead">${team.emoji} ${team.name} 在手機上猜位置（另一隊也可以猜，猜得準可以偷分！）</p><h2>已猜 ${n} / ${party.players.length - 1}</h2></div>`;
        controls.append(btn('🎯 揭曉答案', () => party.spReveal(), 'primary'));
      } else if (g.stage === 'reveal') {
        const r = g.result;
        const other = g.team === 'cat' ? 'dog' : 'cat';
        stage.innerHTML = `<div class="center">${head}<div class="clue">「${h(g.clue)}」</div>${bar}
          <div class="sp-result"><div class="${g.team}">${team.emoji} ${team.name} 猜 ${r.mine == null ? '-' : r.mine}，每人 <b>+${r.gainMine}</b></div>
          <div class="${other}">${T[other].emoji} ${T[other].name} 猜 ${r.theirs == null ? '-' : r.theirs}，偷到每人 <b>+${r.gainTheirs}</b></div></div></div>`;
        controls.append(btn(g.round + 1 >= g.total ? '🏁 看結果' : '➡️ 下一題', () => party.spNext(), 'primary'));
      }
    }

    // 搖搖馴鹿賽跑
    function race(g) {
      const lanes = el('div', { class: 'lanes' });
      g.players.forEach((pid) => {
        const p = pl(pid);
        const pct = Math.min(100, (g.progress[pid] || 0) / D.RACE_GOAL * 100);
        const place = g.stage === 'over' ? g.ranking.indexOf(pid) + 1 : (g.finish.indexOf(pid) + 1 || 0);
        lanes.append(el('div', { class: 'lane ' + (p.team || '') },
          el('div', { class: 'lane-name' }, `${p.avatar} ${p.name}`),
          el('div', { class: 'track' }, el('div', { class: 'runner', style: { left: `calc(${pct}% - ${pct * 0.4}px)` } }, '🦌🛷'), el('div', { class: 'flag' }, '🏁')),
          el('div', { class: 'place' }, place ? '#' + place : '')));
      });
      const title = { ready: '🦌 搖搖馴鹿賽跑', countdown: '準備……', go: '🔥 搖！搖！搖！', over: '🏁 比賽結束！' }[g.stage];
      const wrap = el('div', { class: 'race' }, el('h1', null, title));
      if (g.stage === 'ready') wrap.append(el('p', { class: 'lead' }, '請大家在手機上按「準備好了」（iPhone 需要允許動作感應），然後把手機握緊 📱'));
      if (g.stage === 'countdown') wrap.append(el('div', { class: 'countdown', 'data-start': g.startAt }, '3'));
      wrap.append(lanes);
      if (g.stage === 'over') wrap.append(el('p', { class: 'lead' }, '前幾名加分：' + D.RACE_POINTS.slice(0, 3).map((n, i) => `第 ${i + 1} 名 +${n}`).join('、') + '……'));
      stage.append(wrap);
      if (g.stage === 'ready') controls.append(btn('🚦 開始！', () => party.raceGo(Date.now()), 'primary'));
      if (g.stage === 'go') controls.append(btn('⏹️ 結束比賽', () => party.raceEnd()));
      if (g.stage === 'over') { controls.append(btn('🔁 再跑一次', () => party.startRace()), btn('🎮 回選單', () => party.goMenu(), 'primary')); if (!g._confetti) { g._confetti = 1; confetti(); } }
    }
    setInterval(() => {
      const c = document.querySelector('.countdown[data-start]');
      if (c) c.textContent = Math.max(1, Math.ceil((+c.dataset.start - Date.now()) / 1000));
    }, 100);

    // 交換禮物
    function gift(g) {
      if (g.stage === 'setup') {
        const ready = party.players.filter((p) => p.clues.some(Boolean));
        stage.innerHTML = `<div class="center"><h1>🎁 交換禮物：線索盲選</h1>
          <ol class="rules"><li>在手機上寫下你帶來的禮物的 <b>3 個線索</b>（不要太明顯！）</li>
          <li>依照 <b>遊戲總分</b> 由高到低輪流選禮物</li><li>只能看線索選，選完才揭曉是誰送的</li><li>系統會自動避開你自己的禮物</li></ol>
          <h2>已寫好線索：${ready.length} / ${party.players.length}</h2>
          <div class="avatars">${party.players.map((p) => `<div class="av ${p.clues.some(Boolean) ? 'done' : 'wait'}">${h(p.avatar)}<small>${h(p.name)}</small></div>`).join('')}</div></div>`;
        stage.append(scoreboard());
        controls.append(btn('🎄 開始選禮物！', () => { const e = party.startGiftPick(); if (e) toast('至少要 2 位玩家'); }, 'primary'));
        return;
      }
      const picker = g.order[g.idx];
      const wrap = el('div', { class: 'giftwrap' });
      if (g.stage === 'pick') {
        wrap.append(el('h1', null, '🎁 輪到 ', el('span', { class: 'ptag ' + (pl(picker).team || '') }, `${pl(picker).avatar} ${pl(picker).name}`), ` 選禮物（第 ${g.idx + 1} / ${g.order.length} 位）`));
      } else {
        wrap.append(el('h1', null, '🎄 禮物都找到新主人了！聖誕快樂！'));
      }
      const grid = el('div', { class: 'gifts' });
      Object.keys(g.gifts).map((k) => ({ k, ...g.gifts[k] })).sort((a, b) => a.num - b.num).forEach((gf) => {
        const taken = !!gf.takenBy;
        const card = el('div', { class: 'gift-card' + (taken ? ' taken' : '') },
          el('div', { class: 'num' }, '#' + gf.num),
          el('ul', null, (gf.clues.length ? gf.clues : ['（神秘禮物，沒有線索）']).map((c) => el('li', null, c))),
          taken ? el('div', { class: 'owner' }, `${pl(gf.takenBy).avatar} ${pl(gf.takenBy).name} 選走`, el('br'), `送禮的人：${pl(gf.k).avatar} ${pl(gf.k).name}`) : null);
        if (!taken && g.stage === 'pick') {
          card.title = '主持人可以代替手機沒電的人點選';
          card.onclick = () => {
            if (!party.giftAllowed(picker, gf.k)) { toast(gf.k === picker ? '不能選自己的禮物' : '選這個會讓最後一人只剩自己的禮物，換一個吧'); return; }
            if (confirm(`代替 ${pl(picker).name} 選 #${gf.num}？`)) party.giftPick(null, gf.k, true);
          };
        }
        grid.append(card);
      });
      wrap.append(grid);
      stage.append(wrap);
      if (g.last && g.last.at > lastGiftAnim) {
        lastGiftAnim = g.last.at;
        const ov = el('div', { class: 'reveal-ov' },
          el('div', { class: 'reveal-box' },
            el('div', { class: 'gift-shake' }, '🎁'),
            el('p', null, `${pl(g.last.picker).avatar} ${pl(g.last.picker).name} 選了 #${g.gifts[g.last.from].num}`),
            el('p', { class: 'from' }, '這份禮物是……'),
            el('h1', { class: 'reveal-name' }, `${pl(g.last.from).avatar} ${pl(g.last.from).name} 送的！`)));
        ov.onclick = () => ov.remove();
        document.body.append(ov);
        setTimeout(() => { ov.classList.add('open'); confetti(30); }, 1600);
        setTimeout(() => ov.remove(), 6000);
      }
      if (g.stage === 'done') {
        controls.append(btn('🏆 看最終排名', () => party.goMenu(), 'primary'));
      }
    }

    render();
    broadcast(true);
  }

  root.XHOST = { start };
})(this);
