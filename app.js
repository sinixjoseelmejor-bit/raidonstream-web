'use strict';
/* =========================================================
   RaidOnStream — menú, lobby, economía, cofres y mejoras
   ========================================================= */

// La economía (ECON, LEVELING, STARTERS y las acciones que cambian monedas, llaves, cartas…) está en economia.js.

// Raids de prueba con streamers NPC (desactivadas: ahora las raids las crean streamers de verdad con un código).
// Pon DEMO_RAIDS = true para volver a verlas en el lobby.
const DEMO_RAIDS = false;
const CAPTAINS = [
  { captain: 'CapitanaNyx',  difficulty: 1,  maxPlayers: 10 },
  { captain: 'Torvo_Live',   difficulty: 2,  maxPlayers: 12 },
  { captain: 'LaReinaRoja',  difficulty: 3,  maxPlayers: 14 },
  { captain: 'Brujo_Gamer',  difficulty: 5,  maxPlayers: 14 },
  { captain: 'Halcón_TV',    difficulty: 7,  maxPlayers: 16 },
  { captain: 'ElDragónGris', difficulty: 10, maxPlayers: 16 },
];

// ---------- Idioma ----------
i18nPicker();                     // i18n.js: selector ES / EN / FR (el HTML fijo ya se tradujo en index.html)

// ---------- Perfil ----------
const SAVE_KEY = 'raidonstream_profile_v3';
const OLD_SAVE_KEY = 'raidonstream_profile_v2';
// versión del juego: tools/publicar.py la rellena en cada publicación (número y fecha)
const GAME_VERSION = '0.44 · 11/12/2026';
const ECON_VERSION = 2;     // 2: economía 1:1 con el Excel (antes 1 oro = 10 monedas y 1 pergamino = 4 cartas)
const OLD_STARTERS = ['abanderado'];        // era inicial antes del 8-12-2026: los perfiles de antes lo conservan
let P = loadProfile();
const isUnlocked = t => STARTERS.includes(t) || !!(P.chars[t] && P.chars[t].unlocked);
/** Personajes bloqueados que ya juntan las cartas para desbloquearse. */
const unlockReady = () => Object.keys(TYPES).filter(t => !isUnlocked(t) && P.chars[t].cards >= ECON.unlockCost(t).cards);
/** Hace una acción de la economía (economia.js): con cuenta la decide el servidor (nube.js), sin cuenta se hace aquí.
    Devuelve lo que devuelve la acción ({ err } o { ok, … }). Los errores se avisan solos. */
async function econDo(a, args = {}) {
  const before = unlockReady();
  let out;
  if (typeof cloudOn === 'function' && cloudOn()) out = await cloudAct(a, args);
  else { out = ECONOMIA[a](P, args, Math.random, Date.now()); if (!out.err) persist(); }
  if (out.err) { toast(esc(Tx(out.err)), 'err'); return out; }
  for (const t of unlockReady()) if (!before.includes(t)) setTimeout(() => {
    toast(T`🔓 Ya puedes desbloquear a <b>${TYPES[t].name}</b> en Personajes.`, 'win');
  }, 700);
  renderWallet();
  return out;
}
function newProfile() {
  return { name: T('Jugador'), ...ECON.start, slots: ECON.slotsBase, econ: ECON_VERSION,
    chars: Object.fromEntries(Object.keys(TYPES).map(t => [t, { level: 1, cards: 0, spec: null }])),
    stats: { raids: 0, wins: 0, chests: 0 }, chests: [] };
}
/** Perfiles de la economía anterior: se respetan niveles y desbloqueos y se pasan monedas, cartas y pociones a la escala nueva. */
function migrateEcon(p) {
  if ((p.econ || 1) >= ECON_VERSION) return;
  p.coins = Math.round((p.coins || 0) / 10) + (p.tokens || 0);      // las fichas desaparecen: 1 ficha = 1 moneda
  p.potions = Math.round((p.potions || 0) / 2);
  for (const t in p.chars) p.chars[t].cards = Math.ceil((p.chars[t].cards || 0) / 4);
  for (const t of OLD_STARTERS) if (p.chars[t]) p.chars[t].unlocked = true;
  delete p.tokens; delete p.loyal;
  p.econ = ECON_VERSION;
}
function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (p) {
      for (const t in TYPES) p.chars[t] ||= { level: 1, cards: 0, spec: null };
      migrateEcon(p);
      p.potions = Math.min(p.potions || 0, ECON.potionMax);     // tope de pociones
      return p;
    }
  } catch { /* perfil dañado: empezar de cero */ }
  // perfil nuevo (v3 reinicia progreso y desbloqueos); del anterior solo se conservan el nombre y la cuenta de Twitch
  const p = newProfile();
  try {
    const old = JSON.parse(localStorage.getItem(OLD_SAVE_KEY));
    if (old) { p.name = old.name || p.name; p.twitch = old.twitch || null; localStorage.removeItem(OLD_SAVE_KEY); }
  } catch { }
  return p;
}
function persist() {
  if (typeof cloudDirty === 'function') cloudDirty();     // con cuenta de Twitch, se sube al servidor (nube.js)
  localStorage.setItem(SAVE_KEY, JSON.stringify(P)); renderWallet();
}

// ---------- Estado de sesión ----------
const S = { screen: 'menu', raids: [], joined: [], current: null, pick: 'guerrero', epic: false, mouse: null, showCells: false,
  sel: null, selDone: false };   // sel: casillas que el streamer está seleccionando para el plan

// ---------- Utilidades de UI ----------
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(html, kind = '') {
  const d = document.createElement('div'); d.className = 'toast ' + kind; d.innerHTML = html;
  $('toasts').appendChild(d); setTimeout(() => d.classList.add('out'), 3800); setTimeout(() => d.remove(), 4300);
  if (kind === 'err') Juice.sfx('error'); else if (kind === 'win') Juice.sfx('reveal');
  return d;
}
function portrait(type, size = 64, epic = false) {
  return `<canvas class="portrait" data-type="${type}" data-epic="${epic ? 1 : ''}" width="32" height="32" style="width:${size}px;height:${size}px"></canvas>`;
}
function animatePortraits() {
  const f = Math.floor(performance.now() / 220) % 4;
  document.querySelectorAll('canvas.portrait').forEach(c => {
    const s = sprites[c.dataset.type]; if (!s || !s.idle) return;      // aún cargando: se dibuja en el siguiente frame
    const x = c.getContext('2d'); x.clearRect(0, 0, 32, 32);
    x.drawImage(s.idle[c.dataset.epic ? 'epic' : 'ally'], f * FRAME, 0, FRAME, FRAME, 0, 0, 32, 32);
  });
}
const fmtTime = t => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const PHASE = { prep: T('Preparación'), battle: T('En batalla'), result: T('Terminada') };

// ---------- Navegación ----------
function go(screen, quiet = false) {
  const changed = S.screen !== screen;
  S.screen = screen;
  if (screen !== 'menu') MenuEscena.stop();
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== 'scr-' + screen));
  document.querySelectorAll('[data-go]').forEach(b => b.classList.toggle('active', b.dataset.go === (screen === 'pago' ? 'tienda' : screen)));
  // hasta que cargan los sprites y los mapas solo se cambia de pantalla; init() la dibuja al terminar
  if (S.ready || screen === 'menu') ({ menu: renderMenu, lobby: renderLobby, raid: renderRaidScreen, personajes: renderChars, cofres: renderChests, tienda: renderShop,
     mapas: renderMapScreen, campana: renderCampaign, pago: renderCheckout }[screen] || (() => {}))();
  if (quiet) return;
  // juice: la pantalla entra deslizándose y las tarjetas aparecen una tras otra
  const el = $('scr-' + screen);
  el.classList.remove('j-enter'); void el.offsetWidth; el.classList.add('j-enter');
  setTimeout(() => el.classList.remove('j-enter'), 450);
  el.querySelectorAll('.grid, .raidlist').forEach(Juice.stagger);
  if (changed) Juice.sfx('whoosh');
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });

function renderWallet() {
  if (!S.holdWallet) { Juice.countTo($('wCoins'), P.coins); Juice.countTo($('wKeys'), P.keys); Juice.countTo($('wPotions'), P.potions); }
  $('wSlots').textContent = `${S.joined.length}/${P.slots}`;
}

