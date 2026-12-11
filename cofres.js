'use strict';
/* =========================================================
   RaidOnStream — cofres: qué hay en cada uno y cómo se sortea
   Las tablas siguen el Excel de recompensas de cofres (ver docs/ECONOMIA.md).
   Las cantidades están en "unidades del Excel"; CHEST_CONV las pasa a nuestra economía (ahora 1:1).
   ========================================================= */

// Cómo se pasa cada recompensa del Excel a nuestro juego: 1 de oro = 1 moneda, 1 pergamino = 1 carta
const CHEST_CONV = {
  gold: 1,             // 1 de oro       → 1 moneda
  scroll: 1,           // 1 pergamino    → 1 carta de un personaje de esa rareza
  meat: 1,             // 1 de carne     → 1 llave
  potion: 1,           // 1 poción épica → 1 poción
  heroCards: 3,        // «aspecto» (aún no hay aspectos): 3 cartas de un personaje mítico o legendario
  rareTier: { Rare: 0.65, Mythic: 0.25, Legendary: 0.1 },   // un pergamino raro puede ser de algo mejor
  xChance: 0.1,        // «x» en el Excel: puede salir, pero poco
};

const RANGE = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);   // 1..10 → [1,2,…,10]
const LOW = 'x';                                                           // probabilidad baja

/* Cada cofre: name, short (solo el tipo: «plata», para no recortar name, que va traducido), color, where (dónde se consigue) y el contenido.
   Contenido: listas de cantidades posibles (sale una al azar) o LOW.
   gold · meat · common · uncommon · rare (pergaminos) · potion · hero */
const CHESTS = {
  bronce: { name: T('Cofre de bronce'), short: T('bronce'), color: '#c9813f', where: T('Al ganar una raid.'),
    gold: RANGE(4, 8), common: [1, 3], uncommon: [1] },
  plata: { name: T('Cofre de plata'), short: T('plata'), color: '#a9b4c2', where: T('MVP de una raid ganada en un nivel normal.'),
    gold: [7, 10, 15], meat: LOW, uncommon: [1] },
  oro: { name: T('Cofre de oro'), short: T('oro'), color: '#e2b23c', where: T('MVP de una raid ganada en un nivel élite o de jefe.'),
    gold: [10, 15, 20, 25], meat: [1, 3], uncommon: [1, 2], rare: [1] },
  consuelo: { name: T('Cofre de consuelo'), short: T('consuelo'), color: '#8a8378', where: T('Al perder una raid.'),
    gold: [1, 2, 3, 5], potion: RANGE(1, 10) },
  mazmorra: { name: T('Cofre de mazmorra'), short: T('mazmorra'), color: '#4f8a6a', keys: 8, where: T('Se compra con llaves.'),
    gold: [25, 50, 75], meat: [1, 3], common: [3, 4], uncommon: [2, 5], rare: [2, 4], potion: [1, 2], hero: [1] },
};

/** Cofre de una raid: bronce al ganar (el MVP, plata u oro según el nivel), consuelo al perder. */
// up: tipos que sube el cofre en los actos altos de la campaña (bronce → plata → oro, como mucho oro)
function raidChest(win, mvp, kind, up = 0) {
  if (!win) return 'consuelo';
  const tiers = ['bronce', 'plata', 'oro'];
  const base = !mvp ? 0 : kind === 'elite' || kind === 'boss' ? 2 : 1;
  return tiers[Math.min(base + (Math.round(up) || 0), 2)];
}

const chestTitle = key => CHESTS[key].name;

const pickOne = (list, rng) => list[Math.floor(rng() * list.length)];
function rollAmount(v, rng) {
  if (v == null) return 0;
  if (v === LOW) return rng() < CHEST_CONV.xChance ? 1 : 0;
  return pickOne(v, rng);
}
/** Personaje al azar de una rareza (si no hay ninguno, cualquiera). */
function typeOfRarity(rarity, rng, skip = []) {
  let ks = Object.keys(TYPES).filter(k => TYPES[k].rarity === rarity && !skip.includes(k));
  if (!ks.length) ks = Object.keys(TYPES).filter(k => TYPES[k].rarity === rarity);
  return ks.length ? pickOne(ks, rng) : randomType(rng, skip);
}
function rareRarity(rng) {
  let r = rng();
  for (const [k, p] of Object.entries(CHEST_CONV.rareTier)) { r -= p; if (r <= 0) return k; }
  return 'Rare';
}
/** Reparte n cartas entre 1-3 personajes de una rareza (muchas cartas → más personajes). */
function cardItems(n, rarity, rng) {
  const parts = n >= 20 ? 3 : n >= 6 ? 2 : 1, out = [], used = [];
  let left = n;
  for (let i = 0; i < parts; i++) {
    const t = typeOfRarity(rarity === 'Rare' ? rareRarity(rng) : rarity, rng, used);
    used.push(t);
    const k = i === parts - 1 ? left : Math.round(n / parts);
    left -= k;
    out.push({ type: t, n: k });
  }
  return out;
}

