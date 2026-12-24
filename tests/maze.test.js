const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const { COMMITS, MAPS, Maze, mazeForLevel, generateRows } = require('./load')(['commits', 'maze'], ['COMMITS', 'MAPS', 'Maze', 'mazeForLevel', 'generateRows']);

test('第一关和 2018 年 createmap.js 里的地图一格不差', () => {
  const ctx = vm.createContext({});
  for (const f of ['wall', 'utils', 'createmap']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../classic/js', f + '.js'), 'utf8'), ctx);
  const old = vm.runInContext('createWallLish({ images: { wall: [0] } })', ctx), m = mazeForLevel(0);
  const walls = new Set(old.wallList.map(w => w.positionY / 25 * m.w + w.positionX / 25));
  assert.strictEqual(m.w * m.h, 22 * 19);
  for (let i = 0; i < m.n; i++) assert.strictEqual(!!m.wall[i], walls.has(i), `(${m.x(i)}, ${m.y(i)})`);
});

test('每一关的豆子都吃得到，四颗能量豆齐全，幽灵出得来也回得去', () => {
  COMMITS.forEach((c, i) => {
    const m = mazeForLevel(i), D = m.dist(m.start);
    let power = 0;
    for (let k = 0; k < m.n; k++) if (m.dots[k]) { assert.ok(D[k] < 9999, `${c.hash} 有吃不到的豆子`); power += m.dots[k] === 2; }
    assert.strictEqual(power, 4, c.hash);
    assert.ok(D[m.exit] < 9999 && D[m.candy] < 9999, c.hash);
    for (const h of m.house) assert.ok(m.dist(m.exit, true)[h] < 20 && m.dist(m.home, true)[h] < 20, c.hash);
  });
});

test('生成的迷宫左右对称、没有死路，同一个哈希永远得到同一张图', () => {
  for (let k = 0; k < 200; k++) {
    const seed = COMMITS[1 + (k % 12)].hash + (k < 12 ? '' : k), rows = generateRows(seed), m = new Maze(rows);
    assert.deepStrictEqual(generateRows(seed), rows);
    for (const r of rows) { const w = r.replace(/[^#]/g, '.'); assert.strictEqual(w, [...w].reverse().join('')); }
    for (const t of m.tiles) assert.ok(m.degree(t) >= 2, `${seed} 在 (${m.x(t)}, ${m.y(t)}) 有死路`);
  }
});

test('手绘地图每行一样宽', () => { for (const k in MAPS) for (const r of MAPS[k]) assert.strictEqual(r.length, MAPS[k][0].length, k); });
