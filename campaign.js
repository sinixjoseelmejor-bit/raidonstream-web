'use strict';
/* =========================================================
   RaidOnStream — campaña: mapa de niveles con caminos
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
];
// Jefes del nivel 6 y del nivel 12 de cada acto (los actos siguientes repiten la lista)
const CAMPAIGN_BOSSES = [['caudillo', 'jinete'], ['licantropo', 'nigromante'], ['bestia', 'rey_osario'],
  ['coloso', 'matriarca'], ['carro_asedio', 'tamborilero']];
const bossType = (act, idx) => CAMPAIGN_BOSSES[(act - 1) % CAMPAIGN_BOSSES.length][idx];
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
function nodeEnemies(node, act, rng) {
  const { lvl, count } = nodeDifficulty(node.layer, act, node.type);
  const pool = CAMPAIGN_ENEMIES.filter(e => node.layer + (act - 1) * CAMPAIGN.layers >= e.from);
  const total = pool.reduce((s, e) => s + e.weight, 0);
  const out = [];
  for (let i = 0; i < count; i++) {
    let r = rng() * total, e = pool[0];
    for (const p of pool) { r -= p.weight; if (r <= 0) { e = p; break; } }
    out.push({ type: e.type, lvl });
  }
  if (node.type === 'boss') {
    const b = bossType(act, node.boss);
    out.push({ type: b, lvl, boss: true });                   // nombre: el del jefe (ENEMY_DEFS), en el idioma de cada uno
  } else {
    // los niveles normales también tienen un cabecilla
    out.push({ type: CABECILLA, lvl, boss: true, name: 'Cabecilla' });   // en español: cada jugador lo ve traducido
  }
  return out;
}

// ---------- Recompensas ----------
// Todos los que ganan se llevan 1 carta por unidad colocada y un cofre (bronce; el MVP plata u oro: raidChest en cofres.js).
// Los niveles élite y de jefe dan además un extra a todos los que ganan: pociones, llaves o cartas raras (o mejores).
const NODE_BONUS = {
  elite: [{ potions: [3, 5, 8] }, { keys: [1, 2, 3] }, { rare: [2, 3, 5] }],    // uno de los tres
  boss:  { potions: [3, 5], keys: [3], rare: [2, 3, 5, 6, 8] },                // jefe de mitad de acto
  final: { potions: [5, 10], keys: [3], rare: [10, 15, 20] },                  // jefe del final del acto
};
function rollReward(type, layer, act, rng) {
  const pick = list => list[Math.floor(rng() * list.length)];
  const roll = spec => Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, pick(v)]));
  if (type === 'boss') return { kind: 'boss', bonus: roll(layer === CAMPAIGN.layers ? NODE_BONUS.final : NODE_BONUS.boss) };
  if (type === 'elite') return { kind: 'elite', bonus: roll(pick(NODE_BONUS.elite)) };
  return { kind: 'raid', bonus: null };
}
function bonusText(b) {
  const p = [];
  if (b.potions) p.push(`${b.potions} 🧪`);
  if (b.keys) p.push(`${b.keys} 🔑`);
  if (b.rare) p.push(T`${b.rare} cartas raras o mejores`);
  return p.join(' · ');
}
function rewardText(r) {
  const mvp = raidChest(true, true, r.kind);
  const mvpName = { plata: T('plata'), oro: T('oro') }[mvp] || CHESTS[mvp].name;   // «Cofre de plata» → «plata»
  return T`${ico('cofre_bronce', 24)} Cofre de bronce · MVP: ${ico('cofre_' + mvp, 24)} ${mvpName}` +
    T(' · 1 carta por cada unidad tuya') + (r.bonus ? T`<div class="node-bonus">Extra para todos: <b>${bonusText(r.bonus)}</b></div>` : '');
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
      node.enemies = nodeEnemies(node, act, rng);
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

// =========================================================
//  Estado y pantalla de campaña
// =========================================================
let CAMP = null;              // mapa de campaña generado del acto actual
function ensureCampaign() {
  if (!P.campaign) P.campaign = { seed: randInt(1, 999999), act: 1, done: [], at: null };
  if (!CAMP || CAMP.seed !== P.campaign.seed || CAMP.act !== P.campaign.act) CAMP = generateCampaign(P.campaign.seed, P.campaign.act);
  return CAMP;
}
function availableNodes() {
  const c = ensureCampaign(), st = P.campaign;
  if (!st.at) return c.layers[0].map(n => n.id);
  return c.byId[st.at].next;
}
const campRaid = () => S.raids.find(r => r.campaign && !r.guest);

function renderCampaign() {
  const c = ensureCampaign(), st = P.campaign;
  const avail = new Set(availableNodes());
  const done = new Set(st.done);
  const padX = 50, H = 520, padY = 50;
  const avail_w = Math.max(600, $('campMap').clientWidth - 24);      // ajustar al ancho disponible
  const colW = clamp((avail_w - padX * 2) / (c.layers.length - 1), 80, 140);
  const W = padX * 2 + colW * (c.layers.length - 1);
  const pos = n => ({ x: padX + (n.layer - 1) * colW, y: padY + n.y * (H - padY * 2) });
  // caminos
  let lines = '';
  c.layers.flat().forEach(n => n.next.forEach(id => {
    const m = c.byId[id], a = pos(n), b = pos(m);
    const walked = done.has(n.id) && done.has(m.id) && st.done.indexOf(m.id) === st.done.indexOf(n.id) + 1;
    const open = (st.at === n.id || (!st.at && false)) && avail.has(m.id);
    lines += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="cl ${walked ? 'walked' : open ? 'open' : ''}"/>`;
  }));
  // niveles
  let nodes = '';
  c.layers.flat().forEach(n => {
    const p = pos(n), cls = done.has(n.id) ? 'done' : avail.has(n.id) ? 'avail' : 'locked';
    const r = n.type === 'boss' ? 30 : n.type === 'elite' ? 24 : 21;
    nodes += `<g class="cn ${cls} ${n.type} ${S.campSel === n.id ? 'sel' : ''} ${S.justDone === n.id ? 'just-done' : ''}" data-node="${n.id}" transform="translate(${p.x},${p.y})"><g class="cn-in">
      <circle r="${r}"/><image class="ci-img" href="${UI_DIR}${done.has(n.id) ? 'nodo_hecho' : NODE_TYPES[n.type].img}.png" x="${-r * 0.8}" y="${-r * 0.8}" width="${r * 1.6}" height="${r * 1.6}"/>
      <image class="cr-img" href="${UI_DIR}${rewardIcon(n.reward)}.png" x="-12" y="${r + 2}" width="24" height="24"/>
      <text class="cnum" y="${-r - 6}">${n.layer}</text></g></g>`;
  });
  $('campMap').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${lines}${nodes}</svg>`;
  $('campTitle').textContent = T`Campaña · Acto ${st.act}`;
  if (S.justDone) {                    // celebrar el nivel recién superado
    const g = $('campMap').querySelector(`[data-node="${S.justDone}"]`);
    S.justDone = null;
    if (g) setTimeout(() => { Juice.burstEl(g, { n: 40, shape: 'star', speed: 380, size: 8 }); Juice.sfx('buff'); }, 250);
  }
  $('campProgress').textContent = T`${st.done.length}/${c.layers.length} niveles superados · seed ${st.seed}`;
  renderCampNode();
}

function renderCampNode() {
  const c = ensureCampaign(), id = S.campSel || availableNodes()[0];
  const n = c.byId[id];
  if (!n) { $('campNode').innerHTML = ''; return; }
  S.campSel = n.id;
  const st = P.campaign, avail = availableNodes().includes(n.id), done = st.done.includes(n.id);
  const map = generateMap(n.mapSeed);
  const counts = {};
  n.enemies.forEach(e => {
    // el cabecilla de los niveles normales se reconoce por su tipo (no por el nombre, que va traducido)
    const name = e.boss ? `👑 ${e.name ? T(e.name) : ENEMY_DEFS[e.type].name}${e.type === CABECILLA ? ` (${ENEMY_DEFS[e.type].name})` : ''}` : ENEMY_DEFS[e.type].name;
    (counts[name] ||= { n: 0, type: e.type }).n++; });
  const active = campRaid(), live = st.live;
  const liveHere = live && live.node === n.id;
  const liveTxt = live && (live.state ? (live.state.phase === 'battle' ? T`batalla · quedan ${mmss(live.state.timer)}` : T('preparación')) : T('preparación'));
  $('campNode').innerHTML = `
    <h3>${NODE_TYPES[n.type].icon} ${T`Nivel ${n.layer} · ${NODE_TYPES[n.type].name}`}</h3>
    <canvas id="campPreview" width="320" height="180"></canvas>
    <div class="muted small">🗺 ${map.biomeName} · seed ${map.seed}</div>
    <div class="muted small">${map.features.map(esc).join(' · ')}</div>
    <h4>${T`Enemigos (nv.${n.diff.lvl})`}</h4>
    <ul class="enemy-list">${Object.entries(counts).map(([k, v]) => `<li>${portrait(v.type, 32)} ${v.n} × ${esc(k)}</li>`).join('')}</ul>
    <h4>${T('Recompensa')}</h4><div class="reward-box">${rewardText(n.reward)}</div>
    ${done ? `<div class="gold">${T('✔ Superado')}</div>`
      : active ? `<button class="btn primary" data-go-camp-raid>${T('Volver a la raid en curso')}</button>`
      : liveHere ? `<button class="btn primary" data-start-node="${n.id}">${T('▶ Continuar la raid')}</button><div class="muted small">${T`Guardada en ${liveTxt}`}</div>`
      : live ? `<button class="btn primary" disabled>${T`🔒 Termina antes la raid del nivel ${c.byId[live.node].layer}`}</button>`
      : `<button class="btn primary" data-start-node="${n.id}" ${avail ? '' : 'disabled'}>${avail ? T('⚔ Empezar raid') : T('🔒 Bloqueado')}</button>`}`;
  const pc = $('campPreview').getContext('2d'); pc.imageSmoothingEnabled = false;
  pc.drawImage(map.canvas, 0, 0, 320, 180);
  pc.save(); pc.scale(0.25, 0.25); drawZones(pc, map); [...map.solids].sort((a, b) => a.base - b.base).forEach(s => drawSolid(pc, s)); pc.restore();
}

$('campMap').addEventListener('click', e => {
  const g = e.target.closest('[data-node]'); if (!g) return;
  S.campSel = g.dataset.node; renderCampaign();
});
$('campNode').addEventListener('click', e => {
  if (e.target.closest('[data-go-camp-raid]')) { const r = campRaid(); if (r) openRaid(r.id); return; }
  const b = e.target.closest('[data-start-node]'); if (b) startCampaignNode(b.dataset.startNode);
});
$('campReset').onclick = () => {
  if (campRaid()) { toast(T('Vuelve antes al mapa desde la raid en curso.'), 'err'); return; }
  if (!confirm(P.campaign && P.campaign.live ? T('¿Empezar una campaña nueva? Perderás el progreso del acto actual y la raid guardada.')
    : T('¿Empezar una campaña nueva? Perderás el progreso del acto actual.'))) return;
  P.campaign = null; S.campSel = null; persist(); renderCampaign();
};

// ---------- Raid de campaña guardada ----------
// El nivel en curso se guarda en el perfil (P.campaign.live) para continuarlo en otro momento u otro día.
// Solo se pierde si se pierde la batalla: entonces la campaña empieza de cero.
function saveCampaignRaid() {
  const r = campRaid();
  if (!r || !P.campaign || r.campaign.act !== P.campaign.act || r.phase === 'result') return;
  if (r.remote && r.srvState) P.campaign.live = { node: r.campaign.node, state: r.srvState };   // última copia del servidor
  else if (r.remote) {        // aún no ha llegado ninguna copia: se guardan tus unidades y el nivel vuelve a la preparación
    P.campaign.live = { node: r.campaign.node, state: null, left: r.timer,
      units: r.roster.filter(u => u.player).map(u => ({ type: u.type, level: u.lvl, epic: !!u.epic, captain: !!u.captain, x: u.x, y: u.y })) };
  } else P.campaign.live = { node: r.campaign.node, state: r.saveState() };
  persist();
}
setInterval(() => { if (campRaid()) saveCampaignRaid(); }, 3000);

/** Con la sala abierta el nivel se juega en el servidor, que manda cada pocos segundos una copia de la partida
 *  (y una última al volver al mapa). */
