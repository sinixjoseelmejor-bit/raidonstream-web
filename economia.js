'use strict';
/* =========================================================
   RaidOnStream — economía: precios, costes y TODAS las acciones que cambian monedas, llaves,
   pociones, cartas, niveles, espacios o cofres.

   El mismo archivo lo usan el navegador y el servidor (servidor/build.mjs lo empaqueta):
   · Con cuenta de Twitch, el navegador pide la acción al servidor (nube.js: econDo) y el servidor la hace
     con estas funciones sobre el perfil que guarda él. El navegador no puede cambiar esos valores.
   · Sin cuenta (invitado), el navegador hace la acción en local con las mismas funciones.

   Cada acción: ECONOMIA.<acción>(perfil, args, rng, now) → { err } o { ok, … }. Cambia el perfil que recibe.
   ========================================================= */

// ---------- Economía (1 moneda = 1 de oro del Excel, 1 carta = 1 pergamino) ----------
const ECON = {
  start: { coins: 25, keys: 0, potions: 0 },
  slotsBase: 3,                       // raids a la vez
  slotsMax: 5,                        // el 4.º y el 5.º espacio se compran con dinero real (PAY.packs en pagos.js)
  epicCost: 5,                        // pociones para desplegar una unidad épica (como mucho EPIC_PER_RAID por raid)
  // enfriamiento al colocar un personaje, en minutos por rareza (el género usa 10/30/60/120/240; aquí algo menos).
  // Se comparte entre todas las raids; la épica comparte el de su personaje y el ★ Capitán del streamer no lo tiene.
  cooldownMin: { Common: 8, Uncommon: 20, Rare: 45, Mythic: 90, Legendary: 180 },
  potionMax: 100,                     // máximo de pociones que se pueden tener
  cardsPerWin: 1,                     // cartas por cada unidad tuya en una raid ganada (1 pergamino)
  // batallas en solitario (campaña sin sala, o sala donde nadie más con cuenta colocó unidades): solo las primeras
  // soloPerDay de cada día (UTC) dan recompensa, para que no se puedan farmear cartas y cofres jugando solo
  soloPerDay: 5,
  shop: [
    { id: 'key1',  name: T('1 llave'),     icon: 'llave', give: { keys: 1 },     cost: 25 },
    { id: 'key5',  name: T('5 llaves'),    icon: 'llaves_manojo', give: { keys: 5 },     cost: 110 },
    { id: 'pot5',  name: T('5 pociones'),  icon: 'pocion', give: { potions: 5 }, cost: 10 },
    { id: 'pot25', name: T('25 pociones'), icon: 'pociones_caja', give: { potions: 25 }, cost: 40 },
  ],
  // los cofres y la tienda de cartas están en cofres.js
  // Mejora: cartas + monedas para pasar del nivel L al L+1 (tabla LEVELING, convertida con CHEST_CONV)
  upgradeCards: (L, t) => levelCost(LEVELING.steps[L - 1], t).cards,
  upgradeCoins: (L, t) => levelCost(LEVELING.steps[L - 1], t).coins,
  unlockCost: t => { const u = UNLOCK[TYPES[t].rarity] || UNLOCK.Common; return { coins: u[0] * CHEST_CONV.gold, cards: u[1] * CHEST_CONV.scroll }; },
  // como en el género: colocar un legendario en una raid no da cartas suyas (salen de cofres y del pergamino semanal)
  noRaidCards: ['Legendary'],
  // pergamino legendario de la semana: cartas de un legendario a elegir, una compra por semana (grande o pequeño), con llaves
  legend: { tiers: [{ cards: 5, keys: 40 }, { cards: 2, keys: 18 }],
            weekMs: 7 * 24 * 60 * 60 * 1000, epoch: Date.UTC(2024, 0, 1) },   // la semana empieza el lunes (UTC)
};
/** Milisegundos de enfriamiento que le quedan a `type` en el perfil `p` (0: listo). */
function cooldownLeft(p, type, now = Date.now()) { return Math.max(0, ((p.cd && p.cd[type]) || 0) - now); }
/** Duración del enfriamiento de `type` en ms. */
const cooldownMs = type => (ECON.cooldownMin[TYPES[type].rarity] || 0) * 60000;
/** Empieza el enfriamiento de `type` (y quita los que ya acabaron). Devuelve el valor anterior para poder deshacerlo. */
function cooldownStart(p, type, now = Date.now()) {
  const prev = (p.cd && p.cd[type]) || 0, cd = {};
  for (const [k, v] of Object.entries(p.cd || {})) if (TYPES[k] && v > now) cd[k] = v;
  cd[type] = now + cooldownMs(type);
  p.cd = cd;
  return prev;
}
// Desbloquear: [monedas, cartas] por rareza. Base del Excel (10 de oro y 5 pergaminos) y un poco más en míticos y legendarios.
const UNLOCK = { Common: [10, 5], Uncommon: [10, 5], Rare: [10, 5], Mythic: [12, 6], Legendary: [15, 7] };
const legendWeek = (now = Date.now()) => Math.floor((now - ECON.legend.epoch) / ECON.legend.weekMs);

