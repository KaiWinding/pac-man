// 舞台：把规则层的状态变成有弹性、有粒子、有光的画面。只管好看，不影响规则。

const SCARED = [0.06, 0.10, 0.95];
const LIGHT_PAC = [1, 0.58, 0.12];
const ease = t => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

class Stage {
  constructor(renderer, sim, palette, { intro = 1, ppt } = {}) {
    Object.assign(this, { r: renderer, sim, palette });
    renderer.setMaze(sim.maze, palette, ppt);
    this.time = 0;
    this.grow = 0;
    this.introLen = calm ? 0 : intro;
    this.sparks = [];
    this.flashes = []; // 一闪而过的光源
    this.back = 0; this.drain = 0; this.flash = 0; this.shake = 0; this.squash = 0;
    this.travel = 0; this.wilt = 0;
    const P = sim.pos(sim.s.pac);
    this.pac = { x: P.x, y: P.y, yaw: FACE[sim.s.pac.d] };
    this.focus = { x: P.x, y: P.y };
    this.pop = [0, 0, 0, 0];
    // 封死的房间里摆上 2018 年没用上的糖果
    this.treats = [];
    const m = sim.maze;
    for (let i = 0; i < m.n; i++) if (m.sealed[i]) {
      const x = m.x(i), y = m.y(i), wide = m.sealed[i - 1] || m.sealed[i + 1], tall = m.sealed[i - m.w] || m.sealed[i + m.w];
      if (wide && tall ? (x + y) % 2 === 0 : (wide ? x : y) % 2 === 0) this.treats.push({ x: x + 0.5, z: y + 0.5, kind: (x * 7 + y * 3) % CANDY_KINDS, off: x * 1.7 + y });
    }
  }

  burst(x, y, c, n, { speed = 3, size = 0.09, life = 0.5, k = 3, up = 2 } = {}) {
    for (let j = 0; j < n && this.sparks.length < 690; j++) {
      const a = Math.random() * 6.283, v = speed * (0.35 + 0.65 * Math.random()), l = life * (0.6 + 0.6 * Math.random());
      this.sparks.push({ x: x + 0.5, y: 0.3, z: y + 0.5, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: up * (0.3 + Math.random()), life: l, max: l, size: size * (0.6 + 0.8 * Math.random()), c, k });
    }
  }
  glow(x, y, c, k, life, r = 0.3) { this.flashes.push({ x: x + 0.5, z: y + 0.5, c, k, r, life, max: life }); }

  react(e) {
    const m = this.sim.maze, at = e.i !== undefined ? { x: m.x(e.i), y: m.y(e.i) } : e;
    const dot = this.palette.dot;
    if (e.type === 'dot') { this.burst(at.x, at.y, dot, 4, { speed: 1.8, size: 0.055, life: 0.32, up: 1.2 }); this.squash = 0.09; }
    if (e.type === 'power') { this.burst(at.x, at.y, dot, 46, { speed: 6.5, size: 0.1, life: 0.7, k: 4 }); this.glow(at.x, at.y, [0.35, 0.5, 1], 60, 0.7, 0.45); this.shake = 0.25; this.squash = 0.22; }
    if (e.type === 'ghost') { this.burst(at.x, at.y, GHOSTS[e.k].color, 60, { speed: 5.5, size: 0.12, life: 0.8, k: 4 }); this.glow(at.x, at.y, GHOSTS[e.k].color, 50, 0.6, 0.45); this.shake = 0.3; }
    if (e.type === 'candy') { for (const c of [[1, 0.3, 0.5], [0.3, 0.8, 1], [1, 0.8, 0.2], [0.5, 1, 0.5]]) this.burst(at.x, at.y, c, 14, { speed: 4.5, life: 0.9, k: 3, up: 4 }); }
    if (e.type === 'candyShow') this.burst(at.x, at.y, [1, 0.6, 0.8], 18, { speed: 2, life: 0.6 });
    if (e.type === 'caught') { this.shake = 0.5; this.burst(at.x, at.y, GHOSTS[e.k].color, 24, { speed: 4 }); }
    if (e.type === 'echoEnd' || e.type === 'echoCaught') this.burst(at.x, at.y, [1, 0.85, 0.5], 26, { speed: 2.6, size: 0.08, life: 0.7, k: 2.4 });
    if (e.type === 'revive') this.pop[e.k] = 1;
    if (e.type === 'clear') this.flash = 1;
  }

