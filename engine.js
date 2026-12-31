/* Faith & Credit: rules engine. No DOM. State lives in game.s and is plain JSON. */
(function (g) {
  const FC = g.FC;
  const B = FC.BUILDINGS;
  const fmt = FC.fmt;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  class Game {
    constructor(opts) {
      opts = opts || {};
      if (opts.state) this.s = opts.state;
      else this.init(opts);
    }

    /* ---------- random ---------- */
    rnd() {
      const s = this.s;
      s.rng = (s.rng + 0x6d2b79f5) | 0;
      let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    ri(n) { return Math.floor(this.rnd() * n); }
    pick(a) { return a[this.ri(a.length)]; }

    /* ---------- basics ---------- */
    get d() { return FC.DIFFS[this.s.diff]; }
    season() { return this.s.round % 2 === 1 ? 'S' : 'W'; }
    year() { return Math.ceil(this.s.round / 2); }
    term() { return Math.ceil(this.s.round / 4); }
    target() { return FC.WIN_AT; }
    slide() { return Math.max(0.5, this.d.drift + this.d.driftStep * (this.term() - 1) - 0.2 * this.ord('volunteer')); }
    ord(k) { return (this.s.ords || {})[k] || 0; }
    eventChance() { return Math.min(0.9, this.d.eventP + 0.03 * (this.term() - 1)); }
    get C() { return this.s.city ? FC.CITIES[this.s.city] : null; }
    // the town's land: a square around the core that grows a ring with every election won
    win() {
      const s = this.s, N = s.N, L = Math.min(s.land, N), c = s.core || [N >> 1, N >> 1];
      const i0 = clamp(c[0] - (L >> 1), 0, N - L), j0 = clamp(c[1] - (L >> 1), 0, N - L);
      return { i0, j0, i1: i0 + L - 1, j1: j0 + L - 1 };
    }
    has(tool) { return this.s.tools.includes(tool); }
    log(t, k) { const s = this.s; s.logN = (s.logN || 0) + 1; s.log.push({ r: s.round, t, k: k || '', n: s.logN }); if (s.log.length > 80) s.log.shift(); }
    approve(n, why) {
      const s = this.s;
      s.approval = clamp(s.approval + n, 0, 100);
      if (why) this.log(why + ' (approval ' + (n > 0 ? '+' : '') + Math.round(n) + ')', n >= 0 ? 'good' : 'bad');
    }

    /* ---------- map ---------- */
    idx(i, j) { return i + j * this.s.N; }
    inb(i, j) { return i >= 0 && j >= 0 && i < this.s.N && j < this.s.N; }
    T(i, j) { return this.inb(i, j) ? this.s.tiles[this.idx(i, j)] : null; }
    around(i, j, r, w) {
      // tiles within r of a w x w footprint at (i,j), footprint excluded
      w = w || 1; const out = [];
      for (let y = j - r; y < j + w + r; y++) for (let x = i - r; x < i + w + r; x++) {
        if (!this.inb(x, y)) continue;
        if (x >= i && x < i + w && y >= j && y < j + w) continue;
        out.push([x, y]);
      }
      return out;
    }
    homes() { const out = []; const N = this.s.N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = this.T(i, j).o; if (o && o.k === 'home') out.push([i, j]); } return out; }
    // A home that has grown into apartments holds several households. Tax, services and housing points count households.
    unitsAt(i, j) { const t = this.T(i, j); return t && t.o && t.o.k === 'home' ? t.o.u || 1 : 0; }
    units() { let n = 0; for (const [i, j] of this.homes()) n += this.unitsAt(i, j); return n; }
    // how many of the eight tiles round a home are built on
    hemmed(i, j) { return this.around(i, j, 1, 1).filter(([x, y]) => this.T(x, y).o).length; }
    // how tall a tile stands, in floors: a home is as tall as its households, a public building counts as a couple
    floorsAt(i, j) { const t = this.T(i, j); return !t || !t.o ? 0 : t.o.k === 'home' ? t.o.u || 1 : FC.APARTMENTS.civic; }
    // What a home needs for its next floor, and what it has. The taller it gets, the more of its neighbours must be nearly as tall.
    rise(i, j) {
      const A = FC.APARTMENTS, u = this.unitsAt(i, j); if (!u) return null;
      if (u >= A.max) return { floors: u, top: true, ok: false, chance: 0 };
      const to = u + 1, st = A.steps[to], nb = this.around(i, j, 1, 1), built = nb.filter(([x, y]) => this.T(x, y).o).length, tall = nb.filter(([x, y]) => this.floorsAt(x, y) >= to - 1).length;
      const transit = this.around(i, j, 2, 1).some(([x, y]) => this.typeAt(x, y) === 'transit'), ok = built >= st.built && tall >= st.tall;
      return { floors: u, to, built, tall, needBuilt: st.built, needTall: st.tall, transit, ok, chance: ok ? (this.riseChance() + (transit ? A.transit : 0)) * st.odds : 0 };
    }
    canRise(i, j) { const r = this.rise(i, j); return !!(r && r.ok); }
    riseChance() { return this.growthChance() * FC.APARTMENTS.share; } // for a second floor, before transit
    bById(id) { return this.s.buildings.find((b) => b.id === id); }
    bAt(i, j) { const t = this.T(i, j); return t && t.o && t.o.k === 'b' ? this.bById(t.o.id) : null; }
    count(type) { return this.s.buildings.filter((b) => b.type === type).length; }

    init(opts) {
      const diff = opts.diff || 'easy';
      const d = FC.DIFFS[diff];
      const seed = (opts.seed != null ? opts.seed : Math.floor(Math.random() * 2147483647)) | 0;
      const city = opts.city && FC.CITIES[opts.city] ? opts.city : null, C = city ? FC.CITIES[city] : null;
      const N = C ? C.map.length : d.size;
      this.s = {
        v: 3, diff, city, seed, rng: seed, town: '', round: 0, phase: 'offer', cash: d.cash, approval: d.approval,
        rating: 2, ratingForce: null, market: FC.RATE0, marketPrev: FC.RATE0, N, land: C ? C.start : d.start, core: null, coast: false, termsWon: 0, tiles: [], buildings: [], bonds: [], roads: [], nextId: 1,
        note: 0, noteStreak: 0, tools: [], ords: Object.assign({}, C && C.ords), ordChoices: null, level: 0, rainyUsed: false, cabArmed: false, pensionLeft: 0,
        demand: null, offers: [], pending: null, buildsThisRound: 0, dice: [], ledger: null, shortfall: 0,
        fx: { recession: 0, servicesAdd: 0, factoryIn: 0, grant: null },
        event: null, election: null, toolChoices: null, shortfalls: [], restructuredAt: null,
        aidLeft: d.aid, restructLeft: d.restructures, log: [], recap: [],
        stats: { interest: 0, principal: 0, built: 0, spent: 0, peakDebt: 0 }, over: null, recent: [],
        anim: { grown: [], lost: [], paidOff: [], built: [], annexed: [] }, forcedRecession: null, river: [],
      };
      this.s.town = C ? C.name : this.pick(FC.TOWNS);
      if (diff === 'medium') this.s.forcedRecession = 9 + this.ri(6);
      this.makeMap();
      this.s.level = this.townLevel();
      this.startRound();
    }

    makeMap() {
      const s = this.s, d = this.d, N = s.N, C = this.C; let hall; const parks = [];
      if (C) {
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const ch = C.map[j][i];
          s.tiles.push({ t: ch === '~' ? 'w' : ch === '_' ? 'o' : 'g', c: ch === 'b', o: null, x: false });
          if (ch === 'H') hall = [i, j]; else if (ch === 'p') parks.push([i, j]);
        }
        s.core = hall;
      } else {
        s.core = [N >> 1, N >> 1];
        const w = this.win();
        for (let k = 0; k < N * N; k++) s.tiles.push({ t: 'g', c: false, o: null, x: false });
        let col = w.i1 + 1;
        if (d.river) {
          col = w.i1 - 1; let x = col;
          for (let j = 0; j < N; j++) {
            if (j > 0 && this.rnd() < 0.45) { const nx = clamp(x + (this.rnd() < 0.5 ? -1 : 1), col - 1, col + 1); if (nx !== x) this.T(x, j).t = 'w'; x = nx; } // bends stay joined edge to edge
            this.T(x, j).t = 'w'; s.river.push(x);
          }
        }
        if (d.coast) for (let i = 0; i < N; i++) { const t = this.T(i, N - 1); if (t.t === 'g') t.c = true; }
        const span = (d.river ? col - 1 : w.i1) - w.i0 + 1;
        hall = [w.i0 + Math.max(1, Math.floor(span / 2) - 1), w.j0 + Math.floor(s.land / 2) - 1];
      }
      const w = this.win();
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const t = this.T(i, j); t.x = t.t === 'g' && (i < w.i0 || i > w.i1 || j < w.j0 || j > w.j1); }
      s.coast = s.tiles.some((t) => t.c);
      s.hall = hall; this.T(hall[0], hall[1]).o = { k: 'hall', r: this.connect(hall[0], hall[1], 1, 0) };
      const want = d.homes + ((C && C.homes) || 0); let placed = 0, guard = 0;
      while (placed < want && guard++ < 1500) {
        const r = guard > 900 ? 3 : placed < 4 && guard < 300 ? 1 : 2;
        const i = hall[0] + this.ri(2 * r + 1) - r, j = hall[1] + this.ri(2 * r + 1) - r;
        const t = this.T(i, j);
        if (!t || t.t !== 'g' || t.o || t.c || t.x) continue;
        t.o = { k: 'home', v: this.ri(3), r: this.connect(i, j, 1) }; placed++;
      }
      // parks that were there before you were: paid for long ago
      const ap = s.approval;
      for (const [i, j] of parks) this.addBuilding('park', i, j, 0, 0, true);
      s.approval = ap; s.anim.built = []; s.log = [];
    }
    annex() {
      const s = this.s; if (s.land >= s.N) return false;
      s.land = Math.min(s.N, s.land + 2); const w = this.win(); s.anim.annexed = [];
      for (let j = w.j0; j <= w.j1; j++) for (let i = w.i0; i <= w.i1; i++) { const t = this.T(i, j); if (t.x) { t.x = false; s.anim.annexed.push([i, j]); } }
      this.log('The town annexed a ring of new land.', 'good'); return true;
    }

    /* ---------- streets: laid along tile edges so that every lot fronts one ---------- */
    // an edge is its first corner's id times 2, plus 1 if it runs along j. A corner's id is i + j * (N + 1).
    edge(i, j, alongJ) { return (i + j * (this.s.N + 1)) * 2 + (alongJ ? 1 : 0); }
    sideEdges(i, j, w, dir) { // dir: 0 the +i side, 1 the +j side, 2 the -i side, 3 the -j side
      const out = []; for (let k = 0; k < w; k++) out.push(dir === 0 ? this.edge(i + w, j + k, 1) : dir === 1 ? this.edge(i + k, j + w, 0) : dir === 2 ? this.edge(i, j + k, 1) : this.edge(i + k, j, 0)); return out;
    }
    edgeTiles(e) { const V = this.s.N + 1, v = e >> 1, i = v % V, j = (v - i) / V; return e & 1 ? [this.T(i - 1, j), this.T(i, j)] : [this.T(i, j - 1), this.T(i, j)]; }
    edgeCost(e) { // 0 means no street can run here
      const [A, Bt] = this.edgeTiles(e); if (!A && !Bt) return 0;
      if (A && Bt && A.o && Bt.o && A.o.k === 'b' && Bt.o.k === 'b' && A.o.id === Bt.o.id) return 0;
      const land = (t) => t && t.t === 'g', open = (t) => land(t) && !t.x;
      if (open(A) || open(Bt)) return 1;
      if (land(A) || land(Bt)) return 3;
      if ((A && A.t === 'o') || (Bt && Bt.t === 'o')) return 4;
      return 6; // open water: a bridge
    }
    isBridge(e) { const [A, Bt] = this.edgeTiles(e); return !(A && A.t !== 'w') && !(Bt && Bt.t !== 'w'); }
    frontage(i, j, w) { // which side of a lot already has a street: the default way for a door to face
      const set = new Set(this.s.roads || []);
      for (const d of [0, 1, 3, 2]) if (this.sideEdges(i, j, w || 1, d).some((e) => set.has(e))) return d;
      return 0;
    }
    connect(i, j, w, prefer) {
      const s = this.s, N = s.N, V = N + 1; w = w || 1; s.roads = s.roads || [];
      const set = new Set(s.roads), ends = (e) => { const v = e >> 1; return [v, e & 1 ? v + V : v + 1]; };
      const net = new Set(); for (const e of set) for (const v of ends(e)) net.add(v);
      const add = (e) => { if (!set.has(e)) { set.add(e); s.roads.push(e); } };
      const sides = [0, 1, 2, 3].map((d) => this.sideEdges(i, j, w, d));
      const order = prefer != null ? [prefer] : [0, 1, 3, 2];
      let side = prefer != null ? prefer : order.find((d) => sides[d].some((e) => set.has(e)));
      if (!net.size) { side = side == null ? 0 : side; for (const d of [0, 1, 2, 3]) sides[d].forEach(add); return side; }
      const from = []; for (const d of side != null ? [side] : [0, 1, 2, 3]) for (const e of sides[d]) for (const v of ends(e)) if (!from.includes(v)) from.push(v);
      let v0 = from.find((v) => net.has(v));
      if (v0 == null) {
        // cheapest walk along edges from this lot to the street network
        const dist = new Float64Array(V * V).fill(1e9), via = new Int32Array(V * V).fill(-1), done = new Uint8Array(V * V);
        for (const v of from) dist[v] = 0;
        let hit = -1;
        for (;;) {
          let u = -1, best = 1e9; for (let k = 0; k < V * V; k++) if (!done[k] && dist[k] < best) { best = dist[k]; u = k; }
          if (u < 0) break; if (net.has(u)) { hit = u; break; } done[u] = 1;
          const ui = u % V, uj = (u - ui) / V;
          const step = (v, e) => { const c = this.edgeCost(e); if (c && dist[u] + c < dist[v]) { dist[v] = dist[u] + c; via[v] = e; } };
          if (ui < N) step(u + 1, u * 2); if (ui > 0) step(u - 1, (u - 1) * 2);
          if (uj < N) step(u + V, u * 2 + 1); if (uj > 0) step(u - V, (u - V) * 2 + 1);
        }
        let u = hit; v0 = hit;
        while (u >= 0 && via[u] >= 0) { const e = via[u]; add(e); const [a, b] = ends(e); u = a === u ? b : a; v0 = u; }
      }
      if (side == null) side = [0, 1, 3, 2].find((d) => sides[d].some((e) => ends(e).includes(v0)));
      if (side == null) side = 0;
      for (const d of [0, 1, 2, 3]) sides[d].forEach(add); // a street on every side of the lot: a town of blocks
      return side;
    }
    roadsView() { const V = this.s.N + 1; return (this.s.roads || []).map((e) => { const v = e >> 1, i = v % V; return { i, j: (v - i) / V, alongJ: e & 1, bridge: this.isBridge(e) }; }); }

    /* ---------- round start ---------- */
    startRound() {
      const s = this.s, d = this.d;
      s.round++; s.buildsThisRound = 0; s.dice = []; s.ledger = null; s.event = null; s.pending = null; s.shortfall = 0;
      if (s.round > 1) {
        s.marketPrev = s.market;
        let step = (this.rnd() * 2 - 1) * d.rateVol + (FC.RATE0 - s.market) * 0.08;
        if (d.key === 'hard' && this.rnd() < 0.08) step += 1.2;
        s.market = clamp(Math.round((s.market + step) * 20) / 20, d.rateMin, d.rateMax);
      }
      if ((s.round - 1) % 4 === 0) s.rainyUsed = false;
      if (s.fx.factoryIn > 0) { s.fx.factoryIn--; if (s.fx.factoryIn === 0) this.addFactory(); }
      if (s.fx.grant && s.round > s.fx.grant.until) { s.fx.grant = null; this.log('The federal grant lapsed unused.', 'bad'); }
      for (const b of s.bonds) if (b.cab && s.round >= b.cab.until) {
        b.out = Math.round(b.principal * FC.CAB.mult); b.per = Math.max(1, Math.round(b.out / b.yearsLeft)); b.cab = null;
        this.log('The capital appreciation bond on the ' + B[b.type].name + ' woke up owing ' + fmt(b.out) + '.', 'bad');
      }
      if (!s.demand && s.round % 2 === 1) this.newDemand();
      this.makeOffers();
      s.phase = 'offer';
    }

    newDemand() {
      const s = this.s;
      let pool = FC.DEMANDABLE.filter((t) => this.count(t) === 0 && this.offerable(t));
      if (!pool.length) pool = FC.DEMANDABLE.filter((t) => this.offerable(t));
      if (!pool.length) return;
      s.demand = { type: this.pick(pool), due: s.round + 3 };
      this.log('Citizens are asking for ' + FC.an(B[s.demand.type].name.toLowerCase()) + ' by round ' + s.demand.due + '.', 'ask');
    }

    cost(type) { return Math.round(B[type].cost * Math.pow(FC.INFLATION, this.s.round - 1) * Math.max(0.7, 1 - 0.03 * this.ord('matching')) * ((this.C && this.C.cost) || 1)); }

    offerable(type) {
      const def = B[type], d = this.d;
      if (def.kind === 'event') return false;
      if (this.count(type) >= (def.unique ? 1 : (def.max || 99) + Math.floor(this.s.termsWon / 2))) return false; // limits loosen as the town grows
      if (def.coastOnly && !this.s.coast) return false;
      if (type === 'stadium' && this.s.round < 3) return false;
      return this.validTiles(type).length > 0;
    }

    makeOffers() {
      const s = this.s; const out = [];
      const take = (t, extra) => { if (t && !out.some((o) => o.type === t)) { const c = this.cost(t); out.push(Object.assign({ type: t, cost: c, list: c }, extra || {})); } };
      const core = FC.CORE.filter((t) => this.offerable(t));
      const odd = FC.ODD.filter((t) => this.offerable(t));
      const wpick = (arr) => {
        const w = arr.map((t) => (t === 'stadium' ? 0.45 : t === 'seawall' ? 0.6 : 1));
        let r = this.rnd() * w.reduce((a, b) => a + b, 0);
        for (let k = 0; k < arr.length; k++) { r -= w[k]; if (r <= 0) return arr[k]; }
        return arr[arr.length - 1];
      };
      if (s.demand && this.offerable(s.demand.type)) take(s.demand.type, { demand: true });
      let guard = 0;
      while (out.length < 2 && core.length > out.length && guard++ < 40) take(wpick(core));
      if (odd.length && this.rnd() < 0.6) take(this.pick(odd));
      guard = 0;
      while (out.length < 3 && guard++ < 60) {
        const pool = core.concat(odd).filter((t) => !out.some((o) => o.type === t));
        if (!pool.length) break; take(wpick(pool));
      }
      if (this.has('grants') && out.length) { const o = this.pick(out); o.grant = true; o.cost = Math.round(o.cost * 0.75); }
      if (s.fx.grant) for (const o of out) if (FC.GRANT_TYPES.includes(o.type)) { o.fed = true; o.cost = Math.max(0, o.cost - s.fx.grant.amount); }
      s.offers = out;
    }

    /* ---------- placing ---------- */
    canPlace(type, i, j) {
      const def = B[type], w = def.size || 1;
      for (let y = j; y < j + w; y++) for (let x = i; x < i + w; x++) {
        const t = this.T(x, y);
        if (!t || t.t !== 'g' || t.o || t.x) return false;
        if (def.coastOnly && !t.c) return false;
      }
      return true;
    }
    validTiles(type) { const out = []; const N = this.s.N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (this.canPlace(type, i, j)) out.push([i, j]); return out; }
    isHome(i, j) { const t = this.T(i, j); return !!(t && t.o && t.o.k === 'home'); }
    typeAt(i, j) { const b = this.bAt(i, j); return b ? b.type : null; }

    preview(type, i, j) {
      const def = B[type], w = def.size || 1;
      const adj = this.around(i, j, 1, w);
      const homes = adj.filter(([x, y]) => this.isHome(x, y));
      const out = { tiles: [], lines: [] };
      const mark = (list, kind) => list.forEach(([x, y]) => out.tiles.push({ i: x, j: y, kind }));
      if (type === 'school') {
        const lib = adj.some(([x, y]) => this.typeAt(x, y) === 'library');
        mark(homes, 'good'); out.lines.push(homes.length ? '+' + fmt(homes.length * (lib ? 2 : 1)) + ' a round from ' + homes.length + ' home' + (homes.length > 1 ? 's' : '') + ' beside it' : 'No homes beside it yet');
      } else if (type === 'park') {
        mark(homes, 'good'); out.lines.push('Approval +' + (2 + Math.min(4, homes.length)) + ' on opening');
      } else if (type === 'stadium') {
        mark(homes, 'bad'); out.lines.push('Approval +' + (def.approve - Math.min(4, homes.length)) + ' on opening' + (homes.length ? ' (' + Math.min(4, homes.length) + ' unhappy neighbours)' : ''));
        if (adj.some(([x, y]) => this.typeAt(x, y) === 'market')) out.lines.push('The farmers market beside it will roll +1');
      } else if (type === 'library') {
        const sch = adj.filter(([x, y]) => this.typeAt(x, y) === 'school'); mark(sch, 'good');
        out.lines.push(sch.length ? 'Doubles the bonus of the school it touches' : 'No school beside it yet');
      } else if (type === 'fire') {
        const cov = this.around(i, j, 3, 1).filter(([x, y]) => this.isHome(x, y)); mark(cov, 'good');
        out.lines.push('Protects ' + cov.length + ' home' + (cov.length === 1 ? '' : 's') + ' from fire');
      } else if (type === 'golf') {
        mark(homes, 'good'); out.lines.push(homes.length ? '+' + fmt(homes.length) + ' a round from homes beside it' : 'No homes beside it yet');
      } else if (type === 'market') {
        const st = adj.some(([x, y]) => this.typeAt(x, y) === 'stadium');
        out.lines.push(st ? 'Rolls +1 beside the stadium' : 'Would roll +1 beside a stadium');
      } else if (type === 'seawall') {
        const cov = this.around(i, j, 2, 1).filter(([x, y]) => this.T(x, y).c); mark(cov, 'good');
        out.lines.push('Shields ' + (cov.length + 1) + ' coast tiles from floods');
      }
      return out;
    }

    chooseOffer(k) {
      const s = this.s; if (s.phase !== 'offer') return false;
      const o = s.offers[k]; if (!o || !this.validTiles(o.type).length) return false;
      s.pending = { type: o.type, cost: o.cost, k, i: -1, j: -1, rot: null, fed: !!o.fed };
      s.phase = 'place'; return true;
    }
    cancelPending() { const s = this.s; if (s.phase === 'place' || s.phase === 'finance') { s.pending = null; s.phase = 'offer'; } }
    pass() { const s = this.s; if (s.phase !== 'offer') return false; s.pending = null; s.phase = 'roll'; return true; }
    place(i, j) {
      const s = this.s; if (s.phase !== 'place' || !this.canPlace(s.pending.type, i, j)) return false;
      const p = s.pending; p.i = i; p.j = j; if (p.rot == null) p.rot = this.frontage(i, j, B[p.type].size || 1); s.phase = 'finance'; return true;
    }
    // turn the building that is being placed: a quarter turn at a time
    rotatePending(dir) {
      const s = this.s, p = s.pending; if (!p || (s.phase !== 'place' && s.phase !== 'finance')) return false;
      const cur = p.rot != null ? p.rot : p.i >= 0 ? this.frontage(p.i, p.j, B[p.type].size || 1) : 0;
      p.rot = (cur + (dir || 1) + 4) & 3; return true;
    }
    replace() { const s = this.s; if (s.phase === 'finance') { s.phase = 'place'; } }

    /* ---------- borrowing ---------- */
    effRating() { const s = this.s; let r = s.rating; if (s.ratingForce && s.round <= s.ratingForce.until) r = Math.max(r, s.ratingForce.idx); return r; }
    bondRate(type, term) {
      const s = this.s; let idx = this.effRating(); if (this.has('insurance')) idx = Math.max(0, idx - 1);
      let r = s.market + FC.SPREADS[idx] + FC.TERM_PREMIUM * term;
      if (this.has('srf') && FC.SRF_TYPES.includes(type)) r -= 1;
      r -= 0.1 * this.ord('outreach');
      return Math.max(1, Math.round(r * 100) / 100);
    }
    quote(type, cost, term) {
      const def = B[type]; term = clamp(Math.round(term), 2, def.life);
      const rate = this.bondRate(type, term), per = Math.max(1, Math.round(cost / term));
      const cab = this.s.cabArmed;
      let out = cab ? Math.round(cost * FC.CAB.mult) : cost, total = 0; const p2 = cab ? Math.max(1, Math.round(out / term)) : per;
      for (let y = 0; y < term && out > 0; y++) { total += 2 * Math.max(1, Math.round((out * rate) / 200)); out -= Math.min(out, p2); }
      if (cab) total += Math.round(cost * (FC.CAB.mult - 1));
      return { term, rate, per: p2, interest1: cab ? 0 : Math.max(1, Math.round((cost * rate) / 200)), total, shadow: term / FC.SHADOW_YEARS, cab };
    }

    addBuilding(type, i, j, cost, rot, old) {
      const s = this.s, def = B[type], w = def.size || 1;
      const b = { id: s.nextId++, type, i, j, w, rot: 0, round: s.round, cost, bond: null, die: null, viral: false };
      if (def.die) {
        b.die = Object.assign({}, def.die);
        if (this.d.rosy && def.kind !== 'event' && this.rnd() < this.d.rosy) {
          const smaller = { 12: 8, 6: 4, 4: 3 }[b.die.sides];
          if (smaller) { b.die.claimed = b.die.sides; b.die.sides = smaller; b.die.revealed = false; }
        }
      }
      for (let y = j; y < j + w; y++) for (let x = i; x < i + w; x++) this.T(x, y).o = { k: 'b', id: b.id };
      s.buildings.push(b); s.anim.built.push(b.id);
      if (old) return b; // it was here before the run began: no street, no ribbon
      b.rot = this.connect(i, j, w, rot);
      const homes = this.around(i, j, 1, w).filter(([x, y]) => this.isHome(x, y)).length;
      let ap = def.approve + (def.approve > 0 ? this.ord('ribbon') : 0);
      if (type === 'park') ap += Math.min(4, homes);
      if (type === 'stadium') ap -= Math.min(4, homes);
      if (ap) this.approve(ap, def.name + ' opened');
      this.checkLevel();
      return b;
    }
    addFactory() {
      const s = this.s; const c = this.validTiles('factory');
      const edge = c.filter(([i, j]) => this.around(i, j, 1, 1).some(([x, y]) => this.T(x, y).o));
      const spot = edge.length ? this.pick(edge) : c.length ? this.pick(c) : null;
      if (spot) this.addBuilding('factory', spot[0], spot[1], 0);
      else s.buildings.push({ id: s.nextId++, type: 'factory', i: -1, j: -1, w: 1, round: s.round, cost: 0, bond: null, die: Object.assign({}, B.factory.die), viral: false });
      this.log('The MegaCorp plant opened. It adds a die every round.', 'good');
    }

    finance(mode, term) {
      const s = this.s, p = s.pending; if (s.phase !== 'finance' || !p) return null;
      const def = B[p.type];
      if (mode === 'cash') { if (s.cash < p.cost) return null; s.cash -= p.cost; }
      if (mode === 'bond' && p.cost > this.debtRoom()) return null;
      const b = this.addBuilding(p.type, p.i, p.j, p.cost, p.rot);
      if (mode === 'bond' && p.cost > 0) {
        term = clamp(Math.round(term), 2, def.life);
        const bond = { id: s.nextId++, bid: b.id, type: p.type, principal: p.cost, out: p.cost, rate: this.bondRate(p.type, term), term, yearsLeft: term, issued: s.round, per: Math.max(1, Math.round(p.cost / term)), refiAt: s.round, cab: null, series: s.stats.built + 1 };
        if (s.cabArmed) { bond.cab = { until: s.round + FC.CAB.rounds }; s.cabArmed = false; }
        s.bonds.push(bond); b.bond = bond.id;
        this.log('Issued ' + fmt(p.cost) + ' of ' + def.name.toLowerCase() + ' bonds at ' + bond.rate.toFixed(2) + '% for ' + term + ' years.', 'bond');
      } else this.log('Paid ' + fmt(p.cost) + ' cash for the ' + def.name.toLowerCase() + '.', 'bond');
      s.stats.built++; s.stats.spent += p.cost; s.buildsThisRound++;
      if (p.fed) s.fx.grant = null;
      if (s.demand && s.demand.type === p.type) { s.demand = null; this.approve(4, 'Citizens got what they asked for'); }
      s.offers.splice(p.k, 1); s.pending = null;
      s.phase = this.has('cranes') && s.buildsThisRound < 2 && s.offers.length ? 'offer' : 'roll';
      this.trackDebt();
      return b;
    }
    trackDebt() { const s = this.s; s.stats.peakDebt = Math.max(s.stats.peakDebt, this.debt()); }
    debt() { return this.s.bonds.reduce((a, b) => a + b.out, 0); }
    debtLimit() { return Math.round((this.annualIncome() * FC.DEBT_LIMIT) / 5) * 5; }
    debtRoom() { return Math.max(0, this.debtLimit() - this.debt()); }

    refiQuote(id) {
      const s = this.s, b = s.bonds.find((x) => x.id === id); if (!b || b.cab) return null;
      const free = this.has('refi');
      const rate = this.bondRate(b.type, b.yearsLeft);
      const fee = free ? 0 : Math.max(1, Math.ceil(b.out * 0.01));
      const wait = free ? 0 : Math.max(0, 4 - (s.round - b.refiAt));
      const saving = Math.max(0, Math.round((b.out * (b.rate - rate)) / 200));
      return { rate, fee, wait, saving, ok: wait === 0 && rate < b.rate - 0.001 && s.cash >= fee && ['offer', 'place', 'finance', 'roll'].includes(s.phase) };
    }
    refinance(id) {
      const s = this.s, b = s.bonds.find((x) => x.id === id), q = this.refiQuote(id); if (!q || !q.ok) return false;
      this.log('Refinanced the ' + B[b.type].name.toLowerCase() + ' bonds from ' + b.rate.toFixed(2) + '% to ' + q.rate.toFixed(2) + '%.', 'good');
      s.cash -= q.fee; b.rate = q.rate; b.refiAt = s.round; return true;
    }

    /* ---------- income ---------- */
    homeBonus(i, j) {
      let v = 0, school = 0, golf = false;
      for (const [x, y] of this.around(i, j, 1, 1)) {
        const b = this.bAt(x, y); if (!b) continue;
        if (b.type === 'school') { const lib = this.around(b.i, b.j, 1, 1).some(([p, q]) => this.typeAt(p, q) === 'library'); school = Math.max(school, lib ? 2 : 1); }
        if (b.type === 'golf') golf = true;
      }
      v += school + (golf ? 1 : 0); return v;
    }
    taxIncome(season) {
      let t = 0; for (const [i, j] of this.homes()) t += (FC.HOME_TAX[season] + this.homeBonus(i, j)) * this.unitsAt(i, j);
      return Math.round(t * (1 + (this.has('assessor') ? 0.1 : 0) + 0.03 * this.ord('reassess')));
    }
    diceFor(season) {
      const out = [{ key: 'main', name: 'Main Street', sides: 6, pip: 4, off: 0, plus: season === 'S' ? this.ord('shoplocal') : 0, soft: true }];
      for (const b of this.s.buildings) {
        if (!b.die || (b.die.season !== 'B' && b.die.season !== season)) continue;
        let plus = 0;
        if (b.type !== 'factory' && this.has('tourism')) plus++;
        if (b.type === 'market' && this.around(b.i, b.j, 1, 1).some(([x, y]) => this.typeAt(x, y) === 'stadium')) plus++;
        out.push({ key: 'b' + b.id, bid: b.id, type: b.type, name: B[b.type].name, sides: b.die.sides, claimed: b.die.revealed === false ? b.die.claimed : 0, pip: b.die.pip * (b.viral ? 2 : 1), off: b.die.off || 0, plus, soft: b.type !== 'factory' });
      }
      for (let k = 0, n = this.townLevel(); k < n; k++) out.push({ key: 'civic' + k, type: 'civic', name: 'Civic die', sides: FC.CIVIC_DIE.sides, pip: FC.CIVIC_DIE.pip, off: 0, plus: 0, soft: true });
      return out;
    }
    rollDie(sides) {
      const one = () => 1 + this.ri(sides), mid = (sides + 1) / 2, sw = this.d.swing;
      if (sw === 'normal') return one();
      const a = one(), b = one(), da = Math.abs(a - mid), db = Math.abs(b - mid);
      if (sw === 'narrow') return da < db ? a : db < da ? b : Math.max(a, b);
      return da > db ? a : db > da ? b : a;
    }
    dieRange(dd) {
      const rec = this.s.fx.recession > 0 && dd.soft; const f = (v) => { v = Math.max(0, v - dd.off + dd.plus); return (rec ? Math.floor(v / 2) : v) * dd.pip; };
      const shown = dd.claimed || dd.sides;
      return { min: f(1), max: f(shown), exp: (f(1) + f(shown)) / 2 };
    }
    extraIncome() { return (this.s.pensionLeft > 0 ? FC.PENSION.income : 0) + this.ord('meters'); }
    districts() {
      const d = { P: this.ord('garden'), S: this.ord('watch'), C: 1 + this.ord('popups'), H: Math.floor(this.units() / FC.HOMES_PER_POINT) + this.ord('wagon') };
      for (const b of this.s.buildings) { const p = B[b.type].pts; if (p) for (const k in p) d[k] += p[k]; }
      return d;
    }
    townLevel() { const d = this.districts(); return Math.min(d.P, d.S, d.C, d.H, FC.LEVELS.length - 1); }
    checkLevel() {
      const s = this.s, lv = this.townLevel(); if (lv === s.level) return;
      if (lv > (s.level || 0)) this.log('Town level ' + lv + ': a civic die joins every round.', 'good'); else this.log('Town level fell to ' + lv + ': a civic die is gone.', 'bad');
      s.level = lv;
    }
    endSeason() { const s = this.s; if (s.phase === 'offer') this.pass(); return s.phase === 'roll' ? this.roll() : false; }
    roll() {
      const s = this.s; if (s.phase !== 'roll') return false;
      const season = this.season(), rec = s.fx.recession > 0; let sum = 0;
      s.dice = this.diceFor(season).map((dd) => {
        const roll = this.rollDie(dd.sides); let v = Math.max(0, roll - dd.off + dd.plus);
        if (rec && dd.soft) v = Math.floor(v / 2);
        const amount = v * dd.pip; sum += amount;
        const r = { key: dd.key, type: dd.type || 'main', name: dd.name, sides: dd.sides, roll, value: v, amount, halved: rec && dd.soft };
        if (dd.claimed) { const b = this.bById(dd.bid); b.die.revealed = true; r.rosy = dd.claimed; this.log('The ' + dd.name.toLowerCase() + ' forecast was rosy: promised a ' + dd.claimed + '-sided die, delivered a ' + dd.sides + '.', 'bad'); }
        return r;
      });
      const tax = this.taxIncome(season), other = this.extraIncome();
      s.ledger = { tax, dice: sum, other, income: tax + sum + other, season };
      s.phase = 'reckon'; return true;
    }

    /* ---------- reckoning ---------- */
    services() {
      const s = this.s; let v = this.d.servicesBase + Math.floor(this.units() * FC.HOME_COST) + s.fx.servicesAdd;
      for (const b of s.buildings) v += B[b.type].upkeep || 0; return Math.max(0, v - this.ord('bulk'));
    }
    bondDue(b, winter) {
      const s = this.s; if (b.cab || b.issued === s.round) return { i: 0, p: 0 };
      const i = Math.max(1, Math.round((b.out * b.rate) / 200));
      const p = winter ? (b.yearsLeft <= 1 ? b.out : Math.min(b.out, b.per)) : 0;
      return { i, p };
    }
    due() {
      const s = this.s, W = this.season() === 'W'; let interest = 0, principal = 0; const bonds = [];
      for (const b of s.bonds) { const x = this.bondDue(b, W); interest += x.i; principal += x.p; bonds.push({ id: b.id, i: x.i, p: x.p }); }
      const services = this.services();
      return { services, interest, principal, note: s.note, total: services + interest + principal + s.note, bonds };
    }
    reckon() {
      const s = this.s; if (s.phase !== 'reckon') return false;
      const due = this.due(), W = this.season() === 'W', L = s.ledger;
      L.due = due; L.cashBefore = s.cash;
      s.cash += L.income - due.total;
      s.stats.interest += due.interest; s.stats.principal += due.principal;
      for (const x of due.bonds) { const b = s.bonds.find((q) => q.id === x.id); b.out -= x.p; if (W && x.p > 0) b.yearsLeft = Math.max(0, b.yearsLeft - 1); }
      const done = s.bonds.filter((b) => b.out <= 0);
      for (const b of done) { const bl = this.bById(b.bid); if (bl) bl.bond = null; s.anim.paidOff.push(b.bid); this.log('The ' + B[b.type].name.toLowerCase() + ' bonds are paid off. Its shadow is gone.', 'good'); }
      s.bonds = s.bonds.filter((b) => b.out > 0);
      if (s.note > 0) { s.note = 0; } else s.noteStreak = 0;
      L.net = L.income - due.total; L.covered = 0;
      if (s.cash < 0) {
        let short = -s.cash;
        if (this.has('rainy') && !s.rainyUsed) { const c = Math.min(short, FC.RAINY_AMOUNT); short -= c; s.rainyUsed = true; L.covered = c; this.log('The rainy-day fund covered ' + fmt(c) + '.', 'good'); }
        s.cash = 0;
        if (short > 0) { s.shortfall = short; L.short = short; s.phase = 'shortfall'; return true; }
      }
      s.phase = 'summary'; return true;
    }
    cureOptions() {
      const s = this.s, short = s.shortfall;
      const cut = 3 * Math.ceil(short / 10), fee = 10 + 10 * s.noteStreak;
      let miss;
      if (s.aidLeft > 0) miss = { label: 'Ask the state for aid', note: 'One time only. Approval -5' };
      else if (s.restructLeft > 0) miss = { label: 'Miss the payment and restructure', note: 'One time only. Every bond stretches 5 years, rating falls to BB, approval -12' };
      else miss = { label: 'Miss the payment', note: 'The town defaults and the run ends' };
      return {
        short,
        cut: { label: 'Cut services', note: 'Approval -' + cut, approval: cut },
        note: s.noteStreak >= 2 ? { label: 'Take an emergency note', note: 'No lender will roll the note a third time', disabled: true, owe: 0 } : { label: 'Take an emergency note', note: 'Repay ' + fmt(Math.ceil(short * (1 + fee / 100))) + ' next round. Hurts the rating', owe: Math.ceil(short * (1 + fee / 100)) },
        miss,
      };
    }
    cure(opt) {
      const s = this.s; if (s.phase !== 'shortfall') return false;
      const o = this.cureOptions();
      s.shortfalls.push(s.round); s.stats.short = (s.stats.short || 0) + o.short;
      if (opt === 'cut') this.approve(-o.cut.approval, 'Services were cut to cover ' + fmt(o.short));
      else if (opt === 'note') { if (o.note.disabled) { s.shortfalls.pop(); return false; } s.note = o.note.owe; s.noteStreak++; this.log('Took an emergency note. ' + fmt(s.note) + ' is due next round.', 'bad'); }
      else {
        if (s.aidLeft > 0) { s.aidLeft--; this.approve(-5, 'The state covered a missed payment'); }
        else if (s.restructLeft > 0) {
          s.restructLeft--; s.restructuredAt = s.round; s.ratingForce = { idx: 4, until: s.round + 8 }; s.rating = 4;
          for (const b of s.bonds) { b.yearsLeft += 5; b.per = Math.max(1, Math.ceil(b.out / b.yearsLeft)); }
          this.approve(-12, 'The town restructured its debt');
        } else { s.shortfall = 0; return this.finish('default'); }
      }
      s.shortfall = 0; s.phase = 'summary'; return true;
    }

    /* ---------- events ---------- */
    proceed() {
      const s = this.s; if (s.phase !== 'summary') return false;
      const ev = this.drawEvent();
      if (ev) { s.event = ev; s.phase = 'event'; } else this.endRound();
      return true;
    }
    drawEvent() {
      const s = this.s, d = this.d;
      if (s.forcedRecession && s.round >= s.forcedRecession && !s.fx.recession) { s.forcedRecession = null; return { id: 'recession', d: FC.EVENTS.recession.make(this) }; }
      if (s.round < 3 || this.rnd() > this.eventChance()) return null;
      const pool = Object.keys(FC.EVENTS).filter((k) => !s.recent.includes(k) && (!FC.EVENTS[k].ok || FC.EVENTS[k].ok(this)));
      if (!pool.length) return null;
      let r = this.rnd() * pool.reduce((a, k) => a + FC.EVENTS[k].w, 0), id = pool[0];
      for (const k of pool) { r -= FC.EVENTS[k].w; if (r <= 0) { id = k; break; } }
      s.recent.push(id); if (s.recent.length > 3) s.recent.shift();
      const E = FC.EVENTS[id];
      return { id, d: E.make ? E.make(this) : {} };
    }
    eventView() {
      const s = this.s; if (!s.event) return null; const E = FC.EVENTS[s.event.id];
      return { id: s.event.id, title: E.title, text: E.text(this, s.event.d), choices: E.choices(this, s.event.d).map((c) => ({ label: c.label, note: c.note || '', disabled: !!c.disabled })) };
    }
    chooseEvent(k) {
      const s = this.s; if (s.phase !== 'event') return false;
      const E = FC.EVENTS[s.event.id], c = E.choices(this, s.event.d)[k]; if (!c || c.disabled) return false;
      c.apply(); s.event = null; this.endRound(); return true;
    }
    spend(v) { this.s.cash -= v; }

    /* ---------- round end ---------- */
    endRound() {
      const s = this.s, d = this.d; s.recap = [];
      const tw = s.buildings.find((b) => b.type === 'twine');
      if (tw && !tw.viral && this.season() === 'S' && this.rnd() < 1 / 6) { tw.viral = true; this.approve(2, 'The ball of twine went viral. Its die is doubled'); s.recap.push('The ball of twine went viral.'); }
      this.grow();
      const parks = Math.min(3, this.count('park'));
      s.approval = clamp(s.approval - this.slide() + 0.5 * parks, 0, 100);
      if (s.demand && s.round >= s.demand.due) { this.approve(-6, 'Citizens never got their ' + B[s.demand.type].name.toLowerCase()); s.recap.push('A citizen demand went unmet.'); s.demand = null; }
      this.reviewRating();
      if (s.fx.recession > 0) { s.fx.recession--; if (s.fx.recession === 0) { this.log('The recession is over.', 'good'); s.recap.push('The recession is over.'); } }
      if (s.pensionLeft > 0) { s.pensionLeft--; if (s.pensionLeft === 0) { s.fx.servicesAdd += FC.PENSION.after; this.log('The pension holiday is over. Services now cost ' + fmt(FC.PENSION.after) + ' more a round.', 'bad'); } }
      if (s.cash < 0) { // an event choice overdrew the account
        this.approve(-3 * Math.ceil(-s.cash / 10), 'Services were trimmed to pay for it'); s.cash = 0;
      }
      this.trackDebt();
      if (s.round % 4 === 0) {
        const ap = Math.round(s.approval), tg = this.target();
        s.election = { term: this.term(), target: tg, approval: ap, passed: ap > tg };
        s.phase = 'election';
      } else if (s.round % 4 === 2) {
        const pool = Object.keys(FC.ORDS), out = [];
        while (out.length < 3) out.push(pool.splice(this.ri(pool.length), 1)[0]);
        s.ordChoices = out; s.phase = 'ordinance';
      } else this.startRound();
    }
    chooseOrdinance(k) {
      const s = this.s; if (s.phase !== 'ordinance') return false;
      const key = k == null ? null : s.ordChoices[k];
      if (key) {
        s.ords = s.ords || {}; s.ords[key] = (s.ords[key] || 0) + 1;
        if (key === 'jar') s.cash += 5;
        if (key === 'fair') this.approve(2);
        this.log('The council passed an ordinance: ' + FC.ORDS[key].name + '.', 'good');
        this.checkLevel();
      }
      s.ordChoices = null; this.startRound(); return true;
    }
    grow() {
      const s = this.s; s.anim.grown = []; s.anim.lost = [];
      const p = this.growthChance(), rolls = this.growthRolls();
      for (let k = 0; k < rolls; k++) {
        if (this.rnd() >= p) continue;
        const c = []; const N = s.N;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const t = this.T(i, j); if (t.t !== 'g' || t.o || t.x) continue;
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const q = this.T(i + a, j + b); return q && q.o; })) c.push([i, j]);
        }
        if (!c.length) break;
        const [i, j] = this.pick(c); this.T(i, j).o = { k: 'home', v: this.ri(3), r: this.connect(i, j, 1) }; s.anim.grown.push([i, j]);
      }
      if (s.anim.grown.length) s.recap.push(s.anim.grown.length === 1 ? 'A new home went up.' : s.anim.grown.length + ' new homes went up.');
      // a home with neighbours on most sides has nowhere to go but up: it may add a floor, and a household with it
      s.anim.raised = []; const up = []; // decided against the town as it stood, so one round cannot stack two floors on a neighbour's new one
      for (const [i, j] of this.homes()) { const r = this.rise(i, j); if (r.ok && s.anim.grown.every(([a, b]) => a !== i || b !== j) && this.rnd() < r.chance) up.push([i, j]); }
      for (const [i, j] of up) { const o = this.T(i, j).o; o.u = (o.u || 1) + 1; s.anim.raised.push([i, j, o.u]); }
      if (s.anim.raised.length) s.recap.push(s.anim.raised.length === 1 ? (s.anim.raised[0][2] === 2 ? 'A crowded home grew into apartments.' : 'An apartment block added a floor.') : s.anim.raised.length + ' crowded homes added a floor.');
      const hs = this.homes();
      if (s.approval < 30 && hs.length > 3 && this.rnd() < (30 - s.approval) / 40) {
        const [i, j] = this.pick(hs), o = this.T(i, j).o;
        if ((o.u || 1) > 1) o.u--; else { this.T(i, j).o = null; s.anim.lost.push([i, j]); } // an apartment block loses a floor, a house goes altogether
        this.log('A family moved away.', 'bad'); s.recap.push('A family moved away.');
      }
      this.checkLevel();
    }
    // new homes: each round the town gets a few chances, better with approval and with a higher town level
    growthChance() { return Math.min(0.6, clamp((this.s.approval - FC.GROWTH.from) / FC.GROWTH.per, 0, FC.GROWTH.max) + FC.GROWTH.level * this.townLevel()); }
    growthRolls() { return 2 + (this.count('transit') > 0 ? 1 : 0); }
    // what the bonds will ask for over the coming rounds
    schedule(n) {
      const s = this.s, out = [], paid = !!(s.ledger && s.ledger.due);
      const bonds = s.bonds.map((b) => ({ out: b.out, rate: b.rate, per: b.per, yrs: b.yearsLeft, cab: b.cab ? b.cab.until : 0, issued: b.issued, principal: b.principal }));
      for (let k = paid ? 1 : 0; out.length < n; k++) {
        const r = s.round + k, W = r % 2 === 0; let i = 0, p = 0;
        for (const b of bonds) {
          if (b.out <= 0 || b.issued === r) continue;
          if (b.cab) { if (r < b.cab) continue; b.out = Math.round(b.principal * FC.CAB.mult); b.per = Math.max(1, Math.round(b.out / b.yrs)); b.cab = 0; }
          const pp = W ? (b.yrs <= 1 ? b.out : Math.min(b.out, b.per)) : 0;
          i += Math.max(1, Math.round((b.out * b.rate) / 200)); p += pp; b.out -= pp; if (W && pp > 0) b.yrs = Math.max(0, b.yrs - 1);
        }
        out.push({ round: r, season: W ? 'W' : 'S', year: Math.ceil(r / 2), interest: i, principal: p, note: out.length === 0 ? s.note : 0, services: this.services(), left: bonds.reduce((a, b) => a + Math.max(0, b.out), 0) });
      }
      return out;
    }
    diceExpected(season) {
      let v = 0; for (const dd of this.diceFor(season)) { const f = (x) => Math.max(0, x - dd.off + dd.plus) * dd.pip; v += (f(1) + f(dd.sides)) / 2; } return v;
    }
    annualIncome() { return this.taxIncome('S') + this.taxIncome('W') + this.diceExpected('S') + this.diceExpected('W'); }
    annualDebtService() { let v = 0; for (const b of this.s.bonds) { if (b.cab) continue; v += 2 * Math.max(1, Math.round((b.out * b.rate) / 200)) + Math.min(b.out, b.per); } return v; }
    ratingScore() {
      const s = this.s, E = Math.max(1, this.annualIncome()), Sv = 2 * this.services(), D = this.annualDebtService();
      const cov = E / (Sv + D + 2 * s.note), res = s.cash / Sv, load = this.debt() / Math.max(1, this.debtLimit());
      let pts = (cov >= 1.15 ? 3 : cov >= 1.05 ? 2 : cov >= 0.97 ? 1 : 0) + (res >= 0.35 ? 2 : res >= 0.15 ? 1 : 0) + (load <= 0.5 ? 2 : load <= 0.85 ? 1 : 0);
      pts -= Math.min(3, s.shortfalls.filter((r) => r > s.round - 4).length);
      return { pts, cov, res, load };
    }
    reviewRating() {
      const s = this.s, { pts } = this.ratingScore();
      const want = pts >= 7 ? 0 : pts >= 6 ? 1 : pts >= 5 ? 2 : pts >= 3 ? 3 : 4;
      const before = s.rating;
      if (want < s.rating) s.rating--; else if (want > s.rating) s.rating++;
      if (s.ratingForce && s.round <= s.ratingForce.until) s.rating = Math.max(s.rating, s.ratingForce.idx);
      if (s.rating !== before) {
        const up = s.rating < before; const t = 'Rating ' + (up ? 'raised' : 'cut') + ' to ' + FC.RATINGS[s.rating] + '.';
        this.log(t, up ? 'good' : 'bad'); s.recap.push(t);
      }
    }

    /* ---------- elections, tools, ending ---------- */
    confirmElection() {
      const s = this.s; if (s.phase !== 'election') return false;
      const e = s.election;
      if (!e.passed) return this.finish('voted');
      s.termsWon++; e.annexed = this.annex();
      const pool = Object.keys(FC.TOOLS).filter((k) => !s.tools.includes(k));
      const out = []; let devil = false, guard = 0;
      while (out.length < 3 && pool.length && guard++ < 50) {
        const k = pool.splice(this.ri(pool.length), 1)[0];
        if (FC.TOOLS[k].devil) { if (devil) continue; devil = true; }
        out.push(k);
      }
      s.toolChoices = out; s.phase = 'tool'; return true;
    }
    chooseTool(k) {
      const s = this.s; if (s.phase !== 'tool') return false;
      const key = k == null ? null : s.toolChoices[k];
      if (key) {
        s.tools.push(key); this.log('New finance tool: ' + FC.TOOLS[key].name + '.', 'good');
        if (key === 'cab') s.cabArmed = true;
        if (key === 'pension') s.pensionLeft = FC.PENSION.rounds;
      }
      s.toolChoices = null; s.election = null; this.startRound(); return true;
    }
    score() {
      const s = this.s, d = this.d;
      const parts = [
        ['Elections won', s.termsWon * 25],
        ['What you built', Math.round(s.stats.spent / 10)],
        ['Homes in town', this.units() * 3],
        ['Reserves', Math.min(15, Math.round(s.cash / 10))],
        ['Credit rating ' + FC.RATINGS[s.rating], [20, 12, 6, 0, -10][s.rating]],
        ['Debt left behind', -Math.round(this.debt() / 10)],
      ];
      const total = Math.max(0, Math.round(parts.reduce((a, p) => a + p[1], 0) * d.mult));
      return { parts, mult: d.mult, total };
    }
    finish(reason) {
      const s = this.s; const sc = this.score();
      let title = FC.TITLES[0][1]; for (const [min, t] of FC.TITLES) if (s.termsWon >= min) title = t;
      s.over = { reason, score: sc.total, parts: sc.parts, mult: sc.mult, title, round: s.round, terms: s.termsWon };
      s.phase = 'over'; return true;
    }

    /* ---------- views for the interface ---------- */
    outlook() {
      const season = this.season(); let min = 0, max = 0, exp = 0;
      for (const dd of this.diceFor(season)) { const r = this.dieRange(dd); min += r.min; max += r.max; exp += r.exp; }
      const tax = this.taxIncome(season) + this.extraIncome();
      return { tax, min: tax + min, max: tax + max, exp: tax + exp, due: this.due() };
    }
    shadowWeight(b) {
      const ads = 2 * Math.max(1, Math.round((b.out * b.rate) / 200)) + Math.min(b.out, b.per);
      const share = ads / Math.max(1, this.annualIncome());
      return share < 0.04 ? 1 : share < 0.1 ? 2 : 3;
    }
    bondsView() {
      const W = this.season() === 'W';
      return this.s.bonds.map((b) => { const x = this.bondDue(b, W); return { id: b.id, bid: b.bid, type: b.type, name: B[b.type].name, principal: b.principal, out: b.out, rate: b.rate, term: b.term, yearsLeft: b.yearsLeft, series: b.series, dueI: x.i, dueP: x.p, cab: b.cab ? b.cab.until : 0, weight: this.shadowWeight(b), refi: this.refiQuote(b.id) }; });
    }
  }

  /* ---------- events and dilemmas ---------- */
  const tier = (g, a, b, c) => ({ easy: a, medium: b, hard: c }[g.s.diff]);
  FC.EVENTS = {
    blizzard: {
      w: 3, ok: (g) => g.season() === 'W', make: (g) => ({ cost: tier(g, 10, 12, 15) }), title: 'Blizzard',
      text: () => 'Two feet of snow fell overnight. Every street is buried and the plow crews want overtime.',
      choices: (g, d) => [
        { label: 'Plow every street', note: '-' + fmt(d.cost), apply: () => { g.spend(d.cost); g.approve(1, 'Streets were cleared by morning'); } },
        { label: 'Plow the main roads only', note: 'Approval -6', apply: () => g.approve(-6, 'Side streets stayed buried') },
      ],
    },
    heat: {
      w: 2, ok: (g) => g.season() === 'S', make: (g) => ({ cost: tier(g, 8, 10, 12) }), title: 'Heat wave',
      text: () => 'A week of record heat. The school gym could open as a cooling centre if someone pays for it.',
      choices: (g, d) => [
        { label: 'Open cooling centres', note: '-' + fmt(d.cost), apply: () => { g.spend(d.cost); g.approve(1, 'Cooling centres opened'); } },
        { label: 'Tell people to stay indoors', note: 'Approval -5', apply: () => g.approve(-5, 'The town sweltered') },
      ],
    },
    recession: {
      w: 2, ok: (g) => g.s.round > 4 && !g.s.fx.recession, make: (g) => ({ rounds: tier(g, 2, 3, 4), cost: tier(g, 15, 20, 25) }), title: 'Recession',
      text: (g, d) => 'Shops are closing early and visitors are staying home. Every die but the factory rolls at half value for ' + d.rounds + ' rounds.',
      choices: (g, d) => [
        { label: 'Ride it out', note: 'Half dice for ' + d.rounds + ' rounds', apply: () => { g.s.fx.recession = d.rounds; g.log('Recession: dice are halved for ' + d.rounds + ' rounds.', 'bad'); } },
        { label: 'Fund a local stimulus', note: '-' + fmt(d.cost) + '. Half dice for 1 round', apply: () => { g.spend(d.cost); g.s.fx.recession = 1; g.log('Stimulus spent. The recession should pass in a round.', 'bad'); } },
      ],
    },
    spike: {
      w: 2, ok: (g) => g.s.round > 2, make: (g) => ({ by: tier(g, 0.75, 1.25, 2) }), title: 'Rates jump',
      text: (g, d) => 'Bond buyers are spooked. The market rate rises ' + d.by.toFixed(2) + ' points. Bonds you already issued keep their old rates.',
      choices: (g, d) => [{ label: 'Noted', apply: () => { g.s.marketPrev = g.s.market; g.s.market = Math.min(g.d.rateMax + 1, g.s.market + d.by); g.log('The market rate jumped to ' + g.s.market.toFixed(2) + '%.', 'bad'); } }],
    },
    rally: {
      w: 2, ok: (g) => g.s.round > 2 && g.s.market > g.d.rateMin + 0.8, make: () => ({ by: 1 }), title: 'Bond market rally',
      text: () => 'Money is pouring into municipal bonds. The market rate falls a full point. A good moment to refinance old debt.',
      choices: (g, d) => [{ label: 'Good news', apply: () => { g.s.marketPrev = g.s.market; g.s.market = Math.max(g.d.rateMin, g.s.market - d.by); g.log('The market rate fell to ' + g.s.market.toFixed(2) + '%.', 'good'); } }],
    },
    factory: {
      w: 2, ok: (g) => g.s.round > 3 && !g.count('factory') && !g.s.fx.factoryIn, make: (g) => ({ cost: tier(g, 15, 20, 25) }), title: 'MegaCorp comes courting',
      text: () => 'MegaCorp will build a plant here if the town waives its taxes up front. The next town over is on their list too.',
      choices: (g, d) => [
        { label: 'Sign the tax break', note: '-' + fmt(d.cost) + ' now. A new die every round, starting in a year', apply: () => { g.spend(d.cost); g.s.fx.factoryIn = 2; g.log('Signed the MegaCorp deal. The plant opens in two rounds.', 'bond'); } },
        { label: 'Let them walk', note: 'Nothing changes', apply: () => g.log('MegaCorp picked the next town over.', '') },
      ],
    },
    grant: {
      w: 2, ok: (g) => !g.s.fx.grant, make: () => ({ amount: 30, cash: 10 }), title: 'Federal grant',
      text: () => 'An infrastructure bill passed. The town can earmark its share for a school, library, transit stop or fire station, or take a smaller cheque now.',
      choices: (g, d) => [
        { label: 'Earmark it', note: '+' + fmt(d.amount) + ' off one of those, if built within 4 rounds', apply: () => { g.s.fx.grant = { amount: d.amount, until: g.s.round + 4 }; g.log('Earmarked a ' + fmt(d.amount) + ' federal grant.', 'good'); } },
        { label: 'Take the cheque', note: '+' + fmt(d.cash) + ' now', apply: () => { g.s.cash += d.cash; g.log('Banked ' + fmt(d.cash) + ' of federal money.', 'good'); } },
      ],
    },
    pension: {
      w: 2, ok: (g) => g.s.round > 4 && !g.s.pensionAsked, make: (g) => ({ cost: tier(g, 15, 20, 25), add: tier(g, 3, 4, 5) }), title: 'The pension bill',
      text: () => 'The actuaries say the pension fund is short. Top it up now, or push the bill into every budget from here on.',
      choices: (g, d) => [
        { label: 'Pay it now', note: '-' + fmt(d.cost), apply: () => { g.s.pensionAsked = true; g.spend(d.cost); g.log('Topped up the pension fund.', ''); } },
        { label: 'Defer it', note: 'Services cost ' + fmt(d.add) + ' more every round, for good', apply: () => { g.s.pensionAsked = true; g.s.fx.servicesAdd += d.add; g.log('Deferred the pension bill. Services cost ' + fmt(d.add) + ' more a round.', 'bad'); } },
      ],
    },
    fire: {
      w: 2, ok: (g) => g.homes().length > 4, make: (g) => { const h = g.pick(g.homes()); const saved = g.around(h[0], h[1], 3, 1).some(([x, y]) => g.typeAt(x, y) === 'fire'); return { i: h[0], j: h[1], saved }; }, title: 'House fire',
      text: (g, d) => (d.saved ? 'A kitchen fire broke out, and the fire station was close enough to save the house.' : 'A kitchen fire broke out and the nearest crew was two towns away. The house is gone.'),
      choices: (g, d) => [{ label: d.saved ? 'Thank the crew' : 'A hard night', note: d.saved ? 'Approval +2' : 'One home lost. Approval -3', apply: () => { if (d.saved) g.approve(2, 'The fire crew saved a home'); else { const t = g.T(d.i, d.j); if (t.o && t.o.k === 'home') { t.o = null; g.s.anim.lost.push([d.i, d.j]); } g.approve(-3, 'A home burned down'); } } }],
    },
    flood: {
      w: 3, ok: (g) => g.s.coast && g.s.round > 4, title: 'Storm surge',
      make: (g) => {
        const N = g.s.N, hit = []; let repair = 0;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const t = g.T(i, j); if (!t.c || !t.o || t.x) continue;
          if (g.around(i, j, 2, 1).concat([[i, j]]).some(([x, y]) => g.typeAt(x, y) === 'seawall')) continue;
          if (t.o.k === 'home') hit.push([i, j]); else if (t.o.k === 'b') { const b = g.bById(t.o.id); if (b.type !== 'seawall') repair += Math.round(b.cost * 0.15); }
        }
        return { hit: hit.slice(0, 3), repair };
      },
      text: (g, d) => (d.hit.length || d.repair ? 'The sea came over the coast road. ' + (d.hit.length ? d.hit.length + ' home' + (d.hit.length > 1 ? 's' : '') + ' washed out. ' : '') + (d.repair ? 'Public buildings on the coast need ' + fmt(d.repair) + ' of repairs.' : '') : 'The sea came up the coast road and found nothing unprotected.'),
      choices: (g, d) => [{ label: d.hit.length || d.repair ? 'Rebuild' : 'Carry on', note: d.hit.length ? 'Approval -' + 2 * d.hit.length : '', apply: () => { for (const [i, j] of d.hit) { g.T(i, j).o = null; g.s.anim.lost.push([i, j]); } if (d.hit.length) g.approve(-2 * d.hit.length, 'The flood took ' + d.hit.length + ' home' + (d.hit.length > 1 ? 's' : '')); if (d.repair) { g.spend(d.repair); g.log('Flood repairs cost ' + fmt(d.repair) + '.', 'bad'); } } }],
    },
    festival: {
      w: 2, ok: (g) => g.season() === 'S', make: (g) => ({ cost: tier(g, 8, 10, 12) }), title: 'Summer festival',
      text: () => 'The chamber of commerce wants the town to host a summer festival on Main Street.',
      choices: (g, d) => [
        { label: 'Host it', note: '-' + fmt(d.cost) + '. Approval +5', apply: () => { g.spend(d.cost); g.approve(5, 'The festival was a hit'); } },
        { label: 'Not this year', note: 'Nothing changes', apply: () => {} },
      ],
    },
    agency: {
      w: 2, ok: (g) => g.s.round > 3 && g.s.bonds.length > 0, make: (g) => ({ good: g.s.cash >= 2 * g.services() * 0.3 }), title: 'Rating agency visit',
      text: (g, d) => (d.good ? 'The analysts toured the town and went through the books. They liked the size of the reserves.' : 'The analysts toured the town and went through the books. They flagged how thin the reserves are.'),
      choices: (g, d) => [{ label: 'See them out', note: d.good ? 'Rating up one notch' : 'Rating down one notch', apply: () => { const s = g.s; if (d.good && s.rating > 0 && !(s.ratingForce && s.round <= s.ratingForce.until)) { s.rating--; g.log('The agency raised the rating to ' + FC.RATINGS[s.rating] + '.', 'good'); } else if (!d.good && s.rating < 4) { s.rating++; g.log('The agency cut the rating to ' + FC.RATINGS[s.rating] + '.', 'bad'); } } }],
    },
    bequest: {
      w: 1, make: (g) => ({ cash: tier(g, 15, 12, 10) }), title: 'A bequest',
      text: (g, d) => 'A retired schoolteacher left the town ' + fmt(d.cash) + ' in her will, "for whatever the treasurer thinks best".',
      choices: (g, d) => [{ label: 'Bank it', note: '+' + fmt(d.cash), apply: () => { g.s.cash += d.cash; g.log('A bequest of ' + fmt(d.cash) + ' arrived.', 'good'); } }],
    },
  };

  FC.Game = Game;
})(typeof window !== 'undefined' ? window : globalThis);
