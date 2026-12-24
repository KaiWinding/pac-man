// 流程：标题 → 关卡卡片 → 游戏 → 下一关 → 结局。输入、界面和主循环都在这里。

const $ = id => document.getElementById(id);
const TOUCH = matchMedia('(hover: none)').matches;
const store = {
  data: { unlocked: 0, best: {}, muted: false },
  load() { try { Object.assign(this.data, JSON.parse(localStorage.getItem('pacman-2026') || '{}')); } catch { /* 没有存档也能玩 */ } },
  save() { try { localStorage.setItem('pacman-2026', JSON.stringify(this.data)); } catch { /* 同上 */ } },
};

class Game {
  constructor() {
    store.load();
    this.renderer = new Renderer($('gl'));
    this.retro = new Retro($('retro'));
    this.sound = new Sound();
    this.sound.setMuted(store.data.muted);
    document.documentElement.classList.toggle('muted', store.data.muted);
    this.isRetro = false;
    this.ppt = TOUCH ? 12 : 14;
    this.held = false;
    this.slow = 0;
    this.bind();
    this.title();
    this.prev = performance.now();
    requestAnimationFrame(t => this.frame(t));
  }

  show(name) { for (const id of ['title', 'log', 'card', 'pause', 'over', 'end']) $(id).hidden = id !== name; }

  theme(palette) {
    document.documentElement.classList.toggle('day', palette.day > 0.95);
    document.querySelector('meta[name=theme-color]').content = '#' + palette.back.map(v => Math.round(255 * v ** (1 / 2.2)).toString(16).padStart(2, '0')).join('');
  }

  // —— 场景 ——
  title() {
    this.mode = 'title';
    const pal = paletteAt(Math.min(0.62, store.data.unlocked / (COMMITS.length - 1) * 0.7));
    this.sim = new Sim(new Maze(MAPS.title), levelTuning(0), Date.now());
    this.sim.harmless = true;
    this.stage = new Stage(this.renderer, this.sim, pal, { ppt: this.ppt });
    this.theme(pal);
    this.setRetro(false);
    $('hud').hidden = true;
    $('btn-start').textContent = store.data.unlocked ? `继续第 ${Math.min(store.data.unlocked, COMMITS.length - 1) + 1} 关` : '开始';
    this.sound.level = { day: pal.day, progress: 0.15, danger: 0, fright: false, on: true };
    $('btn-old').hidden = TOUCH;
    this.show('title');
  }

