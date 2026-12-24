const test = require('node:test'), assert = require('node:assert');
const L = require('./load')(['commits', 'maze', 'sim'], ['COMMITS', 'mazeForLevel', 'Sim', 'Timeline', 'levelTuning', 'autopilot', 'daysSinceFirstCommit']);
const make = (lv, seed = 7) => new L.Sim(L.mazeForLevel(lv), L.levelTuning(lv), seed);
const plain = v => JSON.parse(JSON.stringify(v));
function run(sim, secs, line) { for (let t = 0; t < secs; t += 1 / 60) { sim.steer(L.autopilot(sim)); sim.step(1 / 60); if (line && sim.s.phase === 'play') line.record(1 / 60); if (sim.s.phase === 'caught' || sim.s.phase === 'clear') return; } }

test('所有角色始终待在走廊里，豆子数对得上', () => {
  for (const lv of [0, 3, 9, 13]) {
    const sim = make(lv), m = sim.maze;
    for (let t = 0; t < 1200; t++) {
      sim.steer(L.autopilot(sim)); sim.step(1 / 60);
      if (sim.s.phase === 'caught') sim.placeActors();
      for (const a of [sim.s.pac, ...sim.s.ghosts]) { assert.ok(a.i >= 0 && !m.wall[a.i] && !m.sealed[a.i]); assert.ok(a.p >= 0 && a.p < 1.0001); }
      assert.strictEqual(sim.s.left, sim.s.dots.reduce((n, d) => n + (d > 0), 0));
    }
  }
});

test('倒流会精确回到过去：分数、豆子、幽灵都一样', () => {
  const sim = make(2), line = new L.Timeline(sim);
  run(sim, 5, line);
  const then = plain(sim.snapshot());
  for (let k = 0; k < 120; k++) { sim.steer(L.autopilot(sim)); sim.step(1 / 60); line.record(1 / 60); }
  assert.notDeepStrictEqual(plain(sim.snapshot()), then);
  line.rewind(2);
  const now = plain(sim.snapshot());
  assert.ok(Math.abs(now.t - then.t) < 0.04);
  assert.strictEqual(now.left, then.left);
  assert.strictEqual(now.score, then.score);
});

test('被撤销的路会变成残影，把那段路上的豆子再吃一遍', () => {
  const sim = make(1), line = new L.Timeline(sim);
  run(sim, 5, line);
  const eaten = sim.s.eaten;
  line.rewind(3);
  const before = sim.s.eaten;
  assert.ok(before < eaten);
  line.release();
  assert.strictEqual(sim.s.echoes.length, 1);
  sim.s.ghosts.forEach(g => { g.state = 'house'; g.wait = 99; });
  const stay = sim.s.pac.i; // 真身站着不动，只看残影
  sim.stepPac = () => {};
  for (let k = 0; k < 240; k++) sim.step(1 / 60);
  assert.strictEqual(sim.s.pac.i, stay);
  assert.strictEqual(sim.s.eaten, eaten);
  assert.strictEqual(sim.s.echoes.length, 0);
});

test('被抓住之后还能撤销', () => {
  const sim = make(5), line = new L.Timeline(sim);
  for (let t = 0; t < 40 * 60 && sim.s.phase !== 'caught'; t++) { sim.step(1 / 60); if (sim.s.phase === 'play') line.record(1 / 60); }
  assert.strictEqual(sim.s.phase, 'caught');
  line.rewind(2);
  assert.strictEqual(sim.s.phase, 'play');
});

test('能量豆让幽灵可以被吃，被吃的幽灵会回屋再出来', () => {
  const sim = make(0);
  run(sim, 3);
  const g = sim.s.ghosts[0], power = sim.s.dots.findIndex(d => d === 2);
  sim.eat(power);
  assert.ok(sim.s.fright > 0 && g.scared);
  Object.assign(g, { i: sim.s.pac.i, d: sim.s.pac.d, p: sim.s.pac.p });
  sim.collide();
  assert.strictEqual(g.state, 'eyes');
  sim.s.pac.i = sim.maze.nearest(1, 1); sim.s.pac.p = 0; sim.collide = () => {};
  for (let k = 0; k < 600 && g.state !== 'roam'; k++) sim.step(1 / 60);
  assert.strictEqual(g.state, 'roam');
});

test('自动驾驶能打通第一关', () => {
  for (let seed = 1; seed < 9; seed++) { const sim = make(0, seed); for (let k = 0; k < 6 && sim.s.phase !== 'clear'; k++) { if (sim.s.phase === 'caught') sim.placeActors(); run(sim, 120); } if (sim.s.phase === 'clear') return; }
  assert.fail('八局都没打通');
});

test('天数算得对', () => { assert.strictEqual(L.daysSinceFirstCommit(new Date(2026, 11, 24)), 3253); });
