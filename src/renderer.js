// WebGL2 渲染器，不依赖任何库。

const hex = h => [1, 3, 5].map(k => Math.pow(parseInt(h.slice(k, k + 2), 16) / 255, 2.2));
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));

// 从深夜到清晨。2018 年的提交大多在晚上十一点以后，最后一关天亮了。
const HOURS = [
  { k: 0.00, back: '#05071a', floor: '#2c3570', wall: '#3a4df0', top: '#2a35b4', edge: '#5b78ff', dot: '#ffd9a0', sky: [0.045, 0.055, 0.130], sun: [0, 0, 0], sunDir: [-0.5, 0.5, -0.7] },
  { k: 0.30, back: '#04121c', floor: '#27404f', wall: '#1fa3b8', top: '#177388', edge: '#46dbe6', dot: '#ffe0ae', sky: [0.045, 0.070, 0.105], sun: [0, 0, 0], sunDir: [-0.6, 0.5, -0.6] },
  { k: 0.60, back: '#120f26', floor: '#4a4566', wall: '#8f6fe0', top: '#5f4bb0', edge: '#c3a6ff', dot: '#ffe3bd', sky: [0.070, 0.066, 0.130], sun: [0.02, 0.01, 0.04], sunDir: [-0.8, 0.35, -0.5] },
  { k: 0.82, back: '#4a2a3c', floor: '#8d6d78', wall: '#dd6f5c', top: '#c4606a', edge: '#ffc79a', dot: '#fff0d2', sky: [0.170, 0.130, 0.190], sun: [0.95, 0.42, 0.22], sunDir: [-0.86, 0.34, -0.38] },
  { k: 0.93, back: '#d99a86', floor: '#8f7f98', wall: '#f7a878', top: '#ffc391', edge: '#fff0d0', dot: '#fff3c4', sky: [0.200, 0.180, 0.260], sun: [1.10, 0.66, 0.36], sunDir: [-0.78, 0.46, -0.42] },
  { k: 1.00, back: '#a9cbe0', floor: '#5f93b4', wall: '#f4efe6', top: '#fffaf0', edge: '#ffffff', dot: '#ff9d2e', sky: [0.230, 0.290, 0.390], sun: [1.15, 0.92, 0.66], sunDir: [-0.62, 0.62, -0.46] },
];
function paletteAt(k) {
  let n = 0;
  while (n < HOURS.length - 2 && k > HOURS[n + 1].k) n++;
  const a = HOURS[n], b = HOURS[n + 1], t = Math.min(1, Math.max(0, (k - a.k) / (b.k - a.k))), out = { day: k };
  for (const f of ['back', 'floor', 'wall', 'top', 'edge', 'dot']) out[f] = mix3(hex(a[f]), hex(b[f]), t);
  for (const f of ['sky', 'sun', 'sunDir']) out[f] = mix3(a[f], b[f], t);
  const l = Math.hypot(...out.sunDir);
  out.sunDir = out.sunDir.map(v => v / l);
  return out;
}

