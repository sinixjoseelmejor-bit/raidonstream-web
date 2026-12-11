'use strict';
/* =========================================================
   RaidOnStream — generador de mapas por seed
   Assets: assets/mapa/ (recortes de Infernum, arte de Szadi art).
   ========================================================= */

const MAP_DIR = 'assets/mapa/';
const CELL = 20;                         // celda de navegación (px)
const COLS = 1280 / CELL, ROWS = 720 / CELL;
// Tipos de celda
const C_FREE = 0, C_BLOCK = 1, C_SLOW = 2, C_BURN = 3;
const CELL_INFO = {
  [C_BLOCK]: { name: T('Infranqueable'), color: 'rgba(255,40,40,0.45)' },
  [C_SLOW]:  { name: T('Agua (ralentiza 50%)'), color: 'rgba(60,140,255,0.45)' },
  [C_BURN]:  { name: T('Suelo ardiente (quema)'), color: 'rgba(255,150,0,0.5)' },
};
const SLOW_FACTOR = 0.5;                 // velocidad dentro del agua
const BURN_PCT = 0.08;                   // % de vida máxima por segundo sobre suelo ardiente

const seq = (p, letters) => letters.split('').map(l => p + l);

// ---------- Biomas ----------
// big: grandes accidentes { img, kind: 'lava' | 'hole' | 'water', s: escala }
const BIOMES = {
  infierno: {
    name: T('Infierno'), floor: 'sol/tex_sol', patches: ['sol/tex_rouge', 'sol/tex_brun'],
    // el río de lava se compone con piezas del pack (tools/gen_rio.py); los pasos son lenguas de suelo entre tramos
    river: { kind: 'lava', name: T('Río de lava'), art: 'rio_lava', rim: '#2a1512', mid: '#b8452a', core: '#e67a3a', bridge: 'stone' },
    big: [
      { img: 'lac_10x8', kind: 'lava', s: 0.5 }, { img: 'lac_8x7', kind: 'lava', s: 0.55 },
      { img: 'bassin_6x6', kind: 'lava', s: 0.55 }, { img: 'bassin_7x6', kind: 'lava', s: 0.55 },
      { img: 'fosse_12x6', kind: 'lava', s: 0.44 }, { img: 'fosse_6x12', kind: 'lava', s: 0.44 },
    ],
    hazards: ['fissure_cadre', 'sol_fendu', 'fissure_longue'],
    solids: ['cheminee_a', 'cheminee_b', 'cheminee_c', 'cheminee_haute', 'cheminees_duo', 'cheminees_grappe', 'cheminees_paire',
      'cheminees_trio', 'falaise', 'colosse', 'menhir', 'dome', 'rocher_creuse', 'rocher_penche', 'aiguille',
      'arbre_a', 'arbre_b', 'arbre_c', 'arbre_mauve_a', 'arbre_mauve_b', 'arbre_mauve_c'],
    decor: [...seq('caillou_', 'abcdefghij'), ...seq('herbe_seche_', 'abcdefgh'), ...seq('buisson_rouge_', 'abcde'),
      ...seq('buisson_sombre_', 'abcde'), 'gravier_a', 'gravier_b', 'galet', ...seq('trou_', 'abcdef')],
  },
  limbos: {
    name: T('Limbos'), floor: 'sol/limbes_sol', patches: ['sol/limbes_region'],
    river: { kind: 'water', name: T('Río'), rim: '#1a231c', mid: '#2f4a3a', core: '#4d7258', bridge: 'wood' },
    big: [{ img: 'abime_gouffre_a', kind: 'hole', s: 0.55 }, { img: 'abime_gouffre_b', kind: 'hole', s: 0.55 }],
    hazards: [],
    solids: [...seq('limbes_arbre_', 'abcde'), ...seq('limbes_roc_', 'abcde'), ...seq('limbes_massif_', 'abc'),
      ...seq('limbes_pilier_', 'abc'), ...seq('limbes_amas_', 'abc'), 'limbes_borne_a', 'limbes_borne_b',
      'limbes_souche_a', 'limbes_souche_b'],
    decor: [...seq('limbes_herbe_', 'abcdefgh'), ...seq('limbes_tapis_', 'abcd'), ...seq('limbes_champignon_', 'abcdef'),
      ...seq('limbes_cierge_', 'abcd'), ...seq('limbes_gravier_', 'abcd'), ...seq('limbes_caillou_', 'abcd'),
      ...seq('limbes_buisson_', 'abcde')],
  },
  estigia: {
    name: T('Estigia'), floor: 'sol/styx_sol', patches: ['sol/styx_region'],
    river: { kind: 'water', name: T('Río Estigia'), rim: '#0d201a', mid: '#1b4a3c', core: '#2e6a55', bridge: 'wood' },
    big: [{ img: 'styx_mare_a', kind: 'water', s: 0.66 }, { img: 'styx_mare_b', kind: 'water', s: 0.66 },
      { img: 'styx_mare_c', kind: 'water', s: 0.66 }, { img: 'styx_mare_d', kind: 'water', s: 0.66 }],
    hazards: [],
    solids: [...seq('styx_arbre_', 'abcdefg'), ...seq('styx_roc_', 'abc'), 'styx_massif_a', 'styx_massif_b',
      'styx_amas_a', 'styx_amas_b'],
    decor: [...seq('styx_pousse_', 'abcdef'), 'styx_racine_a', 'styx_racine_b', ...seq('styx_caillou_', 'abcd'),
      ...seq('styx_buisson_', 'abcde')],
  },
  abismo: {
    name: T('Abismo'), floor: 'sol/abime_sol', patches: ['sol/abime_region'],
    river: { kind: 'chasm', name: T('Grieta'), rim: '#2a2230', mid: '#0e0b12', core: '#030304', bridge: 'stone' },
    big: [{ img: 'abime_gouffre_a', kind: 'hole', s: 0.61 }, { img: 'abime_gouffre_b', kind: 'hole', s: 0.61 },
      { img: 'abime_gouffre_c', kind: 'hole', s: 0.61 }],
    hazards: [],
    solids: [...seq('abime_stalag_', 'abcdef'), 'abime_aiguilles_a', 'abime_aiguilles_b', ...seq('abime_bosquet_', 'abcd'),
      'abime_champignon_geant'],
    decor: [...seq('abime_pousse_', 'abcd'), ...seq('abime_caillou_', 'abcd'), ...seq('abime_champignon_', 'abc')],
  },
};
const KIND_CELL = { lava: C_BLOCK, hole: C_BLOCK, chasm: C_BLOCK, water: C_SLOW };
const PROP_SCALE = 1;
const RIVER_SCALE = 0.4;                  // escala de las piezas del río (como las fosas de lava, 0,44)
const RIVER_GAP = 24;                     // hueco de suelo entre dos tramos de río (el paso)                     // árboles y rocas a su tamaño real (escala de los personajes)