// ---------- Menú principal ----------
function renderMenu() {
  $('playerName').value = P.name;
  $('menuStats').textContent = T`${P.stats.raids} raids · ${P.stats.wins} victorias · ${P.stats.chests} cofres abiertos`;
  $('gameVersion').textContent = T`Versión ${GAME_VERSION}`;
  MenuEscena.start();      // historias animadas de héroes y enemigos (menu_escena.js)
}
const muteIcon = () => { $('muteBtn').innerHTML = ico(Juice.muted ? 'sonido_off' : 'sonido_on', 32); };
$('muteBtn').onclick = () => { Juice.setMuted(!Juice.muted); muteIcon(); };
muteIcon();
(function embers() {
  $('embers').innerHTML = Array.from({ length: 28 }, () => {
    const d = 6 + Math.random() * 8;
    return `<i style="left:${Math.random() * 100}%;--dx:${(Math.random() - 0.5) * 160}px;animation-duration:${d}s;animation-delay:${-Math.random() * d}s;` +
      `width:${2 + Math.random() * 3}px;height:${2 + Math.random() * 3}px"></i>`;
  }).join('');
})();
$('playerName').addEventListener('change', e => {
  const v = e.target.value.trim().slice(0, 20);
  if (!v) { e.target.value = P.name; return; }
  if (S.raids.some(r => r.roster.some(u => u.player))) { toast(T('No puedes cambiar el nombre con unidades desplegadas.'), 'err'); e.target.value = P.name; return; }
  P.name = v; persist();
});

// ---------- Lobby ----------
function renderLobby() {
  $('slotInfo').innerHTML = T`Estás en <b>${S.joined.length}/${P.slots}</b> raids` +
    (P.slots < ECON.slotsMax ? ` · <button class="btn tiny" data-go="tienda">${T('Desbloquear más espacios')}</button>` : '');
  const list = S.raids.filter(r => !r.campaign);
  $('slotInfo').classList.toggle('hidden', !list.length);
  if (!DEMO_RAIDS) { mpRenderLobby(); renderWallet(); return; }   // raids reales de los streamers (multi.js)
  if (!list.length) {
    $('raidList').innerHTML = `<div class="lobby-empty status-box">
      <h3>${T('No hay raids abiertas ahora mismo')}</h3>
      <p>${T('Las raids las crea tu streamer en su directo. Pídele el <b>código</b> o abre el <b>enlace</b> que comparta.')}</p>
      <button class="btn primary" data-mp="join-dialog"><img class="ico px" src="assets/ui/espacio_raid.png" width="32" height="32" alt=""> ${T('Unirse con un código')}</button>
      <p class="muted small">${T('¿Eres streamer? Entra en <b>Campaña</b>, elige un nivel y pulsa <b>📡 Crear código para viewers</b>.')}</p>
    </div>`;
    renderWallet(); return;
  }
  $('raidList').innerHTML = list.map(r => {
    const joined = S.joined.includes(r.id);
    const mine = r.roster.filter(u => u.player).length;
    return `<div class="raidcard ${joined ? 'joined' : ''}" data-id="${r.id}">
      <div class="rc-head"><b>${esc(r.captain)}</b><span class="diff">${'★'.repeat(Math.min(5, Math.ceil(r.difficulty / 2)))} ${T`nv.${r.difficulty}`}</span></div>
      <div class="rc-cap">${portrait(r.captainType, 48)}<div>
        <div class="phase ${r.phase}">${PHASE[r.phase]} · <span class="rc-time">${fmtTime(r.timer)}</span></div>
        <div class="muted small rc-map">🗺 ${r.map.biomeName} · seed ${r.map.seed}</div>
        <div class="muted">${T`<span class="rc-players">${r.playerCount}</span>/${r.maxPlayers + 1} jugadores`} ${mine ? `· <b class="gold">${mine > 1 ? T`tienes ${mine} unidades aquí` : T`tienes ${mine} unidad aquí`}</b>` : ''}</div>
      </div></div>
      <div class="rc-actions">${joined
        ? `<button class="btn primary" data-open="${r.id}">${T('Ver raid')}</button><button class="btn" data-leave="${r.id}">${T('Salir')}</button>`
        : `<button class="btn primary" data-join="${r.id}">${T('Unirse')}</button>`}</div>
    </div>`;
  }).join('');
  renderWallet();
}
function tickLobby() {
  if (!DEMO_RAIDS) { mpTickLobby(); return; }
  document.querySelectorAll('.raidcard').forEach(card => {
    const r = S.raids.find(x => x.id === +card.dataset.id);
    card.querySelector('.rc-time').textContent = fmtTime(r.timer);
    card.querySelector('.rc-players').textContent = r.playerCount;
    card.querySelector('.rc-map').textContent = `🗺 ${r.map.biomeName} · seed ${r.map.seed}`;
    const ph = card.querySelector('.phase'); ph.className = 'phase ' + r.phase; ph.firstChild.textContent = PHASE[r.phase] + ' · ';
  });
}
$('raidList').addEventListener('click', e => {
  const j = e.target.closest('[data-join]'), o = e.target.closest('[data-open]'), l = e.target.closest('[data-leave]');
  if (j) joinRaid(+j.dataset.join);
  if (o) openRaid(+o.dataset.open);
  if (l) leaveRaid(+l.dataset.leave);
});
function joinRaid(id) {
  if (S.joined.includes(id)) return openRaid(id);
  if (S.joined.length >= P.slots) { toast(T`Ya estás en ${P.slots} raids. Sal de una o desbloquea más espacios en la tienda.`, 'err'); return; }
  S.joined.push(id); renderWallet();
  Juice.burstEl(document.querySelector(`[data-join="${id}"]`), { n: 26, colors: 'blue', speed: 320 }); Juice.sfx('buff');
  openRaid(id);
}
function leaveRaid(id) {
  const r = S.raids.find(x => x.id === id);
  if (r.roster.some(u => u.player) && r.phase !== 'result') { toast(T('Tienes unidades en esta raid; espera a que termine para salir.'), 'err'); return; }
  S.joined = S.joined.filter(x => x !== id);
  if (S.current === id) S.current = null;
  renderWallet();
  if (S.screen === 'raid') S.joined.length ? openRaid(S.joined[0]) : go('lobby'); else renderLobby();
}
function openRaid(id) { S.current = id; go('raid'); fitGameCanvas(); }

// ---------- Pantalla de raid ----------
const canvas = $('game'), ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;
const curRaid = () => S.raids.find(r => r.id === S.current);