/** Sortea lo que sale de un cofre. Devuelve [{ kind, n, type? }]  (kind: coins · keys · potions · cards). */
function rollChestLoot(key, rng = Math.random) {
  const C = CHESTS[key], V = CHEST_CONV, out = [];
  const gold = rollAmount(C.gold, rng); if (gold) out.push({ kind: 'coins', n: gold * V.gold });
  const scrolls = [['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare']];
  for (const [f, rar] of scrolls) {
    const n = rollAmount(C[f], rng);
    if (n) cardItems(n * V.scroll, rar, rng).forEach(c => out.push({ kind: 'cards', ...c }));
  }
  if (rollAmount(C.hero, rng)) out.push({ kind: 'cards', type: typeOfRarity(rng() < 0.6 ? 'Mythic' : 'Legendary', rng), n: V.heroCards, hero: true });
  const meat = rollAmount(C.meat, rng); if (meat) out.push({ kind: 'keys', n: meat * V.meat });
  const pot = rollAmount(C.potion, rng); if (pot) out.push({ kind: 'potions', n: pot * V.potion });
  return out;
}

/** Resumen de lo que puede salir, para el catálogo de cofres. */
function chestSummary(key) {
  const C = CHESTS[key], V = CHEST_CONV, p = [];
  const span = (v, m) => v === LOW ? T('a veces') : v.length === 1 ? `${v[0] * m}` : `${Math.min(...v) * m}–${Math.max(...v) * m}`;
  if (C.gold) p.push(`${span(C.gold, V.gold)} 🪙`);
  if (C.common) p.push(T`${span(C.common, V.scroll)} cartas comunes`);
  if (C.uncommon) p.push(T`${span(C.uncommon, V.scroll)} cartas poco comunes`);
  if (C.rare) p.push(T`${span(C.rare, V.scroll)} cartas raras o mejores`);
  if (C.hero) p.push(T`${V.heroCards} cartas de un héroe mítico o legendario`);
  if (C.meat) p.push(`${span(C.meat, V.meat)} 🔑`);
  if (C.potion) p.push(`${span(C.potion, V.potion)} 🧪`);
  return p.join(' · ');
}

/* ---------- Tienda de cartas: cada 6 horas salen ofertas nuevas ----------
   Cada oferta: cartas de un personaje al azar (los más raros salen menos), con precio en monedas por carta.
   Los legendarios no se venden aquí: salen de los cofres y del pergamino legendario de la semana (ECON.legend).
   (hourMs y shopHour conservan el nombre, pero el periodo es de 6 horas.)
   Todos los jugadores ven ofertas distintas (la semilla mezcla la hora y el nombre). Cada oferta se compra una vez. */
const CARD_SHOP = {
  offers: 6,
  hourMs: 6 * 60 * 60 * 1000,
  lot: { Common:   { n: 5, each: 4 },  Uncommon: { n: 4, each: 6 },  Rare: { n: 3, each: 10 },
         Mythic:   { n: 2, each: 15 } },
};
const shopHour = (now = Date.now()) => Math.floor(now / CARD_SHOP.hourMs);
function cardShopOffers(hour, who = '') {
  let h = hour * 2654435761 >>> 0;
  for (const ch of String(who)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rng = mulberry32(h), out = [];
  for (let i = 0; i < CARD_SHOP.offers; i++) {
    const skip = out.map(o => o.type).concat(Object.keys(TYPES).filter(k => !CARD_SHOP.lot[TYPES[k].rarity]));
    const type = randomType(rng, skip), L = CARD_SHOP.lot[TYPES[type].rarity];
    out.push({ id: `${hour}-${i}`, type, n: L.n, cost: L.n * L.each });
  }
  return out;
}
