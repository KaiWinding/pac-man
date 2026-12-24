// 游戏规则。所有会变的东西都放在 sim.s 里，这样整局可以拍快照、可以倒流。

const TUNE = {
  hitDist: 0.62, // 相距多少格算碰到
  readyTime: 1.1,
  caughtTime: 2.2, // 被抓住后，还能按 Z 反悔的时间
  clearTime: 2.0,
  undoMax: 8, // 最多存多少秒的倒流
  undoStart: 5,
  undoPerDot: 0.035,
  maxEchoes: 3,
};

// 第 i 关的难度
function levelTuning(i) {
  const k = i === COMMITS.length - 1 ? 0.55 : Math.min(1, i / 11); // 最后一关是庆祝，不刁难人
  return {
    pac: 6.4 + 0.8 * k,
    ghost: 4.6 + 1.5 * k,
    fright: 7.5 - 4.5 * k,
    scatter: [5, 5, 4, 3, 0],
    chase: [14 + 6 * k, 18, 20, 1e9],
    release: [0, 2.5 - 1.5 * k, 6 - 3 * k, 10 - 6 * k],
  };
}

const GHOSTS = [
  { id: 'blinky', color: [1.0, 0.13, 0.1] },
  { id: 'pinky', color: [1.0, 0.36, 0.68] },
  { id: 'inky', color: [0.1, 0.82, 1.0] },
  { id: 'clyde', color: [1.0, 0.52, 0.1] },
];

class Sim {
  constructor(maze, tuning, seed = 1) {
    this.maze = maze;
    this.tune = tuning;
    this.events = [];
    const corner = [[maze.w - 2, 1], [1, 1], [maze.w - 2, maze.h - 2], [1, maze.h - 2]].map(([x, y]) => maze.nearest(x, y));
    this.corners = corner;
    this.s = {
      t: 0, rng: seed >>> 0, phase: 'ready', phaseT: 0,
      dots: maze.dots.slice(), left: maze.dotCount, eaten: 0, score: 0,
      fright: 0, chain: 0, wave: 0, waveT: 0, scatter: true,
      candy: null, candies: 0,
      pac: null, ghosts: [], echoes: [],
    };
    this.placeActors();
  }

