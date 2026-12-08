'use strict';
/* =========================================================
   RaidOnStream — cofres: qué hay en cada uno y cómo se sortea
   Las tablas siguen el Excel de recompensas de cofres (ver docs/ECONOMIA.md).
   Las cantidades están en "unidades del Excel" y se pasan a nuestra economía con CHEST_CONV.
   ========================================================= */

// Cómo se pasa cada recompensa del Excel a nuestro juego (lo que hay que tocar para equilibrar)
const CHEST_CONV = {
  gold: 10,            // 1 de oro       → 10 monedas
  scroll: 4,           // 1 pergamino    → 4 cartas de un personaje de esa rareza
  meat: 1,             // 1 de carne     → 1 llave
  potion: 2,           // 1 poción épica → 2 pociones
  token: 1,            // 1 ficha de evento → 1 ficha (se gastan en la tienda en cartas a elegir)
  heroCards: 12,       // «aspecto» (aún no hay aspectos): 12 cartas de un personaje mítico o legendario
  rareTier: { Rare: 0.65, Mythic: 0.25, Legendary: 0.1 },   // un pergamino raro puede ser de algo mejor
  xChance: 0.1,        // «x» en el Excel: puede salir, pero poco
};

const RANGE = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);   // 1..10 → [1,2,…,10]
const LOW = 'x';                                                           // probabilidad baja

/* Cada cofre: name, color, where (dónde se consigue) y el contenido.
   Contenido: listas de cantidades posibles (sale una al azar) o LOW.
   gold · meat · common · uncommon · rare (pergaminos) · token · potion · hero
   Los de lealtad tienen el contenido por nivel de lealtad (bronce / plata / oro) y un límite al mes. */
const CHESTS = {
  consuelo: { name: 'Cofre de consuelo', color: '#8a8378', where: 'Al perder un nivel de la campaña.',
    gold: [1, 2, 3, 5], potion: RANGE(1, 10) },
  bronce: { name: 'Cofre de bronce', color: '#c9813f', where: 'Niveles normales de la campaña (los primeros).',
    gold: [3, 5, 7], common: [1, 3], uncommon: [1] },
  plata: { name: 'Cofre de plata', color: '#a9b4c2', where: 'Niveles normales de la campaña (a mitad de acto).',
    gold: [7, 10, 15], meat: LOW, uncommon: [1] },
  oro: { name: 'Cofre de oro', color: '#e2b23c', where: 'Niveles normales de la campaña (al final del acto).',
    gold: [10, 15, 20, 25], meat: [1, 3], uncommon: [1, 2], rare: [1] },
  mazmorra: { name: 'Cofre de mazmorra', color: '#4f8a6a', keys: 8, where: 'Se compra aquí con llaves.',
    gold: [25, 50, 75], meat: [1, 3], common: [3, 4], uncommon: [2, 5], rare: [2, 4], token: [1, 2], potion: [1, 2], hero: [1] },

  // ---- lealtad: cuanto más lejos llegas en la campaña sin perder, mejor nivel de lealtad ----
  leal_jefe: { name: 'Cofre del jefe', color: '#9b59d6', loyal: true, limit: 190, where: 'Jefe de mitad de acto.',
    tiers: {
      bronce: { gold: [50, 75, 100, 150], rare: [5, 6, 8] },
      plata:  { gold: [25, 50], meat: [3], rare: [2, 3] },
      oro:    { gold: [25, 50, 75], uncommon: [10], rare: [5, 6, 8] } } },
  leal_fichas: { name: 'Cofre de fichas', color: '#2fc4c0', loyal: true, limit: 65, where: 'Niveles normales y élite.',
    tiers: {
      bronce: { token: [12, 18] },
      plata:  { token: [25], gold: [75], rare: [8, 10] },
      oro:    { gold: [100, 250], rare: [8, 10] } } },
  leal_tesoro: { name: 'Cofre del tesoro', color: '#3fae55', loyal: true, limit: 65, where: 'Niveles normales y élite.',
    tiers: {
      bronce: { gold: [200, 250] },
      plata:  { gold: [20, 25, 50], rare: [4] },
      oro:    { gold: [75, 100], rare: [5, 8] } } },
  leal_erudito: { name: 'Cofre del erudito', color: '#3b78d8', loyal: true, limit: 65, where: 'Niveles normales y élite.',
    tiers: {
      bronce: { uncommon: [10, 20, 50], rare: [10] },
      plata:  { uncommon: [10, 20, 30, 50], rare: [10] },
      oro:    { uncommon: [10, 20, 50], rare: [10] } } },
  leal_heroe: { name: 'Cofre del héroe', color: '#d651b0', loyal: true, limit: 110, where: 'Niveles élite.',
    tiers: {
      bronce: { gold: [50, 75, 150], rare: [5, 6, 8] },
      plata:  { gold: [50, 75], rare: [6, 8], hero: [1] },
      oro:    { gold: [75], rare: [6, 8], hero: [1] } } },
  leal_superjefe: { name: 'Cofre del gran jefe', color: '#3a2f4a', loyal: true, limit: 30, where: 'Jefe final de cada acto.',
    tiers: {
      bronce: { rare: [30, 50] },
      plata:  { rare: [30, 50] },
      oro:    { rare: [30, 50] } } },
};
const LOYALTY = {
  bronce: { name: 'Bronce', color: '#c9813f' },
  plata:  { name: 'Plata',  color: '#c9d2dc' },
  oro:    { name: 'Oro',    color: '#f3c45a' },
};
// Nivel de lealtad en la campaña: acto 1 bronce, acto 2 plata, acto 3 en adelante oro (perder lo devuelve a bronce)
const loyaltyFor = act => act >= 3 ? 'oro' : act === 2 ? 'plata' : 'bronce';

