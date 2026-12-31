/* Faith & Credit: map renderer.
   The town is drawn into a small framebuffer of swatch ids, then coloured from a day palette or a
   winter-night palette. Debt shadows live in their own layer: striped, dithered, and animated by
   shifting the rows of the dither sideways. The season change is a dither dissolve between the
   two palettes with a brief scanline shift. */
(function (g) {
  const FC = g.FC;
  const HW = 16, HH = 8;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const pack = (c) => ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  const mixc = (a, b, t) => [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
  const hash = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + (c || 0) * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  // name: [summer day, winter night]. A value is a colour, or [colourA, colourB, level 0..16] for a dithered mix.
  const PAL = {
    grassA: ['#7CC752', '#E6EEF9'], grassB: ['#73BE4C', '#DCE6F4'], grassDark: ['#5FAE44', '#CCDAEC'], grassLight: ['#98D862', '#F0F5FD'],
    forest: ['#5BA446', '#C9D7EA'], slabL: [['#B0764C', '#9F6842', 6], ['#5A5480', '#4E4973', 6]], slabR: [['#8E5B3C', '#7D4E33', 6], ['#443F68', '#39355A', 6]],
    water: [['#4AA3DF', '#62B5EA', 5], ['#2C4675', '#365489', 5]], waterHi: ['#C3E9FA', '#7C9FD0'], sand: ['#F0DBA4', '#D3DCEC'], ice: ['#D4F1FF', '#C4E4FF'],
    white: ['#FBF5E6', '#8A93C2'], shade: ['#DCCDB6', '#646D9E'], dark: ['#8B7B70', '#3C416E'], gray: ['#C2BCB4', '#757DA6'], grayDark: ['#969089', '#525988'],
    red: ['#E5594E', '#B4577F'], redShade: ['#BC433F', '#8C426A'], yellow: ['#F8CB4B', '#B59C6E'], yellowShade: ['#DBA230', '#8E7A58'], yellowLight: ['#FCE38F', '#C6B083'],
    teal: ['#42B8AA', '#5594AC'], tealShade: ['#2E9088', '#3D728C'], tealLight: ['#93DDD2', '#84BACF'],
    green: ['#3F9C4D', '#2F5F66'], greenLight: ['#66B85C', '#3B737A'], greenDark: ['#2F7C42', '#234B52'], pine: ['#33854F', '#2C5963'], pineDark: ['#276D41', '#22474F'],
    blue: ['#4F86D9', '#40609F'], blueShade: ['#3B6AB5', '#304A80'],
    road: ['#6F6C8C', '#3F4474'], curb: ['#E4DCC6', '#A3ADD6'], roadLine: ['#F3E7B0', '#8E98C6'], bridge: ['#C99A6B', '#7C6C92'], bridgeSide: ['#96683F', '#54486E'],
    beyond: [['#CFDDB8', '#C5D4AD', 6], ['#BCC7E0', '#B0BCD8', 6]],
    ink: ['#2C2C48', '#1B1D3A'], window: ['#5B7FB5', '#2B305A'], door: ['#7C4D34', '#3B3152'], brown: ['#7C5437', '#4B4055'], snow: ['#FFFFFF', '#F6F9FF'], lit: ['#FFE08A', '#FFC95C'],
  };
  const SHADOW = [rgb('#3A2F86'), rgb('#1E2A72')];
  const LIT = { shade: 'white', grayDark: 'gray' }; // a gable end that turns to face the light

  // a footprint (w wide, at i, j) as it sits after k quarter turns of an M-wide view
  const spot = (M, k, i, j, w) => { for (let n = Math.abs(k); n > 0; n--) { const t = i; if (k > 0) { i = M - j - w; j = t; } else { i = j; j = M - t - w; } } return [i, j]; };
  // the same view, seen k quarter turns round
  function turned(view, k) {
    const M = view.N, tiles = new Array(M * M), world = view.world, src = (a, b) => spot(M, -k, a, b, 1);
    for (let b = 0; b < M; b++) for (let a = 0; a < M; a++) { const q = src(a, b); tiles[a + b * M] = view.tiles[q[0] + q[1] * M]; }
    return Object.assign({}, view, {
      rot: ((view.rot || 0) + k) & 3, tiles,
      world: world ? (a, b) => { const q = src(a, b); return world(q[0], q[1]); } : null,
      roads: view.roads && view.roads.map((r) => { const p = spot(M, k, r[0], r[1], 0), q = spot(M, k, r[2], r[3], 0); return [p[0], p[1], q[0], q[1], r[4]]; }),
      buildings: view.buildings.map((b) => { if (b.i < 0) return b; const p = spot(M, k, b.i, b.j, b.w || 1); return Object.assign({}, b, { i: p[0], j: p[1] }); }),
    });
  }
  // convex hull of a few points
  function hull(pts) {
    const P = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let n = P.length - 1; n >= 0; n--) { const p = P[n]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    lo.pop(); up.pop(); return lo.concat(up);
  }

  class Renderer {
    constructor(canvas, opts) {
      this.cv = canvas; this.ctx = canvas.getContext('2d');
      this.t = 0; this.tick = 0; this.hs = 1; this.motion = true; this.pal = 'S';
      this.trans = null; this.flakes = []; this.shadowLen = {}; this.popAt = {}; this.N = 0; this.Z = (opts && opts.z) || 2;
      this.hover = null; this.marks = null; this.ghost = null; this.mir = null; this.back = false;
      this.spin = null; this.phi = 0; this.th = 0; this.cs = 1; this.sn = 0; this.shade = 0; this.casts = [];
      this.ids = new Map(); this.sw = [null]; // swatch id -> colours
    }
    resize(N) {
      this.N = N; const mx = 10, top = 40, bottom = 12, Z = this.Z;
      this.bw = N * 32 + mx * 2; this.bh = N * 16 + top + bottom + 7;
      this.W = Math.round(this.bw * Z); this.H = Math.round(this.bh * Z);
      this.ox = this.bw / 2; this.oy = top;
      this.cv.width = this.W; this.cv.height = this.H;
      const n = this.W * this.H;
      this.C = new Uint8Array(n); this.K = new Uint8Array(n);
      this.img = this.ctx.createImageData(this.W, this.H);
      this.px32 = new Uint32Array(this.img.data.buffer);
      this.flakes = []; for (let k = 0; k < Math.round((this.bw * this.bh) / 900); k++) this.flakes.push([Math.random() * this.bw, Math.random() * this.bh, 0.25 + Math.random() * 0.6, Math.random() * 6]);
    }
    // A sprite is drawn once, with its door on the right-hand face. To face the other way it is mirrored
    // across its own diagonal: while this.mir is set, P swaps a point's place inside the footprint.
    P(u, v, h) {
      const m = this.mir; if (m) { const t = u - m[0]; u = m[0] + (v - m[1]); v = m[1] + t; }
      if (this.th) { const c = this.N / 2, a = u - c, b = v - c; u = c + a * this.cs - b * this.sn; v = c + a * this.sn + b * this.cs; } // mid-turn: the ground spins about the middle of the map
      return [this.ox + (u - v) * HW, this.oy + (u + v) * HH - (h || 0) * this.hs];
    }

    /* ----- turning the map -----
       A quarter turn is animated as a real rotation about the vertical axis through the middle of the map.
       this.spin holds the angle still to go, measured in the view the game is already in, and eases to zero.
       A sprite only knows how to show its two near faces, so the turn is drawn from whichever quarter view is
       nearest (never more than 45 degrees off): the same faces stay in front, and the swap to the next view
       happens while the face that changes is edge-on. */
    turn(dir, now) { const from = this.angle(now) - (dir * Math.PI) / 2; this.spin = { from, t0: now, dur: 560, out: from * dir > -1.6 ? 0 : 1 }; }
    angle(now) {
      const s = this.spin; if (!s) return 0;
      const p = Math.max(0, (now - s.t0) / s.dur); if (p >= 1) { this.spin = null; return 0; }
      const e = s.out ? 1 - Math.pow(1 - p, 3) : p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      return s.from * (1 - e);
    }
    // where a point of the ground is on the canvas right now, part-way through a turn
    project(u, v, now) {
      const a = this.angle(now), c = this.N / 2, cs = Math.cos(a), sn = Math.sin(a), du = u - c, dv = v - c, x = c + du * cs - dv * sn, y = c + du * sn + dv * cs;
      return [(this.ox + (x - y) * HW) * this.Z, (this.oy + (x + y) * HH) * this.Z];
    }
    wc(i, j) { return this.view && this.view.world ? this.view.world(i, j) : [i + this.off, j + this.off]; } // map coordinates of a view tile
    screen(u, v, h) { const p = this.P(u, v, h); return [p[0] * this.Z, p[1] * this.Z]; }
    tileAt(x, y) { x /= this.Z; y /= this.Z; const a = (x - this.ox) / HW, b = (y - this.oy) / HH; const u = Math.floor((a + b) / 2), v = Math.floor((b - a) / 2); return u >= 0 && v >= 0 && u < this.N && v < this.N ? [u, v] : null; }

    /* ----- swatches ----- */
    id(name) {
      let v = this.ids.get(name); if (v) return v;
      const [d, n] = name.indexOf('|') < 0 ? [name, name] : name.split('|');
      const one = (spec, k) => { const s = PAL[spec][k], a = rgb(typeof s === 'string' ? s : s[0]), b = typeof s === 'string' ? a : rgb(s[1]), l = typeof s === 'string' ? 0 : s[2]; return { a: pack(a), b: pack(b), l, sa: pack(mixc(a, SHADOW[k], 0.6)), sb: pack(mixc(b, SHADOW[k], 0.6)) }; };
      v = this.sw.length; this.sw.push([one(d, 0), one(n, 1)]); this.ids.set(name, v); return v;
    }
    dn(d, n) { return d + '|' + n; }
    top(name) { return name + '|snow'; }

    /* ----- raster primitives ----- */
    fill(pts, fn) {
      const W = this.W, H = this.H, Z = this.Z; let y0 = 1e9, y1 = -1e9;
      pts = pts.map((p) => [p[0] * Z, p[1] * Z]);
      for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      y0 = Math.max(0, Math.ceil(y0 - 0.5)); y1 = Math.min(H - 1, Math.ceil(y1 - 0.5) - 1);
      const n = pts.length, xs = [];
      for (let y = y0; y <= y1; y++) {
        const yc = y + 0.5; xs.length = 0;
        for (let k = 0; k < n; k++) {
          const a = pts[k], b = pts[(k + 1) % n];
          if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
          for (let x = xa, i = y * W + xa; x <= xb; x++, i++) fn(i, x, y);
        }
      }
    }
    poly(pts, name) { const s = this.id(name), C = this.C, K = this.K, k = this.shade; this.fill(pts, (i) => { C[i] = s; K[i] = k; }); }
    rect(x, y, w, h, name) {
      const s = this.id(name), Z = this.Z; x = Math.round(x * Z); y = Math.round(y * Z); w = Math.max(1, Math.round(w * Z)); h = Math.max(1, Math.round(h * Z));
      for (let yy = Math.max(0, y); yy < Math.min(this.H, y + h); yy++) for (let xx = Math.max(0, x); xx < Math.min(this.W, x + w); xx++) { const i = yy * this.W + xx; this.C[i] = s; this.K[i] = this.shade; }
    }
    ell(cx, cy, rx, ry, name) {
      const s = this.id(name), Z = this.Z; cx *= Z; cy *= Z; rx *= Z; ry *= Z;
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) { const i = y * this.W + x; this.C[i] = s; this.K[i] = this.shade; }
      }
    }
    quad(i, j, u0, u1, v0, v1, h, name) { this.poly([this.P(i + u0, j + v0, h), this.P(i + u1, j + v0, h), this.P(i + u1, j + v1, h), this.P(i + u0, j + v1, h)], name); }
    // seen from behind, a building shows a rear window where its door would be
    faceL(i, j, v, ua, ub, h0, h1, name) { if (this.back && name === 'door') { name = 'window'; h0 += (h1 - h0) * 0.45; } this.poly([this.P(i + ua, j + v, h0), this.P(i + ub, j + v, h0), this.P(i + ub, j + v, h1), this.P(i + ua, j + v, h1)], name); }
    faceR(i, j, u, va, vb, h0, h1, name) { if (this.back && name === 'door') { name = 'window'; h0 += (h1 - h0) * 0.45; } this.poly([this.P(i + u, j + va, h0), this.P(i + u, j + vb, h0), this.P(i + u, j + vb, h1), this.P(i + u, j + va, h1)], name); }
    box(i, j, u0, u1, v0, v1, h0, h1, top, left, right) {
      if (this.mir) { const t = left; left = right; right = t; } // keep the light on the left-hand face
      this.faceL(i, j, v1, u0, u1, h0, h1, left); this.faceR(i, j, u1, v0, v1, h0, h1, right); this.quad(i, j, u0, u1, v0, v1, h1, top);
    }
    gable(i, j, u0, u1, v0, v1, h, rh, front, back, end) {
      const vc = (v0 + v1) / 2, P = (u, v, hh) => this.P(i + u, j + v, hh);
      if (this.mir) { const t = front; front = back; back = t; end = LIT[end] || end; }
      this.poly([P(u0, v0, h), P(u1, v0, h), P(u1, vc, h + rh), P(u0, vc, h + rh)], back);
      this.poly([P(u1, v0, h), P(u1, v1, h), P(u1, vc, h + rh)], end);
      this.poly([P(u0, v1, h), P(u1, v1, h), P(u1, vc, h + rh), P(u0, vc, h + rh)], front);
    }
    hip(i, j, u0, u1, v0, v1, h, rh, left, right) {
      const P = (u, v, hh) => this.P(i + u, j + v, hh), c = P((u0 + u1) / 2, (v0 + v1) / 2, h + rh);
      if (this.mir) { const t = left; left = right; right = t; }
      this.poly([P(u0, v0, h), P(u0, v1, h), c], left); this.poly([P(u0, v0, h), P(u1, v0, h), c], right);
      this.poly([P(u0, v1, h), P(u1, v1, h), c], left); this.poly([P(u1, v0, h), P(u1, v1, h), c], right);
    }

    /* ----- scene ----- */
    draw(view, now) {
      if (view.N !== this.N) this.resize(view.N);
      this.t = now; this.tick = this.motion ? Math.floor(now / 260) : 0;
      let mix = view.season === 'W' ? 1 : 0, shift = 0; this.pal = view.season;
      if (this.trans) {
        const p = (now - this.trans.t0) / this.trans.dur;
        if (p >= 1) this.trans = null;
        else { const to = this.trans.to === 'W' ? 1 : 0; mix = to ? p : 1 - p; this.pal = p < 0.5 ? this.trans.from : this.trans.to; shift = this.motion ? [1, 2, 4, 8, 8, 4, 2, 1][Math.min(7, Math.floor(p * 8))] : 0; }
      }
      const phi = this.motion ? this.angle(now) : ((this.spin = null), 0), quarters = Math.round(phi / (Math.PI / 2)), th = phi - (quarters * Math.PI) / 2;
      const keep = [this.ghost, this.marks, this.hover];
      if (quarters) {
        const M = view.N, at = (o) => { const q = spot(M, quarters, o.i, o.j, o.w || 1); return Object.assign({}, o, { i: q[0], j: q[1] }); };
        view = turned(view, quarters);
        if (this.ghost) this.ghost = at(this.ghost);
        if (this.hover) this.hover = at(this.hover);
        if (this.marks) this.marks = { valid: this.marks.valid && this.marks.valid.map((t) => spot(M, quarters, t[0], t[1], 1)), affect: this.marks.affect && this.marks.affect.map(at) };
      }
      this.phi = phi; this.th = th; this.cs = Math.cos(th); this.sn = Math.sin(th);
      this.view = view; this.C.fill(0); this.K.fill(0); this.off = view.off || 0; this.casts.length = 0; this.shade = 0;
      const N = this.N, d = 6, off = this.off, mid = N / 2, late = th ? [] : null;
      // how near the viewer a point of the ground is: what things are sorted by, back to front
      const depth = (u, v) => (th ? N + (u - mid) * (this.cs + this.sn) + (v - mid) * (this.cs - this.sn) : u + v);
      const order = (i, j, w) => depth(i + w / 2, j + w / 2) + w - 2;
      const A = this.P(0, N), Bp = this.P(N, N), Cc = this.P(N, 0);
      this.poly([A, Bp, [Bp[0], Bp[1] + d], [A[0], A[1] + d]], 'slabL');
      this.poly([Cc, Bp, [Bp[0], Bp[1] + d], [Cc[0], Cc[1] + d]], 'slabR');
      const items = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const t = view.tiles[i + j * N], w = this.wc(i, j); let name = (w[0] + w[1]) % 2 ? 'grassA' : 'grassB';
        if (t.t === 'w') name = 'water'; else if (t.t === 'o') name = 'beyond'; else if (t.c) name = 'sand'; else if (t.x) name = 'forest';
        this.quad(i, j, 0, 1, 0, 1, 0, name);
        if (t.t === 'w') this.ripples(i, j);
        else if (t.t === 'o') { /* someone else's town: left blank */ }
        else if (t.o) { if (t.o.k === 'home' || t.o.k === 'hall') items.push({ d: order(i, j, 1), i, j, o: t.o, big: 0 }); }
        else if (t.x) { if (!t.c) items.push({ d: order(i, j, 1), i, j, pines: true, big: 0 }); }
        else if (late) late.push([order(i, j, 1), i, j, t]); // mid-turn the rows are not drawn back to front, so the bushes wait for the ground
        else this.decor(i, j, t);
      }
      if (late) { late.sort((p, q) => p[0] - q[0]); for (const q of late) this.decor(q[1], q[2], q[3]); }
      if (view.roads) this.roads(view.roads);
      for (const b of view.buildings) { const bond = view.bonds.find((q) => q.bid === b.id); if (bond) this.shadow(b.i, b.j, b.w, bond.yearsLeft, bond.weight, b.id); }
      if (this.ghost && this.ghost.term) this.shadow(this.ghost.i, this.ghost.j, this.ghost.w, this.ghost.term, 2, -1, true);
      for (const b of view.buildings) if (b.i >= 0) items.push({ d: order(b.i, b.j, b.w), i: b.i, j: b.j, b, big: b.w > 1 ? 1 : 0 });
      if (this.ghost) items.push({ d: order(this.ghost.i, this.ghost.j, this.ghost.w), i: this.ghost.i, j: this.ghost.j, b: { id: -1, type: this.ghost.type, w: this.ghost.w, rot: this.ghost.rot || 0 }, big: this.ghost.w > 1 ? 1 : 0, ghost: true });
      items.sort((p, q) => p.d - q.d || q.big - p.big || p.i - q.i);
      for (const it of items) {
        if (it.pines) { this.pines(it.i, it.j); continue; }
        if (it.ghost && this.motion && Math.floor(now / 300) % 2 && !this.ghost.solid) continue;
        const wk = it.b ? null : this.wc(it.i, it.j), key = it.b ? 'b' + it.b.id : 'h' + wk[0] + '_' + wk[1];
        let hs = 1; const born = this.popAt[key];
        if (born != null) { const p = (now - born) / 460; if (p < 1) hs = p < 0 ? 0 : 1 - Math.pow(1 - p, 3) * Math.cos(p * 7); else delete this.popAt[key]; }
        this.hs = this.motion ? Math.max(0.02, hs) : 1;
        if (this.casts.length) { // whatever stands in another building's shadow is drawn in shade, so a long shadow still reads past its neighbours
          const w = it.b ? it.b.w : 1, mu = it.i + w / 2 - mid, mv = it.j + w / 2 - mid, pu = mid + mu * this.cs - mv * this.sn, pv = mid + mu * this.sn + mv * this.cs, me = it.b ? it.b.id : -9;
          for (const q of this.casts) if (q.id !== me && w / 2 <= q.hw + 0.2 && Math.abs(pv - q.v) < q.hw + 0.2 && pu > q.u && pu < q.u + q.hw + q.len + 0.1 && q.lv - 5 > this.shade) this.shade = q.lv - 5;
        }
        const face = (((it.b ? it.b.rot : it.o.r) || 0) + (view.rot || 0)) & 3; // 0 door right, 1 door left, 2 and 3 seen from behind
        this.mir = face & 1 ? [it.i, it.j] : null; this.back = face > 1;
        if (it.b) { const fn = this['b_' + it.b.type]; if (fn) fn.call(this, it.i, it.j, it.b); } else if (it.o.k === 'hall') this.hall(it.i, it.j); else this.home(it.i, it.j, it.o.v, it.o.u || 1);
        this.hs = 1; this.mir = null; this.back = false; this.shade = 0;
      }
      this.composite(mix, shift);
      this.overlay(now);
      this.ctx.putImageData(this.img, 0, 0);
      this.ghost = keep[0]; this.marks = keep[1]; this.hover = keep[2]; this.th = 0; this.cs = 1; this.sn = 0;
    }

    // streets run along tile edges: [u0, v0, u1, v1, bridge] between two corners of the grid
    roads(list) {
      const N = this.N, cl = (x) => Math.max(0, Math.min(N, x));
      const strip = (r, hw, h, name) => { const a = Math.min(r[0], r[2]), b = Math.max(r[0], r[2]), c = Math.min(r[1], r[3]), d = Math.max(r[1], r[3]); this.poly([this.P(cl(a - hw), cl(c - hw), h), this.P(cl(b + hw), cl(c - hw), h), this.P(cl(b + hw), cl(d + hw), h), this.P(cl(a - hw), cl(d + hw), h)], name); };
      for (const r of list) if (!r[4]) strip(r, 0.175, 0, 'curb');
      for (const r of list) if (!r[4]) strip(r, 0.13, 0, 'road');
      for (const r of list) if (!r[4]) for (const t of [0.25, 0.5, 0.75]) { const p = this.P(r[0] + (r[2] - r[0]) * t, r[1] + (r[3] - r[1]) * t, 0); this.rect(p[0] - 1, p[1] - 0.5, 2, 1, 'roadLine'); }
      for (const r of list) if (r[4]) {
        const a = Math.min(r[0], r[2]), b = Math.max(r[0], r[2]), c = Math.min(r[1], r[3]), d = Math.max(r[1], r[3]), hw = 0.15, alongU = c === d;
        if (alongU) this.poly([this.P(a, c + hw, 0), this.P(b, c + hw, 0), this.P(b, c + hw, 3), this.P(a, c + hw, 3)], 'bridgeSide'); else this.poly([this.P(a + hw, c, 0), this.P(a + hw, d, 0), this.P(a + hw, d, 3), this.P(a + hw, c, 3)], 'bridgeSide');
        strip(r, hw, 3, 'bridge');
        for (const t of [0, 0.5, 1]) { const p = this.P(a + (b - a) * t + (alongU ? 0 : hw), c + (d - c) * t + (alongU ? hw : 0), 3); this.rect(p[0], p[1] - 3, 1, 3, 'ink'); }
      }
    }
    ripples(i, j) {
      const k = (this.tick >> 1) + i * 3 + j * 5;
      for (let n = 0; n < 2; n++) { const u = ((k * 7 + n * 11) % 10) / 10, v = ((k * 3 + n * 5) % 10) / 10; const p = this.P(i + 0.15 + u * 0.7, j + 0.15 + v * 0.7, 0); this.rect(p[0] - 2, p[1], 4, 1, 'waterHi'); }
    }
    decor(i, j, t) {
      const w = this.wc(i, j), r = hash(w[0], w[1], 7), p = this.P(i + 0.5, j + 0.5, 0);
      if (t.c) { if (r < 0.4) this.rect(p[0] - 3 + r * 10, p[1] - 1, 2, 1, 'white'); return; }
      if (r < 0.12) this.ell(p[0] + (r * 60 - 4), p[1] - 2, 3, 2.2, 'greenLight|snow');
      else if (r < 0.26) { const q = this.P(i + 0.3 + r, j + 0.6, 0); this.rect(q[0], q[1] - 1, 1, 1, 'red|snow'); this.rect(q[0] + 4, q[1] + 1, 1, 1, 'snow'); this.rect(q[0] - 5, q[1] + 2, 1, 1, 'yellow|snow'); }
      else if (r < 0.32) { const q = this.P(i + 0.5, j + 0.45, 0); this.tree(q[0], q[1], 0.8); }
    }
    tree(x, y, s) {
      s = s || 1; const h = this.hs;
      this.rect(x - 1, y - 4 * h, 2, Math.max(1, 4 * h), 'brown');
      this.ell(x, y - (4 + 5 * s) * h, 5 * s, 5 * s * Math.max(0.2, h), 'green');
      this.ell(x - 1.5 * s, y - (5.5 + 5 * s) * h, 2.8 * s, 2.5 * s * Math.max(0.2, h), 'greenLight|snow');
    }
    pine(x, y, s) {
      this.rect(x - 0.5, y - 2, 1.5, 2, 'brown');
      this.poly([[x - 5 * s, y - 2], [x + 5 * s, y - 2], [x, y - 9 * s]], 'pineDark');
      this.poly([[x - 4 * s, y - 6 * s], [x + 4 * s, y - 6 * s], [x, y - 12 * s]], 'pine');
      this.poly([[x - 3 * s, y - 10 * s], [x + 3 * s, y - 10 * s], [x, y - 15 * s]], 'pine|snow');
    }
    pines(i, j) {
      const [a, b] = this.wc(i, j), n = this.view.sparse ? (hash(a, b, 5) < 0.55 ? 1 : 0) : 2 + (hash(a, b, 5) < 0.45 ? 1 : 0), list = [];
      for (let k = 0; k < n; k++) list.push([0.2 + hash(a, b, k) * 0.6, 0.2 + hash(b, a, k + 9) * 0.6, 0.8 + hash(a + k, b, 2) * 0.35]);
      list.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
      for (const [u, v, s] of list) { const p = this.P(i + u, j + v, 0); this.pine(p[0], p[1], s); }
    }
    // Debt shadow: the building's own outline thrown across the ground, away from the light, one band for each
    // year left. The light stays where it is on screen while the map turns, so the shadow swings round the building.
    shadow(i, j, w, years, weight, id, ghost) {
      const want = years / FC.SHADOW_YEARS; let len = want;
      if (!ghost) { const cur = this.shadowLen[id]; if (cur == null || !this.motion) this.shadowLen[id] = want; else this.shadowLen[id] = Math.abs(cur - want) < 0.004 ? want : cur + (want - cur) * 0.08; len = this.shadowLen[id]; }
      if (len <= 0) return;
      const N = this.N, c = N / 2, cs = this.cs, sn = this.sn, inset = 0.15, hw = w / 2 - inset, mu = i + w / 2, mv = j + w / 2;
      const spin = (u, v) => [c + (u - c) * cs - (v - c) * sn, c + (u - c) * sn + (v - c) * cs], m = spin(mu, mv), pts = [];
      for (const [a, b] of [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]]) { const p = spin(mu + a, mv + b); pts.push(p, [p[0] + len, p[1]]); }
      pts.push([m[0] + hw + len + Math.min(0.3, len * 0.6) * w, m[1]]); // the roof's point
      const base = ghost ? 11 : [0, 11, 13, 15][weight]; this.casts.push({ id, u: m[0], v: m[1], hw, len, lv: base });
      const K = this.K, C = this.C, ox = this.ox, oy = this.oy, Z = this.Z, per = FC.SHADOW_YEARS;
      this.fill(hull(pts).map((p) => [ox + (p[0] - p[1]) * HW, oy + (p[0] + p[1]) * HH]), (idx, x, y) => {
        if (!C[idx]) return;
        const a = ((x + 0.5) / Z - ox) / HW, b = ((y + 0.5) / Z - oy) / HH, ur = (a + b) / 2, vr = (b - a) / 2;
        const du = ur - c, dv = vr - c, u = c + du * cs + dv * sn, v = c - du * sn + dv * cs;
        if (u < 0 || v < 0 || u > N || v > N) return; // past the edge of the map
        if (u > i + inset && u < i + w - inset && v > j + inset && v < j + w - inset) return; // under the building itself
        const far = ur - m[0] - hw, band = far < 0 ? 0 : Math.floor(far * per);
        const lv = base - (band % 2 ? 6 : 0);
        if (lv > K[idx]) K[idx] = lv;
      });
    }

    /* ----- sprites ----- */
    win(b) { return 'window|' + (!this.view.lit || this.view.lit[b.id] !== false ? 'lit' : 'window'); }
    home(i, j, v, floors) {
      const roof = [['red', 'redShade'], ['teal', 'tealShade'], ['yellow', 'yellowShade']][v % 3];
      if (floors > 1) return this.flats(i, j, roof, floors);
      this.box(i, j, 0.22, 0.78, 0.22, 0.78, 0, 7, 'white', 'white', 'shade');
      const w = this.wc(i, j); this.faceL(i, j, 0.78, 0.34, 0.5, 2, 5, 'window|' + (hash(w[0], w[1], 3) < 0.8 ? 'lit' : 'window'));
      this.faceR(i, j, 0.78, 0.4, 0.56, 0, 5, 'door');
      this.gable(i, j, 0.16, 0.84, 0.16, 0.84, 7, 6, this.top(roof[0]), this.top(roof[1]), 'shade');
      const c = this.P(i + 0.36, j + 0.42, 13); this.rect(c[0], c[1] - 1, 2, 3 * this.hs, 'grayDark');
      if (this.pal === 'W') (this.smoke = this.smoke || []).push([c[0] + 1, c[1] - 2, 1]);
    }
    // a home that has grown upward: one floor for each household, under the roof colour it always had
    flats(i, j, roof, floors) {
      const w = this.wc(i, j), H = 7 + (floors - 1) * 6, lit = (k, n) => 'window|' + (hash(w[0] + k * 3, w[1] + n, 3) < 0.75 ? 'lit' : 'window');
      this.box(i, j, 0.18, 0.82, 0.18, 0.82, 0, H, 'white', 'white', 'shade');
      for (let k = 0; k < floors; k++) {
        const h = k * 6;
        this.faceL(i, j, 0.82, 0.27, 0.43, h + 2, h + 5, lit(k, 0)); this.faceL(i, j, 0.82, 0.57, 0.73, h + 2, h + 5, lit(k, 1));
        if (k) { this.faceR(i, j, 0.82, 0.27, 0.43, h + 2, h + 5, lit(k, 2)); this.faceR(i, j, 0.82, 0.57, 0.73, h + 2, h + 5, lit(k, 3)); }
        if (k) { const a = this.P(i + 0.18, j + 0.82, h), b = this.P(i + 0.82, j + 0.82, h), c = this.P(i + 0.82, j + 0.18, h); this.poly([a, b, [b[0], b[1] + 1], [a[0], a[1] + 1]], 'shade'); this.poly([b, c, [c[0], c[1] + 1], [b[0], b[1] + 1]], 'grayDark'); }
      }
      this.faceR(i, j, 0.82, 0.42, 0.58, 0, 5, 'door');
      if (floors === 2) { this.gable(i, j, 0.12, 0.88, 0.12, 0.88, H, 6, this.top(roof[0]), this.top(roof[1]), 'shade'); const c = this.P(i + 0.34, j + 0.4, H + 6); this.rect(c[0], c[1] - 1, 2, 3 * this.hs, 'grayDark'); if (this.pal === 'W') (this.smoke = this.smoke || []).push([c[0] + 1, c[1] - 2, 1]); return; }
      this.box(i, j, 0.14, 0.86, 0.14, 0.86, H, H + 2, this.top(roof[0]), roof[0], roof[1]); // a flat roof with a coloured parapet
      this.box(i, j, 0.3, 0.52, 0.3, 0.52, H + 2, H + 6, this.top('white'), 'white', 'shade'); // the stair head
      const c = this.P(i + 0.68, j + 0.34, H + 2); this.rect(c[0], c[1] - 4 * this.hs, 2, 4 * this.hs, 'grayDark');
      if (this.pal === 'W') (this.smoke = this.smoke || []).push([c[0] + 1, c[1] - 5, 1]);
    }
    hall(i, j) {
      this.box(i, j, 0.1, 0.9, 0.1, 0.9, 0, 11, this.top('white'), 'white', 'shade');
      for (let k = 0; k < 4; k++) this.faceL(i, j, 0.9, 0.17 + k * 0.19, 0.24 + k * 0.19, 1, 9, 'window|lit');
      this.faceR(i, j, 0.9, 0.42, 0.6, 0, 7, 'door');
      this.hip(i, j, 0.28, 0.72, 0.28, 0.72, 11, 7, this.top('teal'), this.top('tealShade'));
      const c = this.P(i + 0.5, j + 0.5, 18); this.rect(c[0] - 1, c[1] - 7 * this.hs, 1, 7 * this.hs, 'ink');
      this.rect(c[0], c[1] - 7 * this.hs + (this.tick % 2), 5, 3, 'red');
    }
    b_school(i, j, b) {
      this.box(i, j, 0.1, 0.9, 0.1, 0.9, 0, 13, this.top('yellowLight'), 'yellow', 'yellowShade');
      for (let k = 0; k < 4; k++) this.faceL(i, j, 0.9, 0.16 + k * 0.19, 0.27 + k * 0.19, 5, 10, this.win(b));
      this.faceR(i, j, 0.9, 0.38, 0.62, 0, 8, 'door');
      this.faceR(i, j, 0.9, 0.16, 0.3, 5, 10, 'window'); this.faceR(i, j, 0.9, 0.7, 0.84, 5, 10, 'window');
      const c = this.P(i + 0.2, j + 0.2, 13); this.rect(c[0], c[1] - 10 * this.hs, 1, 10 * this.hs, 'ink');
      this.rect(c[0] + 1, c[1] - 10 * this.hs + (this.tick % 2), 6, 4, 'red');
    }
    b_park(i, j) {
      this.quad(i, j, 0.13, 0.87, 0.13, 0.87, 0, 'grassDark|grassLight');
      const p = this.P(i + 0.62, j + 0.62, 0); this.ell(p[0], p[1], 6, 3, 'water|ice');
      for (const [u, v] of [[0.25, 0.3], [0.7, 0.25], [0.3, 0.75]]) { const q = this.P(i + u, j + v, 0); this.tree(q[0], q[1], 1); }
      const s = this.P(i + 0.55, j + 0.35, 0); this.rect(s[0] - 2, s[1] - 2, 5, 1, 'brown');
    }
    b_library(i, j, b) {
      this.box(i, j, 0.12, 0.88, 0.6, 0.9, 0, 2, 'gray', 'gray', 'grayDark');
      this.box(i, j, 0.12, 0.88, 0.1, 0.84, 0, 11, 'white', 'white', 'shade');
      for (let k = 0; k < 4; k++) this.faceL(i, j, 0.84, 0.18 + k * 0.19, 0.24 + k * 0.19, 1, 10, 'dark|' + (this.win(b).endsWith('lit') ? 'lit' : 'dark'));
      this.faceR(i, j, 0.88, 0.36, 0.58, 0, 8, 'door');
      this.gable(i, j, 0.07, 0.93, 0.05, 0.89, 11, 6, this.top('red'), this.top('redShade'), 'white');
    }
    b_transit(i, j, b) {
      this.box(i, j, 0.12, 0.88, 0.56, 0.88, 0, 2, 'gray', 'gray', 'grayDark');
      const a = this.P(i + 0.12, j + 0.3, 0), c = this.P(i + 0.88, j + 0.3, 0);
      this.poly([a, c, [c[0], c[1] + 1], [a[0], a[1] + 1]], 'ink');
      const slide = this.motion ? Math.sin(this.t / 1400) * 0.06 : 0;
      this.box(i, j, 0.14 + slide, 0.8 + slide, 0.14, 0.44, 1, 9, this.top('yellowLight'), 'yellow', 'yellowShade');
      this.faceL(i, j, 0.44, 0.2 + slide, 0.74 + slide, 5, 8, this.win(b));
      this.faceL(i, j, 0.44, 0.14 + slide, 0.8 + slide, 2, 3, 'red');
      for (const u of [0.16, 0.84]) { const p = this.P(i + u, j + 0.75, 2); this.rect(p[0], p[1] - 8 * this.hs, 1, 8 * this.hs, 'ink'); }
      this.box(i, j, 0.1, 0.9, 0.62, 0.9, 10, 11, this.top('teal'), 'teal', 'tealShade');
    }
    b_fire(i, j, b) {
      this.box(i, j, 0.12, 0.88, 0.14, 0.86, 0, 11, this.top('white'), 'red', 'redShade');
      this.faceL(i, j, 0.86, 0.2, 0.48, 0, 8, 'white'); this.faceL(i, j, 0.86, 0.54, 0.8, 0, 8, 'white');
      this.faceL(i, j, 0.86, 0.22, 0.46, 5, 7, this.win(b)); this.faceL(i, j, 0.86, 0.56, 0.78, 5, 7, this.win(b));
      this.box(i, j, 0.6, 0.86, 0.16, 0.42, 11, 21, this.top('white'), 'red', 'redShade');
      this.faceL(i, j, 0.42, 0.66, 0.8, 15, 19, this.win(b));
      const p = this.P(i + 0.73, j + 0.29, 21); this.rect(p[0] - 1, p[1] - 3 * this.hs, 2, 3, 'red|' + (this.tick % 2 ? 'lit' : 'red'));
    }
    b_police(i, j, b) {
      this.box(i, j, 0.14, 0.86, 0.14, 0.86, 0, 10, this.top('white'), 'blue', 'blueShade');
      for (let k = 0; k < 3; k++) this.faceL(i, j, 0.86, 0.2 + k * 0.22, 0.34 + k * 0.22, 4, 8, this.win(b));
      this.faceR(i, j, 0.86, 0.4, 0.6, 0, 7, 'door'); this.faceR(i, j, 0.86, 0.2, 0.32, 4, 8, 'window');
      this.box(i, j, 0.36, 0.64, 0.36, 0.64, 10, 12, 'white', 'white', 'shade');
      const p = this.P(i + 0.5, j + 0.5, 12); this.rect(p[0] - 1.5, p[1] - 3 * this.hs, 3, 3, (this.tick % 2 ? 'red' : 'blue') + '|' + (this.tick % 2 ? 'red' : 'lit'));
    }
    b_clinic(i, j, b) {
      this.box(i, j, 0.12, 0.88, 0.16, 0.84, 0, 11, this.top('white'), 'white', 'shade');
      this.faceL(i, j, 0.84, 0.2, 0.34, 4, 9, this.win(b)); this.faceL(i, j, 0.84, 0.66, 0.8, 4, 9, this.win(b));
      this.faceL(i, j, 0.84, 0.46, 0.54, 2, 10, 'red'); this.faceL(i, j, 0.84, 0.4, 0.6, 5, 7, 'red');
      this.faceR(i, j, 0.88, 0.4, 0.6, 0, 7, 'door');
      this.box(i, j, 0.3, 0.7, 0.3, 0.7, 11, 12, this.top('tealLight'), 'teal', 'tealShade');
    }
    b_market(i, j) {
      for (const [u, v, c] of [[0.1, 0.12, 'red'], [0.52, 0.5, 'teal']]) {
        this.box(i, j, u, u + 0.38, v, v + 0.38, 0, 4, 'white', 'white', 'shade');
        this.faceL(i, j, v + 0.38, u + 0.04, u + 0.34, 2, 4, 'yellow');
        this.gable(i, j, u - 0.04, u + 0.42, v - 0.04, v + 0.42, 6, 4, this.top(c), this.top('white'), 'shade');
        for (const uu of [u - 0.03, u + 0.4]) { const p = this.P(i + uu, j + v + 0.4, 0); this.rect(p[0], p[1] - 6 * this.hs, 1, 6 * this.hs, 'ink'); }
      }
      const p = this.P(i + 0.22, j + 0.72, 0); this.rect(p[0] - 2, p[1] - 3, 3, 3, 'brown'); this.rect(p[0] + 2, p[1] - 2, 3, 3, 'yellowShade'); this.rect(p[0] - 1, p[1] - 4, 1, 1, 'red');
    }
    b_rink(i, j) {
      this.box(i, j, 0.12, 0.88, 0.12, 0.88, 0, 2, 'white', 'white', 'shade');
      this.quad(i, j, 0.18, 0.82, 0.18, 0.82, 2, 'ice');
      const c = this.P(i + 0.5, j + 0.5, 2); this.rect(c[0] - 6, c[1], 12, 1, 'red');
      for (let k = 0; k < 3; k++) { const a = (this.motion ? this.t / 900 : 0) + k * 2.1; const p = this.P(i + 0.5 + Math.cos(a + k) * 0.26, j + 0.5 + Math.sin(a + k) * 0.26, 2); this.rect(p[0], p[1] - 3, 1, 3, k === 1 ? 'red' : 'ink'); }
      for (const [u, v] of [[0.13, 0.13], [0.87, 0.13], [0.13, 0.87], [0.87, 0.87]]) { const p = this.P(i + u, j + v, 2); this.rect(p[0], p[1] - 7 * this.hs, 1, 7 * this.hs, 'ink'); this.rect(p[0] - 1, p[1] - 8 * this.hs, 3, 2, 'yellow|lit'); }
    }
    b_stadium(i, j, b) {
      this.box(i, j, 0.1, 1.9, 0.1, 1.9, 0, 10, 'teal', 'white', 'shade');
      for (let k = 0; k < 7; k++) { this.faceL(i, j, 1.9, 0.2 + k * 0.24, 0.3 + k * 0.24, 2, 7, 'dark|' + (this.win(b).endsWith('lit') ? 'lit' : 'dark')); this.faceR(i, j, 1.9, 0.2 + k * 0.24, 0.3 + k * 0.24, 2, 7, 'dark'); }
      this.faceL(i, j, 1.9, 0.86, 1.14, 0, 6, 'door');
      this.quad(i, j, 0.32, 1.68, 0.32, 1.68, 10, 'tealShade');
      this.quad(i, j, 0.46, 1.54, 0.46, 1.54, 8, 'tealLight');
      this.quad(i, j, 0.58, 1.42, 0.58, 1.42, 8, 'greenLight|ice');
      const a = this.P(i + 1, j + 0.58, 8), c = this.P(i + 1, j + 1.42, 8); this.poly([a, [a[0] + 1, a[1]], [c[0] + 1, c[1]], c], 'snow');
      for (const [u, v] of [[0.14, 0.14], [1.86, 0.14], [0.14, 1.86], [1.86, 1.86]]) { const p = this.P(i + u, j + v, 10); this.rect(p[0], p[1] - 13 * this.hs, 1, 13 * this.hs, 'ink'); this.rect(p[0] - 2, p[1] - 15 * this.hs, 5, 3, 'yellow|lit'); }
    }
    b_seawall(i, j) {
      this.box(i, j, 0.02, 0.98, 0.6, 0.96, 0, 6, this.top('white'), 'gray', 'grayDark');
      for (let k = 0; k < 4; k++) this.faceL(i, j, 0.96, 0.08 + k * 0.24, 0.1 + k * 0.24, 0, 6, 'grayDark');
      const p = this.P(i + 0.3, j + 0.3, 0); this.rect(p[0] - 3, p[1], 6, 1, 'gray');
    }
    b_twine(i, j, b) {
      this.box(i, j, 0.3, 0.7, 0.3, 0.7, 0, 3, 'gray', 'gray', 'grayDark');
      const c = this.P(i + 0.5, j + 0.5, 10), r = b.viral ? 8.5 : 7;
      this.ell(c[0], c[1], r, r * Math.max(0.2, this.hs), 'yellow');
      for (let y = -r + 2; y < r; y += 3) { const w = Math.sqrt(Math.max(0, r * r - y * y)); this.rect(c[0] - w + 1, c[1] + y * this.hs, w * 2 - 2, 1, 'yellowShade'); }
      this.ell(c[0] - 2.5, c[1] - 3 * this.hs, 2, 1.5, 'yellowLight|snow');
      const s = this.P(i + 0.82, j + 0.8, 0); this.rect(s[0], s[1] - 5, 1, 5, 'ink'); this.rect(s[0] - 2, s[1] - 8, 5, 3, b.viral ? 'red' : 'white');
    }
    b_golf(i, j) {
      this.quad(i, j, 0.13, 0.87, 0.13, 0.87, 0, 'grassLight');
      const g2 = this.P(i + 0.38, j + 0.42, 0); this.ell(g2[0], g2[1], 8, 4, 'greenLight|snow');
      const s = this.P(i + 0.72, j + 0.66, 0); this.ell(s[0], s[1], 4.5, 2.2, 'sand');
      this.rect(g2[0], g2[1] - 9 * this.hs, 1, 9 * this.hs, 'ink'); this.rect(g2[0] + 1, g2[1] - 9 * this.hs, 4, 3, 'red');
      this.box(i, j, 0.62, 0.86, 0.14, 0.36, 0, 5, 'white', 'white', 'shade'); this.gable(i, j, 0.58, 0.9, 0.1, 0.4, 5, 3, this.top('teal'), this.top('tealShade'), 'shade');
    }
    b_statue(i, j) {
      this.box(i, j, 0.3, 0.7, 0.3, 0.7, 0, 2, 'gray', 'gray', 'grayDark');
      this.box(i, j, 0.38, 0.62, 0.38, 0.62, 2, 9, 'white', 'white', 'shade');
      const c = this.P(i + 0.5, j + 0.5, 9);
      this.rect(c[0] - 2, c[1] - 6 * this.hs, 4, 6 * this.hs, 'teal'); this.rect(c[0] - 3, c[1] - 5 * this.hs, 1, 3, 'teal'); this.rect(c[0] + 2, c[1] - 7 * this.hs, 1, 4, 'teal');
      this.ell(c[0], c[1] - 8 * this.hs, 2, 2, 'teal');
      if (this.pal === 'S') for (let k = 0; k < 3; k++) { const p = this.P(i + 0.2 + hash(k, this.tick >> 3, 1) * 0.6, j + 0.75 + hash(k, 2, this.tick >> 3) * 0.15, 0); this.rect(p[0], p[1] - 1, 2, 1, 'grayDark'); }
    }
    b_dino(i, j) {
      const c = this.P(i + 0.5, j + 0.55, 0), h = this.hs, col = 'greenLight', sh = 'green';
      this.rect(c[0] - 6, c[1] - 5 * h, 2, 5 * h, sh); this.rect(c[0] + 3, c[1] - 5 * h, 2, 5 * h, sh);
      this.rect(c[0] - 3, c[1] - 4 * h, 2, 4 * h, col); this.rect(c[0] + 6, c[1] - 4 * h, 2, 4 * h, col);
      this.ell(c[0], c[1] - 8 * h, 8, 4.2, col);
      this.rect(c[0] + 5, c[1] - 14 * h, 3, 7 * h, col); this.rect(c[0] + 6, c[1] - 18 * h, 3, 5 * h, col); this.rect(c[0] + 6, c[1] - 20 * h, 6, 3, col);
      this.rect(c[0] + 10, c[1] - 19 * h, 1, 1, 'ink'); this.rect(c[0] - 11, c[1] - 8 * h, 4, 2, col); this.rect(c[0] - 13, c[1] - 7 * h, 3, 1, col);
      this.rect(c[0] - 4, c[1] - 12 * h, 7, 1, 'yellow|snow');
    }
    b_factory(i, j, b) {
      this.box(i, j, 0.08, 0.92, 0.12, 0.88, 0, 9, 'gray', 'gray', 'grayDark');
      for (let k = 0; k < 3; k++) this.gable(i, j, 0.08 + k * 0.28, 0.36 + k * 0.28, 0.12, 0.88, 9, 4, this.top('white'), this.top('tealShade'), 'grayDark');
      this.faceL(i, j, 0.88, 0.16, 0.84, 3, 6, this.win(b));
      const p = this.P(i + 0.78, j + 0.24, 9); this.rect(p[0], p[1] - 13 * this.hs, 3, 13 * this.hs, 'red'); this.rect(p[0], p[1] - 13 * this.hs, 3, 2, 'white');
      (this.smoke = this.smoke || []).push([p[0] + 1, p[1] - 14, 2]);
    }

    /* ----- colour ----- */
    composite(mix, shift) {
      const W = this.W, H = this.H, C = this.C, K = this.K, out = this.px32, sw = this.sw, tick = this.tick, m16 = mix * 16;
      for (let y = 0; y < H; y++) {
        const ks = (y >> 1) & 1 ? tick : -tick, row = shift ? ((y >> 3) & 1 ? shift : -shift) : 0, by = (y & 3) << 2;
        for (let x = 0; x < W; x++) {
          const sx = x - row, i = y * W + x;
          const id = sx >= 0 && sx < W ? C[y * W + sx] : 0;
          if (!id) { out[i] = 0; continue; }
          const th = BAYER[by | (x & 3)];
          const s = sw[id][mix >= 1 ? 1 : m16 > BAYER[(((y >> 1) & 3) << 2) | ((x >> 1) & 3)] ? 1 : 0];
          const sh = K[y * W + sx] > BAYER[by | ((x + ks) & 3)];
          out[i] = s.l > th ? (sh ? s.sb : s.b) : sh ? s.sa : s.a;
        }
      }
    }
    dot(x, y, c) { const Z = Math.max(1, Math.round(this.Z)), v = pack(c); x = Math.round(x * this.Z); y = Math.round(y * this.Z); if (x < 0 || y < 0 || x + Z > this.W || y + Z > this.H) return; for (let b = 0; b < Z; b++) for (let a = 0; a < Z; a++) this.px32[(y + b) * this.W + x + a] = v; }
    diamond(i, j, w, c, dash) {
      const pts = [this.P(i, j), this.P(i + w, j), this.P(i + w, j + w), this.P(i, j + w)];
      for (let k = 0; k < 4; k++) {
        const a = pts[k], b = pts[(k + 1) % 4], n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
        for (let s = 0; s <= n; s++) { if (dash && ((s + (this.tick & 3)) & 3) > 1) continue; this.dot(a[0] + ((b[0] - a[0]) * s) / n - (k === 0 || k === 3 ? 0 : 1), a[1] + ((b[1] - a[1]) * s) / n - (k < 2 ? 0 : 1), c); }
      }
    }
    overlay(now) {
      const night = this.pal === 'W', ink = night ? [255, 255, 255] : [44, 44, 72], good = night ? [255, 201, 92] : [255, 255, 255], bad = [240, 96, 90];
      if (this.marks) {
        if (this.marks.valid) for (const [i, j] of this.marks.valid) { const p = this.P(i + 0.5, j + 0.5); this.dot(p[0], p[1], good); this.dot(p[0] - 1, p[1], good); this.dot(p[0], p[1] - 1, good); this.dot(p[0] - 1, p[1] - 1, good); }
        if (this.marks.affect) for (const m of this.marks.affect) this.diamond(m.i, m.j, 1, m.kind === 'bad' ? bad : good, true);
      }
      if (this.hover) this.diamond(this.hover.i, this.hover.j, this.hover.w || 1, this.hover.ok === false ? bad : ink, false);
      if (this.smoke) { if (this.motion) for (const [x, y, n] of this.smoke) for (let k = 0; k < n * 2; k++) { const a = (now / 600 + k * 1.3 + x) % 4; this.dot(x + Math.sin(a * 2 + k) * 1.5 + a * 0.7, y - a * 3, night ? [176, 188, 226] : [150, 150, 165]); } this.smoke.length = 0; }
      if (night && this.motion) for (const f of this.flakes) { f[1] += f[2]; f[0] += Math.sin(now / 700 + f[3]) * 0.3; if (f[1] > this.bh) { f[1] = -2; f[0] = Math.random() * this.bw; } this.dot(f[0], f[1], [255, 255, 255]); }
    }
    flip(from, to, now) { this.trans = { from, to, t0: now, dur: this.motion ? 1200 : 1 }; }
    pop(key, now, delay) { this.popAt[key] = now + (delay || 0); }
  }

  // a small picture of one building, for cards and tickets
  const thumbs = {};
  FC.thumb = function (type, night) {
    const key = type + (night ? 'W' : 'S'); if (thumbs[key]) return thumbs[key];
    if (typeof document === 'undefined') return '';
    const w = (FC.BUILDINGS[type] && FC.BUILDINGS[type].size) || 1, cv = document.createElement('canvas'), r = new Renderer(cv, { z: 3 });
    r.motion = false;
    const tiles = []; for (let k = 0; k < w * w; k++) tiles.push({ t: 'g', c: false, o: { k: 'b', id: 1 }, x: false });
    const view = { N: w, tiles, buildings: type === 'home' || type === 'hall' ? [] : [{ id: 1, type, i: 0, j: 0, w }], bonds: [], season: night ? 'W' : 'S', lit: {} };
    if (type === 'home' || type === 'hall') tiles[0].o = { k: type, v: 0 };
    r.draw(view, 0);
    return (thumbs[key] = cv.toDataURL());
  };
  FC.Renderer = Renderer;
})(typeof window !== 'undefined' ? window : globalThis);
