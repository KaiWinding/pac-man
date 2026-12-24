// 声音全部现场合成。背景音乐跟着局势变，每吃一颗豆子就弹出和弦里的一个音，
// 所以走得越顺，旋律就越完整。切回 2018 时改放当年的音乐文件。

const midi = n => 440 * 2 ** ((n - 69) / 12);

class Sound {
  constructor() { this.muted = false; this.retro = false; this.ctx = null; this.k = 0; this.step = 0; this.level = { day: 0, progress: 0, danger: 0, fright: false, on: false }; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp).connect(c.destination);
    // 简单的混响：一段衰减的噪声
    const len = c.sampleRate * 1.9, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.32; this.verb.connect(wet).connect(this.master);
    this.sfx = c.createGain(); this.sfx.gain.value = 1.4; this.sfx.connect(this.master); this.sfx.connect(this.verb);
    this.tape = c.createBiquadFilter(); this.tape.type = 'lowpass'; this.tape.frequency.value = 9000;
    this.music = c.createGain(); this.music.gain.value = 0; this.music.connect(this.tape); this.tape.connect(this.master); this.tape.connect(this.verb);
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = nb;
    this.next = c.currentTime + 0.1;
    setInterval(() => this.schedule(), 40);
  }

  setMuted(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03); for (const a of Object.values(this.old || {})) a.muted = m; }

  note(freq, t, dur, { type = 'triangle', gain = 0.1, out = this.sfx, attack = 0.004, slide = 0, cut = 0 } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cut, t); f.Q.value = 1; o.connect(f); node = f; }
    node.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.03);
  }
  hiss(t, dur, { gain = 0.1, from = 4000, to = 4000, type = 'bandpass', q = 1, out = this.sfx } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  // 四个和弦循环。夜里是小调，天亮后换成大调
  chord(bar) {
    const night = [[57, 60, 64, 67, 71], [53, 57, 60, 64, 67], [48, 55, 60, 64, 71], [55, 59, 62, 66, 69]];
    const morning = [[60, 64, 67, 71, 74], [57, 60, 64, 67, 72], [53, 57, 60, 64, 69], [55, 59, 62, 67, 69]];
    return (this.level.day > 0.75 ? morning : night)[bar % 4];
  }

  schedule() {
    const c = this.ctx, L = this.level;
    if (c.state !== 'running') return;
    const want = L.on && !this.retro ? 1.5 : 0;
    this.music.gain.setTargetAtTime(want, c.currentTime, 0.35);
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.14) {
      const t = this.next, st = this.step % 16, bar = Math.floor(this.step / 32), ch = this.chord(bar), sixteenth = 60 / (100 + L.day * 14) / 4;
      const out = this.music;
      if (this.step % 32 === 0) for (const n of ch.slice(0, 4)) for (const det of [-0.06, 0.06]) this.note(midi(n + det), t, sixteenth * 33, { type: 'sawtooth', gain: 0.022, attack: 0.7, cut: 520 + 700 * L.progress + 500 * L.day, out });
      if ([0, 6, 10].includes(st)) this.note(midi(ch[0] - (ch[0] > 56 ? 24 : 12)), t, sixteenth * 3.2, { type: 'triangle', gain: 0.17, out });
      if (st % 2 === 0 && ((this.step * 7) % 16) / 16 < 0.25 + L.progress * 0.75) this.note(midi(ch[(this.step * 3 >> 1) % ch.length] + 12), t, 0.28, { type: 'triangle', gain: 0.035, out });
      if (st % 8 === 0 && L.progress > 0.25) this.note(110, t, 0.16, { type: 'sine', gain: 0.24, slide: 0.35, out });
      if (st % 4 === 2 && L.progress > 0.45) this.hiss(t, 0.045, { gain: 0.045, from: 9000, to: 8000, type: 'highpass', out });
      if (L.danger > 0.35 && st % 4 === 0) this.note(midi(ch[0] - 12) * 1.003, t, 0.12, { type: 'sawtooth', gain: 0.05 * L.danger, cut: 300 + 900 * L.danger, out });
      if (L.fright && st % 2 === 0) this.note(midi(ch[2] + (st % 4 ? 12 : 7)), t, 0.09, { type: 'square', gain: 0.022, cut: 2400, out });
      this.next += sixteenth; this.step++;
    }
  }

  play(e) {
    if (this.retro) return this.playOld(e);
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime, ch = this.chord(Math.floor(this.step / 32));
    switch (e.type) {
      case 'dot': {
        const walk = [0, 2, 4, 1, 3, 2, 4, 3], n = ch[walk[this.k++ % 8]] + 12 + (Math.floor(this.k / 8) % 2 ? 12 : 0);
        this.note(midi(n), t, 0.13, { type: 'triangle', gain: e.byEcho ? 0.06 : 0.15, slide: this.k % 2 ? 1.06 : 0.95 });
        this.note(midi(n + 12), t, 0.05, { type: 'sine', gain: e.byEcho ? 0.02 : 0.05 });
        break;
      }
      case 'power': ch.forEach((n, k) => this.note(midi(n + 12), t + k * 0.035, 0.5, { gain: 0.12 })); this.note(70, t, 0.5, { type: 'sine', gain: 0.4, slide: 0.5 }); this.hiss(t, 0.6, { gain: 0.16, from: 500, to: 7000 }); break;
      case 'ghost': for (let k = 0; k < 5; k++) this.note(midi(64 + e.chain * 3 + [0, 4, 7, 12, 16][k]), t + k * 0.05, 0.22, { type: 'square', gain: 0.07, cut: 3800 }); this.hiss(t, 0.35, { gain: 0.2, from: 5000, to: 400 }); break;
      case 'candy': [0, 4, 7, 11, 14, 19].forEach((n, k) => this.note(midi(76 + n), t + k * 0.045, 0.4, { type: 'sine', gain: 0.1 })); break;
      case 'candyShow': this.note(midi(88), t, 0.5, { type: 'sine', gain: 0.06 }); this.note(midi(95), t + 0.09, 0.5, { type: 'sine', gain: 0.05 }); break;
      case 'caught': this.note(300, t, 0.7, { type: 'sawtooth', gain: 0.2, slide: 0.16, cut: 1400 }); this.note(90, t, 0.6, { type: 'sine', gain: 0.5, slide: 0.4 }); this.hiss(t, 0.4, { gain: 0.25, from: 1800, to: 200 }); break;
      case 'dead': [64, 62, 59, 56, 52].forEach((n, k) => this.note(midi(n), t + k * 0.11, 0.3, { gain: 0.14 })); break;
      case 'clear': [0, 4, 7, 12, 16, 19, 24].forEach((n, k) => this.note(midi(60 + n), t + k * 0.075, 0.9, { gain: 0.12 })); break;
      case 'echo': [83, 76, 71].forEach((n, k) => this.note(midi(n), t + k * 0.06, 0.6, { type: 'sine', gain: 0.09 })); break;
      case 'echoEnd': case 'echoCaught': this.note(midi(79), t, 0.35, { type: 'sine', gain: 0.07, slide: 0.6 }); break;
      case 'revive': this.note(midi(55), t, 0.2, { type: 'sine', gain: 0.08, slide: 1.8 }); break;
      case 'go': this.note(midi(72), t, 0.18, { gain: 0.14 }); this.note(midi(79), t + 0.09, 0.35, { gain: 0.14 }); break;
      case 'rise': this.hiss(t, 1.6, { gain: 0.09, from: 180, to: 1600, q: 0.7 }); [48, 55, 60, 64].forEach((n, k) => this.note(midi(n), t + k * 0.12, 1.6, { type: 'triangle', gain: 0.07, attack: 0.3 })); break;
      case 'tap': this.note(midi(76), t, 0.07, { gain: 0.08 }); break;
    }
  }

  // 倒带：音乐被闷住，磁带声往回卷
  rewind(on) {
    if (!this.ctx || on === this.winding) return;
    this.winding = on;
    const c = this.ctx, t = c.currentTime;
    this.tape.frequency.setTargetAtTime(on ? 260 : 9000, t, on ? 0.05 : 0.25);
    if (on && !this.retro) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), og = c.createGain();
      s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.7; f.type = 'bandpass'; f.Q.value = 5; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(2800, t + 4);
      o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.linearRampToValueAtTime(900, t + 5); og.gain.value = 0.035;
      const wob = c.createOscillator(), wg = c.createGain(); wob.frequency.value = 13; wg.gain.value = 60; wob.connect(wg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + 0.08);
      s.connect(f).connect(g); o.connect(og).connect(g); g.connect(this.sfx);
      s.start(); o.start(); wob.start();
      this.reel = { g, stop: at => { s.stop(at); o.stop(at); wob.stop(at); } };
    } else if (this.reel) { this.reel.g.gain.setTargetAtTime(0.0001, t, 0.05); this.reel.stop(t + 0.4); this.reel = null; }
  }

  setRetro(on) {
    this.retro = on;
    if (!this.old) {
      const load = f => { const a = new Audio('classic/music/' + f); a.preload = 'auto'; a.muted = this.muted; return a; };
      this.old = { music: load('gaming.mp3'), over: load('game-over-1.mp3') };
      this.old.music.loop = true;
      for (let k = 0; k < 4; k++) this.old['bean' + k] = load('eat-bean.wav');
    }
    if (on && this.level.on) this.old.music.play().catch(() => {}); else this.old.music.pause();
  }
  playOld(e) {
    const go = a => { a.currentTime = 0; a.play().catch(() => {}); };
    if (e.type === 'dot' || e.type === 'power') go(this.old['bean' + (this.k++ % 4)]);
    if (e.type === 'caught') go(this.old.over);
  }
}
