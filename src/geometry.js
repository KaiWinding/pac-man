// 网格数据：迷宫墙体、吃豆人、幽灵、球。

const WALL_H = 0.52;

// 墙体按格子的四个象限生成：每个象限只看横、竖、斜三个邻居，
// 就能判断自己是直边、圆角、内凹角还是完全在内部。
function buildWalls(maze) {
  const INSET = 0.17, ROUND = 0.27, BEVEL = 0.07, PAD = 2;
  const solid = (x, y) => {
    if (x >= 0 && y >= 0 && x < maze.w && y < maze.h) return !!maze.wall[maze.at(x, y)];
    // 隧道口向外延伸一小段墙
    if (y < 0 || y >= maze.h) return false;
    const deep = x < 0 ? -x : x - maze.w + 1;
    return deep <= PAD - 1 && (maze.tunnels.includes(y - 1) || maze.tunnels.includes(y + 1)) && !maze.tunnels.includes(y);
  };
  const rings = [{ e: 0, y: 0, up: 0 }];
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; rings.push({ e: BEVEL * (1 - Math.cos(a)), y: WALL_H - BEVEL + BEVEL * Math.sin(a), up: a }); }
  const verts = [], idx = [];
  const push = (x, y, z, nx, ny, nz, cx, cz) => { verts.push(x, y, z, nx, ny, nz, cx, cz); return verts.length / 8 - 1; };
  const STEPS = 6;
  const outline = (h, v, d, e) => {
    const m = 0.5 - INSET - e, pts = [];
    if (h && v && !d) {
      const R = INSET + e;
      for (let k = 0; k <= STEPS; k++) { const a = (k / STEPS) * Math.PI / 2; pts.push([0.5 - R * Math.sin(a), 0.5 - R * Math.cos(a), Math.sin(a), Math.cos(a)]); }
    } else if (h && !v) pts.push([0.5, m, 0, 1], [0, m, 0, 1]);
    else if (!h && v) pts.push([m, 0, 1, 0], [m, 0.5, 1, 0]);
    else if (!h && !v) {
      const c = 0.5 - INSET - ROUND, r = ROUND - e;
      pts.push([0, m, 0, 1]);
      for (let k = 0; k <= STEPS; k++) { const a = (k / STEPS) * Math.PI / 2; pts.push([c + r * Math.sin(a), c + r * Math.cos(a), Math.sin(a), Math.cos(a)]); }
      pts.push([m, 0, 1, 0]);
    }
    return pts;
  };
  for (let gy = 0; gy < maze.h; gy++) for (let gx = -PAD; gx < maze.w + PAD; gx++) {
    if (!solid(gx, gy)) continue;
    const cx = gx + 0.5, cz = gy + 0.5;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const h = solid(gx + sx, gy), v = solid(gx, gy + sz), d = solid(gx + sx, gy + sz);
      const V = (p, y, ny) => push(cx + sx * p[0], y, cz + sz * p[1], sx * p[2] * Math.cos(ny), Math.sin(ny), sz * p[3] * Math.cos(ny), cx, cz);
      let cap;
      if (h && v && d) cap = [[0.5, 0], [0.5, 0.5], [0, 0.5]];
      else {
        const rows = rings.map(r => outline(h, v, d, r.e).map(p => V(p, r.y, r.up)));
        for (let k = 1; k < rows.length; k++) for (let j = 1; j < rows[k].length; j++) {
          const a = rows[k - 1][j - 1], b = rows[k - 1][j], c = rows[k][j - 1], e = rows[k][j];
          idx.push(a, b, c, b, e, c);
        }
        const top = outline(h, v, d, BEVEL).map(p => [p[0], p[1]]);
        if (h && v) cap = [[0.5, 0], ...top, [0, 0.5]];
        else if (h) cap = [[0.5, 0], ...top];
        else if (v) cap = [...top, [0, 0.5]];
        else cap = top;
      }
      const center = push(cx, WALL_H, cz, 0, 1, 0, cx, cz);
      const ring = cap.map(p => push(cx + sx * p[0], WALL_H, cz + sz * p[1], 0, 1, 0, cx, cz));
      for (let j = 1; j < ring.length; j++) idx.push(center, ring[j - 1], ring[j]);
    }
  }
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx) };
}

function grid(cols, rows, fn) {
  const verts = [], idx = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) verts.push(...fn(i / cols, j / rows));
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  return { verts, idx };
}

function merge(...parts) {
  const verts = [], idx = [];
  for (const p of parts) { const base = verts.length / 3; verts.push(...p.verts); idx.push(...p.idx.map(k => k + base)); }
  return { verts: new Float32Array(verts), idx: new Uint16Array(idx) };
}

const tri = p => ({ verts: new Float32Array(p.verts), idx: new Uint16Array(p.idx) });
// 每个顶点存三个参数，真正的形状在顶点着色器里算，这样嘴和裙摆可以逐帧变形
const buildSphere = (c = 24, r = 16) => tri(grid(c, r, (u, v) => { const a = u * 2 * Math.PI, b = v * Math.PI; return [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; }));
const buildPac = () => merge(grid(56, 28, (u, v) => [u, v, 0]), grid(10, 28, (u, v) => [u, v, 1]), grid(10, 28, (u, v) => [u, v, 2]));
const buildGhost = () => tri(grid(60, 26, (u, v) => [u, v, 0]));

// 4x4 矩阵，列主序
const mat4 = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
  perspective(fov, aspect, n, f) { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); },
  lookAt(e, c) {
    const norm = v => { const l = Math.hypot(...v); return v.map(q => q / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross([0, 0, -1], z)), y = cross(z, x);
    const d = v => -(v[0] * e[0] + v[1] * e[1] + v[2] * e[2]);
    return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]), right: x, up: y, back: z };
  },
  apply(m, x, y, z) { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; },
};