// Cartas a elegir con fichas (tienda): 5 cartas del personaje que quieras
const TOKEN_SHOP = { cards: 5, cost: { Common: 5, Uncommon: 8, Rare: 12, Mythic: 18, Legendary: 25 } };

/** Contenido de un cofre (con el nivel de lealtad si es de lealtad). */
function chestContent(key, tier) { const c = CHESTS[key]; return c.tiers ? c.tiers[tier || 'bronce'] : c; }
const chestTitle = (key, tier) => CHESTS[key].name + (CHESTS[key].loyal ? ` · ${LOYALTY[tier || 'bronce'].name}` : '');

/** Límite mensual de los cofres de lealtad: al pasarlo, el cofre da lo de un cofre de oro. */
function loyalCount(key) {
  const month = new Date().toISOString().slice(0, 7);
  if (!P.loyal || P.loyal.month !== month) P.loyal = { month, n: {} };
  return P.loyal.n[key] || 0;
}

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
  const parts = n >= 80 ? 3 : n >= 24 ? 2 : 1, out = [], used = [];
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

/** Sortea lo que sale de un cofre. Devuelve [{ kind, n, type? }]  (kind: coins · keys · potions · tokens · cards). */
function rollChestLoot(key, tier, rng = Math.random) {
  const C = chestContent(key, tier), V = CHEST_CONV, out = [];
  const gold = rollAmount(C.gold, rng); if (gold) out.push({ kind: 'coins', n: gold * V.gold });
  const scrolls = [['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare']];
  for (const [f, rar] of scrolls) {
    const n = rollAmount(C[f], rng);
    if (n) cardItems(n * V.scroll, rar, rng).forEach(c => out.push({ kind: 'cards', ...c }));
  }
  if (rollAmount(C.hero, rng)) out.push({ kind: 'cards', type: typeOfRarity(rng() < 0.6 ? 'Mythic' : 'Legendary', rng), n: V.heroCards, hero: true });
  const meat = rollAmount(C.meat, rng); if (meat) out.push({ kind: 'keys', n: meat * V.meat });
  const tok = rollAmount(C.token, rng); if (tok) out.push({ kind: 'tokens', n: tok * V.token });
  const pot = rollAmount(C.potion, rng); if (pot) out.push({ kind: 'potions', n: pot * V.potion });
  return out;
}

/** Resumen de lo que puede salir, para el catálogo de cofres. */
function chestSummary(key, tier) {
  const C = chestContent(key, tier), V = CHEST_CONV, p = [];
  const span = (v, m) => v === LOW ? 'a veces' : v.length === 1 ? `${v[0] * m}` : `${Math.min(...v) * m}–${Math.max(...v) * m}`;
  if (C.gold) p.push(`${span(C.gold, V.gold)} 🪙`);
  if (C.common) p.push(`${span(C.common, V.scroll)} cartas comunes`);
  if (C.uncommon) p.push(`${span(C.uncommon, V.scroll)} cartas poco comunes`);
  if (C.rare) p.push(`${span(C.rare, V.scroll)} cartas raras o mejores`);
  if (C.hero) p.push(`${V.heroCards} cartas de un héroe mítico o legendario`);
  if (C.meat) p.push(`${span(C.meat, V.meat)} 🔑`);
  if (C.token) p.push(`${span(C.token, V.token)} fichas`);
  if (C.potion) p.push(`${span(C.potion, V.potion)} 🧪`);
  return p.join(' · ');
}
