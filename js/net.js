// 連線層：正式用 PeerJS（大螢幕瀏覽器當主機），本機測試用 BroadcastChannel（?local=1）
(function (root) {
  const PREFIX = 'xmas-party-2026-';
  const LOCAL = new URLSearchParams(location.search).has('local');

  // ---------------- 主機 ----------------
  class HostNet {
    constructor(code, { onMessage, onPresence, onStatus }) {
      this.code = code;
      this.onMessage = onMessage; this.onPresence = onPresence; this.onStatus = onStatus || (() => {});
      this.conns = {}; // pid -> conn
      this.lastSeen = {};
      LOCAL ? this.startLocal() : this.startPeer();
      setInterval(() => this.sweep(), 3000);
    }
    startLocal() {
      this.bc = new BroadcastChannel('xmas-' + this.code);
      this.bc.onmessage = (e) => {
        const m = e.data;
        if (!m || m.to !== 'host') return;
        this.gotMessage(m.from, m.msg, { local: true });
      };
      setTimeout(() => this.onStatus('ready'), 0);
    }
    startPeer() {
      this.onStatus('connecting');
      const peer = new Peer(PREFIX + this.code, { debug: 1 });
      this.peer = peer;
      peer.on('open', () => this.onStatus('ready'));
      peer.on('connection', (conn) => {
        conn.on('data', (msg) => this.gotMessage(msg && msg.pid, msg, conn));
        conn.on('close', () => {
          for (const pid in this.conns) if (this.conns[pid] === conn) { delete this.conns[pid]; this.onPresence(pid, false); }
        });
        conn.on('error', () => {});
      });
      peer.on('disconnected', () => { this.onStatus('reconnecting'); setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 1500); });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          // 剛重新整理時舊的 ID 還沒釋放，稍後再試
          this.onStatus('reconnecting');
          peer.destroy();
          setTimeout(() => this.startPeer(), 4000);
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          this.onStatus('reconnecting');
        }
      });
    }
    gotMessage(pid, msg, conn) {
      if (typeof pid !== 'string' || !pid || !msg) return;
      if (!LOCAL) {
        if (this.conns[pid] && this.conns[pid] !== conn) { try { this.conns[pid].close(); } catch (e) {} }
        this.conns[pid] = conn;
      }
      const wasOff = !this.lastSeen[pid] || Date.now() - this.lastSeen[pid] > 12000;
      this.lastSeen[pid] = Date.now();
      if (wasOff) this.onPresence(pid, true);
      if (msg.t === 'hello') this.onPresence(pid, true, true);
      if (msg.t === 'act') this.onMessage(pid, msg.a);
    }
    sweep() {
      const now = Date.now();
      for (const pid in this.lastSeen) {
        if (this.lastSeen[pid] && now - this.lastSeen[pid] > 12000) { this.lastSeen[pid] = 0; this.onPresence(pid, false); }
      }
    }
    send(pid, msg) {
      if (LOCAL) { this.bc.postMessage({ to: pid, from: 'host', msg }); return; }
      const c = this.conns[pid];
      if (c && c.open) { try { c.send(msg); } catch (e) {} }
    }
  }

  // ---------------- 玩家 ----------------
  class PlayerNet {
    constructor(code, pid, { onMessage, onStatus }) {
      this.code = code; this.pid = pid;
      this.onMessage = onMessage; this.onStatus = onStatus || (() => {});
      this.lastFromHost = 0;
      LOCAL ? this.startLocal() : this.startPeer();
      setInterval(() => {
        this.raw({ t: 'ping', pid: this.pid });
        if (!LOCAL && this.lastFromHost && Date.now() - this.lastFromHost > 15000) this.reconnect();
      }, 4000);
    }
    startLocal() {
      this.bc = new BroadcastChannel('xmas-' + this.code);
      this.bc.onmessage = (e) => {
        const m = e.data;
        if (m && m.to === this.pid) { this.lastFromHost = Date.now(); this.onStatus('online'); this.onMessage(m.msg); }
      };
      this.raw({ t: 'hello', pid: this.pid });
    }
    startPeer() {
      this.onStatus('connecting');
      this.peer = new Peer({ debug: 1 });
      this.peer.on('open', () => this.connect());
      this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
      this.peer.on('error', (err) => {
        this.onStatus(err.type === 'peer-unavailable' ? 'nohost' : 'connecting');
        clearTimeout(this.retryT);
        this.retryT = setTimeout(() => this.reconnect(), 3000);
      });
    }
    connect() {
      if (this.conn) { try { this.conn.close(); } catch (e) {} }
      const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
      this.conn = conn;
      conn.on('open', () => { this.lastFromHost = Date.now(); this.onStatus('online'); this.raw({ t: 'hello', pid: this.pid }); });
      conn.on('data', (msg) => { this.lastFromHost = Date.now(); this.onMessage(msg); });
      conn.on('close', () => {
        if (this.conn !== conn) return;
        this.onStatus('connecting');
        clearTimeout(this.retryT);
        this.retryT = setTimeout(() => this.reconnect(), 2000);
      });
      conn.on('error', () => {});
    }
    reconnect() {
      this.lastFromHost = 0;
      if (!this.peer || this.peer.destroyed) return this.startPeer();
      if (this.peer.disconnected) { this.peer.reconnect(); return; }
      if (this.peer.open) this.connect();
    }
    raw(msg) {
      if (LOCAL) { this.bc.postMessage({ to: 'host', from: this.pid, msg }); return; }
      if (this.conn && this.conn.open) { try { this.conn.send(msg); } catch (e) {} }
    }
    act(a) { this.raw({ t: 'act', pid: this.pid, a }); }
  }

  root.XNET = { HostNet, PlayerNet, LOCAL };
})(this);