function renderRaidScreen() {
  const r = curRaid();
  if (!r) { go('lobby'); return; }
  const camp = !!r.campaign && !r.guest;
  document.querySelectorAll('.only-camp').forEach(el => el.classList.toggle('hidden', !camp));
  document.querySelectorAll('.only-online').forEach(el => el.classList.toggle('hidden', camp));
  $('raidTabs').innerHTML = r.guest
    ? `<button class="tab active">${T`📡 Raid de ${esc(r.captain)} · código ${esc(r.code)}`} <small class="tab-phase" data-id="sala"></small></button>`
    : camp
    ? `<button class="tab active">${T`🗺 Campaña · ${esc(r.campaign.title)}`} <small class="tab-phase" data-id="camp"></small></button>`
    : S.joined.map(id => {
    const x = S.raids.find(q => q.id === id);
    return `<button class="tab ${id === S.current ? 'active' : ''}" data-open="${id}">${esc(x.captain)} <small class="tab-phase" data-id="${id}"></small></button>`;
  }).join('') + (S.joined.length < P.slots ? `<button class="tab add" data-go="lobby">${T('+ Unirse a otra raid')}</button>` : '');
  $('rsCaptain').textContent = camp ? r.campaign.title : T`Raid de ${r.captain}`;
  const every = T`+1 cada ${VIEWER_EVERY / 60} min`;
  $('rsInfo').textContent = r.guest ? T`${r.campaign.title} · enemigos nv.${r.difficulty} · ${VIEWER_FIRST} unidad al entrar, ${every}`
    : camp ? T`Acto ${r.campaign.act} · enemigos nv.${r.difficulty} · eres el streamer: tu Capitán y ${every}`
    : T`Dificultad nv.${r.difficulty} · máx. ${r.maxPlayers} viewers · ${VIEWER_FIRST} unidad al entrar, ${every}`;
  // formación de los enemigos (para decidir dónde colocar)
  const fm = r.formation;
  $('rsForm').innerHTML = fm && !fm.none ? `<b>🛡 ${T('Formación')}: ${esc(fm.name)}</b><br>${esc(fm.tip)}` : '';
  $('rsCells').checked = S.showCells;
  if (!isUnlocked(S.pick)) S.pick = STARTERS[1];
  const exempt = cdExempt(r);
  $('rsPick').innerHTML = Object.keys(TYPES).map(t => !isUnlocked(t)
    ? `<div class="pickcard locked" title="${T`Desbloquea a ${TYPES[t].name} en Personajes`}">${portrait(t, 56)}
      <b>${TYPES[t].name}</b><span>${T('🔒 bloqueado')}</span></div>` : `
    <div class="pickcard ${S.pick === t ? 'sel' : ''} ${!exempt && cooldownLeft(P, t) ? 'cooling' : ''}" data-pick="${t}">${portrait(t, 56, S.epic && !(camp && !campCaptainPlaced(r)))}
      ${!exempt && cooldownLeft(P, t) ? `<i class="cd" data-cd="${t}" title="${T('Se está recuperando: podrás volver a colocarlo cuando acabe')}">${fmtTime(cooldownLeft(P, t) / 1000)}</i>` : ''}
      <b style="color:${RARITY[TYPES[t].rarity].color}">${TYPES[t].name}</b><span>${T`nv.${P.chars[t].level}`}${P.chars[t].spec ? ' · ' + SPECS[t][P.chars[t].spec].name : ''}</span></div>`).join('');
  $('rsEpic').checked = S.epic;
  $('rsAutoStart').checked = !!r.autoStart;
  const epics = r.roster.filter(u => u.owner === myName(r) && u.epic).length;
  $('rsEpicLabel').textContent = T`Épica (${ECON.epicCost} 🧪 · tienes ${P.potions} · ${epics}/${EPIC_PER_RAID} en esta raid)`;
  mpRenderShare(); renderChat();
  tickRaidSide();
}
// ¿Puede el jugador colocar otra unidad en esta raid?
/** Tu nombre en esta raid (en las salas del servidor, el que te dio el servidor). */
const myName = r => (r.remote ? MP.me : P.name);
function canPlace(r) {
  if (!r || r.phase !== 'prep') return false;
  if (r.remote && MP.placing) return false;
  if (r.guest) return !r.waiting && r.canPlaceMore(MP.me);
  return r.canPlaceMore(myName(r));
}
/** «Puedes colocar N más» o «siguiente unidad en mm:ss». */
function quotaText(r, me) {
  const n = r.unitsOf(me), free = r.unitQuota(me) - n;
  return free > 1 ? T`<b>Puedes colocar ${free} unidades</b> (cada personaje se recupera un rato después de colocarlo).`
    : free > 0 ? T`<b>Puedes colocar ${free} unidad</b> (cada personaje se recupera un rato después de colocarlo).`
    : T`Siguiente unidad en <b>${fmtTime(r.nextUnitIn(me))}</b>.`;
}
function tickRaidSide() {
  const r = curRaid(); if (!r) return;
  if (S.sel && !canMark(r)) closeMarkMenu();                         // empezó la batalla con el menú del plan abierto
  for (const el of document.querySelectorAll('#rsPick [data-cd]')) {
    const left = cooldownLeft(P, el.dataset.cd);
    if (!left) { renderRaidScreen(); return; }              // ya está listo: se vuelve a dibujar la lista
    el.textContent = fmtTime(left / 1000);
  }
  let msg;
  const me = myName(r);
  if (r.campaign && !r.guest) {
    const placed = r.roster.filter(u => u.player);
    if (r.phase === 'prep') msg = (!campCaptainPlaced(r)
      ? T('Eres el streamer: tu primera unidad será tu <b>★ Capitán</b> (stats de capitán). Colócala en la <b>zona azul</b>.')
      : T`★ Capitán colocado. ${quotaText(r, me)} Ganas 1 unidad más cada ${VIEWER_EVERY / 60} min (<b>épicas</b> si pagas pociones).`) +
      `<br><span class="muted">${r.prepOver ? T('⏸ <b>Preparación terminada</b>: los viewers ya no pueden colocar unidades. Pulsa <b>⚔ ¡Empezar!</b> cuando quieras.')
        : r.autoStart ? T`Lanza la batalla cuando quieras; si no, empieza sola en ${fmtTime(r.timer)}.`
        : T`Lanza la batalla cuando quieras. Inicio automático desactivado: la preparación acaba en ${fmtTime(r.timer)} y después los viewers ya no podrán colocar unidades.`}</span>` +
      `<br><span class="muted">${T('🗺 Arrastra el ratón por la zona azul para marcar casillas (tanque, cuerpo a cuerpo, apoyo o distancia) para tus viewers.')}</span>`;
    else if (r.phase === 'battle') msg = T`⚔ Tus unidades vivas: ${placed.filter(u => !u.dead).length}/${placed.length}`;
    else msg = r.result.win ? T('🏆 ¡Nivel superado! Vuelve al mapa para elegir el siguiente.') : T('💀 Derrota. Vuelve al mapa para reintentarlo.');
    $('rsStatus').innerHTML = msg;
    $('rsPlayers').textContent = `${r.playerCount}`;
    $('rsAuto').disabled = !canPlace(r);
    $('rsStart').disabled = r.phase !== 'prep' || !placed.length;
    $('rsBack').textContent = r.phase === 'result' ? T('🗺 Volver al mapa') : T('🏳 Abandonar');
    $('rsBack').title = r.phase === 'result' ? T('Volver al mapa de campaña') : T('Abandonar (se guarda) y volver al mapa');
    document.querySelectorAll('.tab-phase').forEach(el => { el.textContent = `${PHASE[r.phase]} ${fmtTime(r.timer)}`; el.className = 'tab-phase ' + r.phase; });
    return;
  }
  const all = r.roster.filter(u => u.player);
  if (r.phase === 'prep') {
    const n = all.length;
    msg = !n ? T`Elige un personaje y haz clic en la <b>zona azul</b>. ${quotaText(r, me)} Ganas <b>1 más cada ${VIEWER_EVERY / 60} min</b> y se acumulan.`
      : n > 1 ? T`✔ Llevas ${n} unidades. ${quotaText(r, me)}` : T`✔ Llevas ${n} unidad. ${quotaText(r, me)}`;
    if (!n && r.viewerCount >= r.maxPlayers) msg = T`La raid está llena: ya hay ${r.maxPlayers} viewers.`;
    const mine = isUnlocked(S.pick) && markOf(S.pick);
    if (mine && Object.values(r.marks || {}).includes(mine))
      msg += `<br>🗺 ${T`El streamer ha marcado dónde va cada tipo: las casillas de <b style="color:${MARK_ROLES[mine].color}">${MARK_ROLES[mine].name}</b> brillan. Colócalo ahí o pulsa «Al azar».`}`;
    msg += r.guest ? `<br><span class="muted">${!r.autoStart ? T`${esc(r.captain)} empezará la batalla cuando quiera. La preparación acaba en ${fmtTime(r.timer)}: después ya no se pueden colocar unidades.`
        : T`${esc(r.captain)} empezará la batalla cuando quiera (como tarde en ${fmtTime(r.timer)}).`}</span>`
      : r.prepElapsed < LAUNCH_MIN
      ? `<br><span class="muted">${T`El streamer podrá lanzar la raid dentro de ${fmtTime(LAUNCH_MIN - r.prepElapsed)}; si no, empieza sola en ${fmtTime(r.timer)}.`}</span>`
      : `<br><span class="muted">${T`El streamer puede lanzar la raid en cualquier momento (como tarde en ${fmtTime(r.timer)}).`}</span>`;
  }
  else if (r.phase === 'battle') {
    const alive = all.filter(u => !u.dead);
    msg = !all.length ? T('La batalla está en curso. Podrás colocar unidades en la siguiente raid.')
      : !alive.length ? T('💀 Todas tus unidades han caído. Ánimo al resto.')
      : T`⚔ Tus unidades vivas: ${alive.length}/${all.length} · ${fmt(all.reduce((a, u) => a + u.dmg, 0))} de daño`;
  }
  else msg = (r.result.win ? T('🏆 ¡Victoria!') : T('💀 Derrota.')) + ' ' + (r.guest ? T`Espera a que ${esc(r.captain)} empiece la siguiente raid.` : T`Siguiente raid en ${fmtTime(r.timer)}.`);
  if (r.prepOver) msg = T`⏸ <b>La preparación ha terminado</b>: ya no se pueden colocar unidades. ${esc(r.captain)} lanzará la batalla enseguida.`;
  if (r.waiting) msg = T`⏳ ${esc(r.captain)} está eligiendo el siguiente nivel. No cierres esta página: entrarás solo.`;
  $('rsStatus').innerHTML = msg;
  $('rsPlayers').textContent = `${r.playerCount}/${r.maxPlayers + 1}`;
  $('rsAuto').disabled = !canPlace(r);
  document.querySelectorAll('.tab-phase').forEach(el => {
    const x = r.guest ? r : S.raids.find(q => q.id === +el.dataset.id);
    el.textContent = `${PHASE[x.phase]} ${fmtTime(x.timer)}`; el.className = 'tab-phase ' + x.phase;
  });
}
$('raidTabs').addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) openRaid(+o.dataset.open); });
$('rsPick').addEventListener('click', e => { const c = e.target.closest('[data-pick]'); if (c) { S.pick = c.dataset.pick; renderRaidScreen(); } });
$('rsEpic').addEventListener('change', e => {
  S.epic = e.target.checked; renderRaidScreen();
  if (S.epic) { Juice.burstEl($('rsEpic'), { n: 18, colors: 'purple', shape: 'star', speed: 200, gravity: 200, size: 7 }); Juice.sfx('placeEpic'); }
});
$('rsLeave').onclick = () => { const r = curRaid(); if (r && r.guest) mpLeave(); else leaveRaid(S.current); };
$('rsStart').onclick = () => {
  const r = curRaid(); if (!r || !r.campaign || r.guest) return;
  if (r.remote) mpSend({ t: 'start' });          // la batalla se juega en el servidor
  else { r.startBattle(); tickRaidSide(); }
};
$('rsBack').onclick = () => {
  const r = curRaid(); if (!r || !r.campaign) return;
  leaveCampaignRaid();
  if (r.phase !== 'result') toast(T('💾 Raid guardada. Puedes continuarla desde el mapa cuando quieras.'));
};
$('rsAutoStart').addEventListener('change', e => {
  P.autoStart = e.target.checked; persist();          // se recuerda para las siguientes raids
  const r = curRaid();
  if (r && r.campaign && !r.guest) {
    r.autoStart = P.autoStart;
    if (r.remote) mpSend({ t: 'auto', on: P.autoStart });   // la raid se juega en el servidor
  }
  tickRaidSide();
});
$('rsCells').addEventListener('change', e => { S.showCells = e.target.checked; });
$('rsAuto').onclick = () => placeMine(null, null);