  random() {
    const s = this.s;
    s.rng = (s.rng + 0x6d2b79f5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  placeActors() {
    const { maze, s } = this;
    s.pac = { i: maze.start, d: 3, p: 0, want: -1, moving: false };
    s.ghosts = GHOSTS.map((g, k) => {
      const out = k === 0 || !maze.house.length; // 标题画面没有幽灵屋，直接从四角出发
      return {
        k, i: !maze.house.length ? this.corners[k] : out ? maze.exit : maze.house[(k - 1) % maze.house.length],
        d: out ? 1 : 0, p: 0, state: out ? 'roam' : 'house', wait: this.tune.release[k], scared: false,
      };
    });
    s.echoes = [];
    s.fright = 0;
    s.phase = 'ready';
    s.phaseT = 0;
  }

  emit(type, data) { this.events.push({ type, ...data }); }

  // 角色在网格中的连续坐标（格子中心为整数）
  pos(a) {
    const { maze } = this;
    return { x: maze.x(a.i) + (a.d >= 0 ? DX[a.d] * a.p : 0), y: maze.y(a.i) + (a.d >= 0 ? DY[a.d] * a.p : 0) };
  }

  snapshot() {
    const s = this.s;
    return { ...s, dots: s.dots.slice(), pac: { ...s.pac }, ghosts: s.ghosts.map(g => ({ ...g })), echoes: s.echoes.map(e => ({ ...e })), candy: s.candy && { ...s.candy } };
  }

  restore(snap) {
    this.s = { ...snap, dots: snap.dots.slice(), pac: { ...snap.pac }, ghosts: snap.ghosts.map(g => ({ ...g })), echoes: snap.echoes.map(e => ({ ...e })), candy: snap.candy && { ...snap.candy } };
  }

  steer(d) { this.s.pac.want = d; }

  step(dt) {
    const s = this.s;
    s.t += dt;
    s.phaseT += dt;
    if (s.phase === 'ready') { if (s.phaseT >= TUNE.readyTime) { s.phase = 'play'; s.phaseT = 0; this.emit('go'); } return; }
    if (s.phase !== 'play') return;
    this.stepWave(dt);
    this.stepPac(dt);
    this.stepEchoes(dt);
    if (s.phase !== 'play') return;
    for (const g of s.ghosts) this.stepGhost(g, dt);
    this.stepCandy(dt);
    if (!this.harmless) this.collide();
  }

  stepWave(dt) {
    const s = this.s, T = this.tune;
    if (s.fright > 0) {
      s.fright -= dt;
      if (s.fright <= 0) { s.fright = 0; for (const g of s.ghosts) g.scared = false; this.emit('calm'); }
      return;
    }
    s.waveT += dt;
    const len = (s.scatter ? T.scatter : T.chase)[Math.min(s.wave, (s.scatter ? T.scatter : T.chase).length - 1)];
    if (s.waveT >= len) {
      s.waveT = 0;
      if (!s.scatter) s.wave++;
      s.scatter = !s.scatter;
      for (const g of s.ghosts) if (g.state === 'roam') this.reverse(g, this.maze.nb);
    }
  }

  reverse(a, nb) {
    if (a.d < 0) return;
    if (a.p > 0) {
      const j = nb[a.i * 4 + a.d];
      if (j < 0) return;
      a.i = j; a.p = 1 - a.p; a.d = opposite(a.d);
    } else if (nb[a.i * 4 + opposite(a.d)] >= 0) a.d = opposite(a.d);
  }

  // 沿网格走 dist 格，每到一个格子中心调用 choose 决定下一步
  walk(a, dist, nb, choose, arrive) {
    for (let guard = 0; dist > 1e-6 && guard < 8; guard++) {
      if (a.p === 0) {
        const d = choose(a);
        if (d < 0) return false;
        a.d = d;
      }
      const rest = 1 - a.p;
      if (dist < rest) { a.p += dist; return true; }
      dist -= rest;
      a.i = nb[a.i * 4 + a.d];
      a.p = 0;
      if (arrive && arrive(a) === false) return true;
    }
    return true;
  }

  stepPac(dt) {
    const s = this.s, a = s.pac, nb = this.maze.nb;
    const w = a.want;
    if (w >= 0 && a.p > 0 && w !== a.d) {
      if (w === opposite(a.d)) this.reverse(a, nb);
      // 刚错过路口一点点也算数
      else if (a.p < 0.32 && nb[a.i * 4 + w] >= 0) { a.d = w; a.p *= 0.6; }
    }
    a.moving = this.walk(a, this.tune.pac * dt, nb,
      q => (q.want >= 0 && nb[q.i * 4 + q.want] >= 0 ? q.want : nb[q.i * 4 + q.d] >= 0 ? q.d : -1),
      q => this.eat(q.i, false));
  }

  eat(i, byEcho) {
    const s = this.s, v = s.dots[i];
    if (v) {
      s.dots[i] = 0; s.left--; s.eaten++;
      s.score += v === 2 ? 50 : 10;
      this.emit(v === 2 ? 'power' : 'dot', { i, byEcho });
      if (v === 2) {
        s.fright = this.tune.fright; s.chain = 0;
        for (const g of s.ghosts) if (g.state !== 'eyes') { g.scared = true; if (g.state === 'roam') this.reverse(g, this.maze.nb); }
      }
      const total = this.maze.dotCount;
      if (!s.candy && (s.eaten === (total * 0.3 | 0) || s.eaten === (total * 0.7 | 0))) {
        s.candy = { i: this.maze.candy, t: 10, kind: s.candies++ };
        this.emit('candyShow', { i: this.maze.candy });
      }
      if (s.left === 0) { s.phase = 'clear'; s.phaseT = 0; this.emit('clear'); return false; }
    }
    if (s.candy && s.candy.i === i) {
      const points = 500 * (1 + s.candies);
      s.score += points; s.candy = null;
      this.emit('candy', { i, points });
    }
  }

  stepCandy(dt) {
    const s = this.s;
    if (s.candy && (s.candy.t -= dt) <= 0) s.candy = null;
  }

  // 残影：把被撤销的那段路原样再走一遍
  addEcho(track) {
    const s = this.s;
    if (track.length < 20) return;
    if (s.echoes.length >= TUNE.maxEchoes) s.echoes.shift();
    s.echoes.push({ track, k: 0, last: -1 });
  }

  stepEchoes(dt) {
    const s = this.s;
    for (let n = s.echoes.length - 1; n >= 0; n--) {
      const e = s.echoes[n];
      e.k += dt * 60;
      const at = e.track[Math.min(e.k | 0, e.track.length - 1)];
      const tile = at.p > 0.5 ? this.maze.nb[at.i * 4 + at.d] : at.i;
      if (tile !== e.last) { e.last = tile; if (this.eat(tile, true) === false) return; }
      if (e.k >= e.track.length) { s.echoes.splice(n, 1); this.emit('echoEnd', this.pos(at)); }
    }
  }

  echoAt(e) { return e.track[Math.min(e.k | 0, e.track.length - 1)]; }

  // 幽灵追的是离它最近的“你”，分不清真身和残影
  prey(g) {
    const s = this.s, D = this.maze.dist(g.i);
    let best = s.pac, bd = D[s.pac.i];
    for (const e of s.echoes) { const a = this.echoAt(e); if (D[a.i] < bd) { bd = D[a.i]; best = a; } }
    return best;
  }

  target(g) {
    const s = this.s, m = this.maze, pac = this.prey(g);
    const x = m.x(pac.i), y = m.y(pac.i), here = this.corners[g.k];
    const corner = { x: m.x(here), y: m.y(here) };
    if (s.scatter && !(g.k === 0 && s.left < 30)) return corner;
    if (g.k === 0) return { x, y };
    if (g.k === 1) return { x: x + DX[pac.d] * 3, y: y + DY[pac.d] * 3 };
    if (g.k === 2) {
      const b = s.ghosts[0], ax = x + DX[pac.d] * 2, ay = y + DY[pac.d] * 2;
      return { x: 2 * ax - m.x(b.i), y: 2 * ay - m.y(b.i) };
    }
    return Math.hypot(m.x(g.i) - x, m.y(g.i) - y) > 6 ? { x, y } : corner;
  }

  stepGhost(g, dt) {
    const s = this.s, m = this.maze;
    if (g.state === 'house') {
      if ((g.wait -= dt) <= 0) { g.state = 'leave'; g.p = 0; }
      return;
    }
    const near = m.tunnels.includes(m.y(g.i)) && (m.x(g.i) < 3 || m.x(g.i) > m.w - 4);
    let v = this.tune.ghost;
    if (g.state === 'eyes') v = 15;
    else if (g.state === 'leave') v = 3;
    else if (g.scared) v *= 0.6;
    else if (near) v *= 0.6;
    else if (g.k === 0) v *= s.left < 20 ? 1.12 : s.left < 45 ? 1.06 : 1;

    if (g.state === 'roam') {
      this.walk(g, v * dt, m.nb, q => this.chooseGhost(q));
      return;
    }
    const goal = g.state === 'leave' ? m.exit : m.home, D = m.dist(goal, true);
    this.walk(g, v * dt, m.gnb, q => {
      for (let d = 0; d < 4; d++) { const j = m.gnb[q.i * 4 + d]; if (j >= 0 && D[j] < D[q.i]) return d; }
      return -1;
    }, q => {
      if (q.i !== goal) return;
      if (q.state === 'leave') { q.state = 'roam'; q.d = this.random() < 0.5 ? 1 : 3; }
      else { q.state = 'house'; q.wait = 0.8; q.scared = false; this.emit('revive', { k: q.k }); }
      return false;
    });
  }

  chooseGhost(g) {
    const nb = this.maze.nb, m = this.maze, options = [];
    for (let d = 0; d < 4; d++) if (d !== opposite(g.d) && nb[g.i * 4 + d] >= 0) options.push(d);
    if (!options.length) return nb[g.i * 4 + opposite(g.d)] >= 0 ? opposite(g.d) : -1;
    if (options.length === 1) return options[0];
    if (g.scared) return options[(this.random() * options.length) | 0];
    const t = this.target(g);
    let best = options[0], bd = Infinity;
    for (const d of options) {
      const j = nb[g.i * 4 + d], q = (m.x(j) - t.x) ** 2 + (m.y(j) - t.y) ** 2;
      if (q < bd) { bd = q; best = d; }
    }
    return best;
  }

  collide() {
    const s = this.s, P = this.pos(s.pac);
    const hit = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < TUNE.hitDist;
    for (const g of s.ghosts) {
      if (g.state !== 'roam' && g.state !== 'leave') continue;
      const G = this.pos(g);
      if (!g.scared) for (let n = s.echoes.length - 1; n >= 0; n--)
        if (hit(G, this.pos(this.echoAt(s.echoes[n])))) { s.echoes.splice(n, 1); this.emit('echoCaught', { x: G.x, y: G.y, k: g.k }); }
      if (!hit(G, P)) continue;
      if (g.scared) {
        g.state = 'eyes'; g.scared = false;
        const points = 200 * 2 ** s.chain++;
        s.score += points;
        this.emit('ghost', { x: G.x, y: G.y, k: g.k, points, chain: s.chain });
      } else {
        s.phase = 'caught'; s.phaseT = 0;
        this.emit('caught', { x: P.x, y: P.y, k: g.k });
        return;
      }
    }
  }
}

// 时间线：每 1/60 秒拍一张快照，倒流就是把快照倒着放
class Timeline {
  constructor(sim) { this.sim = sim; this.reset(); }
  reset() { this.buf = []; this.acc = 0; this.undone = []; this.back = 0; }

  record(dt) {
    this.acc += dt;
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      if (this.buf.length > TUNE.undoMax * 60) this.buf.shift();
      this.buf.push(this.sim.snapshot());
    }
  }

  // 倒回 seconds 秒，返回实际倒回了多少
  rewind(seconds) {
    this.back += seconds * 60;
    let n = 0;
    while (this.back >= 1 && this.buf.length > 1) {
      this.back -= 1;
      const { pac } = this.buf.pop();
      this.undone.push({ i: pac.i, d: pac.d, p: pac.p });
      n++;
    }
    if (n) this.sim.restore(this.buf[this.buf.length - 1]);
    return n / 60;
  }

  // 松手：被撤销的路变成残影
  release() {
    const track = this.undone.reverse();
    this.undone = [];
    this.back = 0;
    this.sim.addEcho(track);
    return track.length;
  }
}

// 会自己玩的吃豆人，用在标题画面和难度测试里
function autopilot(sim) {
  const { maze: m, s } = sim, a = s.pac;
  const from = a.p > 0 ? m.nb[a.i * 4 + a.d] : a.i;
  const foes = s.ghosts.filter(g => (g.state === 'roam' || g.state === 'leave') && !g.scared);
  const prey = s.fright > 1 ? s.ghosts.filter(g => g.scared && g.state === 'roam') : [];
  let best = -1, bs = -Infinity;
  for (let d = 0; d < 4; d++) {
    const j = m.nb[from * 4 + d];
    if (j < 0) continue;
    const D = m.dist(j);
    // 从 j 出发能抢在幽灵前面走到多少格
    let safe = 0;
    const seen = new Set([from, j]), q = [j];
    const danger = t => foes.reduce((v, g) => Math.min(v, m.dist(g.i)[t]), 99);
    for (let k = 0; k < q.length && safe < 40; k++) {
      if (danger(q[k]) <= D[q[k]] + 2) continue;
      safe++;
      for (let e = 0; e < 4; e++) { const t = m.nb[q[k] * 4 + e]; if (t >= 0 && !seen.has(t)) { seen.add(t); q.push(t); } }
    }
    let near = 99;
    for (const t of m.tiles) if (s.dots[t]) near = Math.min(near, D[t]);
    if (s.candy) near = Math.min(near, D[s.candy.i] - 6);
    let score = -near * 1.2 + Math.min(safe, 24) * 1.5 + (d === a.d ? 0.6 : 0) - (d === opposite(a.d) ? 0.4 : 0);
    if (danger(j) <= 1) score -= 200;
    for (const g of prey) { const t = m.dist(g.i)[j]; if (t < s.fright * 4) score += 14 - t; }
    if (score > bs) { bs = score; best = d; }
  }
  return best;
}