// ---------- Carga de imágenes y máscaras alfa ----------
const mapImg = {};      // nombre -> { img, w, h, alpha: Uint8ClampedArray }
function mapAssetNames() {
  const names = new Set();
  for (const b of Object.values(BIOMES)) {
    [b.floor, ...b.patches, ...b.hazards, ...b.solids, ...b.decor, ...b.big.map(x => x.img)].forEach(n => names.add(n));
    b.big.filter(x => x.kind === 'water').forEach(x => names.add(x.img + '_zone'));
    if (b.river.art) { names.add(b.river.art + '_v'); names.add(b.river.art + '_h'); }
  }
  return [...names];
}
async function loadMapAssets() {
  await Promise.all(mapAssetNames().map(async n => {
    const img = await loadImg(MAP_DIR + n + '.png');
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    mapImg[n] = { img, w: img.width, h: img.height, alpha: x.getImageData(0, 0, img.width, img.height).data };
  }));
}
function alphaAt(a, px, py) {
  px = Math.floor(px); py = Math.floor(py);
  if (px < 0 || py < 0 || px >= a.w || py >= a.h) return 0;
  return a.alpha[(py * a.w + px) * 4 + 3];
}

// =========================================================
//  Generador
// =========================================================
/**
 * Genera un mapa a partir de una seed (entero). Opcional: biome forzado.
 * El mismo seed (y bioma) da siempre el mismo mapa.
 */
