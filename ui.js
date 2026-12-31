/* Faith & Credit: interface. Reads game.s, calls engine methods, redraws the HUD, rail and tray. */
(function () {
  const FC = window.FC, B = FC.BUILDINGS, fmt = FC.fmt;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tip = (html) => ' data-tip="' + esc(html) + '"'; // hover text: the html is escaped once more to sit in an attribute
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const SAVE = 'fc.save.v3', BEST = 'fc.best.v2', MUTE = 'fc.mute.v1', TUTOR = 'fc.tutorial.v1';
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be unavailable */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* same */ } },
  };

  let game = null, R = null, shown = 'S', attract = false, attractTimer = 0;
  const ui = { term: 8, hover: null, rolling: false, overlay: null, fitKey: '', logSeen: 0, rail: window.innerWidth > 820, muted: store.get(MUTE) === true, lastPhase: '', rot: 0, city: null, zoom: 1, pan: [0, 0] };
  const ZOOMS = [1, 1.5, 2, 3, 4];

  /* ---------- pixel icons ---------- */
  const ICONS = {
    coin: ['..####..', '.######.', '###..###', '##.##.##', '##.##.##', '###..###', '.######.', '..####..'],
    heart: ['.##..##.', '########', '########', '########', '.######.', '..####..', '...##...', '........'],
    star: ['...##...', '...##...', '########', '.######.', '..####..', '.######.', '.##..##.', '##....##'],
    rate: ['##....#.', '##...#..', '....#...', '...#....', '..#.....', '.#...##.', '#....##.', '........'],
    debt: ['..####..', '..#..#..', '.######.', '.######.', '########', '########', '########', '........'],
    sun: ['#..##..#', '..####..', '.######.', '########', '########', '.######.', '..####..', '#..##..#'],
    moon: ['..####..', '.###....', '###.....', '###.....', '###.....', '.###...#', '..#####.', '...###..'],
    on: ['...#....', '..##..#.', '####.#.#', '####.#.#', '####.#.#', '..##..#.', '...#....', '........'],
    off: ['...#....', '..##....', '####.#.#', '####..#.', '####.#.#', '..##....', '...#....', '........'],
    book: ['########', '#..##..#', '#..##..#', '#..##..#', '#..##..#', '#..##..#', '########', '........'],
    redo: ['..####..', '.#....#.', '#.....##', '#....###', '#.......', '.#....#.', '..####..', '........'],
    vote: ['........', '.######.', '.#....#.', '.#.##.#.', '########', '#......#', '#......#', '########'],
    die: ['########', '#......#', '#.#..#.#', '#......#', '#......#', '#.#..#.#', '#......#', '########'],
    home: ['...##...', '..####..', '.######.', '########', '.#....#.', '.#.##.#.', '.#.##.#.', '.######.'],
    crane: ['#######.', '#.#.#.#.', '##....#.', '##...###', '##...###', '##......', '##......', '####....'],
    turnl: ['..####..', '.#....#.', '#......#', '#......#', '###....#', '##....#.', '#.####..', '........'],
    turnr: ['..####..', '.#....#.', '#......#', '#......#', '#....###', '.#....##', '..####.#', '........'],
    clock: ['..####..', '.#.##.#.', '#..##..#', '#..###.#', '#......#', '#......#', '.#....#.', '..####..'],
  };
  function ic(name, size) {
    let r = ''; ICONS[name].forEach((row, y) => { for (let x = 0; x < 8; x++) if (row[x] === '#') { let w = 1; while (row[x + w] === '#') w++; r += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="1"/>'; x += w - 1; } });
    return '<svg class="px ic" viewBox="0 0 8 8" width="' + (size || 16) + '" height="' + (size || 16) + '" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">' + r + '</svg>';
  }
  // two-tone card icons, 12 by 12: # is ink, o is the accent colour
  const BIG = {
    meter: ['....####....', '...#oooo#...', '..#oo##oo#..', '..#oooooo#..', '..#oo##oo#..', '...#oooo#...', '....####....', '.....##.....', '.....##.....', '.....##.....', '.....##.....', '...######...'],
    house: ['.....oo.....', '....oooo....', '...oooooo...', '.....oo.....', '.....oo.....', '...######...', '..########..', '.##########.', '..#oooooo#..', '..#oo##oo#..', '..#oo##oo#..', '..########..'],
    bag: ['....####....', '...#....#...', '...#....#...', '.##########.', '.#oooooooo#.', '.#oo#oo#oo#.', '.#oooooooo#.', '.#oooooooo#.', '.#oooooooo#.', '.#oooooooo#.', '.#oooooooo#.', '.##########.'],
    hand: ['....#.#.....', '..#.#.#.#...', '..#.#.#.#...', '..#.#.#.#...', '..#######.#.', '..#######.#.', '..##o#o####.', '..#ooooo###.', '...#ooo###..', '...##o####..', '....#####...', '....#####...'],
    boxes: ['............', '...######...', '...#oooo#...', '...#o##o#...', '...#oooo#...', '############', '#oooo##oooo#', '#o##o##o##o#', '#oooo##oooo#', '#oooo##oooo#', '############', '............'],
    horn: ['............', '.........##.', '.......####.', '.....##oo##.', '.####oooo##.', '.#oooooooo#.', '.#oooooooo#.', '.####oooo##.', '..##.##oo##.', '..##...####.', '..##.....##.', '............'],
    bow: ['............', '.##......##.', '.#o#....#o#.', '.#oo#..#oo#.', '.#ooo##ooo#.', '.#oo####oo#.', '.#ooo##ooo#.', '.#oo#..#oo#.', '.#o#.##.#o#.', '.##.#..#.##.', '....#..#....', '...#....#...'],
    tag: ['............', '.#######....', '.#oooooo#...', '.#o##oooo#..', '.#o##ooooo#.', '.#ooooooooo#', '.#ooooooooo#', '.#oooooooo#.', '.#ooooooo#..', '.#oooooo#...', '.#######....', '............'],
    jar: ['...######...', '...#oooo#...', '..########..', '.#........#.', '.#..o.....#.', '.#.ooo.o..#.', '.#..o.ooo.#.', '.#.ooo.o..#.', '.#ooooooo.#.', '.#oooooooo#.', '.#oooooooo#.', '..########..'],
    tent: ['.....##.....', '.....#oo....', '.....#o.....', '.....#......', '....###.....', '...#ooo#....', '..#oo#oo#...', '.#ooo#ooo#..', '#oooo#oooo#.', '#ooo###ooo#.', '#ooo#.#ooo#.', '###########.'],
    flower: ['............', '...oo.oo....', '..oooooooo..', '..ooo##ooo..', '...o####o...', '..ooo##ooo..', '..oooooooo..', '...oo#oo....', '.....#......', '..##.#.##...', '...#####....', '.....#......'],
    eye: ['............', '............', '...######...', '.##oooooo##.', '##oo####oo##', '#ooo#..#ooo#', '##oo####oo##', '.##oooooo##.', '...######...', '............', '............', '............'],
    stall: ['############', '#oo##oo##oo#', '#oo##oo##oo#', '.#o##oo##o#.', '.##########.', '.#........#.', '.#........#.', '.#.######.#.', '.#.#oooo#.#.', '.#.#oooo#.#.', '.#.######.#.', '.#........#.'],
    key: ['............', '...####.....', '..#oooo#....', '.#oo..oo#...', '.#o....o#...', '.#oo..oo#...', '..#oooo##...', '...####o#...', '......#o#...', '......#o##..', '......#o#...', '......#o##..'],
    shield: ['............', '.##########.', '.#oooo#####.', '.#oooo#####.', '.#oooo#####.', '.#####oooo#.', '.#####oooo#.', '..####ooo#..', '..####ooo#..', '...###oo#...', '....##o#....', '.....##.....'],
    umbrella: ['............', '....####....', '..##oooo##..', '.#oooooooo#.', '#oooooooooo#', '#o##o##o##o#', '.....#......', '.....#......', '.....#......', '.....#......', '...#.#......', '...###......'],
    drop: ['.....#......', '....#o#.....', '....#o#.....', '...#ooo#....', '...#ooo#....', '..#ooooo#...', '.#ooooooo#..', '.#o#ooooo#..', '.#o#ooooo#..', '.#oo#oooo#..', '..#ooooo#...', '...#####....'],
    cycle: ['....#####...', '..##.....#..', '.#.......#.#', '.#......####', '.#.......##.', '............', '.##.......#.', '####......#.', '#.#.......#.', '..#.....##..', '...#####....', '............'],
    doc: ['.#######....', '.#ooooo##...', '.#ooooo#o#..', '.#ooooo####.', '.#oooooooo#.', '.#o######o#.', '.#oooooooo#.', '.#o######o#.', '.#oooooooo#.', '.#o####ooo#.', '.#oooooooo#.', '.##########.'],
    camera: ['............', '...####.....', '.##########.', '.#oooooooo#.', '.#oo####oo#.', '.#o##..##o#.', '.#o#....#o#.', '.#o#....#o#.', '.#o##..##o#.', '.#oo####oo#.', '.##########.', '............'],
    lens: ['...####.....', '..#oooo#....', '.#oo..oo#...', '.#o....o#...', '.#o....o#...', '.#oo..oo#...', '..#oooo##...', '...####.##..', '........###.', '.........###', '..........##', '............'],
    crane: ['.#########..', '.#.#.#.#.#..', '.####....#..', '.##......#..', '.##.....###.', '.##.....#o#.', '.##.....###.', '.##.........', '.##.........', '.##.........', '####........', '####........'],
    zzz: ['.......####.', '.........#..', '........#...', '.......####.', '..#####.....', '.....#......', '....#.......', '...#........', '..#####.....', '............', '.oooooooooo.', '.oooooooooo.'],
    piggy: ['............', '......##....', '..#########.', '.#ooooooooo#', '#oo#oooooo##', '#ooooooooo#.', '#oooooooooo#', '.#ooooooooo#', '..#########.', '..##.##.##..', '..##....##..', '............'],
    devil: ['.#........#.', '.##......##.', '.###....###.', '..########..', '.#oooooooo#.', '.#o##oo##o#.', '.#oooooooo#.', '.#oo#oo#oo#.', '.#ooo##ooo#.', '..#oooooo#..', '...######...', '............'],
  };
  function big(name, size, accent) {
    let r = ''; const rows = BIG[name] || BIG.doc;
    for (const ch of ['#', 'o']) { let part = ''; rows.forEach((row, y) => { for (let x = 0; x < 12; x++) if (row[x] === ch) { let w = 1; while (row[x + w] === ch) w++; part += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="1"/>'; x += w - 1; } }); r += '<g fill="' + (ch === '#' ? 'currentColor' : accent || '#FFC53D') + '">' + part + '</g>'; }
    return '<svg class="px big" viewBox="0 0 12 12" width="' + (size || 36) + '" height="' + (size || 36) + '" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  }

  /* ---------- sound: tiny synthesised blips, no files ---------- */
  let ac = null;
  function tone(f, dur, type, vol, at, slide) {
    if (ui.muted) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + (at || 0);
      o.type = type || 'square'; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, f + slide), t + dur);
      g.gain.setValueAtTime(vol || 0.04, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no audio: play silently */ }
  }
  const sfx = {
    tap: () => tone(520, 0.05, 'square', 0.03),
    place: () => { tone(150, 0.12, 'triangle', 0.12); tone(300, 0.08, 'square', 0.03, 0.05); },
    bond: () => { tone(440, 0.07, 'square', 0.04); tone(660, 0.07, 'square', 0.04, 0.07); tone(880, 0.12, 'square', 0.04, 0.14); },
    roll: () => { for (let k = 0; k < 9; k++) tone(180 + Math.random() * 500, 0.03, 'square', 0.03, k * 0.085); },
    coin: () => { tone(988, 0.06, 'square', 0.04); tone(1319, 0.16, 'square', 0.04, 0.06); },
    bad: () => tone(170, 0.3, 'sawtooth', 0.05, 0, -70),
    flip: () => tone(240, 0.5, 'triangle', 0.05, 0, 420),
    turn: () => tone(330, 0.06, 'triangle', 0.06, 0, 120),
    win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.14, 'square', 0.045, k * 0.11)),
    lose: () => [392, 330, 262, 196].forEach((f, k) => tone(f, 0.2, 'triangle', 0.07, k * 0.16)),
  };

  /* ---------- helpers ---------- */
  const seasonName = (s) => (s === 'W' ? 'Winter' : 'Summer');
  const signed = (v) => (v < 0 ? '-' : '+') + fmt(Math.abs(v));
  const night = () => shown === 'W';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  function demoTown() {
    const g = new FC.Game({ diff: 'easy', seed: 20261230 });
    const add = (type, term) => {
      const v = g.validTiles(type); if (!v.length) return;
      const near = v.filter(([i, j]) => g.around(i, j, 1, B[type].size || 1).some(([x, y]) => g.T(x, y).o));
      const pool = near.length ? near : v, [i, j] = pool[g.ri(pool.length)];
      const b = g.addBuilding(type, i, j, B[type].cost);
      if (term) { const bond = { id: g.s.nextId++, bid: b.id, type, principal: b.cost, out: b.cost, rate: 5.6, term, yearsLeft: term, issued: 0, per: Math.round(b.cost / term), refiAt: 0, cab: null, series: 1 }; g.s.bonds.push(bond); b.bond = bond.id; }
    };
    add('school', 10); add('park', 0); add('market', 4); add('twine', 3); add('library', 7); add('dino', 0); add('police', 5);
    g.s.log = []; return g;
  }

  /* ---------- camera: which part of the map is on screen, and which way it is turned ---------- */
  // a town made by the game shows its land plus one ring of woods; a real city always shows its whole shape
  function cam() {
    const s = game.s, N = s.N; if (s.city) return { i0: 0, j0: 0, n: N };
    const w = game.win(), i0 = Math.max(0, w.i0 - 1), j0 = Math.max(0, w.j0 - 1);
    return { i0, j0, n: Math.min(N - Math.max(i0, j0), w.i1 - i0 + 2) };
  }
  function toView(i, j, w) { // map tile (or footprint of width w) to its place on screen
    const c = cam(), M = c.n, a = i - c.i0, b = j - c.j0; w = w || 1;
    return ui.rot === 0 ? [a, b] : ui.rot === 1 ? [M - b - w, a] : ui.rot === 2 ? [M - a - w, M - b - w] : [b, M - a - w];
  }
  function toWorld(u, v) {
    const c = cam(), M = c.n; let a, b;
    if (ui.rot === 0) { a = u; b = v; } else if (ui.rot === 1) { a = v; b = M - 1 - u; } else if (ui.rot === 2) { a = M - 1 - u; b = M - 1 - v; } else { a = M - 1 - v; b = u; }
    return [a + c.i0, b + c.j0];
  }
  function corner(i, j) { // a corner of the grid, for streets
    const c = cam(), M = c.n, a = i - c.i0, b = j - c.j0;
    return ui.rot === 0 ? [a, b] : ui.rot === 1 ? [M - b, a] : ui.rot === 2 ? [M - a, M - b] : [b, M - a];
  }
  function view() {
    const s = game.s, lit = {}, c = cam(), M = c.n, tiles = new Array(M * M), roads = [];
    if (s.dice && s.dice.length && !ui.rolling) for (const d of s.dice) if (d.key[0] === 'b') lit[+d.key.slice(1)] = d.amount > 0;
    for (let v = 0; v < M; v++) for (let u = 0; u < M; u++) { const [i, j] = toWorld(u, v); tiles[u + v * M] = s.tiles[i + j * s.N]; }
    for (const r of game.roadsView()) {
      const a = corner(r.i, r.j), b = corner(r.i + (r.alongJ ? 0 : 1), r.j + (r.alongJ ? 1 : 0));
      if (Math.min(a[0], a[1], b[0], b[1]) < 0 || Math.max(a[0], a[1], b[0], b[1]) > M) continue;
      roads.push([a[0], a[1], b[0], b[1], r.bridge]);
    }
    const buildings = s.buildings.map((b) => { const p = b.i < 0 ? [-1, -1] : toView(b.i, b.j, b.w); return Object.assign({}, b, { i: p[0], j: p[1] }); }).filter((b) => b.i < 0 || (b.i >= 0 && b.j >= 0 && b.i + b.w <= M && b.j + b.w <= M));
    return { N: M, off: 0, rot: ui.rot, world: toWorld, sparse: !!s.city, tiles, roads, buildings, season: shown, lit, bonds: s.bonds.map((b) => ({ bid: b.bid, yearsLeft: b.yearsLeft, weight: game.shadowWeight(b) })) };
  }

  /* ---------- sizing and drawing ---------- */
  function fit() {
    const st = $('stage'), cv = $('map'), N = cam().n;
    const bw = N * 32 + 20, bh = N * 16 + 59;
    const avail = Math.max(180, Math.min(st.clientWidth - 8, ((st.clientHeight - 4) * bw) / bh));
    let dot = 2, Z = Math.floor((avail / (2 * bw)) * 4) / 4;
    if (Z < 1.5) { dot = 1; Z = Math.max(1, Math.min(4, Math.floor((avail / bw) * 4) / 4)); }
    Z = Math.min(dot === 2 ? 4 : 6, Z * ui.zoom);
    const key = N + ':' + Z + ':' + dot;
    if (key !== ui.fitKey) { ui.fitKey = key; R.Z = Z; R.resize(N); cv.style.width = R.W * dot + 'px'; cv.style.height = R.H * dot + 'px'; }
    // when zoomed in, the map is larger than the stage and can be dragged about inside it
    const mx = Math.max(0, (R.W * dot - st.clientWidth) / 2 + 60), my = Math.max(0, (R.H * dot - st.clientHeight) / 2 + 40);
    if (ui.zoom === 1) ui.pan = [0, 0]; else ui.pan = [Math.max(-mx, Math.min(mx, ui.pan[0])), Math.max(-my, Math.min(my, ui.pan[1]))];
    if (!ui.spin) slide(ui.pan[0], ui.pan[1]);
    cv.style.cursor = ui.zoom > 1 ? 'grab' : '';
  }
  function slide(x, y) { ui.at = [x, y]; $('map').style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)'; }
  // While a zoomed-in map turns, it is slid so that the tile in the middle of the stage stays there.
  function spinShift(now) {
    const cv = $('map'), k = cv.getBoundingClientRect().width / cv.width, a = R.screen(ui.spin.u, ui.spin.v, 0), b = R.project(ui.spin.u, ui.spin.v, now);
    return [(a[0] - b[0]) * k, (a[1] - b[1]) * k];
  }
  function setZoom(z, cx, cy) { // keep the point under the cursor where it is
    z = Math.max(1, Math.min(4, z)); if (z === ui.zoom) return;
    const r = $('map').getBoundingClientRect(), f = z / ui.zoom, dx = (cx == null ? r.left + r.width / 2 - ui.pan[0] : cx) - (r.left + r.width / 2), dy = (cy == null ? r.top + r.height / 2 - ui.pan[1] : cy) - (r.top + r.height / 2);
    ui.pan = [ui.pan[0] - dx * (f - 1), ui.pan[1] - dy * (f - 1)]; ui.zoom = z; fit();
  }
  function stepZoom(dir, cx, cy) { const k = ZOOMS.indexOf(ui.zoom); setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (k < 0 ? 0 : k) + dir))], cx, cy); }
  function centerOn(i, j) { // bring a map tile to the middle of the stage
    if (ui.zoom === 1) return; const st = $('stage').getBoundingClientRect(), p = screenOf(i, j, 0);
    ui.pan = [ui.pan[0] + st.left + st.width / 2 - p[0], ui.pan[1] + st.top + st.height / 2 - p[1]]; fit();
  }
  function tileAtClient(x, y) { const cv = $('map'), r = cv.getBoundingClientRect(), t = R.tileAt(((x - r.left) / r.width) * cv.width, ((y - r.top) / r.height) * cv.height); return t ? toWorld(t[0], t[1]) : null; }
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!game || (!R.spin && now - last < 66)) return; last = now; // a turning map is drawn every frame
    R.motion = !reduce.matches;
    R.draw(view(), now);
    if (ui.coach) placeRing();
    if (ui.spin) {
      if (R.spin) { const o = spinShift(now), f = ui.spin.phi ? R.phi / ui.spin.phi : 0; slide(ui.pan[0] + o[0] + ui.spin.res[0] * f, ui.pan[1] + o[1] + ui.spin.res[1] * f); }
      else { ui.spin = null; slide(ui.pan[0], ui.pan[1]); }
    }
  }
  function screenOf(i, j, h) { const cv = $('map'), r = cv.getBoundingClientRect(), v = toView(Math.floor(i), Math.floor(j), 1), p = R.screen(v[0] + 0.5, v[1] + 0.5, h || 0); return [r.left + (p[0] / cv.width) * r.width, r.top + (p[1] / cv.height) * r.height]; }
  function floatAt(i, j, h, text, cls, delay) {
    if (reduce.matches) return;
    setTimeout(() => {
      const b = $('stage').getBoundingClientRect(), p = screenOf(i, j, h);
      const el = document.createElement('div'); el.className = 'fl ' + (cls || ''); el.textContent = text;
      el.style.left = p[0] - b.left + 'px'; el.style.top = p[1] - b.top + 'px';
      $('floats').appendChild(el); setTimeout(() => el.remove(), 1600);
    }, delay || 0);
  }
  function confetti() {
    if (reduce.matches) return; const box = $('floats'), cols = ['#FFC53D', '#FF7A9A', '#7AD6A8', '#8FD0FF', '#C3B8FF'];
    for (let k = 0; k < 44; k++) { const el = document.createElement('div'); el.className = 'cf'; el.style.left = Math.random() * 100 + '%'; el.style.background = cols[k % 5]; el.style.animationDelay = Math.random() * 0.5 + 's'; box.appendChild(el); setTimeout(() => el.remove(), 2600); }
  }

  /* ---------- effects: one small chip per thing a card does, with an icon and an arrow ---------- */
  const FXK = { in: 'coin', out: 'coin', ap: 'heart', rate: 'rate', die: 'die', build: 'crane', star: 'star', home: 'home', time: 'clock' };
  function fxChip(e) {
    const kind = e[0], dir = e[1], dist = FC.DISTRICTS.find((d) => d.k === kind);
    const good = kind === 'out' || kind === 'rate' ? dir === 'down' : dir === 'up'; // paying less is good; so is a lower rate
    return '<span class="fx ' + (dir ? (good ? 'good' : 'bad') : '') + '">' + (dist ? '<i class="dot" style="background:' + dist.color + '"></i>' : ic(FXK[kind] || 'coin', 13)) + (dir ? '<em>' + (dir === 'up' ? '&#9650;' : '&#9660;') + '</em>' : '') + esc(e[2]) + '</span>';
  }
  const fxRow = (list) => (list && list.length ? '<div class="fxs">' + list.map(fxChip).join('') + '</div>' : '');
  // read the effects out of a plain sentence such as "-$1.2M. Approval +5"
  function autoFx(note) {
    if (!note) return [];
    return note.split(/\.\s+|,\s+(?=approval|rating)/i).filter(Boolean).map((t) => {
      t = t.replace(/\.$/, ''); const l = t.toLowerCase();
      if (/approval \+/.test(l)) return ['ap', 'up', t]; if (/approval -/.test(l)) return ['ap', 'down', t];
      if (/^\+\$/.test(t)) return ['in', 'up', t]; if (/^-\$/.test(t)) return ['out', 'up', t.slice(1) + ' out']; if (/repay|cost .* more|costs? /.test(l)) return ['out', 'up', t];
      if (/rating (up|raised)/.test(l)) return ['star', 'up', t]; if (/rating (down|falls|cut)/.test(l)) return ['star', 'down', t];
      if (/half dice/.test(l)) return ['die', 'down', t]; if (/new die/.test(l)) return ['die', 'up', t];
      if (/home lost|homes? washed/.test(l)) return ['home', 'down', t]; if (/stretches/.test(l)) return ['time', '', t];
      return ['time', '', t];
    });
  }
  function projFx(def) {
    const out = []; if (def.approve) out.push(['ap', 'up', 'Approval +' + def.approve]);
    if (def.die) { const d = def.die, lo = Math.max(0, 1 - (d.off || 0)) * d.pip, hi = (d.sides - (d.off || 0)) * d.pip; out.push(['in', 'up', (d.season === 'S' ? 'Summer' : d.season === 'W' ? 'Winter' : 'Every round') + ': ' + fmt(lo) + ' to ' + fmt(hi)]); }
    for (const e of def.fx || []) out.push(e);
    for (const d of FC.DISTRICTS) if (def.pts && def.pts[d.k]) out.push([d.k, '', '+' + def.pts[d.k] + ' ' + d.name]);
    return out;
  }

  /* ---------- HUD: money first ---------- */
  function moneyHtml() {
    const s = game.s, o = game.outlook(), L = s.ledger, done = !!(L && L.due) && !ui.rolling, due = done ? L.due : o.due, season = game.season(), sn = seasonName(season).toLowerCase();
    const tax = game.taxIncome(season), extra = game.extraIncome(), dmin = o.min - o.tax, dmax = o.max - o.tax;
    const inc = done ? L.income : Math.round(o.exp), net = done ? L.net : Math.round(o.exp - due.total), ab = done ? '' : '~';
    const nx = game.schedule(done ? 1 : 2)[done ? 0 : 1], nextOut = nx.services + nx.interest + nx.principal + nx.note, nsn = seasonName(nx.season).toLowerCase();
    const row = (a, b) => '<span class="r"><span>' + a + '</span><b>' + b + '</b></span>';
    const inTip = '<b>Money in this ' + sn + '</b>' + (done ? row('Property tax', fmt(L.tax)) + row('Income dice', fmt(L.dice)) + (L.other ? row('Other', fmt(L.other)) : '') :
      row('Property tax, certain', fmt(tax)) + row('Income dice', fmt(dmin) + ' to ' + fmt(dmax)) + (extra ? row('Other, certain', fmt(extra)) : '') + 'Every home pays ' + fmt(FC.HOME_TAX.S) + ' a round, and so does each floor of an apartment block. The dice are Main Street and anything you built that earns. ~ marks an average roll.');
    const outTip = '<b>Money out this ' + sn + '</b>' + row('Services', fmt(due.services)) + row('Bond interest', fmt(due.interest)) + row('Bond principal', season === 'W' ? fmt(due.principal) : 'none until winter') + (due.note ? row('Emergency note', fmt(due.note)) : '') +
      'Interest is due every round. Principal is due every winter.<b class="h">Next, in ' + nsn + '</b>' + row('Services, interest' + (nx.season === 'W' ? ', principal' : ''), fmt(nextOut));
    const netTip = '<b>' + (done ? 'Net this ' + sn : 'Likely net this ' + sn) + '</b>Money in minus money out. A plus goes into reserves. A minus comes out of them' + (done ? '.' : ', so reserves would end near ' + fmt(Math.max(0, s.cash + net)) + '.');
    const top = Math.max(due.total, o.max, done ? L.income : 0, 1) * 1.08, pc = (v) => Math.max(0, Math.min(100, (v / top) * 100));
    const gTip = '<b>Green band: income you could get</b>From ' + fmt(o.min) + ' if every die rolls its lowest to ' + fmt(o.max) + ' if every die rolls its highest. The left edge is safe money: property tax.';
    const eTip = '<b>Dark green line: likely income</b>' + fmt(Math.round(o.exp)) + ', what an average roll brings in.';
    const dTip = '<b>Red line: bills due</b>' + fmt(due.total) + ' this ' + sn + ' for services and bond payments. If the red line is left of the green band, any roll covers the bills. If it is right of the band, no roll can, and reserves pay the rest.';
    const gap = due.total - o.min;
    const verdict = done ? (L.net >= 0 ? ['good', 'In the black'] : ['bad', 'In the red']) : o.min >= due.total ? ['good', 'Covered on any roll'] : o.exp >= due.total ? ['ok', 'Covered on an average roll'] : o.min + s.cash >= due.total ? ['ok', 'Reserves cover any gap'] : ['bad', 'A bad roll leaves you ' + fmt(gap - s.cash) + ' short'];
    return '<div class="res"' + tip('<b>Reserves</b>Cash in the bank. Bills are paid from income first, then from here. When both run out you must cut services, borrow at a penalty or miss a payment.') + '>' + ic('coin', 30) + '<div><small>Reserves</small><b id="cash">' + fmt(s.cash) + '</b></div></div>' +
      '<div class="mf in"' + tip(inTip) + '><small><em>&#9650;</em>In this ' + sn + '</small><b>' + ab + fmt(inc) + '</b></div>' +
      '<div class="mf out"' + tip(outTip) + '><small><em>&#9660;</em>Out</small><b>' + fmt(due.total) + '</b><u>next ' + nsn + ' ' + fmt(nextOut) + '</u></div>' +
      '<div class="mf net ' + (net < 0 ? 'neg' : 'pos') + '"' + tip(netTip) + '><small>' + (done ? 'Net' : 'Likely net') + '</small><b>' + ab + signed(net) + '</b></div>' +
      '<div class="bandbox"><div class="band">' +
      (done ? '<span class="inc got" style="left:0;width:' + pc(L.income) + '%"' + tip('<b>Green bar: income that came in</b>' + fmt(L.income) + ' this ' + sn + '.') + '></span>' :
        '<span class="inc" style="left:' + pc(o.min) + '%;width:' + Math.max(1.5, pc(o.max) - pc(o.min)) + '%"' + tip(gTip) + '></span><span class="exp" style="left:' + pc(o.exp) + '%"' + tip(eTip) + '></span>') +
      '<span class="due" style="left:' + pc(due.total) + '%"' + tip(dTip) + '></span></div>' +
      '<div class="lg">' + (done ? '<span' + tip('<b>Green bar: income that came in</b>' + fmt(L.income) + '.') + '><i class="k-inc"></i>income</span>' : '<span' + tip(gTip) + '><i class="k-inc"></i>possible income</span><span' + tip(eTip) + '><i class="k-exp"></i>likely</span>') + '<span' + tip(dTip) + '><i class="k-due"></i>bills</span><span class="vd ' + verdict[0] + '">' + verdict[1] + '</span></div></div>';
  }
  function drawHud() {
    const s = game.s, ap = Math.round(s.approval), inTerm = ((s.round - 1) % 4) + 1, left = 4 - inTerm;
    let pips = ''; for (let k = 1; k <= 4; k++) pips += '<i class="' + (k <= inTerm ? 'on' : '') + (k === 4 ? ' vote' : '') + '"></i>';
    $('when').innerHTML = '<div class="orb">' + ic(night() ? 'moon' : 'sun', 22) + '</div><div' + (attract ? '' : tip('<b>' + seasonName(game.season()) + ' of year ' + game.year() + '</b>A round is six months. Four rounds make a term, and the fourth ends in an election: the gold pip.')) + '>' + (attract ? '<b>Faith &amp; Credit</b><span>A town on borrowed money</span>' :
      '<b>' + seasonName(game.season()) + ', year ' + game.year() + '</b><span>' + esc(s.town) + ' &middot; term ' + game.term() + ' &middot; ' + (left === 0 ? 'election this round' : 'election in ' + left) + '</span><div class="pips">' + pips + '</div>') + '</div>';
    $('btn-q').innerHTML = ic('turnl', 16) + 'Q'; $('btn-e').innerHTML = 'E' + ic('turnr', 16);
    $('btn-sound').innerHTML = ic(ui.muted ? 'off' : 'on', 18); $('btn-help').innerHTML = ic('book', 18); $('btn-new').innerHTML = ic('redo', 18);
    document.body.classList.toggle('attract', attract);
    if (attract) { $('tre').innerHTML = ''; $('chips').innerHTML = ''; $('apv').innerHTML = ''; return; }
    $('tre').innerHTML = moneyHtml();
    const up = s.market > s.marketPrev + 0.001, down = s.market < s.marketPrev - 0.001, debt = game.debt(), lim = game.debtLimit(), use = Math.min(100, Math.round((debt / Math.max(1, lim)) * 100));
    const slide = Math.max(0, game.slide() - 0.5 * Math.min(3, game.count('park'))), slides = left + (['election', 'tool', 'ordinance'].includes(s.phase) ? 0 : 1), proj = Math.max(0, Math.round(s.approval - slide * slides));
    const apTip = '<b>Approval ' + ap + '%</b>Win the election with more than ' + FC.WIN_AT + '%. Approval slides ' + slide.toFixed(1) + ' a round, and faster every term, because voters come to expect more. Openings, granted requests and events move it.' + (slides ? '<br>On course for <b>' + proj + '%</b> on election day if nothing changes.' : '');
    $('apv').innerHTML = '<div class="apt' + (ap <= FC.WIN_AT ? ' low' : '') + '"' + tip(apTip) + '>' + ic('heart', 24) + '<div><b>' + ap + '%</b><small>approval &middot; needs over ' + FC.WIN_AT + '%</small><div class="bar"><i style="width:' + ap + '%"></i><u style="left:calc(' + FC.WIN_AT + '% - 1px)"></u></div></div></div>';
    const homes = game.units(), flats = homes - game.homes().length, gp = game.growthChance(), gr = game.growthRolls(), any = Math.round((1 - Math.pow(1 - gp, gr)) * 100);
    const hmTip = '<b>' + plural(homes, 'home') + '</b>Each pays ' + fmt(FC.HOME_TAX.S) + ' property tax a round and costs ' + fmt(FC.HOME_COST) + ' in services. You cannot build homes: families arrive on their own when the town is run well.<b class="h">' + any + '% chance of a new home this round</b>' + gr + ' chances at ' + Math.round(gp * 100) + '% each. Approval above ' + FC.GROWTH.from + '% raises the odds, each town level adds ' + Math.round(FC.GROWTH.level * 100) + '%, and a transit stop adds a chance. Below 30% approval, families leave.<b class="h">Apartments</b>A home with neighbours on ' + FC.APARTMENTS.need + ' or more of the 8 tiles around it may add a second floor (' + Math.round(game.riseChance() * 100) + '% a round). Each floor after that is harder to get and needs more neighbours nearly as tall, so a town grows up from the middle, up to ' + FC.APARTMENTS.max + ' floors. A transit stop within 2 tiles helps a little. Every floor is another home that pays tax and needs services.' + (flats ? ' ' + plural(flats, 'home') + ' so far ' + (flats === 1 ? 'is' : 'are') + ' upstairs.' : '');
    const d = game.districts(), lv = game.townLevel(), low = Math.min(d.P, d.S, d.C, d.H), lowD = FC.DISTRICTS.filter((x) => d[x.k] === low).map((x) => x.name).join(' and '), cd = FC.CIVIC_DIE;
    const dsTip = '<b>Districts: town level ' + lv + ', ' + FC.LEVELS[lv] + '</b>' + FC.DISTRICTS.map((x) => '<span class="r"><span><i class="dot" style="background:' + x.color + '"></i>' + x.name + '</span><b>' + d[x.k] + '</b></span>').join('') +
      'Buildings add points, shown on every card. Five homes make a Housing point, and Main Street is one Commerce point.<br>Your <b>lowest</b> district is your town level, up to ' + (FC.LEVELS.length - 1) + '. Every level adds a civic die to every round, worth ' + fmt(cd.pip) + ' to ' + fmt(cd.pip * cd.sides) + '.' + (lv < FC.LEVELS.length - 1 ? '<br>To level up, raise ' + lowD + '.' : '');
    const taxY = game.taxIncome('S') + game.taxIncome('W'), diceY = Math.round(game.diceExpected('S') + game.diceExpected('W'));
    const dbTip = '<b>Debt ' + fmt(debt) + ' of a ' + fmt(lim) + ' limit</b>The limit is ' + FC.DEBT_LIMIT + ' times a normal year of income:' + '<span class="r"><span>Property tax, a year</span><b>' + fmt(taxY) + '</b></span><span class="r"><span>Average dice, a year</span><b>' + fmt(diceY) + '</b></span>' +
      '<b>To raise the limit, raise income:</b> more homes, a school beside homes, buildings that earn, a higher town level. Paying bonds down frees room under it as well.';
    const rs = game.ratingScore(), ri = game.effRating();
    const rtTip = '<b>Credit rating ' + FC.RATINGS[ri] + '</b>New bonds cost the market rate plus ' + FC.SPREADS[ri].toFixed(1) + ' points. Reviewed every round, one notch at a time:' +
      '<span class="r"><span>Income against bills</span><b>' + rs.cov.toFixed(2) + 'x, best 1.15x</b></span><span class="r"><span>Reserves against a year of services</span><b>' + Math.round(rs.res * 100) + '%, best 35%</b></span><span class="r"><span>Debt against the limit</span><b>' + Math.round(rs.load * 100) + '%, best under 50%</b></span>A shortfall in the last four rounds counts against you.';
    const mkTip = '<b>Market rate ' + s.market.toFixed(2) + '%</b>The base cost of new borrowing. It drifts every round. A new bond pays the market rate, plus your rating\'s spread, plus ' + FC.TERM_PREMIUM.toFixed(2) + ' for each year of its term. Bonds you already issued keep their rate unless you refinance.';
    const sch = game.schedule(6), mx = Math.max(1, ...sch.map((x) => x.interest + x.principal));
    const schHtml = debt === 0 ? '<b class="none">No debt</b>' : '<div class="sch">' + sch.map((x) => { const t = x.interest + x.principal; return '<span class="' + (x.season === 'W' ? 'w' : 's') + '"' + tip('<b>' + seasonName(x.season) + ', year ' + x.year + '</b><span class="r"><span>Interest</span><b>' + fmt(x.interest) + '</b></span><span class="r"><span>Principal</span><b>' + (x.season === 'W' ? fmt(x.principal) : 'none: summer') + '</b></span><span class="r"><span>Debt left after</span><b>' + fmt(x.left) + '</b></span>Assumes no new bonds.') + '><b>' + (t / 10).toFixed(1) + '</b><i style="height:' + Math.max(2, Math.round((t / mx) * 20)) + 'px"><u style="height:' + (t ? Math.round((x.principal / t) * 100) : 0) + '%"></u></i><em>' + x.season + x.year + '</em></span>'; }).join('') + '</div>';
    $('chips').innerHTML =
      '<div class="chip ap"' + tip(apTip) + '>' + ic('heart', 18) + '<div><b>' + ap + '%</b><small>needs over ' + FC.WIN_AT + '%</small><div class="bar"><i style="width:' + ap + '%"></i><u style="left:calc(' + FC.WIN_AT + '% - 1px)"></u></div></div></div>' +
      '<div class="chip hm"' + tip(hmTip) + '>' + ic('home', 18) + '<div><b>' + homes + '</b><small>homes &middot; ' + any + '% grow</small></div></div>' +
      '<div class="chip ds"' + tip(dsTip) + '><div><div class="dz">' + FC.DISTRICTS.map((x) => '<span class="' + (d[x.k] === low ? 'low' : '') + '"><i style="background:' + x.color + '"></i>' + d[x.k] + '</span>').join('') + '</div><small>level ' + lv + ' &middot; +' + lv + ' civic ' + (lv === 1 ? 'die' : 'dice') + '</small></div></div>' +
      '<div class="chip db"' + tip(dbTip) + '>' + ic('debt', 18) + '<div><b>' + fmt(debt) + '</b><small>limit ' + fmt(lim) + '</small><div class="bar debt"><i class="' + (use > 85 ? 'hot' : '') + '" style="width:' + use + '%"></i></div></div></div>' +
      '<div class="chip sc"><div><small>Bond payments ahead, $M</small>' + schHtml + '</div></div>' +
      '<div class="chip rt"' + tip(rtTip) + '>' + ic('star', 18) + '<div><b>' + FC.RATINGS[ri] + '</b><small>+' + FC.SPREADS[ri].toFixed(1) + ' pts</small></div></div>' +
      '<div class="chip mk"' + tip(mkTip) + '>' + ic('rate', 18) + '<div><b>' + s.market.toFixed(2) + '%' + (up ? '<em class="up">&#9650;</em>' : down ? '<em class="down">&#9660;</em>' : '') + '</b><small>market rate</small></div></div>';
  }

  /* ---------- bond rail ---------- */
  function drawRail() {
    const el = $('rail'), list = attract ? [] : game.bondsView(), W = game.season() === 'W';
    if (!list.length) { el.innerHTML = ''; return; }
    el.className = 'rail' + (ui.rail ? '' : ' shut');
    let h = '<button type="button" class="railhead" data-act="rail" aria-expanded="' + ui.rail + '">Bonds ' + list.length + '<small>' + fmt(game.debt()) + ' owed ' + (ui.rail ? '&#9652;' : '&#9662;') + '</small></button>';
    for (const b of list) {
      let yrs = ''; for (let k = 0; k < Math.min(24, b.yearsLeft); k++) yrs += '<i class="' + (k === 0 && W && b.dueP ? 'due' : '') + '"></i>';
      h += '<div class="tk"' + tip('<b>' + esc(b.name) + ' bond</b>' + fmt(b.out) + ' still owed of ' + fmt(b.principal) + ', at ' + b.rate.toFixed(2) + '%. One stripe is one year left: ' + b.yearsLeft + '. Every round it charges interest; every winter it also repays a slice of principal and loses a stripe. The building casts a shadow as long as its stripes.') + '><img src="' + FC.thumb(b.type, night()) + '" alt=""><b>' + esc(b.name) + '<span>' + fmt(b.out) + '</span></b>' +
        '<small>' + b.rate.toFixed(2) + '% &middot; ' + (b.cab ? 'asleep until round ' + b.cab : 'due ' + fmt(b.dueI) + (b.dueP ? ' + ' + fmt(b.dueP) : '')) + '</small><div class="yrs">' + yrs + '</div>' +
        (b.refi && b.refi.ok ? '<button type="button" data-act="refi" data-k="' + b.id + '"' + tip('<b>Refinance</b>Swap this bond\'s rate for today\'s. Saves about ' + fmt(b.refi.saving) + ' a round' + (b.refi.fee ? ' for a one-time fee of ' + fmt(b.refi.fee) : '') + '.') + '>Refinance to ' + b.refi.rate.toFixed(2) + '%' + (b.refi.fee ? ' (fee ' + fmt(b.refi.fee) + ')' : '') + '</button>' : '') + '</div>';
    }
    el.innerHTML = h;
  }

  /* ---------- tray ---------- */
  // the tray is two parts: a heading with the button that moves things on, and (opened here, closed in drawTray) the body beside or below it
  function head(title, small, right) { return '<div class="th"><h2>' + title + (small ? '<small>' + small + '</small>' : '') + '</h2>' + (right || '') + '</div><div class="tb">'; }
  function advanceBtn() {
    const sn = seasonName(game.season()).toLowerCase();
    return '<button type="button" class="btn go big adv" data-act="advance" data-primary="1"' + tip('<b>Time moves on six months</b>Property tax comes in, the income dice roll, and services and bond payments go out.') + '>' + ic(night() ? 'moon' : 'sun', 18) + 'End ' + sn + '<span class="arr">&#9654;</span></button>';
  }
  function nextBtn() {
    const s = game.s, vote = s.round % 4 === 0, to = game.season() === 'S' ? 'winter' : 'summer';
    return '<button type="button" class="btn go big adv" data-act="proceed" data-primary="1"' + tip(vote ? '<b>Election day</b>The term is over. You stay in office with more than ' + FC.WIN_AT + '% approval.' : '<b>On to ' + to + '</b>News may arrive on the way.') + '>' + (vote ? ic('vote', 18) + 'Hold the election' : ic(to === 'winter' ? 'moon' : 'sun', 18) + 'Start ' + to) + '<span class="arr">&#9654;</span></button>';
  }
  function raisesLevel(def) {
    if (!def.pts) return false; const d = Object.assign({}, game.districts()), lv = game.townLevel(); if (lv >= FC.LEVELS.length - 1) return false;
    for (const k in def.pts) d[k] += def.pts[k]; return Math.min(d.P, d.S, d.C, d.H) > lv;
  }
  function offerCard(o, k) {
    const def = B[o.type], tags = [], room = game.validTiles(o.type).length > 0;
    if (o.demand) tags.push('<span class="tag ask">' + ic('heart', 11) + 'Citizens asked: +4</span>');
    if (o.grant) tags.push('<span class="tag grant">25% grant</span>');
    if (o.fed) tags.push('<span class="tag grant">Federal grant</span>');
    if (def.kind === 'odd') tags.push('<span class="tag odd">Oddity</span>');
    if (raisesLevel(def)) tags.push('<span class="tag lvl">Town level +1</span>');
    if (!room) tags.push('<span class="tag devil">No room on the map</span>');
    return '<button type="button" class="pc" data-act="offer" data-k="' + k + '"' + (room ? '' : ' disabled') + tip('<b>' + esc(def.name) + '</b>' + esc(def.gives) + '. ' + esc(def.grid) + '.<br>Costs ' + fmt(o.cost) + '. Pay cash, or issue bonds for up to ' + def.life + ' years.' + (o.demand ? '<br>Citizens asked for this: building it adds 4 approval, and letting the request lapse costs 6.' : '')) + '><img src="' + FC.thumb(o.type, night()) + '" alt=""><div class="nm">' + esc(def.name) + '</div>' + fxRow(projFx(def)) +
      '<div class="ft"><span class="cost">' + ic('coin', 14) + (o.cost < o.list ? '<s>' + fmt(o.list) + '</s>' : '') + fmt(o.cost) + '</span>' + tags.join('') + '</div><span class="key">' + (k + 1) + '</span></button>';
  }
  function plainCard(act, k, label, note, n, disabled) {
    let fx = autoFx(note); if (/defaults|run ends/.test(note || '')) fx = [['star', 'down', note]];
    return '<button type="button" class="pc plain" data-act="' + act + '" data-k="' + k + '"' + (disabled ? ' disabled' : '') + '><div class="nm">' + esc(label) + '</div>' + fxRow(fx) + '<span class="key">' + n + '</span></button>';
  }
  function pickCard(act, k, o, n, accent) {
    return '<button type="button" class="pc pick' + (o.devil ? ' devil' : '') + '" data-act="' + act + '" data-k="' + k + '"' + tip('<b>' + esc(o.name) + '</b>' + esc(o.text)) + '><span class="pi">' + big(o.icon, 44, o.devil ? '#FF8A8A' : accent) + '</span><div class="nm">' + esc(o.name) + '</div>' + fxRow(o.fx) +
      (o.devil ? '<div class="ft"><span class="tag devil">' + big('devil', 16, '#FF8A8A') + 'Devil\'s bargain</span></div>' : '') + '<span class="key">' + n + '</span></button>';
  }
  function dieTip(d, r) { return '<b>' + esc(d.name) + '</b>Rolls 1 to ' + (d.claimed || d.sides) + (d.plus ? ', plus ' + d.plus : '') + (d.off ? ', minus ' + d.off : '') + '. Each point pays ' + fmt(d.pip) + ', so it brings ' + fmt(r.min) + ' to ' + fmt(r.max) + '.' + (d.type === 'civic' ? ' A civic die comes with every town level.' : '') + (game.s.fx.recession > 0 && d.soft ? ' Halved by the recession.' : ''); }
  function forecastHtml() {
    return '<div class="dice">' + game.diceFor(game.season()).map((d) => { const r = game.dieRange(d); return '<div class="die' + (d.type === 'civic' ? ' civic' : '') + '"' + tip(dieTip(d, r)) + '><b>d' + (d.claimed || d.sides) + '</b>' + esc(d.name) + '<span>' + fmt(r.min) + ' to ' + fmt(r.max) + '</span></div>'; }).join('') + '</div>';
  }
  function diceHtml(list, rolling) {
    return '<div class="dice">' + list.map((d, k) => '<div class="die' + (d.type === 'civic' ? ' civic' : '') + (rolling ? ' rolling' : '') + (!rolling && d.amount === 0 ? ' zero' : '') + '"><b id="die' + k + '">' + (rolling ? '?' : d.roll) + '</b>' + esc(d.name) + (rolling ? '' : '<span>' + fmt(d.amount) + (d.halved ? ' halved' : '') + '</span>') + '</div>').join('') + '</div>';
  }
  function ledgerHtml(L) {
    const d = L.due, r = (dir, a, v) => '<dt><em class="' + dir + '">' + (dir === 'up' ? '&#9650;' : '&#9660;') + '</em>' + a + '</dt><dd>' + v + '</dd>';
    let h = '<dl class="kv">' + r('up', 'Property tax', fmt(L.tax)) + r('up', 'Dice', fmt(L.dice));
    if (L.other) h += r('up', 'Other income', fmt(L.other));
    h += r('down', 'Services', '-' + fmt(d.services)) + r('down', 'Interest', '-' + fmt(d.interest));
    if (L.season === 'W') h += r('down', 'Principal', '-' + fmt(d.principal));
    if (d.note) h += r('down', 'Emergency note', '-' + fmt(d.note));
    return h + '<dt class="tot">Net</dt><dd class="tot">' + signed(L.net) + '</dd></dl>';
  }
  function drawTray() {
    const s = game.s, el = $('tray'); let h = '';
    if (attract || s.phase === 'over') { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const pend = s.pending, def = pend ? B[pend.type] : null, sn = seasonName(game.season()).toLowerCase();
    const turnBtn = '<button type="button" class="btn" data-act="turn"' + tip('<b>Turn the building</b>A quarter turn, so its door faces another way. Key: R. Streets reach whichever side the door is on.') + '>' + ic('turnr', 14) + 'Turn</button>';
    switch (s.phase) {
      case 'offer': {
        const flags = [];
        if (s.demand) flags.push('<span class="ask"' + tip('<b>A citizen request</b>Build it in time for +4 approval. Let it lapse and lose 6.') + '>' + ic('heart', 13) + 'Citizens want ' + esc(FC.an(B[s.demand.type].name.toLowerCase())) + ' &middot; ' + plural(s.demand.due - s.round + 1, 'round') + ' left</span>');
        if (s.fx.recession > 0) flags.push('<span class="warn">' + ic('die', 13) + 'Recession: dice halved for ' + s.fx.recession + ' more</span>');
        if (s.cabArmed) flags.push('<span class="warn">Next bond sleeps 8 rounds, then owes 1.6x</span>');
        if (s.fx.grant) flags.push('<span class="ask">' + ic('coin', 13) + 'Federal grant waiting: ' + fmt(s.fx.grant.amount) + ' off</span>');
        h += head(s.buildsThisRound ? 'Build one more?' : 'Build something this ' + sn + '?', flags.join(''), advanceBtn());
        h += '<div class="hand">' + (s.offers.map(offerCard).join('') || '<p class="lead">Nothing left to build this round.</p>') + '</div>';
        break;
      }
      case 'place': {
        h += head('Place the ' + esc(def.name.toLowerCase()), '', '<div class="acts">' + turnBtn + '<button type="button" class="btn" data-act="cancel">Back</button></div>') +
          '<div class="cols"><div class="mini"><img src="' + FC.thumb(pend.type, night()) + '" alt=""></div><div class="grow"><p class="lead" style="margin:0">' + (ui.touch ? 'Tap' : 'Click') + ' a marked tile' + ((def.size || 1) > 1 ? '. It needs a 2 by 2 block.' : '.') + '</p>' +
          '<p class="note" id="pv">Hover a tile to see what it would do there.</p></div></div>';
        break;
      }
      case 'finance': {
        const q = game.quote(pend.type, pend.cost, ui.term), room = game.debtRoom(), over = pend.cost > room, pv = game.preview(pend.type, pend.i, pend.j), ri = game.effRating();
        h += head('Pay for the ' + esc(def.name.toLowerCase()), fmt(pend.cost), '<div class="acts">' + turnBtn + '<button type="button" class="btn" data-act="move">Move it</button><button type="button" class="btn" data-act="cancel">Cancel</button></div>');
        h += '<div class="cols"><div class="mini"><img src="' + FC.thumb(pend.type, night()) + '" alt=""></div><div class="grow">';
        if (pend.cost > 0) {
          h += '<div class="slider"><label for="term"' + tip('<b>Bond term</b>How many years to spread the principal over. Longer: smaller winter payments, a longer shadow, a higher rate and more interest in total.') + '>Bond term<b id="q-term">' + q.term + ' years</b></label><input type="range" id="term" min="2" max="' + def.life + '" step="1" value="' + q.term + '"></div>' +
            '<div class="tiles"><div class="tile"' + tip('<b>Rate</b>Market ' + s.market.toFixed(2) + '% + ' + FC.SPREADS[ri].toFixed(1) + ' for an ' + FC.RATINGS[ri] + ' rating + ' + FC.TERM_PREMIUM.toFixed(2) + ' for each year of the term, less any tools you hold.') + '><small>Rate</small><b id="q-rate">' + q.rate.toFixed(2) + '%</b></div>' +
            '<div class="tile"' + tip('<b>Interest each round</b>Half a year of interest on what is still owed. It shrinks as principal is repaid.') + '><small><em class="down">&#9660;</em>Interest each round</small><b id="q-int">' + fmt(q.interest1) + '</b></div>' +
            '<div class="tile"' + tip('<b>Principal each winter</b>The cost split evenly over the term, repaid once a year.') + '><small><em class="down">&#9660;</em>Principal each winter</small><b id="q-per">' + fmt(q.per) + '</b></div>' +
            '<div class="tile"' + tip('<b>Total interest</b>Everything this bond costs on top of the price, if it runs its full term.') + '><small>Total interest</small><b id="q-tot">' + fmt(q.total) + '</b></div></div>';
        }
        h += '<div class="fxs" style="margin-top:8px">' + pv.lines.map((l) => autoFx(l)).filter((x) => x.length).map((x) => fxChip(x[0])).join('') + (over ? '<span class="fx bad"' + tip('<b>Over the debt limit</b>Hover the debt chip at the top to see how the limit is set and how to raise it.') + '>' + ic('debt', 13) + fmt(pend.cost - room) + ' over the debt limit</span>' : '<span class="fx"' + tip('<b>Room under the debt limit</b>How much more you may borrow right now.') + '>' + ic('debt', 13) + fmt(room) + ' of borrowing room</span>') + (q.cab ? '<span class="fx bad">Sleeps 8 rounds, then owes 1.6x</span>' : '') + '</div></div>' +
          '<div class="acts" style="flex-direction:column;align-items:stretch">' + (pend.cost > 0 ? '<button type="button" class="btn go big" data-act="bond" data-primary="1"' + (over ? ' disabled' : '') + '>Issue bonds</button>' : '') +
          '<button type="button" class="btn" data-act="cash"' + (pend.cost > 0 ? '' : ' data-primary="1"') + (s.cash < pend.cost ? ' disabled' : '') + '>Pay ' + fmt(pend.cost) + ' cash</button></div></div>';
        break;
      }
      case 'roll': h += head('Built. Ready to end ' + sn + '?', 'this ' + sn + '\'s income dice', advanceBtn()) + forecastHtml(); break;
      case 'reckon': h += head(seasonName(game.season()) + ' goes by', 'income dice rolling') + diceHtml(s.dice, true); break;
      case 'summary': {
        const L = s.ledger, rosy = s.dice.filter((d) => d.rosy);
        h += head(seasonName(L.season) + ' books', 'round ' + s.round, nextBtn()) +
          '<div class="cols"><div><span class="stamp" style="color:var(--' + (L.net < 0 ? 'bad' : 'good') + ')">' + (L.net < 0 ? 'In the red' : 'In the black') + '</span><div class="net ' + (L.net < 0 ? 'neg' : 'pos') + '" id="net">' + signed(L.net) + '</div><p class="note" style="margin-top:2px">Reserves now ' + fmt(s.cash) + '</p></div>' +
          '<div class="grow">' + diceHtml(s.dice, false) + (L.covered ? '<p class="note">The rainy-day fund covered ' + fmt(L.covered) + '.</p>' : '') + rosy.map((d) => '<p class="note"><span class="warn">Rosy forecast: the ' + esc(d.name.toLowerCase()) + ' was promised a d' + d.rosy + ' and is a d' + d.sides + '</span></p>').join('') + '</div>' + ledgerHtml(L) + '</div>';
        break;
      }
      case 'shortfall': {
        const o = game.cureOptions();
        h += head('Short by ' + fmt(o.short), 'reserves are empty: something has to give') + '<div class="hand">' +
          plainCard('cure', 'cut', o.cut.label, o.cut.note, 1) + plainCard('cure', 'note', o.note.label, o.note.note, 2, o.note.disabled) + plainCard('cure', 'miss', o.miss.label, o.miss.note, 3) + '</div>';
        break;
      }
      case 'event': {
        const v = game.eventView();
        h += head(esc(v.title), v.choices.length > 1 ? 'your call' : 'news') + '<p class="lead">' + esc(v.text) + '</p><div class="hand">' + v.choices.map((c, k) => plainCard('event', k, c.label, c.note, k + 1)).join('') + '</div>';
        break;
      }
      case 'election': {
        const e = s.election;
        h += head(ic('vote', 20) + 'Election day', 'term ' + e.term, '<button type="button" class="btn go big" data-act="elect" data-primary="1">' + (e.passed ? 'Take office' : 'Concede') + '<span class="arr">&#9654;</span></button>') + '<div class="cols"><div class="grow"><div class="vote"><i id="votebar" style="width:0%"></i><u style="left:calc(' + e.target + '% - 2px)"></u><span style="left:' + e.target + '%">' + e.target + '%</span></div>' +
          '<p class="lead" style="margin:8px 0 0">' + (e.passed ? 'Re-elected with ' + e.approval + '% of the vote.' : 'Voted out with ' + e.approval + '%. It takes more than ' + e.target + '%.') + '</p></div><div class="net ' + (e.passed ? 'pos' : 'neg') + '">' + e.approval + '%</div></div>';
        break;
      }
      case 'ordinance': {
        h += head('The council offers an ordinance', 'pick one small, lasting change', '<button type="button" class="btn" data-act="ord" data-k="-1">Pass none</button>') + '<div class="hand">' +
          s.ordChoices.map((key, k) => pickCard('ord', k, FC.ORDS[key], k + 1, '#7AD6A8')).join('') + '</div>';
        break;
      }
      case 'tool': {
        h += head('You won. Pick a finance tool', s.election && s.election.annexed ? 'and the town annexed new land' : 'keep one', '<button type="button" class="btn" data-act="tool" data-k="-1">Take nothing</button>') + '<div class="hand">' +
          s.toolChoices.map((key, k) => pickCard('tool', k, FC.TOOLS[key], k + 1, '#FFC53D')).join('') + '</div>';
        break;
      }
    }
    el.innerHTML = h + '</div>';
    if (s.phase === 'election') requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('votebar'); if (b) b.style.width = s.election.approval + '%'; }));
  }

  /* ---------- map marks and the tile note ---------- */
  function anchorFor(type, i, j) {
    const w = B[type].size || 1; if (w === 1) return [i, j];
    for (const [a, b] of [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]]) if (game.canPlace(type, a, b)) return [a, b];
    return [i, j];
  }
  function setMarks() {
    const s = game.s; R.marks = null; R.ghost = null; R.hover = null;
    if (attract) return;
    const hv = ui.hover, aff = (list) => list.map((m) => { const p = toView(m.i, m.j, 1); return { i: p[0], j: p[1], kind: m.kind }; });
    if (s.phase === 'place') {
      const type = s.pending.type, w = B[type].size || 1; R.marks = { valid: game.validTiles(type).map((t) => toView(t[0], t[1], 1)), affect: [] };
      if (hv) {
        const [i, j] = anchorFor(type, hv[0], hv[1]), ok = game.canPlace(type, i, j), p = toView(i, j, w); R.hover = { i: p[0], j: p[1], w, ok };
        if (ok) { R.ghost = { type, i: p[0], j: p[1], w, rot: s.pending.rot != null ? s.pending.rot : game.frontage(i, j, w) }; const pv = game.preview(type, i, j); R.marks.affect = aff(pv.tiles); const el = $('pv'); if (el) el.textContent = pv.lines.length ? pv.lines.join('. ') + '.' : 'A free tile.'; }
      }
    } else if (s.phase === 'finance') {
      const pd = s.pending, w = B[pd.type].size || 1, p = toView(pd.i, pd.j, w);
      R.ghost = { type: pd.type, i: p[0], j: p[1], w, rot: pd.rot || 0, term: pd.cost > 0 ? ui.term : 0, solid: true }; R.marks = { affect: aff(game.preview(pd.type, pd.i, pd.j).tiles) };
    } else if (hv) { const p = toView(hv[0], hv[1], 1); R.hover = { i: p[0], j: p[1], w: 1 }; }
    drawTip();
  }
  function drawTip() {
    const el = $('tip'), hv = ui.hover, s = game.s;
    if (attract || !hv || s.phase === 'place') { el.innerHTML = ''; return; }
    const t = game.T(hv[0], hv[1]); let h = '';
    if (t.t === 'w') h = '<b>Water</b>Nothing can be built here, but streets will bridge it.';
    else if (t.t === 'o') h = '<b>Outside the city limits</b>Another town\'s land.';
    else if (t.x && !t.o) h = '<b>Woods</b>Not yours yet. Win an election to annex the next ring.';
    else if (!t.o) h = t.c ? '<b>Beach</b>Empty. Storm surges reach it unless a seawall is within 2 tiles.' : '<b>Empty lot</b>Free to build on.';
    else if (t.o.k === 'hall') h = '<b>' + (s.city ? 'City hall' : 'Town hall') + '</b>Paid for long ago, so it casts no shadow.';
    else if (t.o.k === 'home') {
      const bonus = game.homeBonus(hv[0], hv[1]), r = game.rise(hv[0], hv[1]), n = r.floors, pct = Math.max(1, Math.round(r.chance * 100));
      const sides = r.top ? '' : 'Built up on ' + r.built + ' of 8 sides' + (r.needTall ? ', ' + r.tall + ' of them ' + (r.to - 1) + ' floors or taller' : '') + '. ';
      h = '<b>' + (n > 1 ? 'Apartments: ' + n + ' homes' : 'Home') + '</b>Pays ' + fmt((FC.HOME_TAX.S + bonus) * n) + ' property tax every round' + (bonus ? ', more than most thanks to its neighbours' : '') + ', and costs ' + fmt(FC.HOME_COST * n) + ' in services. ' +
        (r.top ? 'As tall as it can go.' : sides + (r.ok ? 'It may add a floor: ' + pct + '% a round' + (r.transit ? ', helped by the transit stop.' : '.') : 'A ' + ['', '', 'second', 'third', 'fourth'][r.to] + ' floor needs ' + r.needBuilt + ' sides built up' + (r.needTall ? ', ' + r.needTall + ' of them ' + (r.to - 1) + ' floors or taller.' : '.')));
    }
    else { const b = game.bById(t.o.id), bond = s.bonds.find((q) => q.bid === b.id); h = '<b>' + esc(B[b.type].name) + '</b>' + esc(B[b.type].gives) + '. ' + (bond ? fmt(bond.out) + ' owed at ' + bond.rate.toFixed(2) + '%, ' + plural(bond.yearsLeft, 'year') + ' of shadow left.' : 'No debt, so no shadow.'); }
    el.innerHTML = h;
  }

  /* ---------- hover notes ---------- */
  let ttFor = null, ttTimer = 0;
  function showTip(el) {
    const tt = $('tt'); tt.innerHTML = el.getAttribute('data-tip'); tt.hidden = false; ttFor = el;
    const r = el.getBoundingClientRect(), w = tt.offsetWidth, h = tt.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let y = r.top + r.height / 2 < vh * 0.45 ? r.bottom + 8 : r.top - h - 8; // top of the screen: open downward; lower down: open upward
    if (y < 6) y = r.bottom + 8; if (y + h > vh - 6) y = Math.max(6, vh - h - 6);
    tt.style.left = Math.max(6, Math.min(vw - w - 6, r.left + r.width / 2 - w / 2)) + 'px'; tt.style.top = y + 'px';
  }
  function hideTip() { const tt = $('tt'); if (tt) tt.hidden = true; ttFor = null; }

  /* ---------- sync ---------- */
  function toasts() {
    const s = game.s, box = $('toasts'); if (attract) return;
    const fresh = s.log.filter((l) => l.n > ui.logSeen).slice(-4); ui.logSeen = s.logN || 0;
    for (const l of fresh) { const el = document.createElement('div'); el.className = 'toast ' + (l.k === 'good' || l.k === 'bad' ? l.k : ''); el.textContent = l.t; box.appendChild(el); setTimeout(() => el.remove(), 4300); }
    while (box.children.length > 4) box.firstChild.remove();
  }
  function sync() {
    const s = game.s, want = attract ? shown : game.season();
    if (want !== shown) { R.flip(shown, want, performance.now()); shown = want; if (!attract) sfx.flip(); }
    document.body.dataset.season = shown; hideTip();
    drawHud(); drawRail(); drawTray(); toasts(); fit(); setMarks(); drawCoach();
    if (!attract) {
      if (s.phase === 'over') {
        store.del(SAVE); const best = store.get(BEST) || {}, cur = best[s.diff];
        if (!cur || s.over.score > cur.score) { best[s.diff] = { score: s.over.score, terms: s.over.terms }; store.set(BEST, best); }
        if (ui.lastPhase !== 'over') { sfx.lose(); showOver(); }
      } else if (s.phase !== 'reckon') store.set(SAVE, s);
      if (s.phase === 'election' && ui.lastPhase !== 'election') { if (s.election.passed) { sfx.win(); confetti(); } else sfx.bad(); }
      if (s.phase === 'shortfall' && ui.lastPhase !== 'shortfall') sfx.bad();
      ui.lastPhase = s.phase;
    }
  }
  function popNew() {
    const s = game.s, now = performance.now();
    (s.anim.grown || []).forEach(([i, j], k) => { R.pop('h' + i + '_' + j, now, 500 + k * 180); floatAt(i, j, 16, 'New home +' + fmt(FC.HOME_TAX.S) + ' a round', 'good', 700 + k * 180); });
    (s.anim.raised || []).forEach(([i, j, n], k) => { R.pop('h' + i + '_' + j, now, 600 + k * 180); floatAt(i, j, 16 + n * 6, (n === 2 ? 'Apartments +' : 'New floor +') + fmt(FC.HOME_TAX.S) + ' a round', 'good', 800 + k * 180); });
    s.anim.raised = [];
    s.anim.grown = [];
  }
  function payFloats() {
    const s = game.s, L = s.ledger; if (!L) return;
    const hall = s.hall || [0, 0]; floatAt(hall[0], hall[1], 26, '+' + fmt(L.tax) + ' tax', 'good', 0);
    s.dice.forEach((d, k) => {
      if (d.key[0] === 'b') { const b = game.bById(+d.key.slice(1)); if (b && b.i >= 0) floatAt(b.i + (b.w - 1) / 2, b.j + (b.w - 1) / 2, 20, '+' + fmt(d.amount), d.amount ? 'gold' : 'bad', 200 + k * 140); }
      else if (d.key === 'main') floatAt(hall[0], hall[1], 26, '+' + fmt(d.amount), d.amount ? 'gold' : 'bad', 350);
    });
    if (L.net >= 0) sfx.coin(); else sfx.bad();
  }

  /* ---------- actions ---------- */
  function act(a, k) {
    const s = game.s;
    switch (a) {
      case 'sound': ui.muted = !ui.muted; store.set(MUTE, ui.muted); drawHud(); if (!ui.muted) sfx.tap(); return;
      case 'rail': ui.rail = !ui.rail; drawRail(); return;
      case 'rotl': case 'rotr': {
        const dir = a === 'rotr' ? 1 : -1, st = $('stage').getBoundingClientRect(), mid = tileAtClient(st.left + st.width / 2, st.top + st.height / 2), was = ui.at || ui.pan;
        if (ui.spin) { ui.spin = null; slide(ui.pan[0], ui.pan[1]); } // a turn already under way: measure from where the map will rest
        ui.rot = (ui.rot + dir) & 3; if (mid) centerOn(mid[0], mid[1]);
        if (!reduce.matches) { // the map is seen turning; ui.rot is already where it will end up
          const now = performance.now(); R.turn(dir, now); ui.spin = null;
          if (mid && ui.zoom > 1) { const v = toView(mid[0], mid[1], 1); ui.spin = { u: v[0] + 0.5, v: v[1] + 0.5, res: [0, 0], phi: R.angle(now) }; const o = spinShift(now); ui.spin.res = [was[0] - ui.pan[0] - o[0], was[1] - ui.pan[1] - o[1]]; slide(was[0], was[1]); }
        }
        sfx.turn(); setMarks(); return;
      }
      case 'zin': stepZoom(1); return;
      case 'zout': stepZoom(-1); return;
      case 'turn': if (game.rotatePending(1)) { sfx.turn(); setMarks(); store.set(SAVE, s); } return;
      case 'offer': if (game.chooseOffer(+k)) { ui.term = Math.min(B[s.pending.type].life, 8); sfx.tap(); } break;
      case 'cancel': game.cancelPending(); break;
      case 'move': game.replace(); break;
      case 'bond': case 'cash': {
        const p = Object.assign({}, s.pending); const b = game.finance(a, ui.term); if (!b) break;
        R.pop('b' + b.id, performance.now()); sfx.place(); if (a === 'bond') sfx.bond();
        floatAt(p.i + ((b.w || 1) - 1) / 2, p.j + ((b.w || 1) - 1) / 2, 24, a === 'bond' ? 'Bonds issued' : '-' + fmt(p.cost), a === 'bond' ? 'gold' : 'bad', 250);
        break;
      }
      case 'refi': if (game.refinance(+k)) sfx.bond(); break;
      case 'advance': {
        if (ui.rolling || !game.endSeason()) break;
        ui.rolling = true; sfx.roll(); sync();
        const iv = setInterval(() => s.dice.forEach((d, n) => { const el = $('die' + n); if (el) el.textContent = 1 + Math.floor(Math.random() * d.sides); }), 70);
        setTimeout(() => { clearInterval(iv); ui.rolling = false; game.reckon(); sync(); payFloats(); }, reduce.matches ? 10 : 850); return;
      }
      case 'proceed': { const r = s.round; game.proceed(); if (s.round !== r) popNew(); break; }
      case 'cure': if (!game.cure(k)) return; break;
      case 'event': { const r = s.round; game.chooseEvent(+k); sfx.tap(); if (s.round !== r) popNew(); break; }
      case 'elect': { const r = s.round; game.confirmElection(); if (s.round !== r) popNew(); if (s.election && s.election.annexed) ui.fitKey = ''; break; }
      case 'tool': game.chooseTool(+k < 0 ? null : +k); sfx.tap(); popNew(); break;
      case 'ord': game.chooseOrdinance(+k < 0 ? null : +k); sfx.tap(); popNew(); break;
      case 'again': newGame(s.diff, s.city); return;
      case 'menu': case 'help': showStart(true); return;
      case 'city': ui.city = k || null; document.querySelectorAll('.place').forEach((el) => { const on = (el.dataset.k || '') === (ui.city || ''); el.classList.toggle('sel', on); el.setAttribute('aria-pressed', on); }); sfx.tap(); return;
      case 'start': newGame(k, ui.city); return;
      case 'tutorial': newGame('easy', null, true); return;
      case 'tutnext': tutNext(); return;
      case 'tutskip': tutEnd(false); return;
      case 'resume': hideOverlay(); return;
    }
    sync();
  }
  function openOnTown() { if (game.s.N >= 14 && game.s.city) { ui.zoom = game.s.N >= 16 ? 2 : 1.5; fit(); centerOn(game.s.hall[0], game.s.hall[1]); } } // a big city opens zoomed in on its centre
  function newGame(diff, city, tutorial) {
    stopAttract(); game = new FC.Game(tutorial ? { diff: 'easy', seed: 4 } : { diff, city: city || null }); // the tutorial always plays the same small town
    if (tutorial) { game.s.tut = { seen: {} }; if (!store.get(TUTOR)) store.set(TUTOR, 'started'); }
    ui.coach = null; for (const x of TUT) x.shown = false; R.shadowLen = {}; R.popAt = {}; ui.fitKey = ''; ui.hover = null; ui.rot = 0; ui.zoom = 1; ui.pan = [0, 0]; ui.logSeen = game.s.logN || 0; ui.lastPhase = '';
    shown = 'S'; hideOverlay(); sync(); sfx.win(); openOnTown();
  }


  /* ---------- tutorial ----------
     An ordinary easy run with a coach beside it. Each step says when it applies; the coach shows the first one
     not yet seen that applies now, so the player can wander off and it picks up wherever they are. A step with
     `until` waits for the player to do the thing; the others wait for Next. Progress lives in game.s.tut, so it
     is saved and dropped with the run. Nothing is locked: every control works as usual throughout. */
  const one = (sel) => { const el = document.querySelector(sel); return el && el.getClientRects().length ? el : null; };
  const TUT = [
    { id: 'hello', when: (s) => s.phase === 'offer', title: (s) => 'Welcome to ' + esc(s.town),
      text: () => 'You are the new mayor. Build what people ask for, pay the bondholders every six months, and hold more than ' + FC.WIN_AT + '% approval to win each election. This walk-through covers your first term. Go at your own pace, and skip it whenever you like.' },
    { id: 'clock', when: (s) => s.phase === 'offer', target: () => [one('#when')], title: () => 'The calendar',
      text: () => 'A round is six months: summer, then winter. Four rounds make a term, and the gold pip is election day.' },
    { id: 'approval', when: (s) => s.phase === 'offer', target: () => [one('.apt') || one('.chip.ap')], title: () => 'Approval',
      text: () => 'This is your job on the line. It slides a little every round, because voters come to expect more. Openings and granted requests push it up. Hover it to see where you are heading.' },
    { id: 'money', when: (s) => s.phase === 'offer', target: () => [one('#tre')], title: () => 'The treasury',
      text: () => 'Reserves are your cash. In is what this season should bring and Out is what it must pay. The bar shows where the income dice can land against the bills.' },
    { id: 'town', when: (s) => s.phase === 'offer', target: () => [one('.chip.hm'), one('.chip.ds')], title: () => 'Homes and districts',
      text: () => 'Every home pays property tax and costs services. Families move in on their own when approval is high, and crowded homes grow into apartments. Buildings add district points: the lowest district sets the town level, and each level adds an income die.' },
    { id: 'credit', when: (s) => s.phase === 'offer', target: () => [one('.chip.db'), one('.chip.sc'), one('.chip.rt'), one('.chip.mk')], title: () => 'Debt and credit',
      text: () => 'What you owe and the limit on it, the payments ahead, your credit rating and the market rate. The rating and the market set the price of every new bond.' },
    { id: 'map', when: (s) => s.phase === 'offer', target: () => [one('.turn')], title: () => 'The map',
      text: () => 'Q and E turn the town. The mouse wheel or a pinch zooms, and a drag moves it. Hover almost anything on screen for an explanation.' },
    { id: 'pick', when: (s) => s.phase === 'offer', until: (s) => s.phase !== 'offer', target: () => [one('#tray .hand')], title: () => 'Build something', todo: 'Pick a card',
      text: (s) => (s.demand ? 'Citizens have asked for ' + esc(FC.an(B[s.demand.type].name.toLowerCase())) + '. Building it in time adds 4 approval, and letting the request lapse costs 6. ' : '') + 'You may build one project a round. Each card shows what it does and what it costs.' },
    { id: 'place', when: (s) => s.phase === 'place', until: (s) => s.phase !== 'place', title: () => 'Choose a spot', todo: 'Click a marked tile',
      text: () => 'The dots mark where it fits. Hover a tile to see what the building would do there: many of them help the homes beside them. R turns it.' },
    { id: 'term', when: (s) => s.phase === 'finance' && s.pending.cost > 0, target: () => [one('#tray .slider')], title: () => 'Set the bond term',
      text: () => 'Borrowing spreads the cost over years. A longer term means smaller winter payments, a higher rate and more interest in total. Drag the slider and watch the shadow on the map: one stripe a year.' },
    { id: 'pay', when: (s) => s.phase === 'finance', until: (s) => s.phase !== 'finance', target: () => [one('#tray [data-act=bond]'), one('#tray [data-act=cash]')], title: () => 'Bonds or cash', todo: 'Choose how to pay',
      text: () => 'Issue bonds to borrow the cost, or pay it out of reserves. Borrowing keeps cash on hand for a bad roll of the dice.' },
    { id: 'bond', when: (s) => s.bonds.length > 0 && (s.phase === 'roll' || s.phase === 'offer'), target: () => [one('#rail')], title: () => 'Your first bond',
      text: () => 'Each stripe is a year left to run. Interest is due every round, and a slice of principal every winter. The shadow beside the building shrinks as the bond is paid down.' },
    { id: 'end', when: (s) => s.phase === 'roll', until: (s) => s.phase !== 'roll', target: () => [one('#tray [data-act=advance]')], title: () => 'End the season', todo: 'Press the gold button',
      text: () => 'Six months go by. Property tax arrives, the income dice roll, and services and bond payments go out.' },
    { id: 'books', when: (s) => s.phase === 'summary', until: (s) => s.phase !== 'summary', target: () => [one('#tray')], title: () => 'The books', todo: 'Start the next season',
      text: () => 'Net is what the season added to reserves. If a season ever leaves you short, you choose between cutting services, an emergency note and a missed payment.' },
    { id: 'news', when: (s) => s.phase === 'event', until: (s) => s.phase !== 'event', target: () => [one('#tray')], title: () => 'News', todo: 'Pick a response',
      text: () => 'Between seasons, something sometimes happens. Each choice lists what it would do.' },
    { id: 'short', when: (s) => s.phase === 'shortfall', until: (s) => s.phase !== 'shortfall', target: () => [one('#tray')], title: () => 'A shortfall', todo: 'Choose one',
      text: () => 'Reserves ran out before the bills did. Cutting services costs approval, a note is repaid with interest next round, and a missed payment hurts your rating.' },
    { id: 'season2', when: (s) => s.phase === 'offer' && s.round > 1, target: () => [one('#tre')], title: () => (game.season() === 'W' ? 'Winter' : 'A new season'),
      text: () => 'Bond principal comes due in winter, so Out is larger then. Check the treasury before you build again.' },
    { id: 'onward', when: (s) => s.phase === 'offer' && s.round > 1 && s.termsWon < 1, title: () => 'On to the election',
      text: () => 'Keep building what the town asks for and keep an eye on approval. The election comes at the end of round four.' },
    { id: 'course', when: (s) => s.phase === 'offer' && s.round > 2 && s.termsWon < 1, target: () => [one('.apt') || one('.chip.ap')], title: () => 'Are you on course?',
      text: () => 'Hover approval to see where it is heading by election day. If that is close to ' + FC.WIN_AT + '%, open something with a strong approval boost before the vote.' },
    { id: 'eve', when: (s) => s.phase === 'offer' && s.round > 3 && s.termsWon < 1, target: () => [one('#when')], title: () => 'The last season of the term',
      text: () => 'The election follows this season\'s books. Whatever you open now still counts.' },
    { id: 'vote', when: (s) => s.phase === 'election', until: (s) => s.phase !== 'election', target: () => [one('#tray')], title: () => 'Election day', todo: (s) => (s.election && s.election.passed ? 'Take office' : 'Concede'),
      text: (s) => (s.election && s.election.passed ? 'More than ' + FC.WIN_AT + '% of the town backed you. Every term from here, approval slides faster and news comes more often.' : 'It takes more than ' + FC.WIN_AT + '% to stay in office. A run ends here or in a default; either way you can start again.') },
    { id: 'tool', when: (s) => s.phase === 'tool', until: (s) => s.phase !== 'tool', target: () => [one('#tray')], title: () => 'A finance tool', todo: 'Pick one, or take nothing',
      text: () => 'Each election you win lets you keep one tool for the rest of the run. Hover a card for the details.' },
    { id: 'ord', when: (s) => s.phase === 'ordinance', until: (s) => s.phase !== 'ordinance', target: () => [one('#tray')], title: () => 'An ordinance', todo: 'Pick one, or pass none',
      text: () => 'The council offers a small, lasting change to the rules of your town.' },
    { id: 'done', last: true, when: (s) => s.termsWon > 0 && s.phase === 'offer', target: () => [one('#btn-new')], title: () => 'That is the whole game',
      text: () => 'Build, borrow, roll the dice and face the voters, for as many terms as you can last. Keep playing this town, or start a new run from the menu.' },
  ];
  function tutStep() {
    const s = game.s, t = s.tut; if (!t) return null;
    for (let guard = 0; guard < TUT.length; guard++) {
      const st = TUT.find((x) => !t.seen[x.id] && x.when(s)); if (!st) return null;
      if (st.until && st.shown && st.until(s)) { t.seen[st.id] = 1; st.shown = false; continue; } // they did it
      return st;
    }
    return null;
  }
  function drawCoach() {
    const el = $('coach'), on = game && !attract && !ui.overlay && game.s.tut && game.s.phase !== 'over' && game.s.phase !== 'reckon';
    // a step that waits on the player counts as done once what it asked for has happened, even if the phase has moved on
    if (on) for (const x of TUT) if (x.until && x.shown && !game.s.tut.seen[x.id] && !x.when(game.s)) { game.s.tut.seen[x.id] = 1; x.shown = false; }
    const st = on ? tutStep() : null;
    if (!st) { el.hidden = true; $('ring').hidden = true; ui.coach = null; return; }
    st.shown = true; el.hidden = false;
    if (ui.coach !== st) {
      ui.coach = st;
      el.innerHTML = '<h3>' + ic('book', 20) + st.title(game.s) + '</h3><p>' + st.text(game.s) + '</p><div class="acts">' +
        (st.until ? '<span class="todo">' + esc(typeof st.todo === 'function' ? st.todo(game.s) : st.todo) + '</span>' : '<button type="button" class="btn go" data-act="tutnext">' + (st.last ? 'Finish' : 'Next') + '<span class="arr">&#9654;</span></button>') +
        (st.last ? '' : '<button type="button" class="lnk" data-act="tutskip">Skip the tutorial</button>') + '</div>';
    }
    placeRing();
  }
  function placeRing() {
    const ring = $('ring'), st = ui.coach, els = st && st.target ? st.target().filter(Boolean) : [];
    if (!els.length || ui.overlay) { ring.hidden = true; return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const el of els) { const r = el.getBoundingClientRect(); x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); }
    ring.hidden = false; ring.style.left = x0 - 6 + 'px'; ring.style.top = y0 - 6 + 'px'; ring.style.width = x1 - x0 + 12 + 'px'; ring.style.height = y1 - y0 + 12 + 'px';
  }
  function tutNext() {
    const st = ui.coach, s = game.s; if (!st || !s.tut) return;
    if (st.last) { tutEnd(true); return; }
    s.tut.seen[st.id] = 1; sfx.tap(); store.set(SAVE, s); drawCoach();
  }
  function tutEnd(finished) {
    const s = game.s; if (!s.tut) return;
    s.tut = null; store.set(TUTOR, 'done'); if (s.phase !== 'over') store.set(SAVE, s);
    drawCoach(); if (finished) { sfx.win(); confetti(); }
  }

  /* ---------- sheets ---------- */
  const ANYTOWN = ['........', '.....~..', '....~~..', '....~...', '..H.~...', '....~~..', '.....~..', '........'];
  function miniMap(key) { // a top-down sketch of a map, north up
    const rows = key ? FC.CITIES[key].map : ANYTOWN, N = rows.length, col = { '.': '#7CC752', '~': '#4AA3DF', _: '#E6E0CF', H: '#E5484D', p: '#2F7C42', b: '#F0DBA4' }; let r = '';
    rows.forEach((row, y) => { for (let x = 0; x < N; x++) { let w = 1; while (x + w < N && row[x + w] === row[x]) w++; r += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="1" fill="' + col[row[x]] + '"/>'; x += w - 1; } });
    return '<svg class="px mm" viewBox="0 0 ' + N + ' ' + N + '" width="60" height="60" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  }
  function showStart(canResume) {
    const best = store.get(BEST) || {}, live = canResume && game && !attract && game.s.phase !== 'over', tried = store.get(TUTOR) === 'done';
    const mode = (k, art, line) => { const d = FC.DIFFS[k], b = best[k]; return '<button type="button" class="pc" data-act="start" data-k="' + k + '"><img src="' + FC.thumb(art, false) + '" alt=""><div class="nm">' + d.name + '</div><div class="gd">' + line + '</div>' + (b ? '<div class="ft" style="justify-content:center"><span class="tag odd">Best: ' + plural(b.terms, 'term') + ', ' + b.score + ' pts</span></div>' : '') + '</button>'; };
    const place = (k, name, where, trait, line) => '<button type="button" class="place' + ((ui.city || '') === k ? ' sel' : '') + '" data-act="city" data-k="' + k + '" aria-pressed="' + ((ui.city || '') === k) + '"' + tip('<b>' + esc(name) + '</b>' + esc(line)) + '>' + miniMap(k) + '<b>' + esc(name) + '</b><small>' + esc(where) + '</small><em>' + esc(trait) + '</em></button>';
    $('overlay').innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="Faith and Credit">' +
      '<h2><span class="coin">' + ic('coin', 44) + '</span>Faith &amp; Credit</h2><p class="sub">Run a town on borrowed money. Build what people ask for, pay the bondholders every six months, and stay above 50% for as many elections as you can.</p>' +
      (live ? '<div class="acts" style="margin-top:12px"><button type="button" class="btn go" data-act="resume">Back to your run</button></div>' : '') +
      '<div class="tutcta' + (tried ? ' seen' : '') + '">' + ic('book', tried ? 18 : 24) + '<div><b>' + (tried ? 'Tutorial' : 'First time here? Try the tutorial') + '</b><span>A guided first term in a small town: the screen, building, bonds and your first election. About five minutes.</span></div><button type="button" class="btn' + (tried || live ? '' : ' go') + '" data-act="tutorial">Play the tutorial</button></div>' +
      '<h3>1. Pick a place</h3><div class="places">' + place('', 'Anytown', 'A new map every run', 'No quirks', 'A made-up town with a fresh map each time. Medium and hard add a river; hard adds a coast.') +
      FC.CITY_ORDER.map((k) => { const C = FC.CITIES[k]; return place(k, C.name, C.where, C.trait, C.line + ' A rough sketch of the real shape.'); }).join('') + '</div>' +
      '<h3>2. Pick a difficulty to start</h3><div class="modes">' +
      mode('easy', 'home', 'Calm dice and steady rates. The state covers one missed payment.') +
      mode('medium', 'school', 'Swinging rates, a recession, and forecasts that flatter.') +
      mode('hard', 'stadium', 'Wild dice, impatient voters, and one missed payment ends it.') +
      '</div><ol class="how"><li>' + ic('crane', 16) + 'Build one project a round, or none.</li><li>' + ic('debt', 16) + 'Pay cash or issue bonds. Debt casts a striped shadow: one stripe a year.</li><li>' + ic('sun', 16) + 'End the season: taxes and dice come in, services and bond payments go out.</li><li>' + ic('vote', 16) + 'Every fourth round is an election. Voters expect more each term.</li></ol>' +
      '<p class="best">Hover almost anything for what it means. Q and E turn the map, the mouse wheel or a pinch zooms it and a drag moves it. R turns a building before you place it. <span class="ver">Version ' + FC.VERSION + '</span></p></div>';
    $('overlay').hidden = false; ui.overlay = 'start'; drawCoach();
    const first = $('overlay').querySelector(live ? 'button' : '.place'); if (first) first.focus(); // never the tutorial button: it is an offer, not the default
  }
  function showOver() {
    const s = game.s, o = s.over, best = (store.get(BEST) || {})[s.diff];
    $('overlay').innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="Run over" style="max-width:520px">' +
      '<h2 style="font-size:40px">' + (o.reason === 'default' ? 'The town defaulted' : 'Voted out') + '</h2><p class="sub">' + esc(s.town) + ' kept you for ' + plural(o.terms, 'term') + ' and ' + o.round + ' rounds. ' + esc(o.title) + '.</p>' +
      '<div class="cols" style="margin-top:12px;align-items:flex-start"><div><div class="score">' + o.score + '</div><p class="note" style="margin:0">points on ' + game.d.name.toLowerCase() + (best ? ' &middot; best ' + best.score : '') + '</p></div>' +
      '<dl class="kv grow">' + o.parts.map((p) => '<dt>' + esc(p[0]) + '</dt><dd>' + (p[1] > 0 ? '+' : '') + p[1] + '</dd>').join('') + (o.mult !== 1 ? '<dt>' + game.d.name + ' mode</dt><dd>x' + o.mult + '</dd>' : '') + '<dt class="tot">Score</dt><dd class="tot">' + o.score + '</dd></dl></div>' +
      '<p class="note">Interest paid over the run: ' + fmt(s.stats.interest) + '. Most debt carried at once: ' + fmt(s.stats.peakDebt) + '.</p>' +
      '<div class="acts" style="margin-top:14px"><button type="button" class="btn go big" data-act="again">Play again</button><button type="button" class="btn" data-act="menu">Change town</button></div></div>';
    $('overlay').hidden = false; ui.overlay = 'over';
  }
  function hideOverlay() { $('overlay').hidden = true; ui.overlay = null; hideTip(); drawCoach(); }
  function startAttract() {
    attract = true; game = demoTown(); shown = 'S'; ui.rot = 0;
    attractTimer = setInterval(() => { if (!attract) return; const to = shown === 'S' ? 'W' : 'S'; R.flip(shown, to, performance.now()); shown = to; document.body.dataset.season = shown; drawHud(); if (to === 'W') for (const b of game.s.bonds) b.yearsLeft = Math.max(1, b.yearsLeft - 1); }, 4600);
  }
  function stopAttract() { attract = false; clearInterval(attractTimer); }

  /* ---------- input ---------- */
  const tileFromEvent = (e) => tileAtClient(e.clientX, e.clientY);
  function wire() {
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; act(b.dataset.act, b.dataset.k); });
    document.addEventListener('input', (e) => {
      if (e.target.id !== 'term') return; ui.term = +e.target.value; const p = game.s.pending; if (!p) return;
      const q = game.quote(p.type, p.cost, ui.term);
      $('q-term').textContent = q.term + ' years'; $('q-rate').textContent = q.rate.toFixed(2) + '%'; $('q-int').textContent = fmt(q.interest1); $('q-per').textContent = fmt(q.per); $('q-tot').textContent = fmt(q.total);
      if (R.ghost) R.ghost.term = ui.term;
    });
    document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const el = e.target.closest ? e.target.closest('[data-tip]') : null; if (el) { if (el !== ttFor) showTip(el); } else if (ttFor) hideTip(); });
    document.addEventListener('pointerdown', (e) => { clearTimeout(ttTimer); const el = e.pointerType === 'touch' && e.target.closest ? e.target.closest('[data-tip]') : null; if (el && !el.closest('button')) { showTip(el); ttTimer = setTimeout(hideTip, 4500); } else hideTip(); });
    document.addEventListener('focusin', (e) => { const el = e.target.closest ? e.target.closest('[data-tip]') : null; if (el && e.target.matches(':focus-visible')) showTip(el); });
    document.addEventListener('focusout', hideTip);
    const cv = $('map');
    cv.addEventListener('pointermove', (e) => { ui.touch = e.pointerType === 'touch'; const t = tileFromEvent(e); const same = (t && ui.hover && t[0] === ui.hover[0] && t[1] === ui.hover[1]) || (!t && !ui.hover); if (same) return; ui.hover = t; setMarks(); });
    cv.addEventListener('pointerleave', () => { ui.hover = null; setMarks(); });
    // drag to move a zoomed map; the wheel zooms about the cursor
    let drag = null, pinch = null; const pts = new Map();
    cv.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]); if (attract) return;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; drag = null; return; } // two fingers: pinch to zoom
      if (ui.zoom > 1) { drag = { x: e.clientX, y: e.clientY, px: ui.pan[0], py: ui.pan[1], moved: false }; try { cv.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ } }
    });
    cv.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = d / pinch.d;
        if (r > 1.3 || r < 0.77) { stepZoom(r > 1 ? 1 : -1, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch.d = d; }
        ui.dragged = performance.now(); return;
      }
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return; drag.moved = true; ui.pan = [drag.px + dx, drag.py + dy]; fit();
    });
    const drop = (e) => { pts.delete(e.pointerId); if (pinch) { ui.dragged = performance.now(); if (pts.size < 2) pinch = null; } if (drag && drag.moved) ui.dragged = performance.now(); drag = null; };
    cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);
    $('stage').addEventListener('wheel', (e) => { if (attract || ui.overlay) return; e.preventDefault(); stepZoom(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY); }, { passive: false });
    cv.addEventListener('click', (e) => {
      if (ui.dragged && performance.now() - ui.dragged < 250) return; // that was a drag, not a click
      if (attract || game.s.phase !== 'place') return; const t = tileFromEvent(e); if (!t) return;
      const [i, j] = anchorFor(game.s.pending.type, t[0], t[1]); if (game.place(i, j)) { ui.hover = null; sfx.tap(); sync(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
      if (ui.overlay) { if (e.key === 'Escape' && ui.overlay === 'start' && game && !attract) hideOverlay(); return; }
      const key = e.key.toLowerCase();
      if (key === 'q') act('rotl'); else if (key === 'e') act('rotr'); else if (key === 'r') act('turn'); else if (key === '+' || key === '=') act('zin'); else if (key === '-') act('zout');
      else if (e.key >= '1' && e.key <= '3') { const c = $('tray').querySelectorAll('button.pc')[+e.key - 1]; if (c && !c.disabled) { e.preventDefault(); c.click(); } }
      else if (e.key === 'Enter') { const b = (!$('coach').hidden && $('coach').querySelector('[data-act=tutnext]')) || $('tray').querySelector('[data-primary]'); if (b && !b.disabled && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); b.click(); } }
      else if (e.key === 'Escape') { const s = game.s; if (s.phase === 'finance') act('move'); else if (s.phase === 'place') act('cancel'); }
    });
    let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (game) fit(); }, 120); });
  }

  /* ---------- boot ---------- */
  function start(data) {
    R = new FC.Renderer($('map')); wire();
    const saved = (data && data.s) || store.get(SAVE);
    if (saved && saved.v === 3 && saved.phase && saved.phase !== 'over') {
      if (saved.phase === 'reckon') saved.phase = 'roll';
      game = new FC.Game({ state: saved }); shown = game.season(); ui.logSeen = saved.logN || 0; ui.lastPhase = saved.phase; sync(); openOnTown();
    } else { startAttract(); sync(); showStart(false); }
    requestAnimationFrame(frame);
    if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => (game && !attract ? { s: game.s } : {}));
  }
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start);
  else start((window.claude && window.claude.hot && window.claude.hot.data) || {});
  // for automated play: where a tile sits on screen
  window.FCUI = { get game() { return game; }, get R() { return R; }, act, sync, ui, pos(i, j) { return screenOf(i, j, 0); } };
})();
