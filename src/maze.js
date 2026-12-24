// 迷宫：手绘地图、由提交哈希生成的地图，以及寻路用的图结构。

const DX = [0, -1, 0, 1]; // 上 左 下 右，幽灵在等距时按这个顺序取舍
const DY = [-1, 0, 1, 0];
const opposite = d => (d + 2) & 3;

// 图例：# 墙　. 豆子　o 能量豆　空格 空地　_ 封死的房间　h 幽灵屋　- 门　P 起点　c 糖果
const MAPS = {
  // 2018 年 createmap.js 里手写的坐标，一格没动，只把四颗豆子换成了能量豆
  origin: [
    '######################',
    '#o..#...#_____#.....o#',
    '#.#...#.#_____#.#.##.#',
    '#.#.###.#######.#.##.#',
    '#.#..................#',
    '#.###.#.###.#####.##.#',
    '#.#...#.......#...##.#',
    '#.#.#.#.#.###...#.##.#',
    '#...#...#.###.###....#',
    '#.###.###.#h-.. #.####',
    '#...#...#.###.#.#....#',
    '#.#.#.#.#.###.#.#.##.#',
    '#.#...#...c...#...##.#',
    '#.###.#.###.#####.##.#',
    '#.#.......P..........#',
    '#.#.###.#######.#.##.#',
    '#.#...#.#_____#.#.##.#',
    '#o..#...#_____#.....o#',
    '######################',
  ],
  hello: [
    '###########################',
    '#o.......................o#',
    '#.#...#.####.#...#...####.#',
    '#.#...#.#....#...#...#__#.#',
    '#.#####.###..#...#...#__#.#',
    '#.#...#.#....#...#...#__#.#',
    '#.#...#.####.###.###.####.#',
    '#.........................#',
    '#.#######.##---##.#######.#',
    ' .........#hhhhh#......... ',
    '#.#######.#######.#######.#',
    '#............c............#',
    '#.#.#.#.###.####.#...###..#',
    '#.#.#.#.#_#.#__#.#...#_##.#',
    '#.#.#.#.#_#.####.#...#__#.#',
    '#.#.#.#.#_#.#.#..#...#_##.#',
    '#.#####.###.#.##.###.###..#',
    '#o...........P...........o#',
    '###########################',
  ],
  // 标题画面：墙拼成 PAC MAN
  title: [
    '###################',
    '#.................#',
    '#..####.####.####.#',
    '#..#__#.#__#.#....#',
    '#..####.####.#....#',
    '#..#....#..#.#....#',
    '#..#....#..#.####.#',
    '#.................#',
    '#.#...#.####.#..#.#',
    '#.##.##.#__#.##.#.#',
    '#.#####.####.####.#',
    '#.#.#.#.#..#.#.##.#',
    '#.#...#.#..#.#..#.#',
    '#........P........#',
    '###################',
  ],
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

class Maze {
  constructor(rows) {
    this.rows = rows;
    this.w = rows[0].length;
    this.h = rows.length;
    const n = (this.n = this.w * this.h);
    this.wall = new Uint8Array(n);
    this.sealed = new Uint8Array(n); // 封死的房间，走不进去
    this.dots = new Uint8Array(n); // 0 无　1 豆子　2 能量豆
    this.house = [];
    this.doors = [];
    for (let i = 0; i < n; i++) {
      const c = rows[(i / this.w) | 0][i % this.w];
      if (c === '#') this.wall[i] = 1;
      else if (c === '_') this.sealed[i] = 1;
      else if (c === '.') this.dots[i] = 1;
      else if (c === 'o') this.dots[i] = 2;
      else if (c === 'h') this.house.push(i);
      else if (c === '-') this.doors.push(i);
      else if (c === 'P') this.start = i;
      else if (c === 'c') { this.candy = i; this.dots[i] = 1; }
    }
    this.dotCount = this.dots.reduce((a, d) => a + (d > 0), 0);
    this.link();
  }

  x(i) { return i % this.w; }
  y(i) { return (i / this.w) | 0; }
  at(x, y) { return y * this.w + x; }

  // 建立两张相邻表：nb 给吃豆人和游荡的幽灵，gnb 额外包含门和幽灵屋
  link() {
    const { w, h, n } = this;
    const special = new Set([...this.house, ...this.doors]);
    const open = i => !this.wall[i] && !this.sealed[i];
    this.nb = new Int16Array(n * 4).fill(-1);
    this.gnb = new Int16Array(n * 4).fill(-1);
    this.tunnels = [];
    for (let i = 0; i < n; i++) {
      if (!open(i)) continue;
      const x = this.x(i), y = this.y(i);
      for (let d = 0; d < 4; d++) {
        let nx = x + DX[d], ny = y + DY[d];
        if (ny < 0 || ny >= h) continue;
        if (nx < 0 || nx >= w) {
          nx = (nx + w) % w;
          if (open(this.at(nx, ny)) && nx === 0) this.tunnels.push(ny);
        }
        const j = this.at(nx, ny);
        if (!open(j)) continue;
        this.gnb[i * 4 + d] = j;
        if (!special.has(i) && !special.has(j)) this.nb[i * 4 + d] = j;
      }
    }
    const door = this.doors[this.doors.length >> 1];
    this.exit = -1;
    if (door !== undefined) for (let d = 0; d < 4; d++) {
      const j = this.gnb[door * 4 + d];
      if (j >= 0 && !special.has(j)) this.exit = j;
    }
    this.home = this.house[this.house.length >> 1];
    this.cache = [new Map(), new Map()];
    this.tiles = [];
    for (let i = 0; i < n; i++) if (this.nb.subarray(i * 4, i * 4 + 4).some(j => j >= 0)) this.tiles.push(i);
  }

  // 从 i 出发到每一格的步数（带缓存）
  dist(i, ghost = false) {
    const cache = this.cache[+ghost];
    let out = cache.get(i);
    if (out) return out;
    const nb = ghost ? this.gnb : this.nb;
    out = new Int16Array(this.n).fill(9999);
    out[i] = 0;
    const q = [i];
    for (let k = 0; k < q.length; k++)
      for (let d = 0; d < 4; d++) {
        const j = nb[q[k] * 4 + d];
        if (j >= 0 && out[j] === 9999) { out[j] = out[q[k]] + 1; q.push(j); }
      }
    cache.set(i, out);
    return out;
  }

  degree(i) { let c = 0; for (let d = 0; d < 4; d++) c += this.nb[i * 4 + d] >= 0; return c; }

  // 离 (x, y) 最近的可走格
  nearest(x, y) {
    let best = -1, bd = 1e9;
    for (const i of this.tiles) {
      const q = (this.x(i) - x) ** 2 + (this.y(i) - y) ** 2;
      if (q < bd) { bd = q; best = i; }
    }
    return best;
  }
}

// 生成一张左右对称、没有死路的迷宫。
// 先铺满横竖走廊，再按随机顺序拆掉其中一部分，让相邻的墙块拼成 T、L、十字形。
function generateRows(seedText) {
  const rnd = mulberry32(hashSeed(seedText));
  const pick = a => a[(rnd() * a.length) | 0];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const partition = total => { // 用 2、3、4 拼出 total
    for (;;) { const out = []; let left = total; while (left > 0) { const g = pick([2, 2, 3, 3, 4]); if (g > left) break; out.push(g); left -= g; } if (!left) return out; }
  };

  const W = pick([23, 23, 25]), c = (W - 1) / 2;
  const above = pick([5, 6, 6]), below = pick([7, 8]);
  const top = 1 + above, H = top + 4 + below + 2;
  const xs = [1]; for (const g of partition(c - 4)) xs.push(xs[xs.length - 1] + g);
  xs.push(c); // 到这里 xs 是左半边和中线
  for (let k = xs.length - 2; k >= 0; k--) xs.push(W - 1 - xs[k]);
  const ys = [1]; for (const g of partition(above)) ys.push(ys[ys.length - 1] + g);
  ys.push(top + 4); for (const g of partition(below)) ys.push(ys[ys.length - 1] + g);

  const nx = xs.length, ny = ys.length, mid = (nx - 1) / 2, ht = ys.indexOf(top);
  const N = (a, b) => b * nx + a;
  const edges = new Map(); // 键：起点 + 方向
  const key = (a, b, v) => `${a},${b},${v}`;
  for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
    if (a + 1 < nx) edges.set(key(a, b, 0), [N(a, b), N(a + 1, b)]);
    if (b + 1 < ny && !(a === mid && b === ht)) edges.set(key(a, b, 1), [N(a, b), N(a, b + 1)]);
  }
  const mirror = (a, b, v) => (v ? key(nx - 1 - a, b, 1) : key(nx - 2 - a, b, 0));
  const locked = new Set();
  for (const [a, b, v] of [[mid - 1, ht, 0], [mid, ht, 0], [mid - 1, ht + 1, 0], [mid, ht + 1, 0], [mid - 1, ht, 1], [mid + 1, ht, 1]]) locked.add(key(a, b, v));

  const deg = new Array(nx * ny).fill(0);
  for (const [p, q] of edges.values()) { deg[p]++; deg[q]++; }
  const connected = skip => {
    const adj = new Map();
    for (const [k, [p, q]] of edges) if (!skip.has(k)) { (adj.get(p) || adj.set(p, []).get(p)).push(q); (adj.get(q) || adj.set(q, []).get(q)).push(p); }
    const seen = new Set([N(mid, ht)]), st = [...seen];
    while (st.length) for (const q of adj.get(st.pop()) || []) if (!seen.has(q)) { seen.add(q); st.push(q); }
    return seen.size === adj.size;
  };
  // 墙块的并查集，控制拼出来的墙不要太大。-1 号块代表外墙
  const parent = new Map(), area = new Map();
  const find = b => { while (parent.get(b) !== b) b = parent.get(b); return b; };
  const block = (a, b) => (a < 0 || b < 0 || a >= nx - 1 || b >= ny - 1 ? 'out' : `${a},${b}`);
  parent.set('out', 'out'); area.set('out', 0);
  for (let b = 0; b < ny - 1; b++) for (let a = 0; a < nx - 1; a++) { const k = `${a},${b}`; parent.set(k, k); area.set(k, (xs[a + 1] - xs[a]) * (ys[b + 1] - ys[b])); }
  let intrusions = 0;
  const all = shuffle([...edges.keys()].filter(k => !locked.has(k)));
  let removed = 0; const goal = all.length * 0.42;
  for (const k of all) {
    if (removed >= goal) break;
    if (!edges.has(k)) continue;
    const [a, b, v] = k.split(',').map(Number), m = mirror(a, b, v);
    const set = new Set([k, m]);
    const loss = new Map();
    for (const e of set) for (const q of edges.get(e)) loss.set(q, (loss.get(q) || 0) + 1);
    if ([...loss].some(([q, l]) => deg[q] - l < 2)) continue;
    const s1 = find(v ? block(a - 1, b) : block(a, b - 1)), s2 = find(block(a, b));
    if (s1 === s2) continue;
    const toOut = s1 === 'out' || s2 === 'out';
    const size = area.get(s1) + area.get(s2);
    if (toOut ? intrusions >= 3 || size - area.get('out') > 14 : size > 26) continue;
    if (!connected(set)) continue;
    for (const e of set) {
      for (const q of edges.get(e)) deg[q]--;
      edges.delete(e); removed++;
      const [ea, eb, ev] = e.split(',').map(Number);
      const r1 = find(ev ? block(ea - 1, eb) : block(ea, eb - 1)), r2 = find(block(ea, eb));
      if (r1 !== r2) { const [keep, gone] = r2 === 'out' ? [r2, r1] : [r1, r2]; parent.set(gone, keep); if (keep !== 'out') area.set(keep, area.get(keep) + area.get(gone)); }
    }
    if (toOut) intrusions++;
  }

  const g = Array.from({ length: H }, () => new Array(W).fill('#'));
  for (const k of edges.keys()) {
    const [a, b, v] = k.split(',').map(Number);
    if (v) for (let y = ys[b]; y <= ys[b + 1]; y++) g[y][xs[a]] = '.';
    else for (let x = xs[a]; x <= xs[a + 1]; x++) g[ys[b]][x] = '.';
  }
  // 幽灵屋
  g[top + 1][c] = '-';
  for (let x = c - 1; x <= c + 1; x++) g[top + 2][x] = 'h';
  // 左右贯通的隧道
  const rows = ys.filter((y, b) => b > 0 && b < ny - 1 && g[y][1] === '.');
  const ty = rows.length ? rows.sort((p, q) => Math.abs(p - top - 2) - Math.abs(q - top - 2))[0] : top;
  g[ty][0] = g[ty][W - 1] = ' ';
  g[top + 4][c] = 'c';
  // 四角的能量豆
  const cells = []; for (let y = 1; y < H - 1; y++) for (let x = 1; x < c; x++) if (g[y][x] === '.') cells.push([x, y]);
  for (const qy of [3, H - 4]) {
    const [x, y] = cells.reduce((best, p) => (Math.hypot(p[0] - 1, p[1] - qy) < Math.hypot(best[0] - 1, best[1] - qy) ? p : best));
    g[y][x] = g[y][W - 1 - x] = 'o';
  }
  // 起点：中线附近、幽灵屋下方
  let best = null;
  for (let y = top + 6; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (g[y][x] === '.') {
    const s = Math.abs(x - c) * 3 + Math.abs(y - (H - 5)); if (!best || s < best[0]) best = [s, x, y];
  }
  g[best[2]][best[1]] = 'P';
  return g.map(r => r.join(''));
}

function mazeForLevel(i) {
  const c = COMMITS[i];
  return new Maze(c.map ? MAPS[c.map] : generateRows(c.hash));
}