function campStoreServerState(m) {
  if (!P.campaign || m.act !== P.campaign.act || !m.state) return;
  const r = campRaid();
  if (r && r.remote && !r.guest) { if (r.campaign.node === m.node && r.phase !== 'result') r.srvState = m.state; return; }
  if (!r && P.campaign.live && P.campaign.live.node === m.node) { P.campaign.live.state = m.state; persist(); }   // ya en el mapa
}
window.addEventListener('pagehide', saveCampaignRaid);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveCampaignRaid(); });

function startCampaignNode(id) {
  const c = ensureCampaign(), n = c.byId[id];
  const live = P.campaign.live && P.campaign.live.node === id ? P.campaign.live : null;
  if (P.campaign.live && !live) return;                  // hay otra raid guardada: primero esa
  if ((!live && !availableNodes().includes(id)) || campRaid()) return;
  const r = new Raid({ id: 'camp', captain: P.name, difficulty: n.diff.lvl, maxPlayers: 12,
    campaign: { node: id, act: P.campaign.act, mapSeed: n.mapSeed, enemies: n.enemies, npc: CAMPAIGN.npc,
      title: T`Nivel ${n.layer} · ${NODE_TYPES[n.type].name}`, titleEs: `Nivel ${n.layer} · ${NODE_NAME_ES[n.type]}`,
      kind: n.type, bonus: n.reward.bonus } });
  r.onEnd = onRaidEnd;
  if (live && live.state) r.loadState(live.state);      // sigue justo donde se quedó
  else if (live) {
    if (live.left > 0) r.timer = Math.min(r.prepTotal, live.left);   // el tiempo ya pasado cuenta para el cupo de unidades
    live.units.forEach(u => r.addUnit({ owner: P.name, type: u.type, level: u.level, spec: P.chars[u.type].spec,
    x: u.x, y: u.y, epic: u.epic, captain: u.captain, player: true }));
  }
  r.resumed = !!live;
  if (live) toast(r.phase === 'battle' ? T('▶ Continúa la batalla donde la dejaste.') : T('▶ Continúa la preparación donde la dejaste.'));
  S.raids.push(r);
  if (MP.role === 'host') mpToServer(r);        // la sala sigue abierta: el nivel se juega en el servidor y los viewers pasan a él
  openRaid(r.id);
}