/* Coste de subir de nivel, en "unidades del Excel" [oro, pergaminos] (tabla de viewer del Excel de nivelado).
   Se pasa a monedas y cartas con los MISMOS factores que los cofres (CHEST_CONV), para que no se separen nunca.
   steps[i] = coste de pasar del nivel i+1 al i+2. El Excel solo cubre común, poco común y rara:
   míticos y legendarios pagan más (rarityMul, decisión nuestra). */
const LEVELING = {
  steps: [
    [25, 15], [35, 20], [50, 25], [100, 50],                                   // 1→5
    [120, 60], [140, 70], [160, 80], [180, 90], [200, 100],                    // 5→10
    [220, 110], [240, 120], [260, 130], [280, 140], [300, 150],                // 10→15
    [320, 160], [340, 170], [360, 180], [380, 190], [400, 200],                // 15→20
    [450, 220], [500, 240], [550, 260], [600, 280], [675, 300],                // 20→25
    [750, 320], [825, 340], [900, 360], [1000, 380], [1200, 400],              // 25→30
  ],
  rarityMul: { Common: 1, Uncommon: 1, Rare: 1, Mythic: 1.5, Legendary: 2 },
};
function levelCost([gold, scrolls], t) {
  const m = LEVELING.rarityMul[TYPES[t].rarity] || 1;
  return { coins: Math.round(gold * m) * CHEST_CONV.gold, cards: Math.round(scrolls * m) * CHEST_CONV.scroll };
}

// personajes disponibles desde el principio; el resto se desbloquea en Personajes pagando cartas y monedas (ECON.unlockCost)
const STARTERS = ['caballero', 'guerrero', 'arquero'];

/* Campos del perfil que solo cambian con estas acciones (con cuenta, solo en el servidor).
   El resto (nombre, campaña, Twitch) lo guarda el navegador. */
const ECON_FIELDS = ['coins', 'keys', 'potions', 'slots', 'chars', 'stats', 'shopBought', 'chests', 'legendWeek'];
const CHESTS_PENDING_MAX = 20;        // cofres ganados sin abrir que se guardan

const unlockedIn = (p, t) => STARTERS.includes(t) || !!(p.chars[t] && p.chars[t].unlocked);
function cardsTo(p, t, n) { p.chars[t] ||= { level: 1, cards: 0, spec: null }; p.chars[t].cards += n; }
/** Pociones: como mucho ECON.potionMax; lo que sobra se pierde. Devuelve las que caben. */
function potionsTo(p, n) { const k = Math.max(0, Math.min(n, ECON.potionMax - p.potions)); p.potions += k; return k; }
const stats = p => (p.stats ||= { raids: 0, wins: 0, chests: 0 });
const utcDay = (now = Date.now()) => Math.floor(now / 864e5);
/** Batallas en solitario que aún dan recompensa hoy. */
function soloLeft(p, now = Date.now()) {
  const st = stats(p);
  return Math.max(0, ECON.soloPerDay - (st.soloDay === utcDay(now) ? st.soloN || 0 : 0));
}

