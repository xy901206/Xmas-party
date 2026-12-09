// 派對主機端的遊戲邏輯（純資料，不碰 DOM，方便測試）
(function (root) {
  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.XDATA;

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clampStr = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

  // 依照答案相似度把玩家分成人數平衡的兩隊
  function splitTeams(pids, answersOf, nq) {
    const n = pids.length;
    if (n === 0) return { cat: [], dog: [] };
    const vec = pids.map((p) => {
      const a = answersOf(p) || [];
      const v = [];
      for (let i = 0; i < nq; i++) v.push(a[i] === 0 ? 0 : a[i] === 1 ? 1 : 0.5);
      return v;
    });
    const dist = (i, j) => vec[i].reduce((s, x, k) => s + Math.abs(x - vec[j][k]) * (k === 0 ? 2 : 1), 0);
    const half = Math.floor(n / 2);
    let best = null, bestCost = Infinity;
    const cost = (mask) => {
      let c = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (((mask >> i) & 1) === ((mask >> j) & 1)) c += dist(i, j);
      }
      return c;
    };
    if (n <= 16) {
      // 枚舉所有大小為 half 的組合（固定包含玩家 0 以去掉對稱）
      const sizes = n % 2 === 0 ? [half] : [half, half + 1];
      for (let mask = 0; mask < (1 << n); mask++) {
        if (!(mask & 1)) continue;
        let bits = 0; for (let m = mask; m; m &= m - 1) bits++;
        if (!sizes.includes(bits)) continue;
        const c = cost(mask) + Math.random() * 0.01; // 同分時隨機
        if (c < bestCost) { bestCost = c; best = mask; }
      }
    } else {
      // 人多時用貪婪＋交換改良
      let mask = 0;
      shuffle([...Array(n).keys()]).slice(0, half).forEach((i) => { mask |= 1 << i; });
      let improved = true, c0 = cost(mask);
      while (improved) {
        improved = false;
        for (let i = 0; i < n && !improved; i++) for (let j = 0; j < n && !improved; j++) {
          if (((mask >> i) & 1) && !((mask >> j) & 1)) {
            const m2 = mask ^ (1 << i) ^ (1 << j);
            const c2 = cost(m2);
            if (c2 < c0) { mask = m2; c0 = c2; improved = true; }
          }
        }
      }
      best = mask;
    }
    const g1 = [], g2 = [];
    pids.forEach((p, i) => (((best >> i) & 1) ? g1 : g2).push(p));
    const catness = (g) => g.reduce((s, p) => s + (((answersOf(p) || [])[0] === 0) ? 1 : ((answersOf(p) || [])[0] === 1 ? 0 : 0.5)), 0) / Math.max(1, g.length);
    return catness(g1) >= catness(g2) ? { cat: g1, dog: g2 } : { cat: g2, dog: g1 };
  }

  const spectrumPoints = (d) => (d <= 4 ? 4 : d <= 10 ? 3 : d <= 18 ? 2 : 0);

  class Party {
    constructor(code, saved) {
      this.s = saved || {
        code, phase: 'lobby', players: {}, order: [], game: null, teamsFormed: false,
        sortAnswers: {}, notice: null, done: {},
      };
      this.changed = () => {};
      this.online = {};
    }

    // ---------- 共用 ----------
    emit() { this.changed(); }
    get players() { return this.s.order.map((p) => this.s.players[p]).filter((p) => p && !p.kicked); }
    pids() { return this.players.map((p) => p.pid); }
    name(pid) { const p = this.s.players[pid]; return p ? p.name : '?'; }
    addScore(pid, n, reason) {
      const p = this.s.players[pid];
      if (!p) return;
      p.score = (p.score || 0) + n;
    }
    teamScores() {
      const t = { cat: 0, dog: 0 };
      this.players.forEach((p) => { if (p.team) t[p.team] += p.score || 0; });
      return t;
    }
    ranking() {
      return this.players.slice().sort((a, b) => (b.score || 0) - (a.score || 0));
    }
    setOnline(pid, on) { this.online[pid] = on; this.emit(); }

    // ---------- 玩家動作入口 ----------
    handle(pid, a) {
      if (!a || typeof a !== 'object') return;
      const p = this.s.players[pid];
      if (a.type === 'join') return this.join(pid, a);
      if (!p || p.kicked) return;
      const fn = {
        clues: () => this.setClues(pid, a.clues),
        sort: () => this.sortAnswer(pid, a.i, a.v),
        uc_vote: () => this.ucVote(pid, a.target),
        tel_submit: () => this.telSubmit(pid, a),
        sp_clue: () => this.spClue(pid, a.text),
        sp_guess: () => this.spGuess(pid, a.v),
        race: () => this.raceShake(pid, a.n),
        gift_pick: () => this.giftPick(pid, a.gift),
      }[a.type];
      if (fn) fn();
    }

    join(pid, a) {
      const name = clampStr(a.name, 12);
      if (!name || typeof pid !== 'string' || pid.length > 40) return;
      let p = this.s.players[pid];
      if (p && p.kicked) return;
      if (!p) {
        if (this.players.length >= 30) return;
        p = { pid, name, avatar: '🎅', score: 0, team: null, clues: ['', '', ''] };
        this.s.players[pid] = p;
        this.s.order.push(pid);
        if (this.s.teamsFormed) {
          const c = this.players.filter((x) => x.team === 'cat').length;
          const d = this.players.filter((x) => x.team === 'dog').length;
          p.team = c <= d ? 'cat' : 'dog';
        }
      }
      p.name = name;
      if (D.AVATARS.includes(a.avatar)) p.avatar = a.avatar;
      this.emit();
    }

    kick(pid) {
      const p = this.s.players[pid];
      if (p) { p.kicked = true; this.emit(); }
    }

    setClues(pid, clues) {
      if (!Array.isArray(clues)) return;
      if (this.s.phase === 'gift' && this.s.game && this.s.game.stage !== 'setup') return;
      this.s.players[pid].clues = [0, 1, 2].map((i) => clampStr(clues[i], 20));
      this.emit();
    }

    adjust(pid, n) { this.addScore(pid, n); this.emit(); }

    goMenu() { this.s.phase = 'menu'; this.s.game = null; this.emit(); }

    // ---------- 分組 ----------
    startSorting() {
      this.s.phase = 'sorting';
      this.s.sortAnswers = {};
      this.s.game = null;
      this.emit();
    }
    sortAnswer(pid, i, v) {
      if (this.s.phase !== 'sorting') return;
      if (!(i >= 0 && i < D.SORT_QUESTIONS.length) || (v !== 0 && v !== 1)) return;
      const arr = this.s.sortAnswers[pid] || (this.s.sortAnswers[pid] = []);
      arr[i] = v;
      this.emit();
    }
    sortProgress() {
      const nq = D.SORT_QUESTIONS.length;
      return this.players.filter((p) => {
        const a = this.s.sortAnswers[p.pid] || [];
        return a.filter((x) => x === 0 || x === 1).length >= nq;
      }).length;
    }
    revealTeams() {
      const pids = this.pids();
      const t = splitTeams(pids, (p) => this.s.sortAnswers[p], D.SORT_QUESTIONS.length);
      t.cat.forEach((p) => { this.s.players[p].team = 'cat'; });
      t.dog.forEach((p) => { this.s.players[p].team = 'dog'; });
      this.s.teamsFormed = true;
      this.s.phase = 'teams';
      this.emit();
    }
    swapTeam(pid) {
      const p = this.s.players[pid];
      if (!p || !p.team) return;
      p.team = p.team === 'cat' ? 'dog' : 'cat';
      this.emit();
    }

    // ---------- 誰是臥底 ----------
    startUndercover() {
      const pids = this.pids();
      if (pids.length < 3) return 'need3';
      let pair = shuffle(pick(D.UNDERCOVER_PAIRS));
      const used = this.s.usedPairs || (this.s.usedPairs = []);
      for (let k = 0; k < 10 && used.includes(pair.join('|')); k++) pair = shuffle(pick(D.UNDERCOVER_PAIRS));
      used.push(pair.join('|'));
      this.s.phase = 'undercover';
      this.s.game = {
        stage: 'words', civWord: pair[0], ucWord: pair[1], uc: pick(pids),
        players: pids, alive: shuffle(pids), votes: {}, round: 1, out: [], lastOut: null, tie: false, winner: null,
      };
      this.emit();
    }
    ucStartVote() {
      const g = this.s.game;
      if (!g || g.stage === 'over') return;
      g.stage = 'vote'; g.votes = {}; g.tie = false;
      this.emit();
    }
    ucVote(pid, target) {
      const g = this.s.game;
      if (this.s.phase !== 'undercover' || !g || g.stage !== 'vote') return;
      if (!g.alive.includes(pid) || !g.alive.includes(target) || pid === target) return;
      g.votes[pid] = target;
      this.emit();
      const voters = g.alive.filter((p) => this.online[p] !== false);
      if (voters.every((p) => g.votes[p])) this.ucReveal();
    }
    ucReveal() {
      const g = this.s.game;
      if (!g || g.stage !== 'vote') return;
      const tally = {};
      Object.values(g.votes).forEach((t) => { tally[t] = (tally[t] || 0) + 1; });
      const max = Math.max(0, ...Object.values(tally));
      const top = Object.keys(tally).filter((k) => tally[k] === max);
      g.tally = tally;
      if (top.length !== 1) {
        g.tie = true; g.lastOut = null; g.stage = 'result';
      } else {
        const out = top[0];
        g.lastOut = out; g.tie = false;
        g.alive = g.alive.filter((p) => p !== out);
        g.out.push(out);
        if (out === g.uc) this.ucFinish('civ');
        else if (g.alive.length <= 2) this.ucFinish('uc');
        else g.stage = 'result';
      }
      this.emit();
    }
    ucNextRound() {
      const g = this.s.game;
      if (!g || g.stage !== 'result') return;
      g.stage = 'words'; g.round++; g.votes = {}; g.tally = null;
      this.emit();
    }
    ucFinish(winner) {
      const g = this.s.game;
      g.stage = 'over'; g.winner = winner;
      if (winner === 'civ') g.players.filter((p) => p !== g.uc).forEach((p) => this.addScore(p, 100));
      else this.addScore(g.uc, 300);
      this.s.done.undercover = (this.s.done.undercover || 0) + 1;
    }

    // ---------- 畫畫傳話 ----------
    startTelephone(now) {
      const pids = shuffle(this.pids());
      if (pids.length < 3) return 'need3';
      const N = pids.length;
      this.s.phase = 'telephone';
      this.s.game = {
        stage: 'play', players: pids, N, R: Math.min(N, 8), step: 0,
        chains: pids.map(() => []), deadline: now + D.TIMES.telPrompt * 1000,
        reveal: { c: 0, i: 0 },
      };
      this.emit();
    }
    telTaskFor(pid) {
      const g = this.s.game;
      if (!g || g.stage !== 'play') return null;
      const p = g.players.indexOf(pid);
      if (p < 0) return null;
      const c = (p - g.step + g.N * 10) % g.N;
      const kind = g.step === 0 ? 'prompt' : (g.step % 2 === 1 ? 'draw' : 'guess');
      const chain = g.chains[c];
      const prev = g.step > 0 ? chain[g.step - 1] : null;
      const submitted = chain.length > g.step;
      return { c, kind, prev, submitted };
    }
    telSubmit(pid, a) {
      const t = this.telTaskFor(pid);
      if (!t || t.submitted) return;
      const g = this.s.game;
      let item;
      if (t.kind === 'draw') {
        const img = typeof a.img === 'string' && a.img.startsWith('data:image/') && a.img.length < 400000 ? a.img : null;
        item = { pid, kind: 'img', data: img };
      } else {
        item = { pid, kind: 'text', data: clampStr(a.text, 40) || '（空白）' };
      }
      g.chains[t.c][g.step] = item;
      this.emit();
      if (g.chains.every((ch) => ch.length > g.step)) this.telAdvance(Date.now());
    }
    telAdvance(now) {
      const g = this.s.game;
      if (!g || g.stage !== 'play') return;
      // 沒交的補空白
      g.players.forEach((pid, p) => {
        const c = (p - g.step + g.N * 10) % g.N;
        if (!g.chains[c][g.step]) {
          const kind = g.step === 0 || g.step % 2 === 0 ? 'text' : 'img';
          g.chains[c][g.step] = { pid, kind, data: kind === 'text' ? (g.step === 0 ? pick(D.TELEPHONE_PROMPTS) : '（沒猜到）') : null };
        }
      });
      g.step++;
      if (g.step >= g.R) {
        g.stage = 'reveal'; g.reveal = { c: 0, i: 0 };
        g.players.forEach((p) => this.addScore(p, 80));
        this.s.done.telephone = (this.s.done.telephone || 0) + 1;
      } else {
        const secs = g.step % 2 === 1 ? D.TIMES.telDraw : D.TIMES.telGuess;
        g.deadline = now + secs * 1000;
      }
      this.emit();
    }
    telRevealNext() {
      const g = this.s.game;
      if (!g || g.stage !== 'reveal') return;
      if (g.reveal.i < g.R - 1) g.reveal.i++;
      else if (g.reveal.c < g.N - 1) { g.reveal.c++; g.reveal.i = 0; }
      else g.stage = 'over';
      this.emit();
    }
    telRevealPrev() {
      const g = this.s.game;
      if (!g || g.stage !== 'reveal') return;
      if (g.reveal.i > 0) g.reveal.i--;
      else if (g.reveal.c > 0) { g.reveal.c--; g.reveal.i = g.R - 1; }
      this.emit();
    }

    // ---------- 光譜猜心 ----------
    startSpectrum(rounds) {
      if (!this.s.teamsFormed) return 'needTeams';
      const cat = this.players.filter((p) => p.team === 'cat').map((p) => p.pid);
      const dog = this.players.filter((p) => p.team === 'dog').map((p) => p.pid);
      if (cat.length < 2 || dog.length < 2) return 'needTeams';
      this.s.phase = 'spectrum';
      this.s.game = {
        total: rounds || 6, round: 0, givers: { cat: shuffle(cat), dog: shuffle(dog) }, giverIdx: { cat: 0, dog: 0 },
        pairs: shuffle(D.SPECTRUM_PAIRS), history: [], stage: 'clue',
      };
      this.spNewRound();
      return null;
    }
    spNewRound() {
      const g = this.s.game;
      const team = g.round % 2 === 0 ? 'cat' : 'dog';
      const list = g.givers[team].filter((p) => this.s.players[p] && !this.s.players[p].kicked && this.s.players[p].team === team);
      const giver = list[g.giverIdx[team] % Math.max(1, list.length)];
      g.giverIdx[team]++;
      Object.assign(g, {
        stage: 'clue', team, giver, pair: g.pairs[g.round % g.pairs.length],
        target: 5 + Math.floor(Math.random() * 91), clue: null, guesses: {}, result: null,
      });
      this.emit();
    }
    spClue(pid, text) {
      const g = this.s.game;
      if (this.s.phase !== 'spectrum' || !g || g.stage !== 'clue' || pid !== g.giver) return;
      const t = clampStr(text, 30);
      if (!t) return;
      g.clue = t; g.stage = 'guess';
      this.emit();
    }
    spSkipClue() {
      const g = this.s.game;
      if (!g || g.stage !== 'clue') return;
      g.clue = '（主持人代出）'; g.stage = 'guess';
      this.emit();
    }
    spGuess(pid, v) {
      const g = this.s.game;
      if (this.s.phase !== 'spectrum' || !g || g.stage !== 'guess' || pid === g.giver) return;
      const n = Number(v);
      if (!(n >= 0 && n <= 100)) return;
      g.guesses[pid] = Math.round(n);
      this.emit();
      const need = this.players.filter((p) => p.pid !== g.giver && this.online[p.pid] !== false);
      if (need.every((p) => g.guesses[p.pid] != null)) this.spReveal();
    }
    spReveal() {
      const g = this.s.game;
      if (!g || g.stage !== 'guess') return;
      const avg = (team) => {
        const vals = this.players.filter((p) => p.team === team && p.pid !== g.giver && g.guesses[p.pid] != null).map((p) => g.guesses[p.pid]);
        return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      };
      const other = g.team === 'cat' ? 'dog' : 'cat';
      const mine = avg(g.team), theirs = avg(other);
      const ptsMine = mine == null ? 0 : spectrumPoints(Math.abs(mine - g.target));
      const ptsTheirs = theirs == null ? 0 : spectrumPoints(Math.abs(theirs - g.target));
      this.players.forEach((p) => {
        if (p.team === g.team) this.addScore(p.pid, ptsMine * 30);
        else if (p.team === other) this.addScore(p.pid, ptsTheirs * 15);
      });
      g.result = { mine, theirs, ptsMine, ptsTheirs, gainMine: ptsMine * 30, gainTheirs: ptsTheirs * 15 };
      g.history.push({ team: g.team, pair: g.pair, clue: g.clue, target: g.target, ...g.result });
      g.stage = 'reveal';
      this.emit();
    }
    spNext() {
      const g = this.s.game;
      if (!g || g.stage !== 'reveal') return;
      g.round++;
      if (g.round >= g.total) {
        g.stage = 'over';
        this.s.done.spectrum = (this.s.done.spectrum || 0) + 1;
        this.emit();
      } else this.spNewRound();
    }

    // ---------- 搖搖馴鹿賽跑 ----------
    startRace() {
      const pids = this.pids();
      this.s.phase = 'race';
      this.s.game = { stage: 'ready', players: pids, progress: {}, finish: [], startAt: null, lastHit: {} };
      pids.forEach((p) => { this.s.game.progress[p] = 0; });
      this.emit();
    }
    raceGo(now) {
      const g = this.s.game;
      if (!g || g.stage !== 'ready') return;
      g.stage = 'countdown'; g.startAt = now + 3000;
      this.emit();
    }
    raceShake(pid, n) {
      const g = this.s.game;
      if (this.s.phase !== 'race' || !g || g.stage !== 'go' || !(pid in g.progress)) return;
      if (g.finish.includes(pid)) return;
      const now = Date.now();
      const last = g.lastHit[pid] || g.startAt;
      const maxGain = Math.max(1, ((now - last) / 1000) * 9); // 每秒最多 9 單位，防作弊
      const gain = Math.min(Math.max(0, Number(n) || 0), 12, maxGain);
      g.lastHit[pid] = now;
      g.progress[pid] = Math.min(D.RACE_GOAL, g.progress[pid] + gain);
      if (g.progress[pid] >= D.RACE_GOAL) g.finish.push(pid);
      if (g.finish.length === g.players.length) this.raceEnd();
      else this.emitThrottled();
    }
    emitThrottled() {
      if (this._thr) return;
      this._thr = setTimeout(() => { this._thr = null; this.emit(); }, 120);
    }
    raceEnd() {
      const g = this.s.game;
      if (!g || g.stage === 'over') return;
      const rest = g.players.filter((p) => !g.finish.includes(p)).sort((a, b) => g.progress[b] - g.progress[a]);
      g.ranking = g.finish.concat(rest);
      g.ranking.forEach((p, i) => this.addScore(p, D.RACE_POINTS[i] != null ? D.RACE_POINTS[i] : 10));
      g.stage = 'over';
      this.s.done.race = (this.s.done.race || 0) + 1;
      this.emit();
    }

    // ---------- 交換禮物：線索盲選 ----------
    startGiftSetup() {
      this.s.phase = 'gift';
      this.s.game = { stage: 'setup' };
      this.emit();
    }
    startGiftPick() {
      const players = this.players;
      if (players.length < 2) return 'need2';
      // 分數高的先選，同分隨機
      const order = shuffle(players).sort((a, b) => (b.score || 0) - (a.score || 0)).map((p) => p.pid);
      const nums = shuffle(order.map((_, i) => i + 1));
      const gifts = {};
      order.forEach((pid, i) => {
        gifts[pid] = { from: pid, num: nums[i], clues: (this.s.players[pid].clues || []).filter(Boolean), takenBy: null };
      });
      this.s.game = { stage: 'pick', order, idx: 0, gifts, last: null };
      this.emit();
      return null;
    }
    giftAllowed(picker, giftId) {
      const g = this.s.game;
      if (!g || g.stage !== 'pick') return false;
      const gift = g.gifts[giftId];
      if (!gift || gift.takenBy || giftId === picker) return false;
      const restPickers = g.order.slice(g.idx + 1);
      if (restPickers.length === 1) {
        const left = Object.keys(g.gifts).filter((k) => !g.gifts[k].takenBy && k !== giftId);
        if (left.length === 1 && left[0] === restPickers[0]) return false;
      }
      return true;
    }
    giftPick(pid, giftId, byHost) {
      const g = this.s.game;
      if (this.s.phase !== 'gift' || !g || g.stage !== 'pick') return;
      const picker = g.order[g.idx];
      if (!byHost && pid !== picker) return;
      if (!this.giftAllowed(picker, giftId)) return;
      g.gifts[giftId].takenBy = picker;
      g.last = { picker, from: giftId, at: Date.now() };
      g.idx++;
      if (g.idx >= g.order.length) g.stage = 'done';
      this.emit();
    }

    // ---------- 時間到 ----------
    tick(now) {
      const g = this.s.game;
      if (this.s.phase === 'telephone' && g && g.stage === 'play' && now >= g.deadline) this.telAdvance(now);
      if (this.s.phase === 'race' && g) {
        if (g.stage === 'countdown' && now >= g.startAt) { g.stage = 'go'; g.endAt = now + D.TIMES.raceMax * 1000; this.emit(); }
        else if (g.stage === 'go' && now >= g.endAt) this.raceEnd();
      }
    }

    // ---------- 給每支手機看的畫面資料 ----------
    viewFor(pid) {
      const s = this.s;
      const me = s.players[pid];
      if (!me) return { phase: 'join' };
      if (me.kicked) return { phase: 'kicked' };
      const team = me.team ? { id: me.team, ...D.TEAMS[me.team] } : null;
      const base = { me: { name: me.name, avatar: me.avatar, score: me.score || 0, clues: me.clues, team }, phase: s.phase };
      const g = s.game;
      switch (s.phase) {
        case 'lobby': case 'menu':
          return base;
        case 'sorting':
          return { ...base, answers: s.sortAnswers[pid] || [] };
        case 'teams':
          return { ...base, mates: this.players.filter((p) => p.team === me.team).map((p) => p.avatar + ' ' + p.name) };
        case 'undercover': {
          if (!g.players.includes(pid)) return { ...base, sub: 'spectator', stage: g.stage };
          const v = { ...base, stage: g.stage, round: g.round, word: pid === g.uc ? g.ucWord : g.civWord, alive: g.alive.includes(pid) };
          if (g.stage === 'vote') {
            v.myVote = g.votes[pid] || null;
            v.candidates = g.alive.filter((p) => p !== pid).map((p) => ({ pid: p, label: this.s.players[p].avatar + ' ' + this.s.players[p].name }));
          }
          if (g.stage === 'over') { v.winner = g.winner; v.wasUc = pid === g.uc; v.civWord = g.civWord; v.ucWord = g.ucWord; }
          return v;
        }
        case 'telephone': {
          if (g.stage !== 'play') return { ...base, stage: g.stage };
          const t = this.telTaskFor(pid);
          if (!t) return { ...base, stage: 'spectator' };
          return { ...base, stage: 'play', step: g.step, R: g.R, deadline: g.deadline, kind: t.kind, submitted: t.submitted, prev: t.prev ? { kind: t.prev.kind, data: t.prev.data } : null };
        }
        case 'spectrum': {
          const v = { ...base, stage: g.stage, pair: g.pair, clue: g.clue, isGiver: pid === g.giver, giverName: this.name(g.giver), activeTeam: g.team, round: g.round + 1, total: g.total };
          if (pid === g.giver && g.stage !== 'over') v.target = g.target;
          if (g.stage === 'guess') v.myGuess = g.guesses[pid];
          if (g.stage === 'reveal') { v.target = g.target; v.result = g.result; v.myGuess = g.guesses[pid]; }
          return v;
        }
        case 'race': {
          const v = { ...base, stage: g.stage, startAt: g.startAt, inRace: pid in g.progress, progress: Math.round(g.progress[pid] || 0), goal: D.RACE_GOAL };
          if (g.stage === 'over') v.place = g.ranking.indexOf(pid) + 1;
          else if (g.finish.includes(pid)) v.place = g.finish.indexOf(pid) + 1;
          return v;
        }
        case 'gift': {
          if (g.stage === 'setup') return { ...base, stage: 'setup' };
          const v = { ...base, stage: g.stage };
          if (g.stage === 'pick') {
            const picker = g.order[g.idx];
            v.myTurn = picker === pid;
            v.pickerName = this.name(picker);
            v.position = g.order.indexOf(pid) + 1;
            v.turnsAway = g.order.indexOf(pid) - g.idx;
            if (v.myTurn) {
              v.gifts = Object.keys(g.gifts).filter((k) => !g.gifts[k].takenBy && k !== pid)
                .map((k) => ({ id: k, num: g.gifts[k].num, clues: g.gifts[k].clues, ok: this.giftAllowed(pid, k) }))
                .sort((a, b) => a.num - b.num);
            }
          }
          const mine = Object.keys(g.gifts).find((k) => g.gifts[k].takenBy === pid);
          if (mine) v.got = { from: this.name(mine), fromAvatar: s.players[mine].avatar, num: g.gifts[mine].num, clues: g.gifts[mine].clues };
          return v;
        }
        default:
          return base;
      }
    }
  }

  const api = { Party, splitTeams, spectrumPoints, shuffle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.XLOGIC = api;
})(this);