const campCaptainPlaced = r => r.roster.some(u => u.player && u.captain);
/** ¿La siguiente unidad no tiene enfriamiento? Solo el ★ Capitán del streamer (su primera unidad en la campaña). */
const cdExempt = r => !!r && !!r.campaign && !r.guest && !campCaptainPlaced(r);
/** Aviso de que `t` se está recuperando. */
function cooldownToast(t) {
  toast(T`${TYPES[t].name} se está recuperando: vuelve en ${fmtTime(cooldownLeft(P, t) / 1000)}.`, 'err');
  const el = document.querySelector(`#rsPick [data-pick="${t}"]`); if (el) Juice.shake(el);
}
function placeMine(x, y) {
  const r = curRaid(); if (!r) return;
  if (!isUnlocked(S.pick)) { toast(T`${TYPES[S.pick].name} está bloqueado.`, 'err'); return; }
  const exempt = cdExempt(r);
  if (!exempt && cooldownLeft(P, S.pick)) { cooldownToast(S.pick); return; }
  if (S.epic && r.roster.filter(u => u.owner === myName(r) && u.epic).length >= EPIC_PER_RAID) {
    toast(T`Ya tienes ${EPIC_PER_RAID} unidades épicas en esta raid: las demás serán normales.`, 'err'); S.epic = false; renderRaidScreen(); return;
  }
  if (S.epic && P.potions < ECON.epicCost) { toast(T`Necesitas ${ECON.epicCost} pociones para una unidad épica.`, 'err'); Juice.shake($('wPotions').parentNode); return; }
  const c = P.chars[S.pick];
  if (r.remote) { mpPlace(x, y); return; }
  if (r.campaign) {
    // tu primera unidad es tu Capitán (la única con stats de capitán); las demás, normales o épicas con pociones
    const captain = !campCaptainPlaced(r), epic = S.epic && !captain;
    const err = r.addUnit({ owner: P.name, type: S.pick, level: c.level, spec: c.spec, x, y, captain, epic, player: true });
    if (err) { toast(esc(err), 'err'); return; }
    if (!captain) { cooldownStart(P, S.pick); persist(); }
    if (epic) { econDo('epic'); S.epic = false; }
    Juice.bump($('rsStatus')); $('rsStatus').classList.remove('flash'); void $('rsStatus').offsetWidth; $('rsStatus').classList.add('flash');
    renderRaidScreen(); return;
  }
  const err = r.addUnit({ owner: P.name, type: S.pick, level: c.level, spec: c.spec, x, y, epic: S.epic, player: true });
  if (err) { toast(esc(err), 'err'); return; }
  cooldownStart(P, S.pick); persist();
  if (S.epic) econDo('epic');
  S.epic = false; renderRaidScreen();
  tickRaidSide();
  $('rsStatus').classList.remove('flash'); void $('rsStatus').offsetWidth; $('rsStatus').classList.add('flash');
  if (S.screen === 'lobby') renderLobby();
}
/* El tablero mide siempre 16:9: en pantallas anchas o altas, CSS solo (aspect-ratio + max-height) lo deformaba
   y los clics caían fuera de sitio. Se calcula aquí el tamaño exacto que cabe en el hueco. */
function fitGameCanvas() {
  const cv = $('game'), st = cv.parentElement, cs = getComputedStyle(st);
  const w = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (w <= 0 || h <= 0) return;
  const k = Math.min(w / W, h / H), cw = Math.floor(W * k), ch = Math.floor(H * k);
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  // Se dibuja a la resolución real de la pantalla (no a 1280×720 ampliado, que se veía borroso).
  // El juego sigue usando coordenadas 1280×720: la escala va en la transformación del contexto.
  const dpr = window.devicePixelRatio || 1, cap = 3840 / cw / dpr;                 // tope de 4K por rendimiento
  const bw = Math.round(cw * dpr * Math.min(1, cap)), bh = Math.round(ch * dpr * Math.min(1, cap));
  if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }   // (cambiar el tamaño borra el contexto)
  const g = cv.getContext('2d');
  g.setTransform(bw / W, 0, 0, bh / H, 0, 0);
  g.imageSmoothingEnabled = false;
}
new ResizeObserver(fitGameCanvas).observe(canvas.parentElement);
addEventListener('resize', fitGameCanvas);
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  const ox = (r.width - W * scale) / 2, oy = (r.height - H * scale) / 2;
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
canvas.addEventListener('mousemove', e => { S.mouse = canvasPos(e); });
canvas.addEventListener('mouseleave', () => { S.mouse = null; });
canvas.addEventListener('click', e => {
  const r = curRaid();
  if (S.selDone) { S.selDone = false; return; }    // el clic que cierra un arrastre de selección no coloca
  if (!canPlace(r)) return;
  const p = canvasPos(e); placeMine(p.x, p.y);
});

