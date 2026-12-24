// 2018 年的画面。同一局游戏，换回当年的贴图、配色和 40 帧的节奏。

class Retro {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.board = root.querySelector('.board');
    this.img = {};
    for (const k in SPRITES) { this.img[k] = new Image(); this.img[k].src = SPRITES[k]; }
    this.last = -1;
  }

  draw(sim, info, now) {
    const tick = Math.floor(now * 40);
    if (tick === this.last) return;
    this.last = tick;
    const { ctx, img, canvas } = this, m = sim.maze, s = sim.s, C = 25;
    if (canvas.width !== m.w * C || canvas.height !== m.h * C) { canvas.width = m.w * C; canvas.height = m.h * C; }
    const tall = innerWidth < innerHeight, full = canvas.width + 151; // 给右侧或底部的按钮留出位置
    const k = Math.min((innerWidth - (tall ? 12 : 230)) / full, (innerHeight - (tall ? 330 : 24)) / canvas.height);
    this.board.style.transform = `translate(-50%,-50%) scale(${k})`;
    ctx.fillStyle = '#00008B';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < m.n; i++) {
      const x = m.x(i) * C, y = m.y(i) * C;
      if (m.wall[i]) ctx.drawImage(img.brick, x, y, C, C);
      else if (s.dots[i] === 1) ctx.drawImage(img.bean, x + 10, y + 10, 5, 5);
      else if (s.dots[i] === 2) ctx.drawImage(img.bean, x + 6, y + 6, 13, 13);
    }
    const put = (im, P, w, h, alpha = 1) => { ctx.globalAlpha = alpha; ctx.drawImage(im, Math.round(P.x * C + (C - w) / 2), Math.round(P.y * C + (C - h) / 2), w, h); ctx.globalAlpha = 1; };
    if (s.candy) put(img['candy' + (s.candy.kind % CANDY_KINDS)], { x: m.x(s.candy.i), y: m.y(s.candy.i) }, 22, 22);
    const frame = Math.floor(tick / 5) % 2;
    for (const e of s.echoes) { const a = sim.echoAt(e); put(img[`pac-${DIR_NAME[a.d]}${frame}`], sim.pos(a), 20, 20, 0.45); }
    if (s.phase !== 'caught' || Math.floor(tick / 6) % 2) put(img[`pac-${DIR_NAME[s.pac.d]}${frame}`], sim.pos(s.pac), 20, 20);
    for (const g of s.ghosts) put(img['monster-' + DIR_NAME[g.d]], sim.pos(g), 20, 23, g.state === 'eyes' ? 0.2 : g.scared ? 0.5 : 1);
    this.root.querySelector('.hp').textContent = info.lives;
    this.root.querySelector('.pts').textContent = s.score;
    this.root.querySelector('.lvl').textContent = info.level;
  }
}
