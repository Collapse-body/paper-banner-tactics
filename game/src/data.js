// Paper Banner Tactics — original data tables: terrain, classes, chapters.
// Map legend: . plain  R road  F forest  M mountain  W water  B bridge
//             V village (heals)  C castle (heals, seize to win)

export const W = 12, H = 9;

export const TERRAIN = {
  '.': { name: 'Meadow',  cost: 1, def: 0, avo: 0,  col: ['#7fae56', '#76a550'] },
  'R': { name: 'Road',    cost: 1, def: 0, avo: 0,  col: ['#c9b083', '#bfa678'] },
  'F': { name: 'Forest',  cost: 2, def: 2, avo: 15, col: ['#5d8f47', '#548544'] },
  'M': { name: 'Peak',    cost: 3, def: 3, avo: 20, col: ['#8d8a7c', '#837f70'] },
  'W': { name: 'River',   cost: 99, def: 0, avo: 0, col: ['#3f7fae', '#39779f'] },
  'B': { name: 'Bridge',  cost: 1, def: 0, avo: 0,  col: ['#a9825a', '#9d784f'] },
  'V': { name: 'Village', cost: 1, def: 1, avo: 10, col: ['#93a95c', '#8aa254'], heal: 5 },
  'C': { name: 'Castle',  cost: 2, def: 3, avo: 20, col: ['#9a958c', '#8f8a80'], heal: 6 },
};

// rng is [min, max] Manhattan distance. spd sets the initiative turn order.
export const CLASSES = {
  blade:  { label: 'Blade',  glyph: 'B', hp: 26, atk: 10, def: 5, mov: 4, rng: [1, 1], spd: 6,
            blurb: 'Sturdy infantry. Holds a bridge alone.' },
  archer: { label: 'Archer', glyph: 'A', hp: 19, atk: 9,  def: 2, mov: 4, rng: [2, 3], spd: 7,
            blurb: 'Shoots 2–3 tiles. Cannot counter up close.' },
  rider:  { label: 'Rider',  glyph: 'R', hp: 23, atk: 10, def: 3, mov: 7, rng: [1, 1], spd: 9,
            blurb: 'Fast cavalry. +3 damage after moving 4+ tiles.' },
  mage:   { label: 'Mage',   glyph: 'M', hp: 17, atk: 12, def: 1, mov: 4, rng: [1, 2], spd: 5,
            blurb: 'Paper-fire magic ignores terrain defence.' },
  cleric: { label: 'Cleric', glyph: 'C', hp: 19, atk: 6,  def: 2, mov: 4, rng: [1, 1], spd: 8,
            blurb: 'Heals an ally for 11 instead of attacking.' },
  brute:  { label: 'Brute',  glyph: 'B', hp: 30, atk: 11, def: 4, mov: 4, rng: [1, 1], spd: 4,
            blurb: 'Ashen Company heavy infantry.' },
  hexer:  { label: 'Hexer',  glyph: 'M', hp: 18, atk: 12, def: 1, mov: 4, rng: [1, 2], spd: 5,
            blurb: 'Ashen Company mage. Ignores terrain defence.' },
  captain:{ label: 'Captain',glyph: 'K', hp: 38, atk: 13, def: 6, mov: 5, rng: [1, 1], spd: 6,
            blurb: 'Captain of the Ashen Company. Guards the castle.' },
};

export const MAGIC = new Set(['mage', 'hexer']);

// The Paper Banner company — your six.
export const COMPANY = [
  { name: 'Wren',  cls: 'blade' },
  { name: 'Tova',  cls: 'archer' },
  { name: 'Bram',  cls: 'rider' },
  { name: 'Ilya',  cls: 'mage' },
  { name: 'Sella', cls: 'cleric' },
  { name: 'Odo',   cls: 'blade' },
];

export const CHAPTERS = [
  {
    title: 'Chapter I — The Folded Ford',
    objective: 'Rout the Ashen Company, or seize the castle.',
    intro: 'The Ashen Company has folded the river crossing shut. ' +
           'Unfold it — banner first.',
    map: [
      '..F...W.F...',
      '.F....W...F.',
      '....FMW.....',
      '..F...B..F..',
      '.V.RRRBRRRC.',
      '....F.W.F...',
      '.F....W..M..',
      '...MM.W.MF..',
      '..F...W.....',
    ],
    player: [[1, 3], [0, 4], [1, 5], [2, 4], [0, 6], [2, 2]],
    enemy: [
      ['brute', 'Garr', 8, 3], ['archer', 'Pell', 9, 2], ['rider', 'Voss', 8, 5],
      ['blade', 'Marn', 9, 4], ['hexer', 'Sibil', 10, 3], ['blade', 'Rook', 10, 6],
    ],
  },
  {
    title: 'Chapter II — Pines of the Paper Road',
    objective: 'Rout the ambush on the paper road.',
    intro: 'Pine shade, a toll nobody agreed to pay, and bows already ' +
           'drawn. Use the trees — they are on your side.',
    map: [
      '.FF....FF...',
      'F..M..F..MF.',
      '..F...RR....',
      '.F..F.RR.F..',
      'V..RRRRRR..C',
      '..F..F.RR...',
      '.M...F..F.F.',
      '..FF..M...F.',
      '....F....FF.',
    ],
    player: [[1, 4], [0, 3], [1, 6], [2, 5], [0, 5], [2, 3]],
    enemy: [
      ['archer', 'Pell', 8, 2], ['blade', 'Marn', 7, 4], ['rider', 'Voss', 9, 5],
      ['brute', 'Garr', 8, 4], ['hexer', 'Sibil', 10, 3], ['archer', 'Ivo', 9, 6],
      ['blade', 'Rook', 10, 4],
    ],
  },
  {
    title: 'Chapter III — The Castle of Creases',
    objective: 'Defeat Captain Harrow, or seize his castle.',
    intro: 'Every crease in the valley leads to Harrow\'s gate. ' +
           'Tear the last page out of his ledger.',
    map: [
      '..F..MM..F..',
      '.F...MM...F.',
      '....F....F..',
      '..F..RRR....',
      '.V.RRRRRR.C.',
      '....F.RR.F..',
      '.F....RR....',
      '..MM..F..M..',
      '...F.....F..',
    ],
    player: [[1, 4], [0, 3], [1, 6], [2, 5], [0, 5], [2, 3]],
    enemy: [
      ['captain', 'Harrow', 10, 4], ['brute', 'Garr', 8, 3], ['archer', 'Ivo', 9, 2],
      ['rider', 'Voss', 8, 6], ['hexer', 'Sibil', 9, 5], ['blade', 'Marn', 8, 4],
      ['archer', 'Pell', 10, 6],
    ],
  },
];