// ---------- Plan del streamer: marcar casillas por tipo de unidad ----------
// El streamer arrastra el ratón por la zona azul para seleccionar casillas y, al soltar, elige en un menú pequeño
// qué va ahí: tanque, cuerpo a cuerpo, apoyo o distancia (o borrarlas). Un clic sin arrastrar sigue colocando su unidad.
// Los viewers ven las casillas de su personaje resaltadas, y «Al azar» (y los viewers NPC) colocan en ellas.
/** ¿Puede el jugador marcar casillas en esta raid? Solo el streamer y durante la preparación. */
const canMark = r => !!r && !!r.campaign && !r.guest && r.phase === 'prep';
const SEL_MIN = 10;                                 // px de tablero que hay que arrastrar para que sea selección y no clic
/** Casillas libres de la zona azul dentro del rectángulo de selección. */
function selCells(r, sel) {
  const A = r.map.allyZone, out = [];
  const x0 = Math.floor(Math.min(sel.x0, sel.x1) / CELL), x1 = Math.floor(Math.max(sel.x0, sel.x1) / CELL);
  const y0 = Math.floor(Math.min(sel.y0, sel.y1) / CELL), y1 = Math.floor(Math.max(sel.y0, sel.y1) / CELL);
  for (let y = Math.max(0, y0); y <= Math.min(ROWS - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(COLS - 1, x1); x++) {
    const mx = (x + 0.5) * CELL, my = (y + 0.5) * CELL;
    if (inRect(mx, my, A) && !r.map.blocked(mx, my)) out.push(y * COLS + x);
  }
  return out;
}
/** Manda el plan a la sala (con la raid en el servidor, los viewers lo reciben de allí). */
function commitMarks(r) {
  if (r.remote && !r.guest) mpSend({ t: 'marks', marks: r.marks });
  tickRaidSide();
}
function closeMarkMenu() { $('markMenu').classList.add('hidden'); S.sel = null; }
function openMarkMenu(r, cx, cy) {
  const m = $('markMenu'), sw = c => `<i class="plan-sw" style="background:${MARK_ROLES[c].color}"></i>`;
  const any = Object.keys(r.marks).length > 0;
  m.innerHTML = `<div class="mm-title">${T`${S.sel.cells.length} casillas`}</div>` +
    Object.keys(MARK_ROLES).map(c => `<button data-mark="${c}">${sw(c)}${MARK_ROLES[c].name}</button>`).join('') +
    `<button data-mark="x">🧽 ${T('Borrar')}</button>` +
    (any ? `<button data-mark="all">🗑 ${T('Quitar todo el plan')}</button>` : '') +
    `<button data-mark="none" class="mm-cancel">${T('Cancelar')}</button>`;
  m.classList.remove('hidden');
  // junto al ratón, sin salirse de la pantalla
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(cx + 8, innerWidth - w - 8) + 'px'; m.style.top = Math.min(cy + 8, innerHeight - h - 8) + 'px';
}
$('markMenu').addEventListener('click', e => {
  const b = e.target.closest('[data-mark]'), r = curRaid(); if (!b) return;
  const c = b.dataset.mark;
  if (r && canMark(r) && S.sel && c !== 'none') {
    if (c === 'all') r.marks = {};
    else {
      let n = Object.keys(r.marks).length;
      for (const i of S.sel.cells) {
        if (c === 'x') { delete r.marks[i]; continue; }
        if (r.marks[i] == null) { if (n >= MAX_MARKS) break; n++; }
        r.marks[i] = c;
      }
    }
    commitMarks(r);
  }
  closeMarkMenu();
});
document.addEventListener('mousedown', e => { if (S.sel && S.sel.open && !e.target.closest('#markMenu')) closeMarkMenu(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && S.sel) closeMarkMenu(); });
canvas.addEventListener('mousedown', e => {
  const r = curRaid(); if (!canMark(r) || e.button !== 0) return;
  const p = canvasPos(e); if (!inRect(p.x, p.y, r.map.allyZone)) return;
  S.sel = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, dragging: true, moved: false, cells: [] };
});
addEventListener('mousemove', e => {
  if (!S.sel || !S.sel.dragging) return;
  const r = curRaid(); if (!canMark(r)) { S.sel = null; return; }
  const p = canvasPos(e); S.sel.x1 = p.x; S.sel.y1 = p.y;
  if (Math.hypot(p.x - S.sel.x0, p.y - S.sel.y0) > SEL_MIN) S.sel.moved = true;
  if (S.sel.moved) S.sel.cells = selCells(r, S.sel);
});
addEventListener('mouseup', e => {
  if (!S.sel || !S.sel.dragging) return;
  const r = curRaid();
  if (!S.sel.moved || !S.sel.cells.length || !canMark(r)) { S.sel = null; return; }   // clic normal: coloca la unidad
  S.sel.dragging = false; S.sel.open = true; S.selDone = true;
  openMarkMenu(r, e.clientX, e.clientY);
});

/* Recompensas de una raid (economia.js: ECONOMIA.raid): cartas por unidad, extra del nivel y un cofre que se abre después.
   · Raids en el servidor con cuenta: las reparte el servidor y llegan con el mensaje 'reward' (multi.js → showRaidReward).
   · Campaña en este navegador con cuenta: se piden al servidor, que comprueba el nivel con la semilla de la campaña.
   · Sin cuenta: se calculan aquí. */
function raidClaim(r, win) {
  const me = myName(r), mine = r.roster.filter(u => u.owner === me && TYPES[u.type]);
  if (!mine.length) return null;
  const units = {};
  mine.forEach(u => { units[u.type] = (units[u.type] || 0) + 1; });
  return { units, win: !!win, mvp: !!r.result && r.result.mvp === me, kind: r.campaign && r.campaign.kind, bonus: r.campaign && r.campaign.bonus,
    record: !!(r.campaign && !r.guest && !r.remote), solo: !r.remote };   // en este navegador siempre se juega solo
}
async function rewardFor(r, win) {
  const claim = raidClaim(r, win); if (!claim) return null;
  if (typeof cloudOn === 'function' && cloudOn()) {
    if (r.remote) return null;                                     // llega del servidor de la sala
    if (!r.campaign || r.guest || !P.campaign) return null;
    const out = await econDo('campaign', { units: claim.units, win: claim.win, mvp: claim.mvp,
      seed: P.campaign.seed, act: r.campaign.act, node: r.campaign.node });
    return out.err ? null : out;
  }
  return econDo('raid', claim);
}
/** Texto y animación de una recompensa. */
function rewardView(out) {
  const lines = [], fly = { coins: 0, keys: 0, potions: 0 };
  for (const c of [...out.cards, ...out.rare]) lines.push(T`+${c.n} ${cardWord(c.n)} de ${TYPES[c.type].name}`);
  if (out.potionsWant) {
    const k = out.potions; fly.potions = k;
    lines.push(k ? `+${k} 🧪${k < out.potionsWant ? ` (${T`máx. ${ECON.potionMax}`})` : ''}` : T`🧪 al máximo (${ECON.potionMax})`);
  }
  if (out.keys) { fly.keys = out.keys; lines.push(`+${out.keys} 🔑`); }
  if (out.coins) { fly.coins = out.coins; lines.push(`+${out.coins} 🪙`); }
  return { lines, fly };
}
/** Enseña la recompensa de una raid. `chestNow`: el cofre se abre enseguida (en la campaña, al volver al mapa). */
function showRaidReward(captain, out, chestNow = true) {
  const head = (out.win ? T`<b>🏆 Victoria</b> en la raid de ${esc(captain)}` : T`<b>💀 Derrota</b> en la raid de ${esc(captain)}`) + (out.mvp ? ' · ' + T('👑 ¡Fuiste el MVP!') : '');
  if (out.soloCapped) {               // tope diario de batallas en solitario (ECON.soloPerDay)
    toast(head + '<br>' + T`Sin recompensa: ya has cobrado las ${ECON.soloPerDay} batallas en solitario de hoy. Juega con viewers para seguir ganando.`, 'err');
    if (S.screen === 'raid') renderRaidScreen();
    return;
  }
  const { lines, fly } = rewardView(out);
  if (out.soloLeft != null) lines.push(T`en solitario: quedan ${out.soloLeft}/${ECON.soloPerDay} hoy`);
  const t = toast(head +
    `${lines.length ? '<br>' + lines.join(' · ') : ''}<br>${ico('cofre_' + out.chest, 20)} ${CHESTS[out.chest].name}`, out.win ? 'win' : '');
  flyRewards(t, fly);
  if (chestNow) setTimeout(openPendingChests, 2500);          // el cofre se abre después de ver el resultado
  if (S.screen === 'raid') renderRaidScreen();
}
async function onRaidEnd(r, win) {
  if (r.campaign && !r.guest) { onCampaignEnd(r, win); if (S.screen === 'raid') renderRaidScreen(); return; }
  const out = await rewardFor(r, win);
  if (out) showRaidReward(r.captain, out);
}