function onCampaignEnd(r, win) {
  const st = P.campaign, c = ensureCampaign(), n = c.byId[r.campaign.node];
  delete st.live;
  const rw = raidRewards(r, win);                    // cartas, extra del nivel y cofre (como cualquier jugador)
  if (rw) S.pendingChest = { key: rw.chest };        // se abre al volver al mapa
  if (!win) {                // perder una raid reinicia la campaña desde el principio
    P.campaign = null; S.campSel = null; persist();
    toast(T`💀 Derrota en el nivel ${n.layer}. La campaña empieza de nuevo desde el acto 1.`, 'err');
    return;
  }
  st.done.push(n.id); st.at = n.id;
  const t = toast(T`<b>🏆 ¡Nivel ${n.layer} superado!</b>` + (rw && rw.mvp ? T(' · 👑 ¡Fuiste el MVP!') : '') +
    `${rw && rw.lines.length ? '<br>' + rw.lines.join(' · ') : ''}`, 'win');
  if (rw) flyRewards(t, rw.fly);
  persist();
  S.justDone = n.id;
  if (n.layer === CAMPAIGN.layers) {
    toast(T`<b>🎉 ¡Acto ${st.act} completado!</b> Empieza el acto ${st.act + 1}, más difícil.`, 'win');
    S.actDone = st.act;
    P.campaign = { seed: randInt(1, 999999), act: st.act + 1, done: [], at: null };
    S.campSel = null; persist();
  }
}

function leaveCampaignRaid() {
  saveCampaignRaid();        // si el nivel no ha terminado, queda guardado para continuarlo
  if (MP.role === 'host' && S.raids.some(r => r.campaign && r.remote && !r.guest)) mpSend({ t: 'drop' });   // los viewers esperan el siguiente nivel
  S.raids = S.raids.filter(r => !r.campaign || r.guest);
  S.current = null;
  go('campana');
  if (S.actDone) { Juice.banner(T`¡Acto ${S.actDone} completado!`, T`Empieza el acto ${S.actDone + 1}`, 'gold', ico('trofeo', 128)); Juice.confetti(140); Juice.sfx('levelUp'); S.actDone = null; }
  if (S.pendingChest) { const k = S.pendingChest; S.pendingChest = null; queueChest(k.key); }
}
