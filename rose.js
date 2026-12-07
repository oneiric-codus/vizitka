/* Роза из букв «С» — перенос bloom3d.py (pygame + numpy) на canvas.
   Использование: Rose.play(canvas, { onDone }) → объект с методом stop(). */
(function () {
  "use strict";

  // ═════════════ НАСТРОЙКИ ═════════════
  const TEXT = "СсССс";              // буквы в светлых местах
  const TEXT_ROW_SHIFT = 3;          // сдвиг узора на каждой строке
  const RAMP = " ..::сссС";          // тёмные и дальние места: точки → маленькие «с» → большие «С»
  const TEXT_LUM = 0.50;             // светлее — буквы TEXT, темнее — RAMP
  const SEED_CHARS = ".:сСс:";
  const FONT = '"Cascadia Mono", Consolas, "DejaVu Sans Mono", "Roboto Mono", "Courier New", monospace';

  // цвета сайта: Bone (кромки), тёмный янтарь (глубина), Amber (сердцевина), фон Indigo Black
  const COLOR_EDGE = [0xef, 0xf8, 0xff];
  const COLOR_DEEP = [0x5a, 0x7c, 0x06];
  const COLOR_CORE = [0xbb, 0xef, 0x1f];
  const BG = "#0D0303";
  const AMBIENT = 0.10, RIM_STRENGTH = 0.35;
  const LIGHT_DIR = [-0.45, 0.65, -0.62];

  const LAYERS = 6, PETALS = [5, 5, 6, 7, 8, 8];
  // на маленьких экранах ячеек меньше, хватит и меньшего числа точек
  const SMALL = Math.min(innerWidth, innerHeight) < 700;
  const NU = SMALL ? 34 : 38, NV = SMALL ? 17 : 19;
  const CORE_POINTS = 80, CORE_RADIUS = 0.075, CORE_DEPTH_BIAS = 0.22, ROSE_CENTER_Z = 0.22;

  const ROT_SPEED_DEG = 40, TILT_DEG = 32, CAM_DIST = 4.0;
  // исходный таймлайн (секунды 10-секундного цикла): зерно | распускание | дыхание | распад | сердцевина
  const DURATION = 10, T1 = 1, T2 = 5, T3 = 7, T4 = 9;
  // заставка: всё вдвое быстрее исходника, вместо «дыхания» короткая пауза
  const BLOOM_SPEED = 3.2, HOLD = 0.3, DISSOLVE_SPEED = 2, CORE_OUT = 0.4;
  const BREATH_AMP = 0.03;
  const DISSOLVE_SPREAD = 0.42, DISSOLVE_JITTER = 0.23, DISSOLVE_DUR = 0.35;
  const WIND = [560, -430], TURBULENCE = 28, PARTICLE_GLOW = 1.1;

  const BLOOM_INTENSITY = 0.65;
  const EDGE_DEPTH = 0.07, EDGE_LIGHTEN = 0.6, GAP_DARKEN = 0.38;

  const A_END = T2 / BLOOM_SPEED;                 // 3.125 с
  const B_END = A_END + HOLD;
  const C_END = B_END + (T4 - T3) / DISSOLVE_SPEED;
  const TOTAL = C_END + CORE_OUT;                 // ≈ 3.3 с

  // реальное время заставки → время исходного цикла
  function phaseTime(t) {
    if (t < A_END) return t * BLOOM_SPEED;
    if (t < B_END) return T2;                      // роза раскрыта, только вращается
    if (t < C_END) return T3 + (t - B_END) * DISSOLVE_SPEED;
    return T4 + (t - C_END) / CORE_OUT * (DURATION - T4);
  }

  // ═════════════ ВСПОМОГАТЕЛЬНОЕ ═════════════
  function rng(seed) {                             // mulberry32
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const easeOut = x => 1 - (1 - x) ** 3;
  const easeIn = x => x ** 3;
  const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  const ll = Math.hypot(...LIGHT_DIR);
  const LX = LIGHT_DIR[0] / ll, LY = LIGHT_DIR[1] / ll, LZ = LIGHT_DIR[2] / ll;

  // ═════════════ ГЕОМЕТРИЯ (один раз) ═════════════
  const R = rng(7);
  const uni = (a, b) => a + (b - a) * R();
  const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());

  const petals = [];
  for (let L = 0; L < LAYERS; L++) {
    const lf = L / (LAYERS - 1), n = PETALS[L];
    for (let k = 0; k < n; k++) {
      petals.push({
        L, lf,
        r0: 0.03 + 0.10 * lf, len: 0.55 + 0.32 * lf,
        hw: Math.PI / n * (1.6 - 0.6 * lf),
        phiC: 0.05 + 0.10 * lf, phiO: 0.12 + 0.88 * lf ** 1.5,
        curl: 0.10 + 0.95 * lf ** 1.5, twist: 1.5 * (1 - lf) ** 1.5,
        z0: -0.06 * lf, cup: -0.12 * (1 - lf) + 0.22 * lf,
        theta0: 2 * Math.PI * k / n + L * 2.39996 + uni(-0.08, 0.08),
      });
    }
  }
  const P = petals.length, PER = NU * NV, N = P * PER;
  const U = new Float32Array(NU), V = new Float32Array(NV), WSHAPE = new Float32Array(NU);
  for (let i = 0; i < NU; i++) { U[i] = i / (NU - 1); WSHAPE[i] = 0.3 + 0.7 * Math.sin(Math.PI * (0.08 + 0.72 * U[i])); }
  for (let j = 0; j < NV; j++) V[j] = -1 + 2 * j / (NV - 1);
  const DU = 1 / (NU - 1);
  const UEFF = new Float32Array(PER), I0 = new Int32Array(PER), FR = new Float32Array(PER);
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const q = i * NV + j, ue = U[i] * (1 - 0.22 * V[j] * V[j]), fi = ue * (NU - 1);
    const i0 = Math.min(Math.floor(fi), NU - 2);
    UEFF[q] = ue; I0[q] = i0; FR[q] = fi - i0;
  }

  // свойства каждой точки
  const baseR = new Float32Array(N), baseG = new Float32Array(N), baseB = new Float32Array(N);
  const occl = new Float32Array(N), delay = new Float32Array(N), speed = new Float32Array(N);
  const spread = new Float32Array(N), ph1 = new Float32Array(N), ph2 = new Float32Array(N);
  const gains = petals.map(() => uni(0.78, 1.12));
  for (let p = 0; p < P; p++) {
    const lf = petals[p].lf;
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const n = p * PER + i * NV + j, u = U[i], v = Math.abs(V[j]);
      const e = Math.min(1, Math.max(0, 0.7 * u ** 2.4 + 0.3 * v ** 4)) * (0.55 + 0.45 * lf);
      baseR[n] = COLOR_DEEP[0] + (COLOR_EDGE[0] - COLOR_DEEP[0]) * e;
      baseG[n] = COLOR_DEEP[1] + (COLOR_EDGE[1] - COLOR_DEEP[1]) * e;
      baseB[n] = COLOR_DEEP[2] + (COLOR_EDGE[2] - COLOR_DEEP[2]) * e;
      const side = 1 - 0.6 * v ** 4 * (1 - u) ** 0.5;
      occl[n] = (0.3 + 0.7 * u ** 0.6) * side * gains[p];
    }
  }
  for (let n = 0; n < N; n++) {
    const lf = petals[Math.floor(n / PER)].lf;
    delay[n] = (1 - lf) * DISSOLVE_SPREAD + uni(0, DISSOLVE_JITTER);
    speed[n] = uni(0.45, 1.6); spread[n] = gauss();
    ph1[n] = uni(0, 2 * Math.PI); ph2[n] = uni(0, 2 * Math.PI);
  }
  // сердцевина — сфера Фибоначчи
  const p0 = petals[0];
  const coreZ = p0.z0 + 0.8 * p0.len * Math.cos(p0.phiO);
  const CN = new Float32Array(CORE_POINTS * 3);
  for (let k = 0; k < CORE_POINTS; k++) {
    const kk = k + 0.5, phi = Math.acos(1 - 2 * kk / CORE_POINTS), th = Math.PI * (1 + Math.sqrt(5)) * kk;
    CN[k * 3] = Math.cos(th) * Math.sin(phi); CN[k * 3 + 1] = Math.sin(th) * Math.sin(phi); CN[k * 3 + 2] = Math.cos(phi);
  }

  // рабочие массивы кадра
  const GX = new Float32Array(N), GY = new Float32Array(N), GZ = new Float32Array(N);
  const TOT = N + CORE_POINTS;
  const SX = new Float32Array(TOT), SY = new Float32Array(TOT), SZ = new Float32Array(TOT);
  const DIFF = new Float32Array(TOT), RIMT = new Float32Array(TOT), PROG = new Float32Array(TOT);
  const KIND = new Uint8Array(TOT);              // 0 лепесток, 1 частица, 2 сердцевина, 3 нет точки
  const rA = new Float32Array(NU), zA = new Float32Array(NU);

  function petalGeometry(oLayer) {
    for (let p = 0; p < P; p++) {
      const pt = petals[p], o = oLayer[pt.L];
      const phi = pt.phiC + (pt.phiO - pt.phiC) * o;
      const curl = pt.curl * o - 0.18 * (1 - o);
      let cs = 0, cc = 0, s0 = 0, c0 = 0;
      for (let i = 0; i < NU; i++) {
        const a = phi + curl * U[i] * U[i], sa = Math.sin(a), ca = Math.cos(a);
        if (i === 0) { s0 = sa; c0 = ca; }
        cs += sa; cc += ca;
        rA[i] = pt.r0 + pt.len * (cs - s0) * DU;
        zA[i] = pt.z0 + pt.len * (cc - c0) * DU;
      }
      const tw = pt.twist * (1 - 0.55 * o), cup = pt.cup * pt.len * (0.4 + 0.6 * o);
      const base = p * PER;
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const q = i * NV + j, i0 = I0[q], fr = FR[q], ue = UEFF[q], v = V[j];
        const r3 = rA[i0] * (1 - fr) + rA[i0 + 1] * fr;
        const z3 = zA[i0] * (1 - fr) + zA[i0 + 1] * fr;
        const th = pt.theta0 + v * pt.hw * WSHAPE[i] + tw * ue;
        const rr = r3 + cup * v * v * ue;
        GX[base + q] = rr * Math.cos(th); GY[base + q] = rr * Math.sin(th); GZ[base + q] = z3;
      }
    }
  }

  // ═════════════ РЕНДЕР ═════════════
  function play(canvas, opts) {
    opts = opts || {};
    const ctx = canvas.getContext("2d");
    const glyphC = document.createElement("canvas"), gctx = glyphC.getContext("2d");
    const colorC = document.createElement("canvas"), cctx = colorC.getContext("2d");
    const smallC = document.createElement("canvas"), sctx = smallC.getContext("2d");
    const wideC = document.createElement("canvas"), wctx = wideC.getContext("2d");
    const atlas = document.createElement("canvas"), actx = atlas.getContext("2d");
    const maskC = document.createElement("canvas"), mctx = maskC.getContext("2d");
    const tmpC = document.createElement("canvas"), tctx = tmpC.getContext("2d");
    const CHARS = Array.from(new Set(TEXT + RAMP + SEED_CHARS + ".:"));
    const CI = Object.fromEntries(CHARS.map((c, i) => [c, i]));
    const SPACE = CI[" "], DOT = CI["."], COLON = CI[":"];
    const RAMP_I = Array.from(RAMP).map(c => CI[c]);
    const TEXT_I = Array.from(TEXT).map(c => CI[c]);
    // слой 0 — узор TEXT, остальные — по одной букве на слой
    const TEXT_LAYER = 0, LAYER_OF = CHARS.map((c, i) => i + 1), NLAYERS = CHARS.length + 1;
    let patterns = [], maskImg, cellLayer, bbox = new Int32Array(NLAYERS * 4), frameNo = 0;

    let LAM = 0, RIM = 0;
    let W, H, cw, chh, cols, rows, cx, cy, scalePx, pxK, colorImg, zb, owner, textIdx;

    function layout() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vw = canvas.clientWidth || innerWidth, vh = canvas.clientHeight || innerHeight;
      W = canvas.width = Math.round(vw * dpr);
      H = canvas.height = Math.round(vh * dpr);
      glyphC.width = W; glyphC.height = H;
      const box = Math.min(vw * 1.25, vh * 0.92);          // на телефоне роза крупнее
      const k = box / 900;
      cw = Math.max(3, Math.round(Math.max(5, 7 * k) * dpr));
      chh = Math.round(cw * 9 / 7);
      cols = Math.ceil(W / cw); rows = Math.ceil(H / chh);
      cx = W / 2; cy = H / 2;
      scalePx = 330 * k * dpr; pxK = scalePx / 330;
      colorC.width = cols; colorC.height = rows;
      colorImg = cctx.createImageData(cols, rows);
      zb = new Float32Array(cols * rows); owner = new Int32Array(cols * rows);
      textIdx = new Uint8Array(cols * rows);
      cellLayer = new Uint8Array(cols * rows);
      maskC.width = cols; maskC.height = rows; maskImg = mctx.createImageData(cols, rows);
      tmpC.width = W; tmpC.height = H;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
        textIdx[r * cols + c] = TEXT_I[(c + r * TEXT_ROW_SHIFT) % TEXT_I.length];
      smallC.width = Math.max(1, W >> 2); smallC.height = Math.max(1, H >> 2);
      wideC.width = Math.max(1, W >> 3); wideC.height = Math.max(1, H >> 3);
      // атлас белых букв, каждая в своей ячейке
      atlas.width = cw * CHARS.length; atlas.height = chh;
      actx.clearRect(0, 0, atlas.width, atlas.height);
      actx.fillStyle = "#fff"; actx.textAlign = "center"; actx.textBaseline = "middle";
      actx.font = `700 ${Math.round(chh * 1.1)}px ${FONT}`;
      CHARS.forEach((c, i) => {
        actx.save(); actx.beginPath(); actx.rect(i * cw, 0, cw, chh); actx.clip();
        actx.fillText(c, i * cw + cw / 2, chh / 2 + chh * 0.04);
        actx.restore();
      });
      // плитки-узоры для слоёв
      const tile = (wc, hc, pick) => {
        const t = document.createElement("canvas"); t.width = wc * cw; t.height = hc * chh;
        const x = t.getContext("2d");
        for (let r = 0; r < hc; r++) for (let c = 0; c < wc; c++) x.drawImage(atlas, pick(c, r) * cw, 0, cw, chh, c * cw, r * chh, cw, chh);
        return tctx.createPattern(t, "repeat");
      };
      const Lt = TEXT_I.length;
      patterns = [tile(Lt, Lt, (c, r) => TEXT_I[(c + r * TEXT_ROW_SHIFT) % Lt])];
      CHARS.forEach((ch, i) => patterns.push(tile(1, 1, () => i)));
    }

    // нарисовать на gctx все слои букв; cellLayer: 255 — пусто
    function drawLayers() {
      bbox.fill(0);
      for (let L = 0; L < NLAYERS; L++) { bbox[L * 4] = cols; bbox[L * 4 + 1] = rows; bbox[L * 4 + 2] = -1; bbox[L * 4 + 3] = -1; }
      for (let cell = 0; cell < cellLayer.length; cell++) {
        const L = cellLayer[cell];
        if (L === 255) continue;
        const c = cell % cols, r = (cell / cols) | 0, b = L * 4;
        if (c < bbox[b]) bbox[b] = c; if (r < bbox[b + 1]) bbox[b + 1] = r;
        if (c > bbox[b + 2]) bbox[b + 2] = c; if (r > bbox[b + 3]) bbox[b + 3] = r;
      }
      const m = maskImg.data;
      for (let L = 0; L < NLAYERS; L++) {
        const b = L * 4;
        if (bbox[b + 2] < 0) continue;
        const c0 = bbox[b], r0 = bbox[b + 1], c1 = bbox[b + 2], r1 = bbox[b + 3];
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
          const cell = r * cols + c;
          m[cell * 4 + 3] = cellLayer[cell] === L ? 255 : 0;
        }
        const wC = c1 - c0 + 1, hC = r1 - r0 + 1;
        mctx.putImageData(maskImg, 0, 0, c0, r0, wC, hC);
        const x = c0 * cw, y = r0 * chh, w = wC * cw, h = hC * chh;
        tctx.globalCompositeOperation = "source-over";
        tctx.clearRect(x, y, w, h);
        tctx.fillStyle = patterns[L];
        tctx.fillRect(x, y, w, h);
        tctx.globalCompositeOperation = "destination-in";
        tctx.imageSmoothingEnabled = false;
        tctx.drawImage(maskC, c0, r0, wC, hC, x, y, w, h);
        gctx.drawImage(tmpC, x, y, w, h, x, y, w, h);
      }
    }

    function project(n, x, y, z, nx, ny, nz, M) {
      const X = M[0] * x + M[1] * y + M[2] * z;
      const Y = M[3] * x + M[4] * y + M[5] * z;
      const Z = M[6] * x + M[7] * y + M[8] * z;
      const f = scalePx * CAM_DIST / (CAM_DIST + Z);
      SX[n] = cx + X * f; SY[n] = cy - Y * f; SZ[n] = Z;
      const qx = M[0] * nx + M[1] * ny + M[2] * nz;
      const qy = M[3] * nx + M[4] * ny + M[5] * nz;
      const qz = M[6] * nx + M[7] * ny + M[8] * nz;
      const sg = qz > 0 ? -1 : 1;
      const lam = Math.min(1, Math.max(0, sg * (LX * qx + LY * qy + LZ * qz)));
      const ar = 1 - Math.abs(qz);
      LAM = lam; RIM = ar * ar * ar;
    }

    function computeFrame(t, yaw) {
      const c = Math.cos(yaw), s = Math.sin(yaw), a = TILT_DEG * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      const M = [c, -s, 0, sa * s, sa * c, ca, ca * s, ca * c, -sa];
      let sc = 1, breath = 1;
      const oLayer = new Float32Array(LAYERS).fill(1);
      if (t >= T1 && t < T2) {
        const win = T2 - T1, x = (t - T1) / win;
        sc = easeOut(x);
        const start = 0.08 * win, dur = 0.55 * win, stagger = (win - start - dur) / (LAYERS - 1);
        for (let L = 0; L < LAYERS; L++) oLayer[L] = smooth(((t - T1) - start - stagger * (LAYERS - 1 - L)) / dur);
      } else if (t >= T2 && t < T3) {
        const x = (t - T2) / (T3 - T2), env = Math.sin(Math.PI * x);
        breath = 1 + BREATH_AMP * Math.sin(4 * Math.PI * x) * env;
        oLayer.fill(1 + 0.05 * Math.sin(4 * Math.PI * x + 1) * env);
      }
      KIND.fill(3);
      if (t >= T1 && t < T4) {
        petalGeometry(oLayer);
        const k = sc * breath, dissolving = t >= T3;
        const dprog = (t - T3) / (T4 - T3);
        for (let p = 0; p < P; p++) {
          const b = p * PER;
          for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
            const n = b + i * NV + j;
            const nu = i < NU - 1 ? n + NV : n, pu = i < NU - 1 ? n : n - NV;
            const nv = j < NV - 1 ? n + 1 : n, pv = j < NV - 1 ? n : n - 1;
            const ux = GX[nu] - GX[pu], uy = GY[nu] - GY[pu], uz = GZ[nu] - GZ[pu];
            const vx = GX[nv] - GX[pv], vy = GY[nv] - GY[pv], vz = GZ[nv] - GZ[pv];
            let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12);
            nx *= inv; ny *= inv; nz *= inv;
            project(n, GX[n] * k, GY[n] * k, (GZ[n] - ROSE_CENTER_Z) * k, nx, ny, nz, M);
            const lam = LAM, rim = RIM;
            let prog = 0, alpha = 1;
            if (dissolving) {
              prog = Math.min(1, Math.max(0, (dprog - delay[n]) / DISSOLVE_DUR));
              if (prog >= 0.995) continue;
              alpha = (1 - prog) ** 0.75;
              const pe = prog * prog * speed[n], spr = spread[n] * prog * 70;
              const sx0 = SX[n], sy0 = SY[n];
              SX[n] = sx0 + (WIND[0] * pe + spr * 0.6 + TURBULENCE * Math.sin(5 * prog + ph1[n] + sy0 / pxK * 0.012) * prog) * pxK;
              SY[n] = sy0 + (WIND[1] * pe + spr + TURBULENCE * Math.cos(4 * prog + ph2[n] + sx0 / pxK * 0.010) * prog) * pxK;
            }
            const fog = Math.min(1, Math.max(0.35, 0.85 - 0.35 * SZ[n] / Math.max(sc, 0.05))) * alpha;
            let d = (AMBIENT + (1 - AMBIENT) * lam) * occl[n] * fog, r = rim * RIM_STRENGTH * fog;
            if (dissolving) {
              const bl = Math.min(prog * 5, 1), glow = PARTICLE_GLOW * alpha * bl;
              d = d * (1 - bl) + glow; r = r * (1 - bl) + glow;
            }
            DIFF[n] = d; RIMT[n] = r; PROG[n] = prog; KIND[n] = prog > 0.03 ? 1 : 0;
          }
        }
      }
      if (t >= T1) {
        const cs = t < T4 ? sc * breath : 1 - easeIn((t - T4) / (DURATION - T4));
        for (let q = 0; q < CORE_POINTS; q++) {
          const n = N + q, ux = CN[q * 3], uy = CN[q * 3 + 1], uz = CN[q * 3 + 2];
          project(n, ux * CORE_RADIUS * cs, uy * CORE_RADIUS * cs,
            ((uz * CORE_RADIUS + coreZ) - ROSE_CENTER_Z) * cs, ux, uy, uz, M);
          const lam = LAM, rim = RIM;
          SZ[n] -= CORE_DEPTH_BIAS * cs;
          DIFF[n] = 0.55 + 0.45 * lam + 0.25 * rim; RIMT[n] = 0; PROG[n] = 0; KIND[n] = 2;
        }
      }
      return EDGE_DEPTH * Math.max(sc * breath, 0.05);
    }

    function draw(t, yaw) {
      gctx.globalCompositeOperation = "source-over";
      gctx.clearRect(0, 0, W, H);
      const px = colorImg.data;
      px.fill(0);
      if (t < T1) {                                   // зерно: одна мерцающая буква
        const fl = 0.55 + 0.45 * Math.sin(t * 23) * Math.sin(t * 7.3 + 1);
        const ci = CI[SEED_CHARS[Math.floor(t * 12) % SEED_CHARS.length]];
        const c = Math.floor(cols / 2), r = Math.floor(rows / 2), o = (r * cols + c) * 4;
        px[o] = COLOR_CORE[0] * fl; px[o + 1] = COLOR_CORE[1] * fl; px[o + 2] = COLOR_CORE[2] * fl; px[o + 3] = 255;
        cellLayer.fill(255); cellLayer[r * cols + c] = LAYER_OF[ci];
        drawLayers();
      } else {
        const tc = performance.now();
        const thr = computeFrame(t, yaw);
        prof.compute = performance.now() - tc;
        zb.fill(Infinity); owner.fill(-1); cellLayer.fill(255);
        for (let n = 0; n < TOT; n++) {
          if (KIND[n] === 3) continue;
          const sx = SX[n], sy = SY[n];
          if (sx < 0 || sy < 0) continue;
          const c = (sx / cw) | 0, r = (sy / chh) | 0;
          if (c >= cols || r >= rows) continue;
          const cell = r * cols + c;
          if (SZ[n] < zb[cell]) { zb[cell] = SZ[n]; owner[cell] = n; }
        }
        for (let cell = 0; cell < owner.length; cell++) {
          const w = owner[cell];
          if (w < 0) continue;
          const kind = KIND[w], d = DIFF[w], rt = RIMT[w];
          let r, g, b;
          if (w < N) { r = baseR[w] * d; g = baseG[w] * d; b = baseB[w] * d; }
          else { r = COLOR_CORE[0] * d; g = COLOR_CORE[1] * d; b = COLOR_CORE[2] * d; }
          r += COLOR_EDGE[0] * rt; g += COLOR_EDGE[1] * rt; b += COLOR_EDGE[2] * rt;
          if (kind === 0) {                           // контур лепестка и щели
            const c = cell % cols, row = (cell / cols) | 0, z = zb[cell];
            const up = row > 0 ? zb[cell - cols] : Infinity, dn = row < rows - 1 ? zb[cell + cols] : Infinity;
            const lf = c > 0 ? zb[cell - 1] : Infinity, rg = c < cols - 1 ? zb[cell + 1] : Infinity;
            const near = Math.min(up, dn, lf, rg), far = Math.max(up, dn, lf, rg);
            if (far - z > thr) {
              r += (COLOR_EDGE[0] - r) * EDGE_LIGHTEN; g += (COLOR_EDGE[1] - g) * EDGE_LIGHTEN; b += (COLOR_EDGE[2] - b) * EDGE_LIGHTEN;
            } else if (z - near > thr) { r *= GAP_DARKEN; g *= GAP_DARKEN; b *= GAP_DARKEN; }
          }
          r = Math.min(255, Math.max(0, r)); g = Math.min(255, Math.max(0, g)); b = Math.min(255, Math.max(0, b));
          const lum = (0.30 * r + 0.55 * g + 0.15 * b) / 255;
          let layer;
          if (kind === 1) layer = LAYER_OF[PROG[w] < 0.45 ? COLON : DOT];
          else if (kind === 0 && lum >= TEXT_LUM) layer = TEXT_LAYER;
          else {
            const ci = RAMP_I[Math.min(RAMP_I.length - 1, Math.max(0, (lum / TEXT_LUM * (RAMP_I.length - 1)) | 0))];
            if (ci === SPACE) continue;
            layer = LAYER_OF[ci];
          }
          const o = cell * 4;
          px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
          cellLayer[cell] = layer;
        }
        drawLayers();
      }
      prof.cells = performance.now();
      // раскрасить белые буквы цветами ячеек
      cctx.putImageData(colorImg, 0, 0);
      gctx.globalCompositeOperation = "source-in";
      gctx.imageSmoothingEnabled = false;
      gctx.drawImage(colorC, 0, 0, cols * cw, rows * chh);
      // на экран: чёрный фон, буквы, свечение
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(glyphC, 0, 0);
      if (frameNo++ % 2 === 0) {                    // ореол пересчитываем через кадр
        sctx.globalCompositeOperation = "source-over"; sctx.globalAlpha = 1;
        sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = "low";
        sctx.clearRect(0, 0, smallC.width, smallC.height);
        sctx.drawImage(glyphC, 0, 0, smallC.width, smallC.height);
        wctx.clearRect(0, 0, wideC.width, wideC.height);
        wctx.drawImage(smallC, 0, 0, wideC.width, wideC.height);
        sctx.globalCompositeOperation = "lighter"; sctx.globalAlpha = 0.59;
        sctx.drawImage(wideC, 0, 0, smallC.width, smallC.height);
      }
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = BLOOM_INTENSITY;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(smallC, 0, 0, W, H);
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      prof.post = performance.now() - prof.cells;
    }
    const prof = {};

    layout();
    addEventListener("resize", layout);
    let start = null, raf = 0, stopped = false;
    const stats = { frames: 0, worst: 0, sum: 0 };
    function frame(now) {
      if (stopped) return;
      if (start === null) start = now;
      const t = (now - start) / 1000;
      if (t >= TOTAL) { stop(); opts.onDone && opts.onDone(); return; }
      const t0 = performance.now();
      draw(phaseTime(t), ROT_SPEED_DEG * Math.PI / 180 * t);
      const dt = performance.now() - t0;
      stats.frames++; stats.sum += dt; stats.worst = Math.max(stats.worst, dt);
      raf = requestAnimationFrame(frame);
    }
    function stop() { stopped = true; cancelAnimationFrame(raf); removeEventListener("resize", layout); }
    raf = requestAnimationFrame(frame);
    return { stop, stats, total: TOTAL, prof, drawAt: (t) => (frameNo = 0, draw)(phaseTime(t), ROT_SPEED_DEG * Math.PI / 180 * t) };
  }

  window.Rose = { play };
})();