// ---------- Personajes ----------
function charStats(t, lvl) { const s = UNIT_STATS[t]; return { hp: s.viewerHp[lvl - 1], dmg: s.viewerDmg[lvl - 1] }; }
// Orden de la lista: primero los desbloqueados, luego los bloqueados; dentro de cada grupo, de Común a Legendaria
const RARITY_ORDER = Object.keys(RARITY);
function charOrder() {
  const ks = Object.keys(TYPES);
  return ks.slice().sort((a, b) => (isUnlocked(b) - isUnlocked(a)) ||
    (RARITY_ORDER.indexOf(TYPES[a].rarity) - RARITY_ORDER.indexOf(TYPES[b].rarity)) || (ks.indexOf(a) - ks.indexOf(b)));
}
// Retrato con aura y chispas según la rareza (estilo en style.css, .r-*)
function charArt(t) {
  const n = { Mythic: 4, Legendary: 7 }[TYPES[t].rarity] || 0;
  return `<div class="char-art"><div class="aura"></div>${'<i class="spark"></i>'.repeat(n)}${portrait(t, 112)}</div>`;
}
function rarityTag(r) { return `<div class="rarity-tag" style="--rc:${RARITY[r].color}">${RARITY[r].name}</div>`; }
function renderChars() {
  $('charList').innerHTML = charOrder().map(t => {
    const c = P.chars[t], b = TYPES[t], st = charStats(t, c.level);
    if (!isUnlocked(t)) {
      const u = ECON.unlockCost(t), has = c.cards >= u.cards;
      return `<div class="charcard locked r-${b.rarity.toLowerCase()}">
      <div class="lock-badge">${ico('candado', 32)}</div>
      ${charArt(t)}
      <h3>${b.name}</h3>${rarityTag(b.rarity)}
      <div class="muted">${b.desc} · ${b.ability}</div>
      <div class="bar ${has ? 'ready' : ''}"><div style="width:${Math.min(100, c.cards / u.cards * 100)}%"></div><span>${T`${c.cards}/${u.cards} cartas`}</span></div>
      <div class="status-box small">${T`🔒 Bloqueado. Junta ${u.cards} cartas de <b>${b.name}</b> (cofres, campaña o tienda) y desbloquéalo por ${u.coins} 🪙.`}</div>
      <button class="btn primary" data-unlock="${t}" ${has && P.coins >= u.coins ? '' : 'disabled'} ${has && P.coins < u.coins ? `title="${T('Te faltan monedas')}"` : ''}>${T`Desbloquear · ${u.coins} 🪙`}</button>
    </div>`;
    }
    const max = c.level >= MAX_LEVEL;
    const need = max ? 0 : ECON.upgradeCards(c.level, t), cost = max ? 0 : ECON.upgradeCoins(c.level, t);
    const nextTier = ABILITY_TIERS.find(l => l > c.level);
    const nx = max ? null : charStats(t, c.level + 1);
    const ready = !max && c.cards >= need;
    const specs = !SPECS[t] ? '' : c.level >= 20 ? `<div class="specs"><div class="muted">${T('Especialización:')}</div>${Object.entries(SPECS[t]).map(([k, s]) =>
      `<button class="btn tiny ${c.spec === k ? 'primary' : ''}" data-spec="${t}:${k}" title="${esc(s.desc)}">${s.name}</button>`).join('')}</div>`
      : `<div class="muted small">${T('Especialización al nivel 20')}</div>`;
    return `<div class="charcard r-${b.rarity.toLowerCase()}">
      <div class="lvl">${T`Nivel ${c.level}`}</div>
      ${charArt(t)}
      <h3>${b.name}</h3>${rarityTag(b.rarity)}
      <div class="muted">${b.desc} · ${b.ability}</div>${b.info ? `<div class="muted small info">${b.info}</div>` : ''}
      <div class="bar ${ready ? 'ready' : ''}"><div style="width:${max ? 100 : Math.min(100, c.cards / need * 100)}%"></div>
        <span>${max ? T('MÁX') : T`${c.cards}/${need} cartas`}</span></div>
      <table class="stats">
        <tr><td>${T('❤ Vida')}</td><td>${st.hp}</td><td class="up">${nx ? '→ ' + nx.hp : ''}</td></tr>
        <tr><td>${b.heal ? T('✚ Curación') : ico('stat_dano') + ' ' + T('Daño')}</td><td>${st.dmg}</td><td class="up">${nx ? '→ ' + nx.dmg : ''}</td></tr>
        <tr><td>${T('⏱ Ataques/s')}</td><td>${b.atkSpeed}</td><td></td></tr>
        <tr><td>${T('🎯 Alcance')}</td><td>${b.range}</td><td></td></tr>
      </table>
      <button class="btn primary" data-upgrade="${t}" ${ready && P.coins >= cost ? '' : 'disabled'} ${ready && P.coins < cost ? `title="${T('Te faltan monedas')}"` : ''}>
        ${max ? T('Nivel máximo') : T`Mejorar · ${cost} 🪙`}</button>
      <div class="muted small">${nextTier ? T`Mejora de habilidad al nivel ${nextTier}` : T('Habilidad al máximo')}</div>
      ${specs}
    </div>`;
  }).join('');
}
$('charList').addEventListener('click', e => {
  const u = e.target.closest('[data-upgrade]'), s = e.target.closest('[data-spec]'), ul = e.target.closest('[data-unlock]');
  if (ul) {
    const t = ul.dataset.unlock;
    econDo('unlock', { t }).then(o => {
      if (!o.ok) return;
      Juice.banner(T('¡Nuevo personaje!'), T`${TYPES[t].name} desbloqueado`, 'gold', portrait(t, 128));
      Juice.sfx('levelUp'); Juice.confetti(80);
      renderChars(); animatePortraits();
    });
    return;
  }
  if (u) {
    const t = u.dataset.upgrade;
    u.disabled = true;
    econDo('upgrade', { t }).then(o => { if (o.ok) upgraded(t); else renderChars(); });
  }
  if (s) {
    const [t, k] = s.dataset.spec.split(':');
    econDo('spec', { t, k }).then(o => {
      if (!o.ok) return;
      renderChars();
      Juice.burstEl($('charList').querySelector(`[data-spec="${t}:${k}"]`), { n: 30, colors: 'purple', shape: 'star', speed: 300, size: 8 });
      Juice.sfx('revealBig');
    });
  }
});
function upgraded(t) {
    const c = P.chars[t];
    renderChars();
    const card = $('charList').querySelector(`[data-upgrade="${t}"]`).closest('.charcard');
    card.classList.add('leveled');
    Juice.burstEl(card, { n: 50, speed: 520, shape: 'star', size: 9 }); Juice.burstEl(card, { n: 30, colors: 'confetti', speed: 420 });
    Juice.confetti(90); Juice.sfx('levelUp');
    const extra = c.level === 20 ? ' · ' + T('¡elige especialización!') : ABILITY_TIERS.includes(c.level) ? ' · ' + T('¡habilidad mejorada!') : '';
    Juice.banner(T`¡Nivel ${c.level}!`, `${TYPES[t].name}${extra}`, 'gold', portrait(t, 128));
    animatePortraits();
}

// ---------- Cofres ----------
function chestArt(key, size = 128) {
  const c = CHESTS[key];
  return `<div class="chest" style="--c:${c.color};--s:${size}px"><img class="closed" src="${UI_DIR}cofre_${key}.png" alt="" draggable="false">` +
    `<img class="opened" src="${UI_DIR}cofre_${key}_abierto.png" alt="" draggable="false"></div>`;
}
function renderChests() {
  const buy = Object.entries(CHESTS).filter(([, c]) => c.keys);
  const card = ([k, c]) => `<div class="chestcard ${c.keys && P.keys >= c.keys ? 'can' : ''}" style="--c:${c.color}">${chestArt(k)}<h3>${c.name}</h3>
      <div class="small chest-tier">${chestSummary(k)}</div>
      <div class="muted small">${c.where}</div>
      ${c.keys ? `<button class="btn primary" data-chest="${k}" ${P.keys >= c.keys ? '' : 'disabled'}>${T`Abrir · ${c.keys} 🔑`}</button>` : ''}
    </div>`;
  $('chestList').innerHTML = buy.map(card).join('') +
    `<h3 class="chest-sep">${T('Cofres de las raids')}</h3>` + Object.entries(CHESTS).filter(([, c]) => !c.keys).map(card).join('');
}
$('chestList').addEventListener('click', e => { const b = e.target.closest('[data-chest]'); if (b) openChest(b.dataset.chest); });

