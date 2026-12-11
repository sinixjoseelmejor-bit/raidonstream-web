'use strict';
/* =========================================================
   RaidOnStream — campaña: datos y generación del mapa de niveles (sin pantalla).
   Lo usa también el servidor (servidor/build.mjs): con la semilla y el acto regenera el mapa
   y sabe qué tipo de nivel es cada uno y qué extra da, sin fiarse de lo que mande el navegador.
   ========================================================= */

const CAMPAIGN = {
  layers: 12,                  // niveles por acto
  bossLayers: { 6: 0, 12: 1 }, // nivel → índice del jefe en CAMPAIGN_BOSSES
  nodesPerLayer: [2, 4],
  eliteChance: 0.2,            // probabilidad de que un nivel sea élite (más difícil, mejor premio)
  npc: [3, 7],                 // viewers NPC que se unen a cada nivel
};

// Enemigos de campaña (estadísticas en enemies.js). from = primer nivel en el que aparecen.
const CAMPAIGN_ENEMIES = [
  { type: 'barbaro',        weight: 4, from: 1 },
  { type: 'arquero_goblin', weight: 3, from: 1 },
  { type: 'esqueleto',      weight: 2, from: 3 },
  { type: 'picaro',         weight: 2, from: 5 },
  { type: 'chaman',            weight: 1, from: 4 },
  { type: 'bombardero_goblin', weight: 2, from: 7 },
  { type: 'berserker_orco',    weight: 2, from: 9 },
  { type: 'hostigador',        weight: 2, from: 3 },
  { type: 'trol_lava',         weight: 1, from: 6 },
  { type: 'oso_escarcha',      weight: 1, from: 8 },
  { type: 'golem_hielo',       weight: 1, from: 10 },
  { type: 'rata',              weight: 2, from: 2 },
  { type: 'lancero_orco',      weight: 2, from: 11 },
  { type: 'arana',             weight: 2, from: 13 },
  { type: 'sacerdote_oseo',    weight: 1, from: 15 },
  { type: 'trol_cavernas',     weight: 1, from: 18 },
  // actos 3 y 4: cada pocos niveles aparece uno nuevo
  { type: 'jabali',            weight: 2, from: 25 },
  { type: 'arponero',          weight: 2, from: 30 },
  { type: 'goblin_nieve',      weight: 2, from: 37 },
  { type: 'cangrejo',          weight: 2, from: 42 },
];
// Campeones: mandan los niveles de élite (en vez del cabecilla). from = primer nivel (contando todos los actos).
const CAMPAIGN_CHAMPIONS = [
  { type: 'gigante', from: 1 }, { type: 'zancudo', from: 1 },
  { type: 'morsa', from: 13 }, { type: 'escupefuego', from: 13 },
  { type: 'guardian_bosque', from: 25 }, { type: 'mutante', from: 25 },
];
// Jefes del nivel 6 y del nivel 12 de cada acto (los actos siguientes repiten la lista)
const CAMPAIGN_BOSSES = [['caudillo', 'jinete'], ['licantropo', 'nigromante'], ['bestia', 'rey_osario'],
  ['coloso', 'matriarca'], ['carro_asedio', 'tamborilero']];
// Actos 6 a 10: a mitad de acto, un jefe nuevo; al final, dos jefes ya vistos que nunca habían luchado juntos.
// Del acto 11 en adelante, el mapa (semilla + acto) elige: un jefe de los 15 a mitad y una pareja al final.
const NEW_BOSSES = ['tirano', 'paladin_caido', 'archiliche', 'doctor_peste', 'segador'];
const FINAL_DUOS = [['caudillo', 'licantropo'], ['jinete', 'nigromante'], ['bestia', 'matriarca'], ['coloso', 'carro_asedio'], ['rey_osario', 'tamborilero']];
const ALL_BOSSES = [...CAMPAIGN_BOSSES.flat(), ...NEW_BOSSES];
const DUO_MUL = 0.8;                                  // cada jefe de una pareja, algo más flojo que uno solo
/** Jefes de un nivel de jefe (idx 0: mitad de acto, 1: final): lista de 1 o 2 tipos. */
function actBosses(seed, act, idx) {
  if (act <= CAMPAIGN_BOSSES.length) return [CAMPAIGN_BOSSES[act - 1][idx]];
  if (act <= CAMPAIGN_BOSSES.length + NEW_BOSSES.length) {
    const i = act - CAMPAIGN_BOSSES.length - 1;
    return idx === 0 ? [NEW_BOSSES[i]] : FINAL_DUOS[i].slice();
  }
  const rng = mulberry32(seed * 17 + act * 7919 + idx * 31);   // aparte: no cambia el resto del mapa
  const a = ALL_BOSSES[Math.floor(rng() * ALL_BOSSES.length)];
  if (idx === 0) return [a];
  let b = a; while (b === a) b = ALL_BOSSES[Math.floor(rng() * ALL_BOSSES.length)];
  return [a, b];
}
function nodeChampion(node, act) {
  const step = node.layer + (act - 1) * CAMPAIGN.layers;
  const pool = CAMPAIGN_CHAMPIONS.filter(c => step >= c.from);
  return pool[Math.floor(mulberry32(node.mapSeed * 13 + 7)() * pool.length)].type;   // aparte: no cambia el resto del mapa
}
const CABECILLA = 'barbaro';                          // jefe de los niveles normales (bárbaro reforzado)