function generateMap(seed, forcedBiome, forcedOrient) {
  seed = (Number(seed) >>> 0) || 1;
  // dirección del ataque: depende solo de la seed (igual en todos los intentos)
  const orient = forcedOrient && ORIENTS[forcedOrient] ? forcedOrient : 'EWSN'[Math.floor(mulberry32(seed * 131 + 17)() * 4)];
  for (let attempt = 0; attempt < 12; attempt++) {
    const m = buildLayout(seed, forcedBiome, attempt, orient);
    if (m.connected) return renderMap(m);
  }
  // Último recurso: abrir un pasillo central en el sentido del ataque
  const m = buildLayout(seed, forcedBiome, 0, orient);
  const vert = ORIENTS[orient].dir.y !== 0;
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    if (vert ? Math.abs(cx - COLS / 2) < 2 : Math.abs(cy - ROWS / 2) < 2) m.cells[cy * COLS + cx] = C_FREE;
  }
  m.solids = m.solids.filter(s => vert ? Math.abs(s.x + mapImg[s.img].w * s.s / 2 - 640) > 60 : Math.abs(s.base - 360) > 60);
  return renderMap(m);
}

function buildLayout(seed, forcedBiome, attempt, orient = 'E') {
  const rng = mulberry32(seed * 977 + attempt * 7919);
  const r = (a, b) => a + rng() * (b - a);
  const ri = (a, b) => Math.floor(r(a, b + 1));
  const rp = arr => arr[Math.floor(rng() * arr.length)];
  const biomeKey = forcedBiome && BIOMES[forcedBiome] ? forcedBiome : rp(Object.keys(BIOMES));
  const B = BIOMES[biomeKey];
  const cells = new Uint8Array(COLS * ROWS);
  const O = ORIENTS[orient], vert = O.dir.y !== 0;      // vert: ataque de norte a sur o de sur a norte
  const m = { seed, biomeKey, biome: B, cells, rng, orient, river: null, bridges: [], big: [], hazards: [], solids: [], decor: [], patches: [] };

  // zonas protegidas: despliegue aliado y campamento enemigo
  const safe = [pad(O.ally, 24), pad(O.enemy, 24)];
  const touchesSafe = (x, y, w, h) => safe.some(z => x < z.x + z.w && x + w > z.x && y < z.y + z.h && y + h > z.y);

  // --- manchas de suelo ---
  for (let i = 0; i < ri(10, 16); i++) m.patches.push({ img: rp(B.patches), x: r(0, 1280), y: r(0, 720), rad: r(50, 110) });

  // --- río (60%) con 1 a 3 puentes, atravesado al sentido del ataque ---
  // El río se describe con t = posición a lo largo del río (y si es vertical, x si es horizontal)
  // y cx(t) = posición del centro en el otro eje. Los puentes se colocan en valores de t.
  if (rng() < 0.6) {
    const len = vert ? 1280 : 720;
    const x0 = vert ? r(345, 375) : r(540, 720), amp = vert ? r(6, 16) : r(8, 28);
    const freq = r(90, 160) * (vert ? 1.6 : 1), ph = r(0, 6.28), w = vert ? r(22, 28) : r(22, 32);
    const cx = t => x0 + Math.sin(t / freq + ph) * amp + Math.sin(t / 37 + ph * 2) * 6;
    const nb = ri(1, 3);
    const bridges = [];
    for (let i = 0; i < nb; i++) {
      const bt = vert ? 320 + (640 / (nb + 1)) * (i + 1) + r(-60, 60) : (720 / (nb + 1)) * (i + 1) + r(-40, 40);
      bridges.push({ y: vert ? clamp(bt, 120, 1160) : clamp(bt, 90, 630), h: 26 });
    }
    m.river = { cx, w, horizontal: vert, len, ...B.river }; m.bridges = bridges;
    if (B.river.art) {
      // río del pack: se dibuja en su propia capa y lo infranqueable sale de sus píxeles (lava y acantilado)
      m.river.w = 128 * RIVER_SCALE + 10;
      bridges.forEach(b => { b.h = RIVER_GAP; });
      m.river.layer = riverLayer(m.river, bridges);
      riverCells(m.river.layer, cells);
    } else for (let cy = 0; cy < ROWS; cy++) for (let cxi = 0; cxi < COLS; cxi++) {
      const px = cxi * CELL + CELL / 2, py = cy * CELL + CELL / 2;
      const [t, o] = vert ? [px, py] : [py, px];
      // el puente siempre deja libre al menos su fila (o columna) de casillas: con solo la franja de ±(h/2-4) px podía no
      // caer ningún centro de casilla dentro, y el puente se dibujaba pero no se podía cruzar
      const onBridge = b => Math.abs(t - b.y) < b.h / 2 - 4 || Math.floor(t / CELL) === Math.floor(b.y / CELL);
      if (Math.abs(o - cx(t)) < w / 2 + 6 && !bridges.some(onBridge)) cells[cy * COLS + cxi] = C_BLOCK;
    }
  }
  // entradas de los puentes (2 casillas a cada lado del río): ahí no se ponen rocas, que tapaban el paso
  const bridgeEnds = !m.river ? [] : m.bridges.map(b => {
    const c = m.river.cx(b.y), half = m.river.w / 2 + 2 * CELL;
    return vert ? { x: b.y - CELL, y: c - half, w: 2 * CELL, h: 2 * half } : { x: c - half, y: b.y - CELL, w: 2 * half, h: 2 * CELL };
  });
  const occupied = [];                         // rectángulos ya usados por grandes accidentes
  const overlaps = (x, y, w, h, list, p = 10) => list.some(o => x < o.x + o.w + p && x + w + p > o.x && y < o.y + o.h + p && y + h + p > o.y);
  const nearRiver = (x, y, w, h) => m.river && (vert
    ? [x, x + w / 2, x + w].some(xx => Math.abs(m.river.cx(xx) - (y + h / 2)) < h / 2 + m.river.w / 2 + 20)
    : [y, y + h / 2, y + h].some(yy => Math.abs(m.river.cx(yy) - (x + w / 2)) < w / 2 + m.river.w / 2 + 20));

  // --- grandes accidentes: lagos de lava, simas, charcas ---
  const bigCount = ri(2, m.river ? 4 : 7);
  for (let i = 0, tries = 0; i < bigCount && tries < 80; tries++) {
    const f = rp(B.big), a = mapImg[f.img], w = a.w * f.s, h = a.h * f.s;
    const x = r(-w * 0.2, 1280 - w * 0.8), y = r(-h * 0.2, 720 - h * 0.8);
    if (touchesSafe(x, y, w, h) || overlaps(x, y, w, h, occupied) || nearRiver(x, y, w, h)) continue;
    const mask = f.kind === 'water' ? mapImg[f.img + '_zone'] : a;
    stamp(cells, mask, x, y, f.s, KIND_CELL[f.kind], f.kind === 'water' ? 100 : 170);
    m.big.push({ ...f, x, y, w, h }); occupied.push({ x, y, w, h }); i++;
  }
  // --- suelo ardiente ---
  for (let i = 0, n = B.hazards.length ? ri(2, 5) : 0, tries = 0; i < n && tries < 60; tries++) {
    const img = rp(B.hazards), a = mapImg[img], s = 0.7, w = a.w * s, h = a.h * s;
    const x = vert ? r(40, 1240 - w) : r(380, 900 - w), y = vert ? r(250, 480 - h) : r(40, 680 - h);
    if (touchesSafe(x, y, w, h) || overlaps(x, y, w, h, occupied) || nearRiver(x, y, w, h)) continue;
    stamp(cells, a, x, y, s, C_BURN, 100, true);
    m.hazards.push({ img, x, y, s }); occupied.push({ x, y, w, h }); i++;
  }
  // --- obstáculos sólidos (más densos en los bordes) ---
  const nSolids = ri(26, 46);
  for (let i = 0, tries = 0; i < nSolids && tries < 800; tries++) {
    const img = rp(B.solids), a = mapImg[img], s = PROP_SCALE, w = a.w * s, h = a.h * s;
    const edge = rng() < 0.55;
    // en los mapas de norte a sur, los bordes libres son los laterales
    const bx = edge && vert ? (rng() < 0.5 ? r(20, 300) : r(980, 1260)) : r(20, 1260);
    const by = edge && !vert ? (rng() < 0.5 ? r(30, 110) : r(640, 715)) : r(80, 715);
    const x = bx - w / 2, y = by - h;
    if (touchesSafe(bx - w * 0.35, by - h * 0.3, w * 0.7, h * 0.3) || overlaps(x, y + h * 0.6, w, h * 0.4, occupied, 0)) continue;
    if (!footFree(cells, a, x, y, s)) continue;
    if (overlaps(x, y + h * 0.6, w, h * 0.4, bridgeEnds, 0)) { i++; continue; }   // cuenta como puesta: el resto del mapa no cambia
    stamp(cells, a, x, y, s, C_BLOCK, 140, false, 0.72);
    m.solids.push({ img, x, y, s, base: by }); i++;
  }
  // --- decoración (no afecta a la lógica) ---
  for (let i = 0, n = ri(170, 280); i < n; i++) {
    const img = rp(B.decor), a = mapImg[img], s = PROP_SCALE;
    const x = r(0, 1280), y = r(0, 720);
    const c = cellAt(cells, x, y);
    if (c === C_BLOCK || c === C_SLOW) continue;
    m.decor.push({ img, x: x - a.w * s / 2, y: y - a.h * s, s });
  }
  m.decor.sort((a, b) => a.y - b.y);
  m.connected = isConnected(cells, O);
  return m;
}

