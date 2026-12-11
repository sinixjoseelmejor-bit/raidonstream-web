'use strict';
/* =========================================================
   RaidOnStream — campaña: estado y pantalla (los datos y el mapa están en campana_mapa.js)
   ========================================================= */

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
  const best = Math.max(stats(P).bestAct || 1, st.act), m = actMult(st.act);
  $('campProgress').textContent = T`${st.done.length}/${c.layers.length} niveles superados · seed ${st.seed}` +
    ' · ' + T`Récord: acto ${best}` + (m > 1 ? ' · ' + T`Enemigos +${Math.round((m - 1) * 100)} % vida y daño` : '') +
    ' · ' + T`Recompensas en solitario hoy: ${soloLeft(P)}/${ECON.soloPerDay}`;
  renderCampNode();
}

function renderCampNode() {
  const c = ensureCampaign(), id = S.campSel || availableNodes()[0];
  const n = c.byId[id];
  if (!n) { $('campNode').innerHTML = ''; return; }
  S.campSel = n.id;
  const st = P.campaign, avail = availableNodes().includes(n.id), done = st.done.includes(n.id);
  const map = generateMap(n.mapSeed), form = enemyFormation(n.mapSeed, map.dir, n.diff.lvl);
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
    ${form.none ? '' : `<div class="formation-box"><b>🛡 ${T('Formación')}: ${esc(form.name)}</b><br>${esc(form.tip)}</div>`}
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
  if (MP.role === 'host') mpDrop();       // si el servidor aún jugaba un nivel de la campaña vieja, se para (la sala sigue abierta)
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

/** La raid de un nivel `n` de la campaña actual (aún sin unidades del jugador). */
function campNewRaid(n) {
  const r = new Raid({ id: 'camp', captain: P.name, difficulty: n.diff.lvl, maxPlayers: 12,
    campaign: { node: n.id, act: P.campaign.act, mapSeed: n.mapSeed, enemies: n.enemies, npc: CAMPAIGN.npc,
      title: T`Nivel ${n.layer} · ${NODE_TYPES[n.type].name}`, titleEs: `Nivel ${n.layer} · ${NODE_NAME_ES[n.type]}`,
      kind: n.type, bonus: n.reward.bonus } });
  r.onEnd = onRaidEnd;
  r.autoStart = P.autoStart === true;                   // «Inicio automático»: desactivado salvo que el streamer lo active
  return r;
}

function startCampaignNode(id) {
  const c = ensureCampaign(), n = c.byId[id];
  const live = P.campaign.live && P.campaign.live.node === id ? P.campaign.live : null;
  if (P.campaign.live && !live) return;                  // hay otra raid guardada: primero esa
  if ((!live && !availableNodes().includes(id)) || campRaid()) return;
  const r = campNewRaid(n);
  if (live && live.state) r.loadState(live.state);      // sigue justo donde se quedó
  else if (live) {
    if (live.left > 0) r.timer = Math.min(r.prepTotal, live.left);   // el tiempo ya pasado cuenta para el cupo de unidades
    live.units.forEach(u => r.addUnit({ owner: P.name, type: u.type, level: u.level, spec: P.chars[u.type].spec,
    x: u.x, y: u.y, epic: u.epic, captain: u.captain, player: true }));
  }
  r.autoStart = P.autoStart === true;                   // «Inicio automático» (interruptor de la raid)
  r.resumed = !!live;
  if (live) toast(r.phase === 'battle' ? T('▶ Continúa la batalla donde la dejaste.') : T('▶ Continúa la preparación donde la dejaste.'));
  S.raids.push(r);
  if (MP.role === 'host') mpToServer(r);        // la sala sigue abierta: el nivel se juega en el servidor y los viewers pasan a él
  openRaid(r.id);
}

function onCampaignEnd(r, win) {
  const st = P.campaign, c = ensureCampaign(), n = c.byId[r.campaign.node];
  delete st.live;
  // cartas, extra del nivel y cofre (el cofre se abre al volver al mapa). En una sala con cuenta los da el servidor.
  rewardFor(r, win).then(out => { if (out) showRaidReward(r.captain, out, false); });
  if (!win) {                // perder una raid reinicia la campaña desde el principio
    P.campaign = null; S.campSel = null; persist();
    toast(T`💀 Derrota en el nivel ${n.layer}. La campaña empieza de nuevo desde el acto 1.`, 'err');
    return;
  }
  st.done.push(n.id); st.at = n.id;
  toast(T`<b>🏆 ¡Nivel ${n.layer} superado!</b>`, 'win');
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
  if (MP.role === 'host' && S.raids.some(r => r.campaign && r.remote && !r.guest)) mpDrop();   // los viewers esperan el siguiente nivel
  S.raids = S.raids.filter(r => !r.campaign || r.guest);
  S.current = null;
  go('campana');
  if (S.actDone) { Juice.banner(T`¡Acto ${S.actDone} completado!`, T`Empieza el acto ${S.actDone + 1}`, 'gold', ico('trofeo', 128)); Juice.confetti(140); Juice.sfx('levelUp'); S.actDone = null; }
  setTimeout(openPendingChests, 300);                // los cofres ganados se abren al volver al mapa
}