const NODE_TYPES = {
  raid:  { name: T('Raid'),  icon: '⚔', img: 'nav_raids' },
  elite: { name: T('Élite'), icon: '💀', img: 'nodo_elite' },
  boss:  { name: T('Jefe'),  icon: '👑', img: 'nodo_jefe' },
};
// nombre en español del tipo de nivel: el título que va al servidor (los viewers lo traducen con Tx)
const NODE_NAME_ES = { raid: 'Raid', elite: 'Élite', boss: 'Jefe' };
const REWARD_INFO = {
  coins:   { icon: '🪙', name: T('Monedas') },
  keys:    { icon: '🔑', name: T('Llaves') },
  potions: { icon: '🧪', name: T('Pociones') },
  cards:   { icon: '🃏', name: T('Cartas') },
  chest:   { icon: '🧰', name: T('Cofre') },
};

// ---------- Dificultad ----------
function nodeDifficulty(layer, act, type) {
  const step = layer - 1 + (act - 1) * CAMPAIGN.layers;
  const lvl = clamp(1 + Math.floor(step * 0.6) + (type === 'elite' ? 2 : 0) + (type === 'boss' ? 1 : 0), 1, MAX_LEVEL);
  const count = 3 + Math.floor(step * 1.2) + (type === 'elite' ? 3 : 0) + (type === 'boss' ? 2 : 0);
  return { lvl, count: Math.min(count, 40) };
}
// En el acto 5 los enemigos ya están al máximo (nivel 30 y 40 por nivel): desde ahí cada acto les da
// un 15 % más de vida y de daño que el anterior, sin límite.
const ACT_SCALE = { from: 5, perAct: 0.15 };
const actMult = act => act < ACT_SCALE.from ? 1 : Math.round(Math.pow(1 + ACT_SCALE.perAct, act - ACT_SCALE.from + 1) * 100) / 100;
function nodeEnemies(node, act, rng, seed = 0) {
  const { lvl, count } = nodeDifficulty(node.layer, act, node.type);
  const m = actMult(act), extra = m > 1 ? { mult: m } : {};
  const pool = CAMPAIGN_ENEMIES.filter(e => node.layer + (act - 1) * CAMPAIGN.layers >= e.from);
  const total = pool.reduce((s, e) => s + e.weight, 0);
  const out = [];
  for (let i = 0; i < count; i++) {
    let r = rng() * total, e = pool[0];
    for (const p of pool) { r -= p.weight; if (r <= 0) { e = p; break; } }
    out.push({ type: e.type, lvl, ...extra });
  }
  tiltToFormation(out, node, pool, act);
  if (node.type === 'boss') {
    const list = actBosses(seed, act, node.boss);                       // nombre: el del jefe (ENEMY_DEFS), en el idioma de cada uno
    const k = list.length > 1 ? DUO_MUL : 1, mult = Math.round((extra.mult || 1) * k * 100) / 100;
    for (const b of list) out.push({ type: b, lvl, boss: true, ...(mult !== 1 ? { mult } : {}) });
  } else if (node.type === 'elite') {
    out.push({ type: nodeChampion(node, act), lvl, boss: true, ...extra });   // el campeón manda la élite
  } else {
    // los niveles normales también tienen un cabecilla
    out.push({ type: CABECILLA, lvl, boss: true, name: 'Cabecilla', ...extra });   // en español: cada jugador lo ve traducido
  }
  return out;
}