  update(dt, { rewinding = false } = {}) {
    const s = this.sim.s;
    this.time += dt;
    this.grow += dt * (this.introLen ? 0.95 : 9);
    this.back += ((rewinding ? 1 : 0) - this.back) * (1 - Math.exp(-dt * 14));
    this.drain += ((rewinding ? 0.55 : s.phase === 'caught' ? 0.75 : 0) - this.drain) * (1 - Math.exp(-dt * 10));
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.squash *= Math.exp(-dt * 12);
    for (let k = 0; k < 4; k++) this.pop[k] = Math.max(0, this.pop[k] - dt * 3);
    if (s.phase === 'clear') this.flash = 0.5 + 0.5 * Math.cos(s.phaseT * 14); else this.flash = Math.max(0, this.flash - dt * 2);
    this.wilt = s.phase === 'caught' ? Math.max(0, (s.phaseT - 0.55) / 1.1) : 0;

    // 位置做一点点平滑，拐弯时更圆润；穿隧道时直接跳过去
    const P = this.sim.pos(s.pac), v = this.pac, k = 1 - Math.exp(-dt * 38);
    if (Math.hypot(P.x - v.x, P.y - v.y) > 1.2) { v.x = P.x; v.y = P.y; }
    this.travel += Math.hypot(P.x - v.x, P.y - v.y) * k;
    v.x += (P.x - v.x) * k; v.y += (P.y - v.y) * k;
    if (s.pac.d >= 0) { const d = ((FACE[s.pac.d] - v.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; v.yaw += d * (1 - Math.exp(-dt * 26)); }
    const f = 1 - Math.exp(-dt * 2.2);
    this.focus.x += (P.x - this.focus.x) * f; this.focus.y += (P.y - this.focus.y) * f;

    for (const list of [this.sparks, this.flashes]) for (let n = list.length - 1; n >= 0; n--) if ((list[n].life -= dt) <= 0) { list[n] = list[list.length - 1]; list.pop(); }
    for (const p of this.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 9 * dt; p.vx *= 1 - 2.4 * dt; p.vz *= 1 - 2.4 * dt; if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.4; } }
  }

  // 出隧道时在两头各画一个，大小此消彼长
  place(list, a, x, y) {
    const w = this.sim.maze.w, out = Math.max(0, -x, x - (w - 1)), fade = Math.max(0, 1 - out);
    const S = a.scale ?? 1;
    if (fade > 0.02) list.push({ ...a, x: x + 0.5, z: y + 0.5, scale: S * fade, fade });
    if (out > 0.02) list.push({ ...a, x: (x < 0 ? x + w : x - w) + 0.5, z: y + 0.5, scale: S * (1 - fade), fade: 1 - fade });
  }

  actors() {
    const { sim, time } = this, s = sim.s, m = sim.maze, list = [];
    const born = ease((this.grow - 1.1) * 2);
    if (s.phase !== 'caught' || this.wilt < 1) {
      const chew = s.phase === 'play' && s.pac.moving ? 0.06 + 0.62 * Math.abs(Math.sin(this.travel * 2.6)) : 0.35;
      this.place(list, {
        kind: 'pac', yaw: this.pac.yaw, mouth: this.wilt > 0 ? lerp(0.35, 3.05, ease(this.wilt)) : chew, squash: this.squash,
        scale: born * (this.wilt > 0.7 ? Math.max(0.05, 1 - (this.wilt - 0.7) * 3) : 1), light: LIGHT_PAC, lightR: 0.4, lightK: 17 * (1 - this.wilt * 0.8),
      }, this.pac.x, this.pac.y);
    }
    const inHouse = {};
    for (const g of s.ghosts) {
      if (s.phase === 'clear' && s.phaseT > 0.3) continue;
      const P = sim.pos(g), home = g.state === 'house', n = home ? (inHouse[g.i] = (inHouse[g.i] || 0) + 1) - 1 : 0;
      const tight = home && m.house.length === 1; // 2018 年的幽灵屋只有一格，三只得挤一挤
      const blink = g.scared && s.fright < 2 && Math.sin(time * 18) > 0;
      const color = g.scared ? (blink ? [0.62, 0.66, 0.85] : SCARED) : GHOSTS[g.k].color;
      const eyesOnly = g.state === 'eyes';
      this.place(list, {
        kind: 'ghost', k: g.k, d: s.phase === 'ready' && g.k === 0 ? 1 : g.d, color, scared: g.scared, blink, eyesOnly, phase: time * 11 + g.k * 1.7,
        scale: born * (tight ? 0.6 : home ? 0.86 : 1) * (1 + 0.25 * this.pop[g.k]), lift: home ? 0.09 * Math.abs(Math.sin(time * 4 + g.k)) : 0.03 * Math.sin(time * 7 + g.k * 2),
        light: eyesOnly ? [0.5, 0.6, 1] : color, lightR: tight ? 0.2 : 0.34, lightK: eyesOnly ? 2 : blink ? 5 : tight ? 2.2 : home ? 4.5 : 13,
      }, P.x + (tight ? [-0.2, 0.22, 0][n % 3] : 0), P.y + (tight ? [-0.14, -0.02, 0.2][n % 3] : 0));
    }
    // 残影：过去的你，就用 2018 年的贴图
    for (const e of s.echoes) {
      const a = sim.echoAt(e), P = sim.pos(a), left = (e.track.length - e.k) / 60;
      this.place(list, { kind: 'card', tex: `pac-${DIR_NAME[a.d]}${(time * 8 | 0) % 2}`, size: 0.92, alpha: Math.min(0.92, left * 2), glow: 1.0, light: [1, 0.72, 0.3], lightR: 0.3, lightK: 7 }, P.x, P.y);
    }
    if (s.candy) list.push({ kind: 'card', tex: 'candy' + (s.candy.kind % CANDY_KINDS), size: 0.95, glow: 1.1, x: m.x(s.candy.i) + 0.5, z: m.y(s.candy.i) + 0.5, lift: 0.1 + 0.07 * Math.sin(time * 4), alpha: Math.min(1, s.candy.t), spin: Math.sin(time * 2) * 0.5, light: [1, 0.5, 0.7], lightR: 0.3, lightK: 8 });
    for (const t of this.treats) list.push({ kind: 'card', tex: 'candy' + t.kind, size: 0.78, glow: 0.42, x: t.x, z: t.z, scale: born, lift: 0.04 + 0.05 * Math.sin(time * 1.7 + t.off), spin: Math.sin(time * 0.8 + t.off) * 0.4, light: [1, 0.62, 0.55], lightR: 0.2, lightK: 2.2 });
    // 从远到近，保证半透明纸片叠放正确
    return list.sort((a, b) => a.z - b.z);
  }

  draw(camera) {
    const e = this.introLen ? ease(this.grow / 2.1) : 1, sh = calm ? 0 : this.shake * this.shake;
    const m = this.sim.maze, base = { tilt: 0.46, yaw: 0, pull: 1, ...camera };
    this.r.draw({
      s: this.sim.s, time: this.time, grow: this.grow, flash: this.flash, back: calm ? 0 : this.back, drain: this.drain, expo: base.expo || 1.12,
      actors: this.actors(), sparks: this.sparks,
      lights: this.flashes.map(f => ({ ...f, k: f.k * (f.life / f.max) ** 2 })),
      camera: {
        ...base, tilt: lerp(base.tilt + 0.5, base.tilt, e), yaw: lerp(-0.55, base.yaw, e), pull: base.pull * lerp(1.25, 1, e),
        focus: { x: this.focus.x + 0.5 + Math.sin(this.time * 71) * sh * 6, z: this.focus.y + 0.5 + Math.cos(this.time * 83) * sh * 6, k: base.follow ?? 0.09 },
      },
    });
    return m;
  }
}