const ECONOMIA = {
  /** Desbloquear un personaje: cartas y monedas. */
  unlock(p, { t }) {
    if (!TYPES[t]) return { err: 'Personaje desconocido.' };
    const c = p.chars[t], cost = ECON.unlockCost(t);
    if (unlockedIn(p, t)) return { err: 'Ya está desbloqueado.' };
    if (c.cards < cost.cards || p.coins < cost.coins) return { err: 'Te faltan cartas o monedas.' };
    c.cards -= cost.cards; p.coins -= cost.coins; c.unlocked = true;
    return { ok: true };
  },
  /** Subir un nivel. */
  upgrade(p, { t }) {
    if (!TYPES[t] || !unlockedIn(p, t)) return { err: 'Personaje bloqueado.' };
    const c = p.chars[t];
    if (c.level >= MAX_LEVEL) return { err: 'Nivel máximo.' };
    const need = ECON.upgradeCards(c.level, t), cost = ECON.upgradeCoins(c.level, t);
    if (c.cards < need || p.coins < cost) return { err: 'Te faltan cartas o monedas.' };
    c.cards -= need; p.coins -= cost; c.level++;
    return { ok: true, level: c.level };
  },
  /** Elegir especialización (desde el nivel 20). */
  spec(p, { t, k }) {
    if (!TYPES[t] || !SPECS[t] || !SPECS[t][k]) return { err: 'Especialización desconocida.' };
    if (p.chars[t].level < 20) return { err: 'Especialización al nivel 20' };
    p.chars[t].spec = k;
    return { ok: true };
  },
  /** Comprar en la tienda de monedas (llaves, pociones). */
  buy(p, { id }) {
    const it = ECON.shop.find(x => x.id === id);
    if (!it) return { err: 'Ese objeto no existe.' };
    if (p.coins < it.cost) return { err: 'No tienes suficientes monedas.' };
    if (it.give.potions && p.potions + it.give.potions > ECON.potionMax) return { err: 'Tienes demasiadas pociones.' };
    p.coins -= it.cost;
    for (const k in it.give) p[k] += it.give[k];
    return { ok: true, give: it.give };
  },
  /** Comprar una oferta de cartas de la hora (las ofertas salen del nombre y la hora: iguales en navegador y servidor). */
  offer(p, { id }, rng, now = Date.now()) {
    const h = shopHour(now);
    if (!p.shopBought || p.shopBought.hour !== h) p.shopBought = { hour: h, ids: [] };
    const o = cardShopOffers(h, p.name).find(x => x.id === id);
    if (!o) return { err: 'Esa oferta ya no está.' };
    if (p.shopBought.ids.includes(o.id)) return { err: 'Ya la has comprado.' };
    if (p.coins < o.cost) return { err: 'No tienes suficientes monedas.' };
    p.coins -= o.cost; p.shopBought.ids.push(o.id); cardsTo(p, o.type, o.n);
    return { ok: true, type: o.type, n: o.n };
  },
  /** Pergamino legendario de la semana: cartas del legendario que se elija; tier 0 grande, 1 pequeño. Una compra por semana. */
  legend(p, { t, tier = 0 }, rng, now = Date.now()) {
    if (!TYPES[t] || TYPES[t].rarity !== 'Legendary') return { err: 'Solo personajes legendarios.' };
    const o = ECON.legend.tiers[tier];
    if (!o) return { err: 'Esa oferta no existe.' };
    const w = legendWeek(now);
    if (p.legendWeek === w) return { err: 'Ya lo has comprado esta semana.' };
    if (p.keys < o.keys) return { err: 'No tienes suficientes llaves.' };
    p.keys -= o.keys; p.legendWeek = w; cardsTo(p, t, o.cards);
    return { ok: true, type: t, n: o.cards };
  },
  /** Abrir un cofre: con llaves (los que se compran) o uno ganado en una raid (free: tiene que estar en p.chests). */
  chest(p, { key, free }, rng = Math.random) {
    const C = CHESTS[key];
    if (!C) return { err: 'Cofre desconocido.' };
    if (free) {
      const i = (p.chests || []).indexOf(key);
      if (i < 0) return { err: 'No tienes ese cofre.' };
      p.chests.splice(i, 1);
    } else {
      if (!C.keys) return { err: 'Ese cofre no se compra.' };
      if (p.keys < C.keys) return { err: 'No tienes suficientes llaves.' };
      p.keys -= C.keys;
    }
    stats(p).chests++;
    const loot = rollChestLoot(key, rng).map(it => {
      if (it.kind === 'cards') { cardsTo(p, it.type, it.n); return it; }
      if (it.kind === 'potions') return { ...it, want: it.n, n: potionsTo(p, it.n) };
      p[it.kind] += it.n; return it;
    });
    return { ok: true, key, loot };
  },
  /** Gastar pociones en una unidad épica. */
  epic(p) {
    if (p.potions < ECON.epicCost) return { err: `Necesitas ${ECON.epicCost} pociones para una unidad épica.` };
    p.potions -= ECON.epicCost;
    return { ok: true, potions: p.potions };
  },
  /** Devolver las pociones de una épica que no se llegó a colocar. */
  epicRefund(p) { potionsTo(p, ECON.epicCost); return { ok: true, potions: p.potions }; },
  /* Recompensa de una raid para un jugador que colocó unidades:
     · si gana, 1 carta por cada unidad suya (units: { tipo: nº }) y el extra del nivel (élite o jefe);
     · un cofre que queda en p.chests hasta que se abre: bronce al ganar (el MVP, plata o, en élites y jefes, oro)
       o de consuelo al perder.
     · solo: batalla en solitario; pasado ECON.soloPerDay en el día no da nada (out.soloCapped). */
  raid(p, { units, win, mvp, kind, bonus, record, solo }, rng = Math.random, now = Date.now()) {
    const st = stats(p);
    st.raids++; if (win) st.wins++;
    if (solo) {
      if (!soloLeft(p, now)) return { ok: true, win: !!win, mvp: !!mvp, soloCapped: true, soloLeft: 0, cards: [], rare: [], coins: 0, potions: 0, potionsWant: 0, keys: 0, chest: null };
      const d = utcDay(now);
      if (st.soloDay !== d) { st.soloDay = d; st.soloN = 0; }
      st.soloN++;
    }
    const out = { win: !!win, mvp: !!mvp, cards: [], rare: [], coins: 0, potions: 0, potionsWant: 0, keys: 0,
      chest: raidChest(win, mvp, kind, bonus && bonus.chestUp) };
    if (win) {
      for (const [t, n] of Object.entries(units || {})) {
        if (!TYPES[t] || !(n > 0) || ECON.noRaidCards.includes(TYPES[t].rarity)) continue;
        const k = Math.round(n) * ECON.cardsPerWin; cardsTo(p, t, k); out.cards.push({ type: t, n: k });
      }
      if (bonus) {
        if (bonus.potions) { out.potionsWant = bonus.potions; out.potions = potionsTo(p, bonus.potions); }
        if (bonus.keys) { p.keys += bonus.keys; out.keys = bonus.keys; }
        if (bonus.coins > 0) { p.coins += bonus.coins; out.coins = bonus.coins; }
        // récord de la campaña: solo para quien juega su propia campaña (no para los viewers de su raid)
        if (record && bonus.reach > 0) st.bestAct = Math.max(st.bestAct || 1, Math.min(Math.round(bonus.reach), 999));
        if (bonus.rare) cardItems(bonus.rare, 'Rare', rng).forEach(c => { cardsTo(p, c.type, c.n); out.rare.push(c); });
      }
    }
    (p.chests ||= []).push(out.chest);
    if (p.chests.length > CHESTS_PENDING_MAX) p.chests.shift();
    if (solo) out.soloLeft = soloLeft(p, now);
    return { ok: true, ...out };
  },
};