// Cada formación (engine.js: FORMATIONS) lleva más de ciertos tipos de enemigo, para que su nombre diga la verdad:
// el Muro trae tanques, la Tenaza y la Cuña tropas rápidas o duras... Fracción mínima de cada rol entre los enemigos.
const FORMATION_MIX = {
  muro:    { armored: 0.3, support: 0.08 },
  tenaza:  { assassin: 0.15, melee: 0.35 },
  ala:     { melee: 0.4, ranged: 0.2 },
  guardia: { support: 0.12, armored: 0.15, ranged: 0.2 },
  cuna:    { armored: 0.25, melee: 0.3 },
};
/** Cambia algunos enemigos por otros del rol que pide la formación (solo tipos que ya pueden salir en ese nivel).
 *  Usa su propio azar: el mapa de la campaña y el resto de niveles no cambian. */
function tiltToFormation(out, node, pool, act) {
  if (typeof enemyFormation !== 'function') return;
  const mix = FORMATION_MIX[enemyFormation(node.mapSeed, { x: 1, y: 0 }, nodeDifficulty(node.layer, act, node.type).lvl).key];
  if (!mix || !out.length) return;
  const rng = mulberry32(node.mapSeed * 41 + 5), role = t => ENEMY_DEFS[t].role;
  const want = Object.keys(mix);
  for (const r of want) {
    const cands = pool.filter(e => role(e.type) === r);
    if (!cands.length) continue;
    const tot = cands.reduce((a, e) => a + e.weight, 0);
    let have = out.filter(e => role(e.type) === r).length;
    const need = Math.round(mix[r] * out.length);
    // se cambian enemigos de roles que la formación no pide
    const swap = out.filter(e => !want.includes(role(e.type)));
    while (have < need && swap.length) {
      const e = swap.splice(Math.floor(rng() * swap.length), 1)[0];
      let x = rng() * tot, c = cands[0];
      for (const p of cands) { x -= p.weight; if (x <= 0) { c = p; break; } }
      e.type = c.type; have++;
    }
  }
}

// ---------- Recompensas ----------
// Todos los que ganan se llevan 1 carta por unidad colocada y un cofre (bronce; el MVP plata u oro: raidChest en cofres.js).
// Los niveles élite y de jefe dan además un extra a todos los que ganan: pociones, llaves o cartas raras (o mejores).
const NODE_BONUS = {
  elite: [{ potions: [3, 5, 8] }, { keys: [1, 2, 3] }, { rare: [2, 3, 5] }],    // uno de los tres
  boss:  { potions: [3, 5], keys: [3], rare: [2, 3, 5, 6, 8] },                // jefe de mitad de acto
  final: { potions: [5, 10], keys: [3], rare: [10, 15, 20] },                  // jefe del final del acto
};
// Cuanto más alto el acto, más premio (el servidor lo saca del mapa: no se puede falsear):
//   · monedas extra en todos los niveles desde el acto 2;
//   · más pociones, llaves y cartas raras en élites y jefes;
//   · cofres mejores: desde el acto 3 un tipo más (bronce → plata, plata → oro) y desde el 5, dos.
// reach: el acto al que llega quien gana este nivel (para el récord); el jefe final abre el siguiente.
const ACT_REWARD = { coins: { raid: 15, elite: 30, boss: 50 }, maxSteps: 10, extra: 0.25, chestUp: [[5, 2], [3, 1]] };
function actBonus(b, kind, layer, act) {
  const f = Math.min(act - 1, ACT_REWARD.maxSteps), up = ACT_REWARD.chestUp.find(([a]) => act >= a);
  if (!b && !f) return null;
  b = { ...(b || {}) };
  if (f) {
    b.coins = ACT_REWARD.coins[kind] * f;
    if (b.potions) b.potions = Math.round(b.potions * (1 + ACT_REWARD.extra * f));
    if (b.rare) b.rare = Math.round(b.rare * (1 + ACT_REWARD.extra * f));
    if (b.keys) b.keys += Math.floor(f / 2);
  }
  if (up) b.chestUp = up[1];
  b.reach = layer === CAMPAIGN.layers ? act + 1 : act;
  return b;
}
function rollReward(type, layer, act, rng) {
  const pick = list => list[Math.floor(rng() * list.length)];
  const roll = spec => Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, pick(v)]));
  let bonus = null;
  if (type === 'boss') bonus = roll(layer === CAMPAIGN.layers ? NODE_BONUS.final : NODE_BONUS.boss);
  else if (type === 'elite') bonus = roll(pick(NODE_BONUS.elite));
  return { kind: type, bonus: actBonus(bonus, type, layer, act) };
}
function bonusText(b) {
  const p = [];
  if (b.coins) p.push(`${b.coins} 🪙`);
  if (b.potions) p.push(`${b.potions} 🧪`);
  if (b.keys) p.push(`${b.keys} 🔑`);
  if (b.rare) p.push(T`${b.rare} cartas raras o mejores`);
  return p.join(' · ');
}
function rewardText(r) {
  const up = r.bonus && r.bonus.chestUp, win = raidChest(true, false, r.kind, up), mvp = raidChest(true, true, r.kind, up);
  const mvpName = { plata: T('plata'), oro: T('oro') }[mvp] || CHESTS[mvp].name;   // «Cofre de plata» → «plata»
  const extra = r.bonus && bonusText(r.bonus);
  return `${ico('cofre_' + win, 24)} ${CHESTS[win].name} · ` + T`MVP: ${ico('cofre_' + mvp, 24)} ${mvpName}` +
    T(' · 1 carta por cada unidad tuya') + (extra ? T`<div class="node-bonus">Extra para todos: <b>${extra}</b></div>` : '');
}
function rewardIcon(r) {                // nombre del icono (assets/ui)
  const b = r.bonus;
  if (!b) return 'cofre_bronce';
  if (b.rare) return 'carta';
  if (b.potions) return 'pocion';
  return 'llave';
}