// Marca en la rejilla las celdas cubiertas por la máscara alfa de una imagen.
// bottomFrac: solo la parte inferior (pie de árboles y rocas).
function stamp(cells, a, x, y, s, type, threshold, onlyFree = false, bottomFrac = 0) {
  const x0 = Math.max(0, Math.floor(x / CELL)), y0 = Math.max(0, Math.floor(y / CELL));
  const x1 = Math.min(COLS - 1, Math.floor((x + a.w * s) / CELL)), y1 = Math.min(ROWS - 1, Math.floor((y + a.h * s) / CELL));
  const minPy = a.h * bottomFrac;
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    let hits = 0;
    for (const [ox, oy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const px = (cx * CELL + ox * CELL - x) / s, py = (cy * CELL + oy * CELL - y) / s;
      if (py >= minPy && alphaAt(a, px, py) >= threshold) hits++;
    }
    if (hits >= 3) {
      const i = cy * COLS + cx;
      if (!onlyFree || cells[i] === C_FREE) cells[i] = Math.max(cells[i], type) === C_BLOCK ? C_BLOCK : type;
    }
  }
}
function footFree(cells, a, x, y, s) {
  const by = y + a.h * s, cx = x + a.w * s / 2;
  return [-0.3, 0, 0.3].every(f => cellAt(cells, cx + f * a.w * s, by - 6) === C_FREE);
}
function cellAt(cells, x, y) {
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return C_BLOCK;
  return cells[cy * COLS + cx];
}
function isConnected(cells, O) {
  const A = O.ally, E = O.enemy;
  const start = Math.floor((A.y + A.h / 2) / CELL) * COLS + Math.floor((A.x + A.w / 2) / CELL);
  const goal = Math.floor((E.y + E.h / 2) / CELL) * COLS + Math.floor((E.x + E.w / 2) / CELL);
  const seen = new Uint8Array(COLS * ROWS); const q = [start]; seen[start] = 1;
  while (q.length) {
    const i = q.pop(); if (i === goal) return true;
    const cx = i % COLS, cy = (i / COLS) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const j = ny * COLS + nx; if (!seen[j] && cells[j] !== C_BLOCK) { seen[j] = 1; q.push(j); }
    }
  }
  return false;
}