  openLog() {
    const list = $('commits');
    list.replaceChildren(...COMMITS.map((c, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), pal = paletteAt(i / (COMMITS.length - 1));
      const span = (cls, text, tag = 'span') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
      li.style.setProperty('--c', '#' + pal.edge.map(v => Math.round(255 * v ** (1 / 2.2)).toString(16).padStart(2, '0')).join(''));
      b.append(span('m', c.msg), span('t', c.at), span('', c.hash, 'code'));
      if (store.data.best[i]) b.append(span('best', store.data.best[i] + ' 分'));
      b.disabled = i > store.data.unlocked;
      li.className = b.disabled ? 'locked' : '';
      b.onclick = () => this.start(i);
      li.append(b);
      return li;
    }));
    this.show('log');
    list.children[Math.min(store.data.unlocked, COMMITS.length - 1)].scrollIntoView({ block: 'center' });
  }

  start(i) { this.lives = 3; this.total = 0; this.undo = TUNE.undoStart; this.level(i); }

  level(i) {
    this.index = i;
    this.mode = 'intro';
    this.modeT = 0;
    const c = COMMITS[i], pal = paletteAt(i / (COMMITS.length - 1));
    this.sim = new Sim(mazeForLevel(i), levelTuning(i), Date.now());
    this.base = this.total;
    this.line = new Timeline(this.sim);
    this.stage = new Stage(this.renderer, this.sim, pal, { ppt: this.ppt });
    this.rewinding = false; this.freeze = 0; this.slow = 0; this.want = -1;
    this.theme(pal);
    const card = $('card');
    card.querySelector('.when').textContent = `${c.hash}　${c.at}`;
    card.querySelector('h2').textContent = c.msg;
    card.querySelector('.tip').textContent = (TOUCH && c.touch) || c.hint || '';
    $('hash').textContent = `第 ${i + 1} 关  ${c.hash}`;
    $('hint').textContent = '';
    $('hud').hidden = true;
    this.show('card');
    this.sound.level = { day: pal.day, progress: 0, danger: 0, fright: false, on: true };
    this.sound.setRetro(this.isRetro);
    this.sound.play({ type: 'rise' });
    this.hud(true);
  }

  // —— 输入 ——
  bind() {
    const keys = { ArrowUp: 0, KeyW: 0, ArrowLeft: 1, KeyA: 1, ArrowDown: 2, KeyS: 2, ArrowRight: 3, KeyD: 3 };
    addEventListener('keydown', e => {
      this.sound.unlock();
      if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'KeyZ')) return;
      if (e.code in keys) { this.steer(keys[e.code]); if (this.playing()) e.preventDefault(); return; }
      if (e.repeat) { if (e.code === 'KeyZ') e.preventDefault(); return; }
      if (e.code === 'KeyZ') { this.hold(true); e.preventDefault(); }
      else if (e.code === 'KeyT') this.setRetro(!this.isRetro);
      else if (e.code === 'KeyM') this.mute();
      else if (e.code === 'KeyP' || e.code === 'KeyH' || e.code === 'Escape') { if (this.mode === 'title' && !$('log').hidden) this.show('title'); else this.pause(); }
      else if ((e.code === 'Enter' || e.code === 'Space') && !(document.activeElement instanceof HTMLButtonElement || document.activeElement instanceof HTMLAnchorElement)) {
        const main = document.querySelector('.screen:not([hidden]) .main');
        if (main) { main.click(); e.preventDefault(); }
      }
    });
    addEventListener('keyup', e => { if (e.code === 'KeyZ') this.hold(false); });
    addEventListener('blur', () => { this.hold(false); if (this.mode === 'play') this.pause(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'play') this.pause(true); });
    addEventListener('contextmenu', e => e.preventDefault());

    // 触屏：在任何地方滑动，手指不用抬起就能连续拐弯
    let from = null;
    const canvas = $('gl');
    canvas.addEventListener('pointerdown', e => { this.sound.unlock(); from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!from) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
      this.steer(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : dy < 0 ? 0 : 2);
      from = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', () => { from = null; });

    const undo = $('undo');
    undo.addEventListener('pointerdown', e => { undo.setPointerCapture(e.pointerId); this.sound.unlock(); this.hold(true); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) undo.addEventListener(t, () => this.hold(false));
    const click = (id, fn) => $(id).addEventListener('click', () => { this.sound.unlock(); this.sound.play({ type: 'tap' }); $(id).blur(); fn(); });
    click('btn-start', () => this.start(Math.min(store.data.unlocked, COMMITS.length - 1)));
    click('btn-log', () => this.openLog());
    click('btn-back', () => this.show('title'));
    click('btn-old', () => this.original(true));
    click('btn-old-close', () => this.original(false));
    click('btn-pause', () => this.pause());
    click('btn-resume', () => this.pause(false));
    click('btn-mute', () => this.mute());
    click('btn-retro', () => this.setRetro(!this.isRetro));
    click('btn-retry', () => this.start(this.index));
    for (const id of ['btn-quit', 'btn-quit2', 'btn-quit3']) click(id, () => this.title());
  }

  playing() { return this.mode === 'play' || this.mode === 'intro'; }
  steer(d) { if (this.playing()) { this.want = d; this.sim.steer(d); } }
  hold(on) { this.held = on; if (!on) this.spent = false; $('undo').classList.toggle('held', on); }
  mute() { store.data.muted = !store.data.muted; store.save(); this.sound.setMuted(store.data.muted); document.documentElement.classList.toggle('muted', store.data.muted); }

  pause(on = this.mode !== 'paused') {
    if (on && this.mode === 'play') { this.mode = 'paused'; this.show('pause'); this.sound.level.on = false; }
    else if (!on && this.mode === 'paused') { this.mode = 'play'; this.show(null); this.sound.level.on = true; }
    else return;
    this.sound.rewind(false);
    this.sound.setRetro(this.isRetro);
  }

  // 在页内打开 classic/ 里的原版。它只支持键盘，所以触屏上不显示入口
  original(on) {
    const frame = $('old').querySelector('iframe');
    $('old').hidden = !on;
    frame.src = on ? 'classic/index.html' : 'about:blank';
    if (on) frame.onload = () => frame.contentWindow.focus();
    this.sound.level.on = !on;
    this.mode = on ? 'away' : 'title';
  }

  // 时光机：以吃豆人为圆心，把整个页面擦成 2018 年的样子
  setRetro(on) {
    if (this.mode === 'title') on = false;
    if (on === this.isRetro) return;
    this.isRetro = on;
    const P = this.stage.pac, [x, y] = this.renderer.cam ? this.renderer.project(P.x + 0.5, 0.3, P.y + 0.5) : [innerWidth / 2, innerHeight / 2];
    const el = $('retro'), R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 4;
    el.style.clipPath = `circle(${on ? R : 0}px at ${x}px ${y}px)`;
    document.documentElement.classList.toggle('retro', on);
    this.retroUntil = performance.now() + 800;
    this.sound.setRetro(on);
  }

  // —— 主循环 ——
  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    const raw = (now - this.prev) / 1000;
    this.prev = now;
    this.tick(Math.min(raw, 0.05), now / 1000);
    this.adapt(raw);
  }

  // 卡顿时自动降分辨率
  adapt(raw) {
    if (raw > 0.25) return;
    this.avg = lerp(this.avg ?? 0.016, raw, 0.04);
    this.watch = (this.watch || 0) + raw;
    if (this.watch < 2.5) return;
    this.watch = 0;
    if (this.trial && this.avg > this.trial.avg * 0.9) { this.renderer.scale = this.trial.scale; this.settled = true; } // 降了也没变快，多半是屏幕本身就 30 帧
    this.trial = null;
    if (!this.settled && this.avg > 0.024 && this.renderer.scale > 0.45) { this.trial = { avg: this.avg, scale: this.renderer.scale }; this.renderer.scale *= 0.8; this.ppt = 10; }
  }

  tick(dt, now) {
    const { sim, stage } = this;
    if (this.mode === 'title') {
      this.dream(dt);
    } else if (this.mode === 'intro') {
      this.modeT += dt;
      if (this.modeT > 2.7) { this.mode = 'play'; this.show(null); $('hud').hidden = false; }
    } else if (this.mode === 'play') this.play(dt);
    if (this.mode === 'end') { this.party = (this.party || 0) - dt; if (this.party < 0) { this.party = 0.28; const m = sim.maze, c = [[1, 0.3, 0.4], [1, 0.75, 0.1], [0.2, 0.7, 1], [0.4, 0.9, 0.4]][(Math.random() * 4) | 0]; stage.burst(Math.random() * m.w, Math.random() * m.h, c, 46, { speed: 5, up: 8, size: 0.16, life: 1.5, k: 1 }); } }
    if (this.mode === 'away') return;
    if (this.mode !== 'paused') stage.update(dt, { rewinding: this.rewinding });
    if (!this.isRetro || performance.now() < this.retroUntil) stage.draw(this.framing());
    if (this.isRetro || performance.now() < this.retroUntil) this.retro.draw(sim, { lives: this.lives, level: this.index + 1 }, now);
  }

  // 标题画面里，它自己玩自己的
  dream(dt) {
    const { sim } = this;
    sim.steer(autopilot(sim));
    sim.step(dt);
    if (sim.s.phase === 'clear' && sim.s.phaseT > 1) { sim.s.dots = sim.maze.dots.slice(); sim.s.left = sim.maze.dotCount; sim.s.eaten = 0; sim.s.phase = 'play'; }
    for (const e of sim.events.splice(0)) this.stage.react(e);
  }

  play(dt) {
    const { sim, line, stage } = this, s = sim.s;
    const can = this.undo > 0 && line.buf.length > 2 && !this.spent && (s.phase === 'play' || s.phase === 'caught');
    if (this.held && can) {
      this.rewinding = true;
      const used = line.rewind(dt * 2.1);
      this.undo = Math.max(0, this.undo - used);
      if (this.undo <= 0 || line.buf.length <= 2) this.spent = true;
    } else {
      if (this.rewinding) {
        this.rewinding = false;
        if (line.release() >= 20) this.sound.play({ type: 'echo' });
        this.slow = 0.55; // 松手后先慢一拍，给人反应的时间
        this.want = -1;
      }
      this.slow = Math.max(0, this.slow - dt);
      let k = dt * (this.slow > 0 ? lerp(1, 0.25, this.slow / 0.55) : 1);
      if (this.freeze > 0) { this.freeze -= dt; k = 0; }
      if (k > 0) {
        if (this.want >= 0) sim.steer(this.want);
        for (let left = k; left > 1e-6; left -= 1 / 120) sim.step(Math.min(left, 1 / 120));
        if (sim.s.phase === 'play') line.record(k);
      }
    }
    this.sound.rewind(this.rewinding);
    for (const e of sim.events.splice(0)) this.on(e);
    this.phase();
    this.hud();
  }

  on(e) {
    this.stage.react(e);
    this.sound.play(e);
    if (e.type === 'dot' || e.type === 'power') this.undo = Math.min(TUNE.undoMax, this.undo + TUNE.undoPerDot);
    if (e.type === 'candy') { this.undo = TUNE.undoMax; const m = this.sim.maze; this.popup(m.x(e.i), m.y(e.i), `${e.points}`); }
    if (e.type === 'ghost') { this.freeze = 0.28; this.popup(e.x, e.y, `${e.points}`); }
    if (navigator.vibrate && !store.data.muted) { if (e.type === 'caught') navigator.vibrate(120); if (e.type === 'ghost') navigator.vibrate(30); }
  }

  popup(x, y, text) {
    if (this.isRetro || !this.renderer.cam) return;
    const el = document.createElement('span'), [px, py] = this.renderer.project(x + 0.5, 0.9, y + 0.5);
    el.textContent = text; el.style.left = px + 'px'; el.style.top = py + 'px';
    el.addEventListener('animationend', () => el.remove());
    $('pops').append(el);
  }

  phase() {
    const s = this.sim.s;
    if (s.phase === 'caught') {
      const hope = this.undo > 0.15 && this.line.buf.length > 2;
      if (s.phaseT > (hope ? TUNE.caughtTime + 0.5 : 1.7)) {
        this.lives--;
        this.line.reset();
        if (this.lives <= 0) { this.mode = 'over'; $('over-score').textContent = `这一局 ${this.base + s.score} 分`; $('hud').hidden = true; this.show('over'); this.sound.level.on = false; this.sound.play({ type: 'dead' }); this.setRetro(false); return; }
        this.sound.play({ type: 'dead' });
        this.sim.placeActors();
        this.want = -1;
      }
    }
    if (s.phase === 'clear' && s.phaseT > TUNE.clearTime) {
      this.total = this.base + s.score;
      const d = store.data;
      d.best[this.index] = Math.max(d.best[this.index] || 0, s.score);
      d.unlocked = Math.max(d.unlocked, Math.min(this.index + 1, COMMITS.length - 1));
      store.save();
      if (this.index + 1 < COMMITS.length) this.level(this.index + 1); else this.finish();
    }
  }

  finish() {
    this.mode = 'end';
    this.setRetro(false);
    $('hud').hidden = true;
    $('days').textContent = daysSinceFirstCommit().toLocaleString('en-US');
    $('end-text').textContent = `从 2018 年 1 月 27 日的第一个提交到今天。总分 ${this.total}。`;
    this.show('end');
  }

  hud(force) {
    const s = this.sim.s, el = $('undo');
    const set = (id, v) => { if (force || this['_' + id] !== v) { this['_' + id] = v; return true; } };
    if (set('score', this.base + s.score)) $('score').textContent = this.base + s.score;
    if (set('lives', this.lives)) { $('lives').replaceChildren(...Array.from({ length: this.lives }, () => document.createElement('i'))); $('lives').setAttribute('aria-label', `剩余 ${this.lives} 条命`); }
    if (set('fill', Math.round((this.undo / TUNE.undoMax) * 200))) el.querySelector('.fill').style.strokeDasharray = `${(this.undo / TUNE.undoMax) * 100} 100`;
    const beg = s.phase === 'caught' && this.undo > 0.15 && !this.rewinding && this.line.buf.length > 2;
    if (set('beg', beg)) { el.classList.toggle('call', beg); $('hint').textContent = beg ? (TOUCH ? '按住倒流，还来得及' : '按住 Z 倒流，还来得及') : ''; }
    // 音乐跟着局势走
    const P = this.sim.pos(s.pac);
    let near = 99;
    for (const g of s.ghosts) if (g.state === 'roam' && !g.scared) { const G = this.sim.pos(g); near = Math.min(near, Math.hypot(G.x - P.x, G.y - P.y)); }
    Object.assign(this.sound.level, { progress: 1 - s.left / this.sim.maze.dotCount, danger: Math.max(0, 1 - near / 6), fright: s.fright > 0 });
  }

  // 镜头要避开界面
  framing() {
    const w = innerWidth, h = innerHeight, tall = w / h < 1;
    if (this.mode === 'title') return tall
      ? { tilt: 0.42, follow: 0.03, inset: { l: 0.05, r: 0.05, t: 0.07, b: 0.45 } }
      : { tilt: 0.56, yaw: 0.14 * Math.sin(this.stage.time * 0.16), follow: 0.03, inset: { l: 0.4, r: 0.03, t: 0.06, b: 0.09 } };
    return tall ? { tilt: 0.3, inset: { l: 0.02, r: 0.02, t: 118 / h, b: 160 / h } } : { tilt: 0.46, inset: { l: Math.min(0.12, 138 / w), r: Math.min(0.12, 138 / w), t: 0.035, b: 0.045 } };
  }
}

let game;
try { game = new Game(); } catch (e) {
  console.error(e);
  $('title').hidden = true;
  $('fallback').hidden = false;
  $('fallback').append('这台设备跑不动 3D 版：' + e.message + '。', Object.assign(document.createElement('a'), { href: 'classic/index.html', textContent: '去玩 2018 原版' }));
}