// ---------- Generación del mapa de campaña ----------
/** Mismo seed y acto → mismo mapa de campaña. */
function generateCampaign(seed, act) {
  const rng = mulberry32(seed * 31 + act * 1009);
  const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const layers = [];
  for (let L = 1; L <= CAMPAIGN.layers; L++) {
    const bossIdx = CAMPAIGN.bossLayers[L];
    const isBoss = bossIdx !== undefined;
    // justo después de un jefe y al empezar hay un único nivel
    const n = isBoss || L === 1 || CAMPAIGN.bossLayers[L - 1] !== undefined ? 1 : ri(...CAMPAIGN.nodesPerLayer);
    const nodes = [];
    for (let j = 0; j < n; j++) {
      const type = isBoss ? 'boss' : (L > 2 && rng() < CAMPAIGN.eliteChance ? 'elite' : 'raid');
      const node = { id: `${L}-${j}`, layer: L, idx: j, type, boss: bossIdx, mapSeed: ri(1, 999999), next: [],
        y: n === 1 ? 0.5 : (j + 0.5) / n + (rng() - 0.5) * 0.12 / n };
      // la recompensa usa su propio azar; antes gastaba números de `rng` y se siguen gastando igual
      // para que las campañas ya empezadas conserven sus mapas y enemigos
      if (type === 'elite') rng(); else if (type !== 'boss' && rng() < 0.3) rng();
      node.reward = rollReward(type, L, act, mulberry32(node.mapSeed * 7 + 13));
      node.enemies = nodeEnemies(node, act, rng, seed);
      node.diff = nodeDifficulty(L, act, type);
      nodes.push(node);
    }
    layers.push(nodes);
  }
  // Conexiones sin cruces: cada nivel conecta con los proporcionalmente cercanos del siguiente
  for (let L = 0; L < layers.length - 1; L++) {
    const A = layers[L], B = layers[L + 1];
    const edges = [];
    const crosses = (a, b) => edges.some(([x, y]) => (x < a && y > b) || (x > a && y < b));
    A.forEach((node, j) => {
      const t = A.length === 1 ? (B.length - 1) / 2 : j * (B.length - 1) / (A.length - 1);
      const cand = new Set([Math.floor(t), Math.ceil(t)]);
      if (rng() < 0.35) cand.add(clamp(Math.round(t) + (rng() < 0.5 ? -1 : 1), 0, B.length - 1));
      [...cand].sort((a, b) => a - b).forEach(k => { if (!crosses(j, k)) edges.push([j, k]); });
    });
    // todos los niveles deben tener al menos una entrada
    B.forEach((_, k) => {
      if (edges.some(e => e[1] === k)) return;
      const j = A.length === 1 ? 0 : Math.round(k * (A.length - 1) / Math.max(1, B.length - 1));
      edges.push([j, k]);
    });
    edges.forEach(([j, k]) => { if (!A[j].next.includes(B[k].id)) A[j].next.push(B[k].id); });
  }
  const byId = {};
  layers.flat().forEach(n => byId[n.id] = n);
  return { seed, act, layers, byId };
}