// ---------- Dibujo de la capa estática ----------
function renderMap(m) {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const B = m.biome;
  // suelo
  tile(g, mapImg[B.floor].img, 1, 0, 0, 1280, 720);
  // manchas de suelo con borde suave
  for (const p of m.patches) {
    const pc = document.createElement('canvas'); pc.width = pc.height = Math.ceil(p.rad * 2);
    const pg = pc.getContext('2d'); pg.imageSmoothingEnabled = false;
    tile(pg, mapImg[p.img].img, 1, -(p.x - p.rad) % 256, -(p.y - p.rad) % 256, pc.width + 256, pc.height + 256);
    pg.globalCompositeOperation = 'destination-in';
    const gr = pg.createRadialGradient(p.rad, p.rad, p.rad * 0.4, p.rad, p.rad, p.rad);
    gr.addColorStop(0, '#000f'); gr.addColorStop(1, '#0000');
    pg.fillStyle = gr; pg.fillRect(0, 0, pc.width, pc.height);
    g.drawImage(pc, p.x - p.rad, p.y - p.rad);
  }
  for (const d of m.decor) drawImg(g, d);
  for (const h of m.hazards) drawImg(g, h);
  for (const b of m.big) drawImg(g, b);
  if (m.river) m.river.layer ? g.drawImage(m.river.layer, 0, 0) : drawRiver(g, m.river, m.bridges, m.rng);

  const O = ORIENTS[m.orient];
  const map = {
    seed: m.seed, biome: m.biomeKey, biomeName: B.name, canvas: c, cells: m.cells, solids: m.solids,
    orient: m.orient, orientName: O.name, dir: O.dir, face: O.face, allyZone: O.ally, enemyZone: O.enemy,
    features: summarize(m),
  };
  map.cellAt = (x, y) => cellAt(map.cells, x, y);
  map.blocked = (x, y) => cellAt(map.cells, x, y) === C_BLOCK;
  return map;
}
function tile(g, img, s, ox, oy, w, h) {
  const tw = img.width * s, th = img.height * s;
  for (let y = oy; y < oy + h; y += th) for (let x = ox; x < ox + w; x += tw) g.drawImage(img, x, y, tw, th);
}
function drawImg(g, o) { const a = mapImg[o.img]; g.drawImage(a.img, Math.round(o.x), Math.round(o.y), a.w * o.s, a.h * o.s); }
/**
 * Río hecho con las piezas del pack: rio_lava_v (6 x 8 tiles) o rio_lava_h (8 x 6).
 * A lo largo del río se usan los tiles de principio (0-2), el tramo recto (3-4, repetido) y el final (5-7);
 * cada línea de píxeles se desplaza según el meandro cx(t). Los pasos son huecos de suelo entre tramos.
 */