const LOOT_UI = {
  coins:   { icon: '🪙', img: 'moneda', word: T('monedas') },
  keys:    { icon: '🔑', img: 'llave',  word: T('llaves') },
  potions: { icon: '🧪', img: 'pocion', word: T('pociones') },
};
const cardWord = n => n === 1 ? T('carta') : T('cartas');
/** Lo que salió de un cofre (ECONOMIA.chest), listo para enseñarlo. */
function lootView(loot) {
  return loot.map(it => it.kind === 'cards'
    ? { type: it.type, text: T`+${it.n} ${cardWord(it.n)} de ${TYPES[it.type].name}` }
    : it.kind === 'potions'
    ? { ...LOOT_UI.potions, kind: 'potions', n: it.n,
        text: !it.n ? T`Pociones al máximo (${ECON.potionMax})` : T`+${it.n} pociones` + (it.n < it.want ? ` (${T`máx. ${ECON.potionMax}`})` : '') }
    : { ...LOOT_UI[it.kind], kind: it.kind, n: it.n, text: `+${it.n} ${LOOT_UI[it.kind].word}` });
}
/** Cola de cofres ganados: se abren de uno en uno (al cerrar uno, el siguiente). */
const CHEST_QUEUE = [];
function queueChest(key) {
  CHEST_QUEUE.push(key);
  if ($('modal').classList.contains('hidden')) openChest(CHEST_QUEUE.shift(), true);
}
/** Abre los cofres ganados que quedan sin abrir (P.chests), uno detrás de otro. */
function openPendingChests() {
  if (CHEST_QUEUE.length || !$('modal').classList.contains('hidden')) return;
  for (const k of P.chests || []) queueChest(k);
}
/** Abre un cofre. `free`: uno ganado en una raid (está en P.chests); si no, se paga con llaves. */
async function openChest(key, free = false) {
  const c = CHESTS[key];
  if (!free && P.keys < c.keys) { toast(T('No tienes suficientes llaves.'), 'err'); return; }
  S.holdWallet = true;                  // lo ganado se suma al cerrar, cuando los iconos llegan a la cartera
  const o = await econDo('chest', { key, free });
  if (!o.ok) {
    S.holdWallet = false; renderWallet();
    if (CHEST_QUEUE.length && $('modal').classList.contains('hidden')) openChest(CHEST_QUEUE.shift(), true);
    return;
  }
  $('wKeys').textContent = P.keys;      // las llaves gastadas bajan ya
  const title = chestTitle(key);
  const items = lootView(o.loot);
  let step = -1, busy = false;
  const box = $('modalBox');
  const rarityOf = it => it.type ? RARITY[TYPES[it.type].rarity] : null;
  const show = () => {
    if (step === -1) {
      box.innerHTML = `<h2>${title}</h2><div class="chest-stage"><div class="rays" style="--rc:${c.color}"></div><div class="chest-glow"></div>${chestArt(key, 192)}</div>
        <p class="muted tap-hint">${T('Toca para abrir')}</p>`;
      setTimeout(() => { Juice.sfx('chestHit'); const st = box.querySelector('.chest-stage'); if (st && !busy) st.classList.add('idle'); }, 420);
    } else if (step < items.length) {
      // una recompensa cada vez: icono grande sobre un halo, y el texto en una placa sin partículas encima
      const it = items[step], rar = rarityOf(it), rc = rar ? rar.color : it.icon === '🧪' ? '#c58aff' : '#f3c45a';
      const rare = rar && rar.weight <= 2;
      box.innerHTML = `<h2>${title}</h2>
        <div class="loot-dots">${items.map((_, n) => `<i class="${n < step ? 'done' : n === step ? 'now' : ''}"></i>`).join('')}</div>
        <div class="reward pop ${rare ? 'rare' : ''}" style="--rc:${rc}"><div class="rays"></div><div class="reward-ring"></div>
          <div class="reward-icon">${it.type ? portrait(it.type, 128) : `<div class="big-icon">${ico(it.img, 128)}</div>`}</div></div>
        <div class="reward-plate" style="--rc:${rc}">
          ${rar ? `<div class="reward-rarity" style="color:${rar.color}">${rar.name}</div>` : ''}
          <div class="reward-text">${it.text}</div></div>
        <div class="loot-foot"><span class="muted tap-hint">${T`${items.length - step - 1} restantes · toca para continuar`}</span>
          ${items.length - step > 2 ? `<button class="btn tiny" id="lootSkip">${T('Ver todo')}</button>` : ''}</div>`;
      animatePortraits();
      Juice.sfx(rare ? 'revealBig' : it.type ? 'card' : it.icon === '🪙' ? 'coin' : it.icon === '🧪' ? 'potion' : 'reveal');
      const sk = $('lootSkip');
      if (sk) sk.onclick = ev => { ev.stopPropagation(); step = items.length; show(); };
    } else {
      box.innerHTML = `<h2>${T('¡Recompensas!')}</h2><ul class="reward-list">${items.map((i, n) => {
        const rar = rarityOf(i);
        return `<li style="--i:${n};${rar ? `--rc:${rar.color}` : ''}" class="${rar ? 'has-rar' : ''}">${i.type ? portrait(i.type, 44) : `<span class="mid-icon">${ico(i.img, 36)}</span>`}
          <span>${i.text}${rar ? `<small style="color:${rar.color}">${rar.name}</small>` : ''}</span></li>`; }).join('')}</ul>
        <button class="btn primary" id="modalClose">${T('¡Genial!')}</button>`;
      animatePortraits();
      Juice.sfx('buy');
      $('modalClose').onclick = ev => {
        ev.stopPropagation();
        const from = $('modalClose');
        const got = k => items.filter(i => i.kind === k).reduce((a, i) => a + i.n, 0);
        flyRewards(from, { coins: got('coins') ? 1 : 0, keys: got('keys'), potions: got('potions') ? 1 : 0 }, true);
        closeModal();
        if (CHEST_QUEUE.length) setTimeout(() => openChest(CHEST_QUEUE.shift(), true), 600);
      };
    }
  };
  box.onclick = () => {
    if (busy) return;
    if (step === -1) {                  // el cofre se carga de luz y estalla
      busy = true;
      const stage = box.querySelector('.chest-stage');
      stage.classList.remove('idle'); stage.classList.add('charging'); Juice.sfx('charge');
      box.querySelector('.tap-hint').style.visibility = 'hidden';
      setTimeout(() => {
        stage.classList.remove('charging'); stage.classList.add('open');
        Juice.sfx('chestOpen');
        // pocas chispas, hacia arriba y cortas: se han ido antes de que salga la primera recompensa
        Juice.burstEl(stage.querySelector('.chest'), { n: 26, colors: [c.color, '#ffffff', '#ffe07a'], speed: 420, spread: 1.6, life: 0.55, size: 7 });
      }, 650);
      setTimeout(() => { busy = false; step++; show(); }, 1350);
      return;
    }
    if (step < items.length) { step++; show(); }
  };
  $('modal').classList.remove('hidden');
  show();
}
function closeModal() {
  $('modal').classList.add('hidden'); $('modalBox').onclick = null;
  go(S.screen, true);
  setTimeout(() => { S.holdWallet = false; renderWallet(); }, 450);
}
/** Iconos de recompensa que vuelan desde `from` a la cartera. `held`: la cartera ya estaba retenida. */
function flyRewards(from, { coins = 0, keys = 0, potions = 0 }, held = false) {
  if (!held) S.holdWallet = true;
  if (coins) Juice.flyTo(from, 'wCoins', 'moneda', Math.ceil(Math.min(10, 3 + coins / 3)));
  if (keys) Juice.flyTo(from, 'wKeys', 'llave', Math.min(8, keys * 2), { delay: 120 });
  if (potions) Juice.flyTo(from, 'wPotions', 'pocion', Math.min(8, 2 + potions / 2), { delay: 240 });
  if (!held) setTimeout(() => { S.holdWallet = false; renderWallet(); }, 550);
}

