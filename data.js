/* Faith & Credit: game data. Money is stored in tenths of $1M (10 = $1.0M). */
(function (g) {
  const FC = (g.FC = g.FC || {});

  FC.VERSION = '2.0';
  FC.fmt = (v) => (v < 0 ? '-' : '') + '$' + (Math.abs(v) / 10).toFixed(1) + 'M';
  FC.an = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
  FC.RATINGS = ['AAA', 'AA', 'A', 'BBB', 'BB'];
  FC.SPREADS = [0, 0.2, 0.5, 1.0, 2.5];
  FC.TERM_PREMIUM = 0.08; // points per year of term
  FC.HOME_TAX = { S: 4, W: 4 }; // per home per round: the same in both seasons
  FC.WIN_AT = 50; // an election is won with more than half the town behind you
  FC.HOME_COST = 3; // services per home per round
  // Homes grow upward into apartments, one household a floor. To reach a height a home needs `built` of its 8
  // neighbouring tiles built on, and `tall` of them within one floor of that height (a public building counts as
  // `civic` floors), so tall blocks only rise in the middle of a neighbourhood that has grown up around them.
  // Each round an eligible home's chance is `share` of the new-home chance, plus `transit` with a transit stop
  // within two tiles, times the `odds` for the floor it is reaching: every floor is harder to get than the last.
  FC.APARTMENTS = { need: 5, max: 4, share: 0.3, transit: 0.02, civic: 2, steps: { 2: { built: 5, tall: 0, odds: 1 }, 3: { built: 5, tall: 3, odds: 0.55 }, 4: { built: 6, tall: 4, odds: 0.3 } } };
  FC.GROWTH = { from: 45, per: 100, max: 0.4, level: 0.03 }; // chance a home appears, per growth roll
  FC.TOWNS = ['Millbrook', 'Cedar Hollow', 'Port Larkin', 'Ashby', 'Wren Falls', 'Dunmore', 'Halcyon', 'Saltmarsh', 'Pinebluff', 'Quarry Bend'];

  // size: full map. start: side of the cleared land at the start; each election won annexes one more ring.
  // A run has no last round. Elections always need more than 50%; what climbs every term is how fast approval slides, and the event chance.
  FC.DIFFS = {
    easy: {
      key: 'easy', name: 'Easy', sub: 'Small town', size: 12, start: 8, homes: 8, cash: 80, approval: 62,
      drift: 1.0, driftStep: 1.6, servicesBase: 8,
      rateVol: 0.25, rateMin: 4.0, rateMax: 6.0, eventP: 0.35, swing: 'narrow', rosy: 0,
      river: false, coast: false, aid: 1, restructures: 1, mult: 1,
    },
    medium: {
      key: 'medium', name: 'Medium', sub: 'City hall', size: 14, start: 8, homes: 9, cash: 60, approval: 60,
      drift: 1.5, driftStep: 2.0, servicesBase: 10,
      rateVol: 0.5, rateMin: 3.5, rateMax: 8.0, eventP: 0.5, swing: 'normal', rosy: 0.25,
      river: true, coast: false, aid: 0, restructures: 1, mult: 1.5,
    },
    hard: {
      key: 'hard', name: 'Hard', sub: 'Fiscal cliff', size: 14, start: 8, homes: 10, cash: 50, approval: 58,
      drift: 2.0, driftStep: 2.4, servicesBase: 12,
      rateVol: 0.8, rateMin: 3.0, rateMax: 10.0, eventP: 0.65, swing: 'wild', rosy: 0.5,
      river: true, coast: true, aid: 0, restructures: 0, mult: 2,
    },
  };

  // Real places, sketched by hand at the scale of the map: rough shapes, not survey maps.
  // Rows run north to south.  . land   ~ water   _ outside the city limits   H city hall   p a park that is already there   b beach (it floods)
  FC.CITIES = {
    fallschurch: {
      name: 'Falls Church', where: 'Virginia', line: 'The Little City: two square miles, a creek at each end, and neighbours on every side.',
      trait: 'Every building opens with +1 approval', ords: { ribbon: 1 }, start: 8,
      map: ['_____..~____', '____....~___', '___......~__', '__........._', '_...........', '......H.....', '_...........', '__~~........', '___.~~....._', '____..~..___', '_____.~.____', '______~_____'],
    },
    hoboken: {
      name: 'Hoboken', where: 'New Jersey', line: 'The Mile Square City on the Hudson. There is almost nowhere left to build.',
      trait: 'Starts with +1 Commerce', ords: { popups: 1 }, start: 8,
      map: ['__....~~~~', '_.....~~~~', '_......~~~', '_......~~~', '_.......~~', '_...H...~~', '_......~~~', '_......~~~', '_.....~~~~', '__....~~~~'],
    },
    evanston: {
      name: 'Evanston', where: 'Illinois', line: 'Lake Michigan beaches to the east, the North Shore Channel to the west.',
      trait: 'Starts with +1 Housing', ords: { wagon: 1 }, start: 8,
      map: ['____~...b~~~', '___~....b~~~', '__~.....b~~~', '_.~......b~~', '_.~......b~~', '_.~...H..b~~', '_~........b~', '_~........b~', '_~........b~', '_~.........b', '_~.........b', '____________'],
    },
    sf: {
      name: 'San Francisco', where: 'California', line: 'Seven miles square with water on three sides: the Pacific, the Golden Gate and the Bay.',
      trait: 'Golden Gate Park is already there. Everything costs 10% more', cost: 1.1, start: 8,
      map: ['~~~~~~~~~~~~~~', '~~~..~~~~~~~~~', '~~b......~~.~~', '~~b.......~~~~', '~~b........~~~', '~~b........~~~', '~~bpp...H..~~~', '~~b.........~~', '~~b.........~~', '~~b........~~~', '~~b.........~~', '~~b~.......~~~', '~~b........~~~', '__________~~~~'],
    },
    nyc: {
      name: 'New York City', where: 'New York', line: 'Start at City Hall in Lower Manhattan. Brooklyn, Queens and the Bronx are a bridge away.',
      trait: 'Central Park is already there. Everything costs 15% more', cost: 1.15, homes: 2, start: 8,
      map: ['__~~............', '__~~............', '__~~.~~.........', '__~~..~~~~~~~~~~', '__~~...~........', '__~~.p.~........', '__~~.p.~........', '__~~...~........', '__~~...~~.......', '__~~...~........', '__~~..H~........', '__~~~..~........', '__~~~~~~........', '_~~~~~.~........', '...~~~~~.......~', '....~~~~~bbbb~~~'],
    },
  };
  FC.CITY_ORDER = ['fallschurch', 'hoboken', 'evanston', 'sf', 'nyc'];

  // die: {sides, pip (tenths per pip), season: 'S' | 'W' | 'B', off: subtract from roll}
  FC.BUILDINGS = {
    school: { name: 'School', cost: 100, life: 12, kind: 'core', approve: 6, max: 3, gives: 'Approval +6', grid: 'Each home beside it pays $0.1M more per round' },
    park: { name: 'Park', cost: 40, life: 8, kind: 'core', approve: 2, max: 4, gives: 'Approval +2, and +1 per home beside it', grid: 'Slows the yearly slide in approval' },
    library: { name: 'Library', cost: 60, life: 10, kind: 'core', approve: 4, max: 2, gives: 'Approval +4', grid: 'Doubles the bonus of a school it touches' },
    transit: { name: 'Transit stop', cost: 80, life: 12, kind: 'core', approve: 3, max: 2, gives: 'Approval +3', grid: 'The town gets one more chance to grow each round, and homes within 2 tiles are a little likelier to add a floor' },
    fire: { name: 'Fire station', cost: 70, life: 12, kind: 'core', approve: 3, max: 2, gives: 'Approval +3', grid: 'Saves homes within 3 tiles from fires' },
    market: { name: 'Farmers market', cost: 50, life: 6, kind: 'core', approve: 2, max: 2, gives: 'Summer die 1 to 4, $0.2M a pip', grid: 'Rolls +1 beside a stadium', die: { sides: 4, pip: 2, season: 'S' } },
    rink: { name: 'Ice rink', cost: 70, life: 8, kind: 'core', approve: 2, unique: true, gives: 'Winter die 1 to 6, $0.2M a pip', grid: 'The only building that earns in the snow', die: { sides: 6, pip: 2, season: 'W' } },
    stadium: { name: 'Stadium', cost: 300, life: 15, kind: 'core', approve: 8, size: 2, unique: true, gives: 'Summer die 1 to 12, $0.3M a pip', grid: 'Takes 2x2 tiles. Each home beside it costs 1 approval', die: { sides: 12, pip: 3, season: 'S' } },
    seawall: { name: 'Seawall', cost: 120, life: 15, kind: 'core', approve: 1, max: 3, coastOnly: true, gives: 'Blocks flood damage', grid: 'Shields coast tiles within 2 of it' },
    police: { name: 'Police station', cost: 60, life: 10, kind: 'core', approve: 3, max: 2, gives: 'Approval +3', grid: 'The quickest way to two safety points' },
    clinic: { name: 'Clinic', cost: 80, life: 12, kind: 'core', approve: 4, max: 2, gives: 'Approval +4', grid: 'A safety point and a housing point in one building' },
    twine: { name: 'Giant ball of twine', cost: 20, life: 3, kind: 'odd', approve: 1, unique: true, gives: 'Summer die 0 to 2, $0.3M a pip', grid: '1 in 6 chance each summer it goes viral and doubles', die: { sides: 3, pip: 3, season: 'S', off: 1 } },
    golf: { name: 'Golf course', cost: 90, life: 6, kind: 'odd', approve: 5, unique: true, upkeep: 3, gives: 'Approval +5 from a loud few', grid: 'Costs $0.3M a round. Homes beside it pay $0.1M more' },
    statue: { name: "Founder's statue", cost: 30, life: 4, kind: 'odd', approve: 4, unique: true, gives: 'Approval +4, once', grid: 'Pure vanity. The pigeons come anyway' },
    dino: { name: 'Roadside dinosaur', cost: 35, life: 4, kind: 'odd', approve: 1, unique: true, gives: 'Summer die 1 to 4, $0.2M a pip', grid: 'Nobody asked for it. Everybody stops for it', die: { sides: 4, pip: 2, season: 'S' } },
    factory: { name: 'MegaCorp plant', cost: 0, life: 0, kind: 'event', approve: 0, gives: 'Die 1 to 6 every round, $0.2M a pip', grid: 'Arrived by tax break', die: { sides: 6, pip: 2, season: 'B' } },
  };
  FC.CORE = ['school', 'park', 'library', 'transit', 'fire', 'police', 'clinic', 'market', 'rink', 'stadium', 'seawall'];
  FC.ODD = ['twine', 'golf', 'statue', 'dino'];
  FC.DEMANDABLE = ['school', 'park', 'library', 'transit', 'fire', 'police', 'clinic', 'market', 'rink'];
  FC.SRF_TYPES = ['park', 'library', 'transit', 'fire'];
  FC.GRANT_TYPES = ['school', 'library', 'transit', 'fire'];
  FC.INFLATION = 1.012;
  FC.RATE0 = 5.0; // starting and long-run market rate
  FC.DEBT_LIMIT = 2.5; // total debt allowed, as a multiple of expected yearly income
  FC.SHADOW_YEARS = 5; // years of bond per tile of shadow // construction cost growth per round

  // Districts. Every building adds points to one or two of them. The lowest district sets the town
  // level, and each level adds one small civic die to every round: a balanced town earns more.
  FC.DISTRICTS = [{ k: 'P', name: 'Parks', color: '#63C466' }, { k: 'S', name: 'Safety', color: '#5B9BF5' }, { k: 'C', name: 'Commerce', color: '#F2B632' }, { k: 'H', name: 'Housing', color: '#F28B66' }];
  const PTS = { school: { H: 2 }, park: { P: 2 }, library: { H: 1, P: 1 }, transit: { H: 1, S: 1 }, fire: { S: 2 }, police: { S: 2 }, clinic: { S: 1, H: 1 }, market: { C: 2 }, rink: { P: 1, C: 1 }, stadium: { C: 2, P: 1 }, seawall: { S: 2 }, twine: { C: 1 }, golf: { P: 1, C: 1 }, statue: { P: 1 }, dino: { C: 1 }, factory: { C: 2 } };
  for (const k in PTS) FC.BUILDINGS[k].pts = PTS[k];
  const BFX = {
    school: [['in', 'up', '+$0.1M a round per home beside it']], park: [['ap', 'up', '+1 per home beside it; slows the slide']], library: [['in', 'up', 'Doubles a school beside it']],
    transit: [['H', 'up', 'One more chance of a new home each round']], fire: [['S', 'up', 'Saves homes within 3 tiles from fires']], seawall: [['S', 'up', 'Shields coast tiles within 2 from floods']],
    stadium: [['ap', 'down', '-1 per home beside it']], golf: [['out', 'up', '$0.3M upkeep a round'], ['in', 'up', '+$0.1M per home beside it']], twine: [['die', 'up', '1 in 6 each summer: goes viral, die doubles']],
  };
  for (const k in BFX) FC.BUILDINGS[k].fx = BFX[k];
  FC.HOMES_PER_POINT = 5; // homes per housing point
  FC.CIVIC_DIE = { sides: 6, pip: 1 };
  FC.LEVELS = ['Hamlet', 'Village', 'Town', 'Borough', 'City', 'Metropolis', 'Capital']; // level 0 to 6: the cap on civic dice

  // Ordinances: one small, permanent, stackable nudge offered every other winter.
  // Each effect is [kind, direction, text]. Kinds: in (money in), out (money out), ap (approval), rate, die, build, and P S C H (district points).
  FC.ORDS = {
    meters: { name: 'Parking meters', icon: 'meter', text: '+$0.1M income every round.', fx: [['in', 'up', '+$0.1M every round']] },
    reassess: { name: 'Reassessment', icon: 'house', text: 'Property tax up 3%.', fx: [['in', 'up', 'Property tax +3%']] },
    shoplocal: { name: 'Shop-local week', icon: 'bag', text: 'Main Street rolls +1 every summer.', fx: [['die', 'up', 'Main Street die +1 in summer']] },
    volunteer: { name: 'Volunteer day', icon: 'hand', text: 'Approval slides 0.2 less each round.', fx: [['ap', 'up', 'Approval slides 0.2 less a round']] },
    bulk: { name: 'Bulk purchasing', icon: 'boxes', text: 'Services cost $0.1M less each round.', fx: [['out', 'down', 'Services -$0.1M every round']] },
    outreach: { name: 'Investor outreach', icon: 'horn', text: 'New bonds cost 0.10 points less.', fx: [['rate', 'down', 'New bonds -0.10 points']] },
    ribbon: { name: 'Ribbon cuttings', icon: 'bow', text: 'Every building opens with +1 approval.', fx: [['ap', 'up', '+1 approval at every opening']] },
    matching: { name: 'Grant matching', icon: 'tag', text: 'Projects cost 3% less.', fx: [['out', 'down', 'Projects cost 3% less']] },
    jar: { name: 'Found money', icon: 'jar', text: '+$0.5M in reserves, once.', fx: [['in', 'up', '+$0.5M now, once']] },
    fair: { name: 'Town fair', icon: 'tent', text: '+2 approval, once.', fx: [['ap', 'up', '+2 approval now, once']] },
    garden: { name: 'Community garden', icon: 'flower', text: '+1 Parks point.', fx: [['P', 'up', '+1 Parks point']] },
    watch: { name: 'Neighbourhood watch', icon: 'eye', text: '+1 Safety point.', fx: [['S', 'up', '+1 Safety point']] },
    popups: { name: 'Pop-up shops', icon: 'stall', text: '+1 Commerce point.', fx: [['C', 'up', '+1 Commerce point']] },
    wagon: { name: 'Welcome wagon', icon: 'key', text: '+1 Housing point.', fx: [['H', 'up', '+1 Housing point']] },
  };

  FC.TOOLS = {
    insurance: { name: 'Bond insurance', icon: 'shield', text: 'New bonds price one rating notch better.', fx: [['rate', 'down', 'New bonds price one rating notch better']] },
    rainy: { name: 'Rainy-day fund', icon: 'umbrella', text: 'Once per term, the first $4.0M of a shortfall is covered.', fx: [['in', 'up', 'Covers the first $4.0M of a shortfall, once a term']] },
    srf: { name: 'State revolving fund', icon: 'drop', text: 'Bonds for parks, libraries, transit and fire stations cost 1.0 point less.', fx: [['rate', 'down', '-1.0 point on park, library, transit and fire bonds']] },
    refi: { name: 'Refunding desk', icon: 'cycle', text: 'Refinancing is free and has no waiting period.', fx: [['out', 'down', 'Refinancing is free, with no wait']] },
    grants: { name: 'Grant writer', icon: 'doc', text: 'One project in every offer comes with a 25% grant.', fx: [['out', 'down', 'One project in every offer is 25% off']] },
    tourism: { name: 'Tourism board', icon: 'camera', text: 'Every building die rolls +1.', fx: [['die', 'up', 'Every building die +1']] },
    assessor: { name: 'New assessor', icon: 'lens', text: 'Property tax rises 10%.', fx: [['in', 'up', 'Property tax +10%']] },
    cranes: { name: 'Second crane', icon: 'crane', text: 'Build up to two projects a round.', fx: [['build', 'up', 'Build two projects a round']] },
    cab: { name: 'Capital appreciation bond', icon: 'zzz', devil: true, text: 'Your next bond pays nothing for 8 rounds. Then it owes 1.6 times the principal.', fx: [['out', 'down', 'Next bond: nothing to pay for 8 rounds'], ['out', 'up', 'Then it owes 1.6 times the principal']] },
    pension: { name: 'Pension holiday', icon: 'piggy', devil: true, text: '+$1.5M income for the next 4 rounds. After that, services cost $0.8M more every round, for good.', fx: [['in', 'up', '+$1.5M a round for 4 rounds'], ['out', 'up', 'Then services +$0.8M a round, for good']] },
  };
  FC.RAINY_AMOUNT = 40;
  FC.CAB = { rounds: 8, mult: 1.6 };
  FC.PENSION = { rounds: 4, income: 15, after: 8 };

  // title by elections won
  FC.TITLES = [[0, 'Recalled before the first vote'], [1, 'One-term treasurer'], [2, 'Two-term treasurer'], [3, 'Fixture at city hall'], [5, 'Town institution'], [8, 'Legend of the ledger']];
})(typeof window !== 'undefined' ? window : globalThis);