function riverLayer(rv, bridges) {
  const T = 32, k = RIVER_SCALE, a = mapImg[rv.art + (rv.horizontal ? '_h' : '_v')];
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const L = rv.len, cap = 3 * T * k, across = 6 * T, half = across * k / 2;
  // tramos entre pasos
  const cuts = [...bridges].sort((p, q) => p.y - q.y);
  const segs = []; let s = -40;
  for (const b of cuts) { segs.push([s, b.y - b.h / 2, s > 0]); s = b.y + b.h / 2; }
  segs.push([s, L + 40, false]);
  for (const [s0, e0, iniCap] of segs) {
    const hasIni = s0 > 0, hasFin = e0 < L;
    for (let p = Math.floor(s0); p < e0; p++) {
      let src;                                                  // posición en la pieza (px de origen) a lo largo del río
      if (hasIni && p < s0 + cap) src = (p - s0) / k;
      else if (hasFin && p >= e0 - cap) src = 5 * T + (p - (e0 - cap)) / k;
      else src = 3 * T + (((p - s0) / k) % (2 * T));
      src = Math.min(8 * T - 1, Math.max(0, src));
      const o = Math.round(rv.cx(p) - half);
      if (rv.horizontal) g.drawImage(a.img, src, 0, 1 / k, across, p, o, 1, across * k);
      else g.drawImage(a.img, 0, src, across, 1 / k, o, p, across * k, 1);
    }
  }
  return c;
}
/** Marca como infranqueables las celdas cubiertas por lava o acantilado (no por el suelo que borde el río). */
function riverCells(layer, cells) {
  const d = layer.getContext('2d').getImageData(0, 0, 1280, 720).data;
  const solid = (x, y) => {
    if (x < 0 || y < 0 || x >= 1280 || y >= 720) return false;
    const i = (y * 1280 + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
    const ground = r >= 56 && r <= 90 && Math.abs(r - g) <= 6 && b >= g - 2 && b - r <= 12;
    return d[i + 3] > 128 && !ground;
  };
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2;
    const n = [[0, 0], [-6, -6], [6, -6], [-6, 6], [6, 6]].filter(([dx, dy]) => solid(px + dx, py + dy)).length;
    if (n >= 3) cells[cy * COLS + cx] = C_BLOCK;
  }
}
function drawRiver(g, rv, bridges, rng) {
  // Se dibuja como un río vertical; uno horizontal se dibuja igual con los ejes intercambiados
  g.save(); if (rv.horizontal) g.setTransform(0, 1, 1, 0, 0, 0);
  const L = rv.len || 720;
  const path = w => { g.lineWidth = w; g.beginPath(); for (let y = -20; y <= L + 20; y += 6) { y === -20 ? g.moveTo(rv.cx(y), y) : g.lineTo(rv.cx(y), y); } g.stroke(); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (rv.kind === 'lava') { g.save(); g.shadowColor = '#ff5a1a'; g.shadowBlur = 25; g.strokeStyle = rv.mid; path(rv.w); g.restore(); }
  g.strokeStyle = rv.rim; path(rv.w + 6);
  g.strokeStyle = rv.mid; path(rv.w);
  g.strokeStyle = rv.core; path(rv.w * 0.45);
  // brillos / burbujas
  for (let i = 0; i < 70; i++) {
    const y = rng() * L, x = rv.cx(y) + (rng() - 0.5) * rv.w * 0.7;
    g.fillStyle = rv.kind === 'lava' ? (rng() < 0.5 ? '#ffb25a' : '#7a2414') : rv.kind === 'chasm' ? '#1c1624' : '#6f9a80';
    g.fillRect(x | 0, y | 0, rv.kind === 'chasm' ? 2 : 3, 2);
  }
  for (const b of bridges) {
    const x = rv.cx(b.y), bw = rv.w + 18;
    g.fillStyle = '#0006'; g.fillRect(x - bw / 2 + 4, b.y - b.h / 2 + 6, bw, b.h);
    if (rv.bridge === 'wood') {
      g.fillStyle = '#5a3c22'; g.fillRect(x - bw / 2, b.y - b.h / 2, bw, b.h);
      g.fillStyle = '#7a5532';
      for (let px = x - bw / 2 + 2; px < x + bw / 2 - 4; px += 9) g.fillRect(px, b.y - b.h / 2 + 2, 7, b.h - 4);
      g.fillStyle = '#3a2614'; g.fillRect(x - bw / 2, b.y - b.h / 2, bw, 4); g.fillRect(x - bw / 2, b.y + b.h / 2 - 4, bw, 4);
    } else {
      g.fillStyle = '#4b4850'; g.fillRect(x - bw / 2, b.y - b.h / 2, bw, b.h);
      g.fillStyle = '#5f5c66';
      for (let py = b.y - b.h / 2 + 3; py < b.y + b.h / 2 - 3; py += 10)
        for (let px = x - bw / 2 + ((py / 10 | 0) % 2) * 6; px < x + bw / 2 - 6; px += 12) g.fillRect(px, py, 10, 8);
      g.fillStyle = '#2e2b33'; g.fillRect(x - bw / 2, b.y - b.h / 2, bw, 4); g.fillRect(x - bw / 2, b.y + b.h / 2 - 4, bw, 4);
    }
  }
  g.restore();
}
function summarize(m) {
  const out = [T`Ataque ${ORIENTS[m.orient].name}`];
  if (m.river) out.push(m.bridges.length > 1 ? T`${m.river.name} con ${m.bridges.length} puentes` : T`${m.river.name} con ${m.bridges.length} puente`);
  const names = { lava: T('Lago de lava'), hole: T('Sima'), water: T('Charca') };
  const counts = {};
  m.big.forEach(b => counts[names[b.kind]] = (counts[names[b.kind]] || 0) + 1);
  for (const k in counts) out.push(`${counts[k]} × ${k}`);
  if (m.hazards.length) out.push(T`${m.hazards.length} × Suelo ardiente`);
  out.push(T`${m.solids.length} obstáculos`);
  return out;
}

// ---------- Elementos altos (se ordenan con las unidades) ----------
function drawSolid(ctx, s) {
  const a = mapImg[s.img];
  ctx.fillStyle = '#0000004d'; ctx.beginPath();
  ctx.ellipse(s.x + a.w * s.s / 2, s.base - 3, a.w * s.s * 0.38, a.w * s.s * 0.12, 0, 0, 7); ctx.fill();
  ctx.drawImage(a.img, Math.round(s.x), Math.round(s.y), a.w * s.s, a.h * s.s);
}
function drawCellOverlay(ctx, map) {
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    const t = map.cells[cy * COLS + cx]; if (!t) continue;
    ctx.fillStyle = CELL_INFO[t].color; ctx.fillRect(cx * CELL, cy * CELL, CELL, CELL);
  }
}