// ---------- Tienda ----------
/** Las pociones no se venden si pasarías del máximo. */
const shopFull = it => !!it.give.potions && P.potions + it.give.potions > ECON.potionMax;
function renderShop() {
  const slotPack = PAY.packs.find(p => p.kind === 'slot' && p.slot === P.slots + 1);      // el siguiente espacio, con dinero real
  const slotItem = slotPack
    ? `<div class="shopcard premium"><div class="big-icon">${ico('espacio_raid', 96)}</div><h3>${T`Espacio de raid ${P.slots + 1}`}</h3>
        <div class="muted small">${T`Participa en ${P.slots + 1} raids a la vez`}</div>
        <button class="btn primary" data-pack="${slotPack.id}">${fmtPrice(slotPack.price)}</button></div>`
    : `<div class="shopcard"><div class="big-icon">${ico('espacio_raid', 96)}</div><h3>${T('Espacios de raid')}</h3><div class="muted small">${T`¡Tienes el máximo (${P.slots})!`}</div></div>`;
  if (typeof renderPremiumShop === 'function') renderPremiumShop();
  $('shopList').innerHTML = slotItem + ECON.shop.map(it => `
    <div class="shopcard"><div class="big-icon">${ico(it.icon, 96)}</div><h3>${it.name}</h3>
      ${shopFull(it) ? `<div class="muted small">${T`Máximo ${ECON.potionMax} 🧪 · tienes ${P.potions}`}</div>` : ''}
      <button class="btn primary" data-buy="${it.id}" ${P.coins >= it.cost && !shopFull(it) ? '' : 'disabled'}>${it.cost} 🪙</button></div>`).join('');
  $('shopCards').innerHTML = cardOffers().map(o => {
    const sold = P.shopBought.ids.includes(o.id), b = TYPES[o.type], rar = RARITY[b.rarity];
    return `<div class="shopcard ${sold ? 'sold' : ''}"><div class="big-icon">${portrait(o.type, 96)}</div>
      <h3>${T`${o.n} ${cardWord(o.n)} de ${b.name}`}</h3><div class="small" style="color:${rar.color}">${rar.name}${isUnlocked(o.type) ? '' : ' · ' + T('🔒 bloqueado')}</div>
      <button class="btn primary" data-offer="${o.id}" ${!sold && P.coins >= o.cost ? '' : 'disabled'}>${sold ? T('Comprado') : `${o.cost} 🪙`}</button></div>`;
  }).join('');
  const bought = P.legendWeek === legendWeek();
  $('shopLegend').innerHTML = Object.keys(TYPES).filter(t => TYPES[t].rarity === 'Legendary').map(t => {
    const b = TYPES[t];
    return `<div class="shopcard r-legendary ${bought ? 'sold' : ''}"><div class="big-icon">${portrait(t, 96)}</div>
      <h3>${b.name}</h3><div class="small" style="color:${RARITY.Legendary.color}">${RARITY.Legendary.name}${isUnlocked(t) ? '' : ' · ' + T('🔒 bloqueado')}</div>
      ${bought ? `<button class="btn primary" disabled>${T('Comprado esta semana')}</button>` : ECON.legend.tiers.map((o, i) =>
        `<button class="btn ${i === 0 ? 'primary' : ''} legend-btn" data-legend="${t}" data-tier="${i}" ${P.keys >= o.keys ? '' : 'disabled'}>${o.cards} ${cardWord(o.cards)} · ${o.keys} 🔑</button>`).join('')}</div>`;
  }).join('');
  tickShopTimer();
  animatePortraits();
}
/** Ofertas de cartas de esta hora (las compradas se recuerdan hasta que cambian). */
function cardOffers() {
  const h = shopHour();
  if (!P.shopBought || P.shopBought.hour !== h) P.shopBought = { hour: h, ids: [] };
  return cardShopOffers(h, P.name);
}
function tickShopTimer() {
  const el = $('shopTimer'); if (!el) return;
  const left = (shopHour() + 1) * CARD_SHOP.hourMs - Date.now();
  const sec = left / 1000;                     // la tienda cambia cada 6 h: h:mm:ss
  el.textContent = T`Ofertas nuevas en ${sec >= 3600 ? `${Math.floor(sec / 3600)}:${fmtTime(sec % 3600).padStart(5, '0')}` : fmtTime(sec)}`;
  const lt = $('legendTimer');
  if (lt) {
    const s = Math.max(0, ((legendWeek() + 1) * ECON.legend.weekMs + ECON.legend.epoch - Date.now()) / 1000);
    lt.textContent = T`Nuevo pergamino en ${Math.floor(s / 86400)} d ${Math.floor(s % 86400 / 3600)} h`;
  }
}
setInterval(() => {
  if (S.screen !== 'tienda') return;
  if (P.shopBought && P.shopBought.hour !== shopHour()) renderShop(); else tickShopTimer();
}, 1000);
$('shopLegend').addEventListener('click', e => {
  const b = e.target.closest('[data-legend]'); if (!b) return;
  const t = b.dataset.legend, tier = +b.dataset.tier, o = ECON.legend.tiers[tier];
  if (P.legendWeek === legendWeek() || !o || P.keys < o.keys) return;
  b.disabled = true;
  econDo('legend', { t, tier }).then(r => {
    if (r.ok) {
      Juice.burstEl(b, { n: 40, speed: 360, shape: 'star' }); Juice.sfx('revealBig'); Juice.bump(b.closest('.shopcard'));
      toast(T`+${r.n} ${cardWord(r.n)} de ${TYPES[t].name}`, 'win');
    }
    renderShop(); renderWallet();
  });
});
$('shopCards').addEventListener('click', e => {
  const b = e.target.closest('[data-offer]'); if (!b) return;
  const o = cardOffers().find(x => x.id === b.dataset.offer);
  if (!o || P.shopBought.ids.includes(o.id) || P.coins < o.cost) return;
  b.disabled = true;
  econDo('offer', { id: o.id }).then(r => {
    if (r.ok) {
      Juice.burstEl(b, { n: 24, speed: 300 }); Juice.sfx('card'); Juice.bump(b.closest('.shopcard'));
      toast(T`+${o.n} ${cardWord(o.n)} de ${TYPES[o.type].name}`, 'win');
    }
    renderShop();
  });
});
$('shopList').addEventListener('click', e => {
  const b = e.target.closest('[data-buy]'), s = e.target.closest('[data-pack]');
  if (b) {
    const it = ECON.shop.find(x => x.id === b.dataset.buy);
    if (P.coins < it.cost || shopFull(it)) return;
    b.disabled = true;
    econDo('buy', { id: it.id }).then(r => {
      if (r.ok) { Juice.burstEl(b, { n: 24, speed: 300 }); Juice.sfx('buy'); Juice.bump(b.closest('.shopcard')); flyRewards(b, it.give); }
      renderShop();
    });
  }
  if (s) { S.pack = s.dataset.pack; go('pago'); }          // espacio de raid: página de pago (pagos.js)
});

// ---------- Generador de mapas ----------
const MG = { map: null, cells: false };
const mapCanvas = $('mapCanvas'), mctx = mapCanvas.getContext('2d');
mctx.imageSmoothingEnabled = false;
function renderMapScreen() {
  $('mgBiome').innerHTML = `<option value="">${T('Aleatorio')}</option>` +
    Object.entries(BIOMES).map(([k, b]) => `<option value="${k}">${b.name}</option>`).join('');
  $('mgBiome').value = MG.biome || '';
  $('mgOrient').innerHTML = `<option value="">${T('Según la seed')}</option>` +
    Object.entries(ORIENTS).map(([k, o]) => `<option value="${k}">${o.name}</option>`).join('');
  $('mgOrient').value = MG.orient || '';
  if (!MG.map) newMapSeed(); else drawMapPreview();
}
function newMapSeed() { $('mgSeed').value = randInt(1, 999999); buildPreview(); }
function buildPreview() {
  const seed = parseInt($('mgSeed').value, 10) || 1;
  MG.biome = $('mgBiome').value;
  MG.orient = $('mgOrient').value;
  MG.map = generateMap(seed, MG.biome || null, MG.orient || null);
  $('mgInfo').innerHTML = `<b>${MG.map.biomeName}</b> · seed ${MG.map.seed}<ul>${MG.map.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`;
  drawMapPreview();
}
function drawMapPreview() {
  const m = MG.map;
  mctx.drawImage(m.canvas, 0, 0);
  if (MG.cells) drawCellOverlay(mctx, m);
  drawZones(mctx, m);
  [...m.solids].sort((a, b) => a.base - b.base).forEach(s => drawSolid(mctx, s));
}
$('mgRandom').onclick = newMapSeed;
$('mgSeed').addEventListener('change', buildPreview);
$('mgBiome').addEventListener('change', buildPreview);
$('mgOrient').addEventListener('change', buildPreview);
$('mgCells').addEventListener('change', e => { MG.cells = e.target.checked; drawMapPreview(); });
$('mgLegend').innerHTML = Object.values(CELL_INFO).map(c => `<li><span class="sw" style="background:${c.color}"></span>${c.name}</li>`).join('');

// ---------- Bucle principal ----------
let last = performance.now(), uiT = 0;
function loop(now) {
  let dt = Math.min(2, (now - last) / 1000); last = now;
  while (dt > 0) { const step = Math.min(dt, 1 / 30); S.raids.forEach(r => r.remote ? r.remoteUpdate(step) : r.update(step)); dt -= step; }
  if (S.screen === 'raid') {
    const r = curRaid();
    if (r) {
      const selecting = !!S.sel && S.sel.moved;
      const ghost = !selecting && S.mouse && canPlace(r) ? { ...S.mouse, type: S.pick, epic: S.epic && !(r.campaign && !r.guest && !campCaptainPlaced(r)) } : null;
      r.draw(ctx, ghost, S.showCells, {
        markRole: !selecting && canPlace(r) && isUnlocked(S.pick) ? markOf(S.pick) : null,
        brush: selecting ? { cells: S.sel.cells, color: '#fff', rect: S.sel.dragging ? S.sel : null } : null });
    }
  }
  uiT += 1;
  if (uiT % 10 === 0) {
    animatePortraits();
    if (S.screen === 'lobby') tickLobby();
    if (S.screen === 'raid') tickRaidSide();
  }
  requestAnimationFrame(loop);
}

// ---------- Inicio ----------
(async function init() {
  // pantalla de carga: hojas de personajes y enemigos (idle, walk, attack) más las piezas de los mapas
  Loader.expect((Object.keys(TYPES).length + Object.keys(ENEMY_DEFS).length) * Object.keys(ANIM).length + mapAssetNames().length);
  // la fuente pixel (assets/ui/fuente) tiene que estar lista antes de escribir en el canvas
  try { await Promise.all([loadSprites(), loadMapAssets(), document.fonts && document.fonts.load('10px PixelRaid')]); Loader.finish(); }
  catch (err) { Loader.fail(); document.body.innerHTML = `<p style="padding:20px">${T`⚠ ${esc(err.message)}. Abre el juego con un servidor local (ver README).`}</p>`; return; }
  S.raids = (DEMO_RAIDS ? CAPTAINS : []).map((c, i) => {
    const r = new Raid({ id: i + 1, ...c });
    r.advancePrep(rand(0, r.launchAt - 60));  // que no empiecen todas a la vez
    r.onEnd = onRaidEnd;
    return r;
  });
  Juice.isVisible = r => S.screen === 'raid' && S.current === r.id;
  renderWallet();
  S.ready = true;
  go(S.screen, S.screen !== 'menu');   // si ya se ha ido a otra pantalla mientras cargaba, se queda en ella
  requestAnimationFrame(loop);
  mpBoot();
})();