const FACE = [-Math.PI / 2, Math.PI, Math.PI / 2, 0]; // 上左下右对应的偏航角
const DIR_NAME = ['up', 'left', 'down', 'right'];

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error('这个浏览器不支持 WebGL2');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('显卡不支持浮点渲染目标');
    gl.getExtension('OES_texture_float_linear');
    this.scale = 1;
    this.programs();
    this.meshes();
    this.textures = {};
    for (const [name, src] of Object.entries(SPRITES)) this.loadSprite(name, src);
    this.lampData = new Float32Array(7 * 600);
    this.dotData = new Float32Array(4 * 600);
    this.sparkData = new Float32Array(8 * 700);
  }

  program(name, vs, fs) {
    const { gl } = this, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, GLSL.head + src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < n; k++) { const a = gl.getActiveUniform(p, k); u[a.name] = { loc: gl.getUniformLocation(p, a.name), type: a.type }; }
    return { p, u };
  }

  programs() {
    const G = GLSL, L = G.light;
    this.P = {
      cap: this.program('cap', G.capVS, G.capFS),
      lamp: this.program('lamp', G.lampVS, G.lampFS),
      seed: this.program('seed', G.full, G.seedFS),
      jump: this.program('jump', G.full, G.jumpFS),
      dist: this.program('dist', G.full, G.distFS),
      cascade: this.program('cascade', G.full, G.cascadeFS),
      settle: this.program('settle', G.full, G.settleFS),
      wall: this.program('wall', G.wallVS, L + G.wallFS),
      floor: this.program('floor', G.floorVS, L + G.floorFS),
      pac: this.program('pac', G.body + G.pacVS, L + G.bodyFS),
      ghost: this.program('ghost', G.body + G.ghostVS, L + G.bodyFS),
      ball: this.program('ball', G.body + G.ballVS, L + G.bodyFS),
      dot: this.program('dot', G.dotVS, G.dotFS),
      card: this.program('card', G.body + G.cardVS, L + G.cardFS),
      spark: this.program('spark', G.sparkVS, G.sparkFS),
      down: this.program('down', G.full, G.downFS),
      up: this.program('up', G.full, G.upFS),
      final: this.program('final', G.full, G.finalFS),
    };
  }

  use(name, values) {
    const { gl } = this, { p, u } = this.P[name];
    if (this.current !== name) { gl.useProgram(p); this.current = name; this.unit = 0; }
    for (const k in values) {
      const q = u[k], v = values[k];
      if (!q) continue;
      switch (q.type) {
        case gl.FLOAT: gl.uniform1f(q.loc, v); break;
        case gl.INT: gl.uniform1i(q.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(q.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(q.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(q.loc, v); break;
        case gl.INT_VEC2: gl.uniform2iv(q.loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(q.loc, false, v); break;
        case gl.SAMPLER_2D:
          if (q.unit === undefined) q.unit = Object.values(u).filter(e => e.unit !== undefined).length;
          gl.activeTexture(gl.TEXTURE0 + q.unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(q.loc, q.unit); break;
      }
    }
  }

  mesh(data, layout, stride) {
    const { gl } = this, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer(), ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.verts, gl.STATIC_DRAW);
    let off = 0;
    layout.forEach((n, k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, stride * 4, off * 4); off += n; });
    if (data.idx) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.idx, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, count: data.idx ? data.idx.length : 0, type: data.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
  }

  instanced(base, layout, stride, first) {
    const { gl } = this, vbo = gl.createBuffer();
    gl.bindVertexArray(base.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    let off = 0;
    layout.forEach((n, k) => { const a = first + k; gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(a, 1); off += n; });
    gl.bindVertexArray(null);
    return { ...base, inst: vbo };
  }

  meshes() {
    const { gl } = this;
    const quad = { verts: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), idx: new Uint16Array([0, 1, 2, 1, 3, 2]) };
    this.M = {
      pac: this.mesh(buildPac(), [3], 3),
      ghost: this.mesh(buildGhost(), [3], 3),
      ball: this.mesh(buildSphere(), [3], 3),
      quad: this.mesh(quad, [2], 2),
      dots: this.instanced(this.mesh(buildSphere(14, 10), [3], 3), [4], 4, 1),
      lamps: this.instanced({ vao: gl.createVertexArray() }, [4, 3], 7, 0),
      sparks: this.instanced({ vao: gl.createVertexArray() }, [4, 4], 8, 0),
      none: gl.createVertexArray(),
    };
  }

  loadSprite(name, src) {
    const { gl } = this, img = new Image();
    img.onload = () => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures[name] = { t, ratio: img.width / img.height };
    };
    img.src = src;
  }

  target(w, h, fmt, filter, mip) {
    const { gl } = this, t = gl.createTexture(), f = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mip ? 1 + Math.floor(Math.log2(Math.max(w, h))) : 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  }
  free(...ts) { for (const q of ts) if (q) { if (q.t) this.gl.deleteTexture(q.t); if (q.rb) q.rb.forEach(r => this.gl.deleteRenderbuffer(r)); this.gl.deleteFramebuffer(q.f); } }

  // 换迷宫：重建墙体网格和光照图
  setMaze(maze, palette, ppt = 14) {
    const { gl } = this;
    this.maze = maze;
    this.pal = palette;
    if (this.M.walls) { gl.deleteVertexArray(this.M.walls.vao); gl.deleteBuffer(this.M.walls.vbo); gl.deleteBuffer(this.M.walls.ibo); }
    this.M.walls = this.mesh(buildWalls(maze), [3, 3, 2], 8);
    const fit = n => Math.ceil(((n + GI_PAD * 2) * ppt) / 16) * 16;
    const w = fit(maze.w), h = fit(maze.h);
    this.ppt = ppt;
    this.region = [w / ppt, h / ppt];
    if (this.gi) this.free(...Object.values(this.gi).flat());
    const half = gl.RGBA16F, near = gl.NEAREST, lin = gl.LINEAR;
    this.gi = {
      scene: this.target(w, h, half, near), seed: [0, 1].map(() => this.target(w, h, gl.RG16F, near)),
      dist: this.target(w, h, gl.R16F, near), wallDist: this.target(w, h, gl.R16F, lin),
      cas: [0, 1].map(() => this.target(w, h, half, lin)), light: [0, 1].map(() => this.target(w, h, half, lin, true)),
    };
    this.fresh = true;
    // 只有墙的距离场，换关时算一次，用来做墙脚阴影和日光投影
    this.scenePass(0);
    this.distancePass(this.gi.wallDist, 1 / ppt);
  }

  blit(name, dst, values) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null);
    if (dst) gl.viewport(0, 0, dst.w, dst.h);
    this.use(name, values);
    gl.bindVertexArray(this.M.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  scenePass(lamps) {
    const { gl, gi } = this;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gi.scene.f);
    gl.viewport(0, 0, gi.scene.w, gi.scene.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.use('cap', { uRegion: this.region });
    gl.bindVertexArray(this.M.walls.vao);
    gl.drawElements(gl.TRIANGLES, this.M.walls.count, this.M.walls.type, 0);
    if (!lamps) return;
    this.use('lamp', { uRegion: this.region });
    gl.bindVertexArray(this.M.lamps.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.M.lamps.inst);
    gl.bufferData(gl.ARRAY_BUFFER, this.lampData.subarray(0, lamps * 7), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lamps);
  }

  distancePass(out, scale) {
    const { gi } = this, size = [gi.scene.w, gi.scene.h];
    this.blit('seed', gi.seed[0], { uScene: gi.scene.t });
    let a = 0;
    for (let s = 1 << Math.floor(Math.log2(Math.max(...size) - 1)); s >= 1; s >>= 1) { this.blit('jump', gi.seed[1 - a], { uSeed: gi.seed[a].t, uStep: s, uSize: size }); a = 1 - a; }
    this.blit('dist', out, { uSeed: gi.seed[a].t, uScale: scale });
  }

  lightPass(lamps) {
    const { gl, gi } = this, size = [gi.scene.w, gi.scene.h], top = 4;
    this.scenePass(lamps);
    this.distancePass(gi.dist, 1);
    let a = 0;
    for (let n = top; n >= 0; n--) { this.blit('cascade', gi.cas[1 - a], { uScene: gi.scene.t, uDist: gi.dist.t, uUpper: gi.cas[a].t, uSize: size, uLevel: n, uTop: top, uBase: 1.6 }); a = 1 - a; }
    this.blit('settle', gi.light[1], { uNow: gi.cas[a].t, uPrev: gi.light[0].t, uMix: this.fresh ? 1 : 0.45 });
    this.fresh = false;
    gi.light.reverse();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gi.light[0].t);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  resize() {
    const { gl, canvas } = this, area = canvas.clientWidth * canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / area)) * this.scale;
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (this.hdr && w === canvas.width && h === canvas.height) return;
    canvas.width = w; canvas.height = h;
    this.free(this.hdr, this.ms, ...(this.bloom || []));
    this.hdr = this.target(w, h, gl.RGBA16F, gl.LINEAR);
    const samples = Math.min(4, Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [0])));
    const f = gl.createFramebuffer(), c = gl.createRenderbuffer(), d = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
    gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    this.ms = { f, rb: [c, d], w, h };
    this.bloom = [];
    for (let k = 0, bw = w, bh = h; k < 6 && Math.min(bw, bh) > 8; k++) { bw = Math.ceil(bw / 2); bh = Math.ceil(bh / 2); this.bloom.push(this.target(bw, bh, gl.RGBA16F, gl.LINEAR)); }
  }

  // 把镜头摆到能完整装下迷宫的位置。inset 是界面占掉的边距（0..1）
  camera({ tilt = 0.46, fov = 0.4, focus = null, pull = 1, inset = { l: 0.03, r: 0.03, t: 0.1, b: 0.04 }, yaw = 0, bounds = null }) {
    const m = this.maze, aspect = this.canvas.width / this.canvas.height;
    const B = bounds || [0, 0, m.w, m.h], cx = (B[0] + B[2]) / 2, cz = (B[1] + B[3]) / 2;
    const proj = mat4.perspective(fov, aspect, 1, 400);
    const make = (dist, ox, oz) => {
      const c = [cx + ox, 0.2, cz + oz];
      const eye = [c[0] + dist * Math.sin(tilt) * Math.sin(yaw), c[1] + dist * Math.cos(tilt), c[2] + dist * Math.sin(tilt) * Math.cos(yaw)];
      const v = mat4.lookAt(eye, c);
      return { eye, view: v, vp: mat4.mul(proj, v.m) };
    };
    const corners = [];
    for (const x of [B[0], B[2]]) for (const z of [B[1], B[3]]) for (const y of [0, WALL_H]) corners.push([x, y, z]);
    const L = -1 + inset.l * 2, R = 1 - inset.r * 2, T = 1 - inset.t * 2, Bt = -1 + inset.b * 2;
    let dist = 40, ox = 0, oz = 0, cam;
    for (let k = 0; k < 14; k++) { // 迭代几次就能收敛
      cam = make(dist, ox, oz);
      const q = corners.map(c => mat4.apply(cam.vp, ...c));
      const x0 = Math.min(...q.map(p => p[0])), x1 = Math.max(...q.map(p => p[0])), y0 = Math.min(...q.map(p => p[1])), y1 = Math.max(...q.map(p => p[1]));
      const s = Math.max((x1 - x0) / (R - L), (y1 - y0) / (T - Bt));
      const unit = dist * Math.tan(fov / 2);
      ox += ((x0 + x1) / 2 - (L + R) / 2) * unit * aspect * 0.9;
      oz -= (((y0 + y1) / 2 - (T + Bt) / 2) * unit * 0.9) / Math.cos(tilt);
      dist *= lerp(1, s, 0.9);
    }
    if (focus) { ox += (focus.x - cx) * focus.k; oz += (focus.z - cz) * focus.k; }
    return make(dist * pull, ox, oz);
  }

  project(x, y, z) { const p = mat4.apply(this.cam.vp, x, y, z); return [(p[0] * 0.5 + 0.5) * this.canvas.clientWidth, (0.5 - p[1] * 0.5) * this.canvas.clientHeight]; }

  // view: { s, time, grow, flash, back, drain, camera, sparks, pacLook, ghostLook, echoes, dots, candyShow }
  draw(view) {
    const { gl, M, maze, pal } = this;
    this.resize();
    this.cam = this.camera(view.camera);
    const { eye, view: basis, vp } = this.cam;
    const { time } = view;

    // 收集光源
    let nl = 0, nd = 0;
    const lamp = (x, z, r, c, k) => { if (nl < 600) this.lampData.set([x, z, r, 0, c[0] * k, c[1] * k, c[2] * k], nl++ * 7); };
    const dim = lerp(1, 0.16, pal.day ** 3), day = pal.day ** 3;
    for (let i = 0; i < maze.n; i++) {
      const v = view.s.dots[i];
      if (!v) continue;
      const x = maze.x(i) + 0.5, z = maze.y(i) + 0.5, pulse = v === 2 ? 0.85 + 0.15 * Math.sin(time * 6) : 1;
      const born = Math.min(1, Math.max(0, (view.grow - 0.55 - Math.hypot(x - maze.w / 2, z - maze.h / 2) * 0.055) * 4));
      if (!born) continue;
      const r = (v === 2 ? 0.215 : 0.082) * pulse * born;
      this.dotData.set([x, z, r, v === 2 ? 1 : 0], nd++ * 4);
      lamp(x, z, v === 2 ? 0.24 : 0.1, pal.dot, (v === 2 ? 4.5 : 1.5) * dim * born);
    }
    for (const a of view.actors) if (a.light) lamp(a.x, a.z, a.lightR || 0.36, a.light, a.lightK * (a.fade ?? 1) * dim);
    for (const e of view.lights || []) lamp(e.x, e.z, e.r, e.c, e.k);
    this.lightPass(nl);

    const shared = { uLight: this.gi.light[0].t, uWallDist: this.gi.wallDist.t, uRegion: this.region, uSky: pal.sky, uSun: pal.sun, uSunDir: pal.sunDir, uTime: time, uEye: eye, uVP: vp };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms.f);
    gl.viewport(0, 0, this.ms.w, this.ms.h);
    gl.clearColor(...pal.back, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const scene = flip => {
      this.use('wall', { ...shared, uFlip: flip, uGrow: view.grow, uCenter: [maze.w / 2, maze.h / 2], uWall: pal.wall, uTop: pal.top, uEdge: pal.edge, uFlash: view.flash || 0 });
      gl.bindVertexArray(M.walls.vao);
      gl.drawElements(gl.TRIANGLES, M.walls.count, M.walls.type, 0);
      if (nd) {
        this.use('dot', { uVP: vp, uFlip: flip, uEye: eye, uDot: pal.dot });
        gl.bindVertexArray(M.dots.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, M.dots.inst);
        gl.bufferData(gl.ARRAY_BUFFER, this.dotData.subarray(0, nd * 4), gl.DYNAMIC_DRAW);
        gl.drawElementsInstanced(gl.TRIANGLES, M.dots.count, M.dots.type, 0, nd);
      }
      for (const a of view.actors) this[a.kind]({ ...shared, uFlip: flip, uLean: 0.62 }, a);
      if (maze.doors.length) this.door({ ...shared, uFlip: flip }, view.grow);
    };
    scene(-1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.use('floor', { ...shared, uBounds: [-30, -30, maze.w + 30, maze.h + 30], uFloor: pal.floor, uBack: pal.back, uBoard: [maze.w, maze.h], uGloss: lerp(1.15, 0.5, day) });
    this.mesh2d();
    gl.disable(gl.BLEND);
    scene(1);

    if (view.sparks.length) {
      let n = 0;
      for (const p of view.sparks) if (n < 700) { const k = p.life / p.max; this.sparkData.set([p.x, p.y, p.z, p.size * (0.4 + 0.6 * k), p.c[0] * p.k, p.c[1] * p.k, p.c[2] * p.k, k], n++ * 8); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      this.use('spark', { uVP: vp, uRight: basis.right, uUp: basis.up, uSolid: pal.day > 0.95 ? 1 : 0 });
      gl.bindVertexArray(M.sparks.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, M.sparks.inst);
      gl.bufferData(gl.ARRAY_BUFFER, this.sparkData.subarray(0, n * 8), gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    this.post(view);
  }

  mesh2d() { const { gl, M } = this; gl.bindVertexArray(M.quad.vao); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0); }
  shape(name) { const { gl, M } = this; gl.bindVertexArray(M[name].vao); gl.drawElements(gl.TRIANGLES, M[name].count, M[name].type, 0); }

  pac(shared, a) {
    shared = { ...shared, uLean: -0.36 }; // 嘴的转轴朝向镜头，从上面看就是经典的缺口圆
    const at = [a.x, 0.34 + (a.lift || 0), a.z];
    this.use('pac', { ...shared, uAt: at, uYaw: a.yaw, uScale: a.scale ?? 1, uMouth: a.mouth, uSquash: a.squash || 0, uColor: [1.0, 0.50, 0.0], uInner: [0.40, 0.04, 0.02], uGlow: (a.glow ?? 1) * lerp(1.0, 0.62, this.pal.day ** 3), uSpec: 0.8, uJelly: 0.35 });
    this.shape('pac');
    // 眼睛：始终落在画面偏上的一侧
    const side = Math.cos(a.yaw) >= -0.01 ? -1 : 1, t = a.yaw + side * 1.02, r = 0.25 * (a.scale ?? 1);
    this.use('ball', { ...shared, uAt: at, uYaw: 0, uScale: a.scale ?? 1, uOff: [Math.cos(t) * r, 0.335, Math.sin(t) * r], uSize: [0.062, 0.05, 0.062], uColor: [0.01, 0.01, 0.015], uInner: [0, 0, 0], uGlow: 0.3, uSpec: 3.2, uJelly: 0 });
    this.shape('ball');
  }

  ghost(shared, a) {
    const at = [a.x, 0.05 + (a.lift || 0), a.z + 0.16], S = a.scale ?? 1;
    if (!a.eyesOnly) {
      this.use('ghost', { ...shared, uAt: at, uYaw: 0, uScale: S, uPhase: a.phase, uTrail: [DX[a.d] || 0, DY[a.d] || 0], uColor: a.color, uInner: a.color, uGlow: (a.glow ?? 1) * lerp(0.95, 0.7, this.pal.day ** 3), uSpec: 0.7, uJelly: 1 });
      this.shape('ghost');
    }
    const lx = DX[a.d] || 0, ly = -(DY[a.d] || 0);
    for (const sx of [-1, 1]) {
      const eye = { ...shared, uAt: at, uYaw: 0, uScale: S, uInner: [0, 0, 0], uJelly: 0 };
      if (a.scared) {
        this.use('ball', { ...eye, uOff: [sx * 0.13, 0.57, 0.375], uSize: [0.055, 0.055, 0.035], uColor: a.blink ? [0.9, 0.05, 0.03] : [1, 0.85, 0.7], uGlow: 1.6, uSpec: 0 });
        this.shape('ball');
        continue;
      }
      this.use('ball', { ...eye, uOff: [sx * 0.15 + lx * 0.035, 0.58 + ly * 0.03, 0.325], uSize: [0.11, 0.14, 0.085], uColor: [1, 1, 1], uGlow: 0.95, uSpec: 0.4 });
      this.shape('ball');
      this.use('ball', { ...eye, uOff: [sx * 0.15 + lx * 0.085, 0.58 + ly * 0.085, 0.385], uSize: [0.058, 0.072, 0.04], uColor: [0.03, 0.05, 0.35], uGlow: 0.6, uSpec: 1.5 });
      this.shape('ball');
    }
  }

  // 纸片：2018 年的贴图立在 3D 场景里
  card(shared, a) {
    const { gl } = this, tex = this.textures[a.tex];
    if (!tex) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.use('card', { ...shared, uAt: [a.x, 0.06 + (a.lift || 0), a.z + 0.1], uYaw: 0, uScale: a.scale ?? 1, uCard: [a.size * tex.ratio, a.size], uSpin: a.spin || 0, uTex: tex.t, uAlpha: a.alpha ?? 1, uGlow: a.glow ?? 0.8 });
    this.mesh2d();
    gl.disable(gl.BLEND);
  }

  door(shared, grow) {
    const { maze } = this, a = maze.doors[0], b = maze.doors[maze.doors.length - 1];
    const side = maze.x(maze.exit) !== maze.x(a) && maze.doors.length === 1, k = Math.min(1, Math.max(0, grow - 0.6) * 3);
    this.use('ball', { ...shared, uAt: [(maze.x(a) + maze.x(b)) / 2 + 0.5, 0.3 * k, maze.y(a) + 0.5], uYaw: 0, uLean: 0, uScale: k, uOff: [0, 0, 0], uSize: side ? [0.05, 0.05, 0.66] : [(maze.x(b) - maze.x(a) + 1) / 2 + 0.16, 0.05, 0.05], uColor: [1, 0.45, 0.62], uInner: [0, 0, 0], uGlow: 1.6, uSpec: 0, uJelly: 0 });
    if (k > 0) this.shape('ball');
  }

  post(view) {
    const { gl, hdr, ms, bloom, canvas } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hdr.f);
    gl.blitFramebuffer(0, 0, ms.w, ms.h, 0, 0, ms.w, ms.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    let src = hdr;
    bloom.forEach((b, k) => { this.blit('down', b, { uSrc: src.t, uPx: [1 / src.w, 1 / src.h], uFirst: k === 0 ? 1 : 0 }); src = b; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let k = bloom.length - 1; k > 0; k--) this.blit('up', bloom[k - 1], { uSrc: bloom[k].t, uPx: [1 / bloom[k].w, 1 / bloom[k].h] });
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    this.blit('final', null, { uSrc: hdr.t, uBloom: bloom[0].t, uRes: [canvas.width, canvas.height], uTime: view.time, uBack: view.back || 0, uDrain: view.drain || 0, uExpo: view.expo || 1 });
  }
}