// ---------- Mapa solo con la lógica (sin dibujo): lo usa el servidor de raids ----------
/** Texto con una cifra por casilla (0 libre · 1 bloqueada · 2 agua · 3 fuego). */
const cellsToText = cells => Array.from(cells).join('');
function mapFromCells(seed, orient, text) {
  const O = ORIENTS[orient];
  if (!O || typeof text !== 'string' || text.length !== COLS * ROWS || /[^0-3]/.test(text)) return null;
  const cells = Uint8Array.from(text, ch => +ch);
  const map = { seed, biome: '', biomeName: '', cells, solids: [], orient, orientName: O.name, dir: O.dir, face: O.face,
    allyZone: O.ally, enemyZone: O.enemy };
  map.cellAt = (x, y) => cellAt(map.cells, x, y);
  map.blocked = (x, y) => cellAt(map.cells, x, y) === C_BLOCK;
  return map;
}

// ---------- Navegación: campo de distancias hacia el bando contrario ----------
// Un BFS multi-origen por bando; cada unidad baja por el gradiente.
function distanceField(map, targets) {
  const d = new Float32Array(COLS * ROWS).fill(Infinity);
  const q = [];
  for (const t of targets) {
    const cx = clamp(Math.floor(t.x / CELL), 0, COLS - 1), cy = clamp(Math.floor(t.y / CELL), 0, ROWS - 1);
    const i = cy * COLS + cx; if (d[i] !== 0) { d[i] = 0; q.push(i); }
  }
  // Dijkstra simplificado con cola de cubos (costes 1 / 2 en agua)
  const buckets = [q]; let cur = 0;
  while (cur < buckets.length) {
    const b = buckets[cur];
    if (!b || !b.length) { cur++; continue; }
    const i = b.pop(); if (d[i] < cur) continue;
    const cx = i % COLS, cy = (i / COLS) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const j = ny * COLS + nx, t = map.cells[j]; if (t === C_BLOCK) continue;
      const nd = cur + (t === C_SLOW ? 2 : t === C_BURN ? 3 : 1);
      if (nd < d[j]) { d[j] = nd; (buckets[nd] ||= []).push(j); }
    }
  }
  return d;
}
// Siguiente punto hacia el que caminar según el campo
function stepToward(map, field, x, y) {
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  let best = null, bd = field[cy * COLS + cx] ?? Infinity;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
    if (dx && dy && (map.cells[cy * COLS + nx] === C_BLOCK || map.cells[ny * COLS + cx] === C_BLOCK)) continue;
    const v = field[ny * COLS + nx] + (dx && dy ? 0.4 : 0);
    if (v < bd) { bd = v; best = { x: nx * CELL + CELL / 2, y: ny * CELL + CELL / 2 }; }
  }
  return best;
}
// ¿Se puede caminar en línea recta? (las flechas no lo necesitan: vuelan por encima)
function lineClear(map, a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / (CELL / 2));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (map.blocked(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
  }
  return true;
}
