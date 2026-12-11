'use strict';
/* =========================================================
   RaidOnStream — raids compartidas: el streamer abre su raid y los viewers se unen
   con un código de 5 caracteres o con el enlace  https://…/?raid=CÓDIGO

   · La batalla se simula en el SERVIDOR (carpeta servidor/), con este mismo motor.
   · El streamer y los viewers son clientes: mandan órdenes ("coloca esta unidad",
     "empieza la batalla") y dibujan la "foto" del estado que llega 10 veces por segundo.
   · Si al streamer se le cae internet o minimiza la pestaña, la raid sigue.
   ========================================================= */
const MP_SERVER = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
  ? 'ws://127.0.0.1:8787'                                  // npx wrangler dev (carpeta servidor/)
  : 'wss://salas.squarerootstudiogame.com';
const MP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // sin 0/O ni 1/I: no se confunden al leerlos en el directo
const MP_PREP = PREP_TIME;                                 // preparación de una raid con viewers (como mucho 30 min)
const MP_PENDING = 'ros_raid_pendiente';
const MP_HOST_KEY = 'ros_sala_host';                       // código de la sala que abrió este navegador (para recuperarla)
const MP_HOST_TTL = 12 * 3600e3;
const MP = { role: null, ws: null, code: null, online: false, me: null, placing: false, nViewers: 0, create: null, drop: false };

/** Código de la sala de la que este navegador es el streamer (aunque se haya recargado la página). */
function mpHostSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(MP_HOST_KEY));
    if (s && s.code && Date.now() - s.t < MP_HOST_TTL) return s.code;
  } catch { }
  localStorage.removeItem(MP_HOST_KEY);
  return null;
}
const mpHostRemember = code => localStorage.setItem(MP_HOST_KEY, JSON.stringify({ code, t: Date.now() }));
const mpHostForget = () => localStorage.removeItem(MP_HOST_KEY);

const mpBase = () => location.origin + location.pathname.replace(/index\.html$/, '');
const mpLink = code => mpBase() + '?raid=' + code;
const mpSite = () => (location.host + location.pathname.replace(/index\.html$/, '')).replace(/\/$/, '');
const mpNewCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => MP_CHARS[b % MP_CHARS.length]).join('');
const mpNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
const mpSend = obj => { if (MP.ws && MP.ws.readyState === 1) MP.ws.send(JSON.stringify(obj)); };
/** Con cuenta se manda la sesión (nube.js): el servidor usa los niveles de verdad, cobra las épicas y da las recompensas. */
const mpSocket = (code, q) => {
  const s = typeof cloudToken === 'function' && cloudToken();
  return new WebSocket(`${MP_SERVER}/sala/${code}?${new URLSearchParams(s ? { ...q, s } : q)}`);
};
/** La raid que se juega en el servidor (la del streamer o la del viewer). */
const mpRemote = () => S.raids.find(r => r.remote) || null;
/** Título de la raid que llega del servidor (en español, «Nivel 3 · Élite») en el idioma del jugador. */
const mpTitle = t => { const m = /^Nivel (\d+) · (.+)$/.exec(t || ''); return m ? T`Nivel ${m[1]} · ${T(m[2])}` : Tx(t); };

function mpClose() {
  const ws = MP.ws;
  chatClear();
  Object.assign(MP, { role: null, ws: null, code: null, online: false, placing: false, nViewers: 0, create: null, drop: false });
  if (ws) { ws.onclose = null; try { ws.close(1000); } catch { } }
}

/* ---------------- Raid espejo: dibuja lo que manda el servidor ---------------- */
/** Convierte `r` en espejo: deja de simular y se vacía hasta que llegue la primera foto. */
function mpMirror(r, guest) {
  Object.assign(r, { remote: true, guest, units: [], roster: [], projectiles: [], floaters: [], rings: [], particles: [],
    fires: [], corpses: [], npcQueue: [], _byId: new Map() });
}

Raid.prototype.applySnap = function (s, first = false) {
  const prev = this.phase;
  Object.assign(this, { phase: s.ph, timer: s.tm, prepTotal: s.pt, firstAt: s.fa || {}, joinAt: s.ja || {}, autoStart: s.as === 1 });
  this.shake = Math.max(this.shake, s.sh || 0);
  const byId = this._byId || (this._byId = new Map());
  const seen = new Set();
  for (const [id, type, ally, x, y, hp, maxHp, state, dir, dead, owner, lvl, fl, animT, dmg] of s.u) {
    seen.add(id);
    let u = byId.get(id);
    if (!u) {
      u = this.makeUnit(type, ally ? 'ally' : 'enemy', x, y, owner || null, lvl, { epic: fl & 1, captain: fl & 2, boss: fl & 4 });
      Object.assign(u, { id, maxHp, hp, hpShow: hp, dir, state, animT, dmg: dmg || 0, player: !!owner && owner === MP.me });
      if (dead) { u.dead = true; u.deadT = 1; }
      else if (!first && this.phase === 'prep' && ally) u.spawnT = 0;     // cae desde arriba, como en local
      byId.set(id, u); this.units.push(u);
      if (fl & 8) this.roster.push(u);
      continue;
    }
    u.tx = x; u.ty = y; u.dir = dir; u.maxHp = maxHp; u.dmg = dmg || 0;
    if (hp < u.hp - 0.01) {                                        // ha recibido un golpe
      u.flash = 0.12; u.hitT = 0.18;
      this.burst(u.x, u.y - 10 * u.scale, u.team === 'ally' ? '#c03a3a' : '#e8e0d0', 4);
      if (u.boss) this.bossHitT = 0.25;
      if (Math.random() < 0.5) this.sfx(hp < u.hp - u.maxHp * 0.15 ? 'hitHeavy' : 'hit');
    }
    u.hp = hp;
    if (state !== u.state) { u.state = state; u.animT = animT; }
    else if (animT < u.animT - 0.15) u.animT = animT;               // empezó otro ataque
    if (dead && !u.dead) {
      u.dead = true; u.deadT = 0; u.state = 'idle';
      this.burst(u.x, u.y - 10 * u.scale, '#ffffff', 14);
      this.burst(u.x, u.y - 10 * u.scale, u.team === 'ally' ? '#8fc4ff' : '#ff8a6a', 8);
      this.rings.push({ x: u.x, y: u.y, r: 10 * u.scale, t: 0, color: '#ffffff' });
      this.sfx(u.boss ? 'bossDie' : 'death');
      if (u.boss) { this.addShake(0.8); this.punch = { x: u.x, y: u.y - 20 * SIZE, t: 0 }; }
    }
  }
  for (const u of this.units) if (!seen.has(u.id) && !u.dead) { u.dead = true; u.deadT = 1.2; }   // desaparecida (invocación, etc.)
  this.units = this.units.filter(u => seen.has(u.id) || (u.dead && u.deadT < 1.5));
  for (const id of [...byId.keys()]) if (!seen.has(id) && !this.units.some(u => u.id === id)) byId.delete(id);

  this.projectiles = s.p.map(([kind, x, y, tid, speed, prog]) => {
    const target = byId.get(tid) || { x, y, scale: 2, dead: true };
    const d = Math.hypot(target.x - x, target.y - 22 * (target.scale / 2) - y);
    return { kind, x, y, target, speed, prog, d0: prog < 0.99 ? d / (1 - prog) : d };
  });
  // los textos flotantes con palabras («¡Furia!»…) llegan del servidor en español; los números se dejan tal cual
  s.f.forEach(([x, y, text, color, vx, big, huge]) => this.floaters.push({ x, y, text: /[a-záéíóúñ]/i.test(text) ? Tx(text) : text,
    color, vx, big: !!big, huge: !!huge, t: 0 }));
  s.rg.forEach(([x, y, r, color]) => this.rings.push({ x, y, r, color, t: 0 }));
  this.fires = s.fi.map(([x, y, r, left, seed]) => ({ x, y, r, until: this.time + left, seed }));
  this.corpses = s.c.map(([x, y]) => ({ x, y }));

  if (!first && prev !== this.phase) {
    if (this.phase === 'battle') { this.bannerT = 0; this.sfx('horn'); }
    if (this.phase === 'result' && s.res) {
      this.result = s.res; this.resultT = 0; this.sfx(s.res.win ? 'victory' : 'defeat');
      if (s.res.win) this.celebrate();
      if (this.onEnd) this.onEnd(this, s.res.win);
    }
  }
  if (first) { this.result = s.res; this.resultT = 9; this.bannerT = this.phase === 'battle' ? 9 : 99; }
};

/** El cliente no simula: solo anima lo que llega del servidor. */
Raid.prototype.remoteUpdate = function (dt) {
  this.bannerT += dt; this.resultT += dt; this.bossHitT = Math.max(0, this.bossHitT - dt);
  if (this.punch && (this.punch.t += dt) > 0.5) this.punch = null;
  if (this.confetti.length) this.confetti = this.confetti.filter(c => { c.vy += 60 * dt; c.x += (c.vx + Math.sin(this.time * 3 + c.w) * 40) * dt; c.y += c.vy * dt; c.r += c.vr * dt; return c.y < H + 20; });
  if (this.phase !== 'result') this.timer = Math.max(0, this.timer - dt);
  if (this.phase !== 'result' && this.timer <= 10 && this.timer > 0) {
    const sec = Math.ceil(this.timer);
    if (sec !== this.lastTick) { this.lastTick = sec; this.sfx('tick'); }
  }
  this.time += dt;
  const k = Math.min(1, dt * 12);
  this.units.forEach(u => {
    this.animUnit(u, dt);
    if (u.tx != null) { u.x += (u.tx - u.x) * k; u.y += (u.ty - u.y) * k; }
  });
  this.projectiles = this.projectiles.filter(p => {
    const t = p.target, tx = t.x, ty = t.y - 22 * (t.scale / 2);
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    p.angle = Math.atan2(dy, dx); p.prog = clamp(1 - d / (p.d0 || 1), 0, 1);
    if (d < 12 * SIZE + 2) return false;
    p.x += dx / d * Math.min(d, p.speed * dt); p.y += dy / d * Math.min(d, p.speed * dt);
    return true;
  });
  this.floaters = this.floaters.filter(f => (f.t += dt) < (f.huge ? 1.8 : 0.9));
  this.rings = this.rings.filter(r => (r.t += dt) < 0.6);
  this.particles = this.particles.filter(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 300) * dt; return p.t < p.life; });
  this.shake = Math.max(0, this.shake - dt);
};

/* =====================================================================
   STREAMER
   ===================================================================== */
/** Botón «Crear código»: la raid de campaña actual pasa a jugarse en el servidor. */
function mpHostOpen() {
  const r = campRaid(); if (!r || r.remote) return;
  if (MP.role === 'viewer') { toast(T('Sal primero de la raid a la que te uniste.'), 'err'); return; }
  if (MP.role !== 'host') mpHostConnect(mpNewCode());
  mpToServer(r);
  Juice.sfx('placeEpic');
}

/** Manda el nivel `r` al servidor (mapa, enemigos y lo que el streamer ya colocó) y lo convierte en espejo. */
function mpToServer(r) {
  const c = r.campaign;
  const units = r.roster.filter(u => u.player)
    .map(u => ({ type: u.type, level: u.lvl, spec: P.chars[u.type].spec, epic: u.epic, x: u.x, y: u.y }));
  // raid guardada o batalla ya empezada: el servidor sigue justo desde ahí
  const state = r.resumed || r.phase === 'battle' ? r.saveState() : null;
  // la preparación sigue por donde iba (las unidades del streamer se cuentan desde el principio)
  const left = r.prepTotal === MP_PREP ? Math.max(30, r.timer) : MP_PREP;
  MP.create = { t: 'create',
    raid: { title: c.titleEs || c.title, act: c.act, node: c.node, camp: P.campaign && P.campaign.seed,   // camp: el servidor regenera el mapa y comprueba el nivel
      kind: c.kind, bonus: c.bonus, difficulty: r.difficulty, seed: r.mapSeed,
      enemies: c.enemies, prep: MP_PREP, left, marks: r.marks, auto: r.autoStart },
    map: { orient: r.map.orient, cells: cellsToText(r.map.cells) }, units, ...(state ? { state } : {}) };
  MP.drop = false;                                          // el nivel nuevo sustituye al que se quitaba
  mpMirror(r, false);
  r.srvState = state;
  if (!state) { r.timer = left; r.prepTotal = MP_PREP; }
  r.share = { code: MP.code, site: mpSite() };
  if (MP.online) { mpSend(MP.create); MP.create = null; }   // si no, se manda al conectar
  if (S.screen === 'raid') renderRaidScreen();
}

function mpHostConnect(code) {
  const ws = mpSocket(code, { rol: 'host', n: P.name, ...(P.twitch && P.twitch.avatar ? { a: P.twitch.avatar } : {}) });
  Object.assign(MP, { role: 'host', ws, code, online: false, me: P.name });
  mpHostRemember(code);
  ws.onmessage = e => { try { mpHostMsg(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    if (MP.ws !== ws) return;
    MP.online = false; mpRenderShare();
    setTimeout(() => { if (MP.ws === ws && MP.role === 'host') mpHostConnect(code); }, 2000);   // reconecta solo; la raid sigue en el servidor
  };
  mpRenderShare();
}

/** Quita la raid del servidor (vuelta al mapa). Si ahora no hay conexión, se manda al reconectar. */
function mpDrop() {
  MP.drop = true;          // hasta que el servidor conteste «wait»
  mpSend({ t: 'drop' });
}

/** Vuelve a ser el streamer de la sala `code` (después de recargar la página, por ejemplo). */
function mpReclaim(code) {
  if (MP.role === 'viewer') mpLeave(true);
  if (MP.role === 'host' && MP.code !== code) { toast(T('Estás compartiendo tu raid: ciérrala antes de unirte a otra.'), 'err'); return; }
  MP.drop = false;
  if (MP.ws) { MP.ws.onclose = MP.ws.onmessage = null; try { MP.ws.close(1000); } catch { } }
  mpHostConnect(code);     // el servidor manda la raid que tenga en marcha y mpAdopt la recupera
}

/** El servidor juega una raid de esta sala que este navegador ya no tiene: si es de la campaña actual se recupera;
 *  si es de una campaña que ya no existe (se empezó otra), se para. */
function mpAdopt(m) {
  const st = P.campaign, c = st && st.act === m.act ? ensureCampaign() : null, n = c && c.byId[m.node];
  const local = campRaid();          // el mismo nivel continuado aquí sin la sala: manda la copia del servidor, que va por delante
  if (local && !local.remote && n && local.campaign.node === n.id) S.raids = S.raids.filter(x => x !== local);
  if (!n || n.mapSeed !== m.seed || st.done.includes(n.id) || (st.live && st.live.node !== n.id) || campRaid()) {
    mpDrop();
    toast(T('La raid que seguía en el servidor ya no es de tu campaña: se ha detenido.'));
    return;
  }
  const r = campNewRaid(n);
  mpMirror(r, false);
  r.share = { code: MP.code, site: mpSite() };
  r.resumed = true;
  r.applySnap(m, true);
  r.marks = cleanMarks(m.mk);
  S.raids.push(r);
  openRaid(r.id);
  toast(T`📡 Has recuperado el control de tu raid <b>${esc(MP.code)}</b>.`, 'win');
  if (r.phase === 'result' && r.result && r.onEnd) r.onEnd(r, r.result.win);    // terminó mientras no estabas
}

function mpHostClose() {
  mpSend({ t: 'close' });
  mpHostForget();
  const r = mpRemote();
  mpClose();
  if (r && !r.guest) leaveCampaignRaid();     // el nivel se jugaba en el servidor: se pierde
  toast(T('Has cerrado la sala. Los viewers se han desconectado.'));
}

function mpHostMsg(m) {
  if (m.t === 'welcome') {
    MP.online = true; MP.me = m.name;
    mpHostRemember(MP.code);                                // sigue siendo tuya (renueva la caducidad)
    if (MP.create) { mpSend(MP.create); MP.create = null; }
    else if (MP.drop) mpSend({ t: 'drop' });                // se volvió al mapa sin conexión: el servidor aún la juega
    mpRenderShare(); renderChat();
  } else if (m.t === 'wait') MP.drop = false;               // el servidor ya no tiene raid
  else if (m.t === 'init') {
    const r = mpRemote();
    if (!r) { if (!MP.drop) mpAdopt(m); return; }           // raid del servidor que este navegador había perdido
    if (r.guest) return;
    mpMirror(r, false);
    r.share = { code: MP.code, site: mpSite() };
    r.applySnap(m, true);
    r.marks = cleanMarks(m.mk);
    if (S.screen === 'raid') renderRaidScreen();
  } else if (m.t === 'snap') {
    const r = mpRemote(); if (r && !r.guest) r.applySnap(m);
  } else if (m.t === 'marks') {
    const r = mpRemote(); if (r && !r.guest && !S.sel) r.marks = cleanMarks(m.mk);
  } else if (m.t === 'viewers') {
    MP.nViewers = m.n;
    if (m.joined) { toast(T`📡 <b>${esc(m.joined)}</b> se ha unido a tu raid.`); Juice.sfx('coin'); }
    mpRenderShare();
  } else if (m.t === 'state') campStoreServerState(m);     // copia de la partida para guardarla en el perfil
  else if (m.t === 'placed') mpPlaced(m);
  else if (m.t === 'reward') mpReward(m);
  else if (m.t === 'error') toast(esc(Tx(m.err)), 'err');
  else if (m.t === 'chat' || m.t === 'chatlog') chatMsg(m);
  else if (m.t === 'replaced') {
    const r = mpRemote();
    mpClose();
    if (r && !r.guest) leaveCampaignRaid();
    toast(T('Has abierto esta sala en otra pestaña: aquí se ha cerrado.'), 'err');
  }
}

/** Panel de la raid (streamer): botón para abrirla o el código y el enlace. */
function mpRenderShare() {
  const box = $('rsShare'); if (!box) return;
  const r = curRaid();
  const show = r && r.campaign && !r.guest;
  box.classList.toggle('hidden', !show);
  if (!show) return;
  if (!r.remote || MP.role !== 'host') {
    box.innerHTML = `<button class="btn primary share-open" data-mp="open">${T('📡 Crear código para viewers')}</button>
      <div class="muted small">${T('Tus viewers podrán unirse a esta raid con un código o un enlace y colocar sus personajes.')}</div>`;
    return;
  }
  const n = MP.nViewers;
  box.innerHTML = `
    <div class="share-head"><span>${T('Código de la raid')}</span><span class="share-dot ${MP.online ? 'on' : ''}">${MP.online ? T('en línea') : T('conectando…')}</span></div>
    <div class="share-code" title="${T('Copiar el código')}" data-mp="copy-code">${esc(MP.code)}</div>
    <div class="share-foot"><button class="btn small" data-mp="copy-link" title="${T`Copiar el enlace: ${esc(mpLink(MP.code))}`}">${T('🔗 Enlace')}</button>
      <span title="${T('Viewers conectados')}">👥 <b>${n}</b></span>
      <button class="btn small danger" data-mp="close" title="${T('Cerrar la sala (los viewers se desconectan)')}">${T('✖ Cerrar')}</button></div>`;
}

async function mpCopy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(T`${what} copiado: <b>${esc(text)}</b>`); }
  catch { toast(T('No se pudo copiar: selecciónalo y cópialo a mano.'), 'err'); }
}

/* =====================================================================
   VIEWER
   ===================================================================== */
function mpJoinDialog(code = '') {
  const tw = !!P.twitch;
  $('modalBox').innerHTML = `
    <h2>${T('📡 Unirse a la raid')}</h2>
    <p class="muted">${T('Escribe el código que da el streamer en su directo.')}</p>
    <input id="joinCode" class="code-input" maxlength="5" value="${esc(mpNorm(code))}" placeholder="ABCDE" autocomplete="off" spellcheck="false">
    <div class="join-as">${tw ? `${T`Entrarás como <b>${esc(P.twitch.name)}</b>`} ${TW_GLITCH}`
      : `${T`Entrarás como invitado: <b>${esc(P.name)}</b>`}<div class="tw-or"><span>${T('o con tu cuenta')}</span></div>${twButton(T('Conectar con Twitch'), 'small')}`}</div>
    <div class="join-actions"><button class="btn" data-mp="cancel">${T('Cancelar')}</button><button class="btn primary" data-mp="join">${T('Unirse')}</button></div>`;
  $('modal').classList.remove('hidden');
  const inp = $('joinCode');
  inp.focus(); inp.select();
  inp.addEventListener('input', () => { inp.value = mpNorm(inp.value); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') mpJoinFromDialog(); });
}
function mpJoinFromDialog() {
  const code = mpNorm($('joinCode').value);
  if (code.length !== 5) { toast(T('El código tiene 5 letras o números.'), 'err'); Juice.shake($('joinCode')); return; }
  $('modal').classList.add('hidden');
  mpJoin(code);
}
/** Antes de ir a Twitch a conectarse: recuerda el código para entrar al volver. */
function mpBeforeRedirect() {
  const c = $('joinCode') && !$('modal').classList.contains('hidden') ? mpNorm($('joinCode').value) : MP.role === 'viewer' ? MP.code : '';
  if (c && c.length === 5) sessionStorage.setItem(MP_PENDING, c);
}

function mpJoin(code) {
  code = mpNorm(code);
  if (code === mpHostSaved() && !(MP.role === 'host' && MP.code === code)) { mpReclaim(code); return; }   // es tu propia sala: entras como streamer
  if (MP.role === 'host' && MP.code === code) { const r = campRaid(); if (r) openRaid(r.id); else mpReclaim(code); return; }
  if (MP.role === 'host') { toast(T('Estás compartiendo tu raid: ciérrala antes de unirte a otra.'), 'err'); return; }
  mpLeave(true);
  const ws = mpSocket(code, { rol: 'viewer', n: P.name });
  Object.assign(MP, { role: 'viewer', ws, code, me: P.name, online: false, placing: false });
  history.replaceState(null, '', '?raid=' + code);
  const t = toast(T`Conectando con la raid <b>${esc(code)}</b>…`);
  ws.onopen = () => { MP.online = true; };
  ws.onmessage = e => { try { mpViewerMsg(JSON.parse(e.data), t); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    if (MP.ws !== ws) return;
    const had = !!mpRemote();
    mpLeave(true);
    toast(had ? T('Se ha perdido la conexión con la raid.') : T('No se pudo conectar con el servidor de raids.'), 'err');
  };
}

function mpLeave(quiet = false) {
  const was = MP.role === 'viewer';
  if (was) mpClose();
  const r = S.raids.find(x => x.guest);
  if (r) S.raids = S.raids.filter(x => x !== r);
  if (new URLSearchParams(location.search).has('raid')) history.replaceState(null, '', mpBase());
  if (r && S.current === r.id) { S.current = null; go('menu'); }
  if (was && !quiet) toast(T('Has salido de la raid.'));
}

function mpViewerMsg(m, t0) {
  if (m.t === 'welcome') { MP.me = m.name; renderChat(); }
  else if (m.t === 'nohost') {
    const had = !!mpRemote(), code = MP.code;
    mpLeave(true);
    toast(had ? T('El streamer ha cerrado la raid.') : T`No hay ninguna raid abierta con el código <b>${esc(code || '')}</b>. Revisa el código.`, 'err');
  }
  else if (m.t === 'closed') { mpLeave(true); toast(T('El streamer ha cerrado la raid.'), 'err'); }
  else if (m.t === 'full') { mpLeave(true); toast(T('La raid está llena.'), 'err'); }
  else if (m.t === 'init') {
    const old = mpRemote(); if (old) S.raids = S.raids.filter(x => x !== old);
    const r = new Raid({ id: 'sala', captain: m.host, difficulty: m.diff, maxPlayers: m.max,
      campaign: { node: null, act: m.act, mapSeed: m.seed, enemies: [], npc: [0, 0], title: mpTitle(m.title), kind: m.kind, bonus: m.bonus } });
    mpMirror(r, true);
    r.code = MP.code; r.onEnd = onRaidEnd;
    r.applySnap(m, true);
    r.marks = cleanMarks(m.mk);
    S.raids.push(r);
    if (t0 && t0.remove) t0.remove();
    if (!old) toast(T`📡 ¡Te has unido a la raid de <b>${esc(m.host)}</b>! Coloca tus personajes en la zona azul.`, 'win');
    else toast(T`📡 ${esc(m.host)} ha empezado otra raid: <b>${esc(mpTitle(m.title))}</b>.`, 'win');
    openRaid('sala');
  }
  else if (m.t === 'snap') { const r = mpRemote(); if (r) { r.waiting = false; r.applySnap(m); } }
  else if (m.t === 'marks') { const r = mpRemote(); if (r) r.marks = cleanMarks(m.mk); }
  else if (m.t === 'wait') {
    const r = mpRemote();
    if (r) r.waiting = true;
    else toast(T`📡 Conectado con <b>${esc(m.host)}</b>. Espera a que empiece una raid…`);
  }
  else if (m.t === 'placed') mpPlaced(m);
  else if (m.t === 'reward') mpReward(m);
  else if (m.t === 'chat' || m.t === 'chatlog') chatMsg(m);
}
/** Recompensa que da el servidor de la sala (con cuenta): ya está en el perfil del servidor, aquí solo se enseña. */
function mpReward(m) {
  if (typeof cloudOn !== 'function' || !cloudOn() || !m.out) return;
  cloudRefresh().then(() => showRaidReward(m.host || '', m.out, MP.role !== 'host'));   // el streamer abre su cofre al volver al mapa
}

/* ---------------- chat de la raid ---------------- */
// Pasa por el servidor de la sala: lo ven el streamer y todos los viewers conectados con ese código.
const CHAT = { list: [], max: 100, lastSent: 0 };
const chatOnline = () => !!(MP.ws && MP.ws.readyState === 1 && MP.code);
function chatClear() { CHAT.list = []; renderChat(); }
function chatMsg(m) {
  if (m.t === 'chatlog') CHAT.list = (m.list || []).slice(-CHAT.max);
  else { CHAT.list.push(m.m); if (CHAT.list.length > CHAT.max) CHAT.list.shift(); }
  renderChat();
}
function renderChat() {
  const log = $('chatLog'); if (!log) return;
  const on = chatOnline();
  $('chatInput').disabled = $('chatSend').disabled = !on;
  $('chatInput').placeholder = on ? T('Escribe un mensaje…') : T('Sin conexión');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.innerHTML = CHAT.list.length ? CHAT.list.map(c =>
    `<div class="chat-msg ${c.host ? 'host' : ''} ${c.from === MP.me ? 'me' : ''}"><b>${c.host ? '★ ' : ''}${esc(c.from)}</b>: ${esc(c.text)}</div>`).join('')
    : `<div class="chat-empty">${on ? T('Aún no hay mensajes. ¡Saluda!')
      : MP.role === 'viewer' ? T('Conectando con la raid…') : T('Crea un código para viewers y podrás chatear con ellos aquí.')}</div>`;
  if (atEnd) log.scrollTop = log.scrollHeight;
}
$('chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = $('chatInput'), text = inp.value.trim();
  if (!text || !chatOnline()) return;
  if (Date.now() - CHAT.lastSent < 1000) { toast(T('Espera un segundo entre mensajes.'), 'err'); return; }
  CHAT.lastSent = Date.now();
  mpSend({ t: 'chat', text: text.slice(0, 200) });
  inp.value = '';
});

/* ---------------- colocar unidades (streamer y viewers) ---------------- */
/** Pide al servidor colocar una unidad: él decide (cupo, zona, fase). */
function mpPlace(x, y) {
  const r = mpRemote(); if (!r) return;
  const c = P.chars[S.pick];
  const epic = S.epic && !(!r.guest && !campCaptainPlaced(r));    // el Capitán del streamer no es épico
  MP.placing = true;
  setTimeout(() => { MP.placing = false; }, 3000);          // por si se pierde la respuesta
  mpSend({ t: 'place', type: S.pick, level: c.level, spec: c.spec, epic, x, y });
}

function mpPlaced(m) {
  MP.placing = false;
  // enfriamiento: lo dice el servidor (con cuenta lo lleva él; sin cuenta, este navegador)
  if (TYPES[m.type] && m.cd > 0) { P.cd = { ...(P.cd || {}), [m.type]: Date.now() + m.cd }; cloudWriteLocal(); }
  if (!m.ok && m.cd > 0 && TYPES[m.type]) { cooldownToast(m.type); if (S.screen === 'raid') renderRaidScreen(); return; }
  if (!m.ok) { toast(esc(m.err ? Tx(m.err) : T('No se pudo colocar la unidad.')), 'err'); return; }
  if (m.epic && !m.again) {
    S.epic = false;
    if (typeof m.potions === 'number') { P.potions = m.potions; cloudWriteLocal(); }   // con cuenta las cobró el servidor
    else econDo('epic');
  }
  if (S.screen === 'raid') renderRaidScreen();
  $('rsStatus').classList.remove('flash'); void $('rsStatus').offsetWidth; $('rsStatus').classList.add('flash');
}

/* =====================================================================
   LOBBY: raids abiertas de todos los streamers (GET /salas del servidor)
   ===================================================================== */
const MP_LIST = { items: null, at: 0, error: false, timer: null, loading: false };
const mpListUrl = () => MP_SERVER.replace(/^ws/, 'http') + '/salas';

async function mpFetchList() {
  if (MP_LIST.loading) return;
  MP_LIST.loading = true;
  try {
    const r = await fetch(mpListUrl(), { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    MP_LIST.items = await r.json(); MP_LIST.error = false;
  } catch { MP_LIST.error = true; }
  MP_LIST.at = performance.now(); MP_LIST.loading = false;
  if (S.screen === 'lobby') mpRenderLobby();
}
// mientras se ve el lobby, la lista se refresca cada 5 s
setInterval(() => { if (S.screen === 'lobby' && !document.hidden) mpFetchList(); }, 5000);

const mpLeft = e => Math.max(0, e.left - (performance.now() - MP_LIST.at) / 1000);

function mpRenderLobby() {
  if (!MP_LIST.loading && (!MP_LIST.items || performance.now() - MP_LIST.at > 3000)) mpFetchList();   // al entrar, lista fresca
  const items = MP_LIST.items || [];
  if (!items.length) {
    $('raidList').innerHTML = `<div class="lobby-empty status-box">
      <h3>${!MP_LIST.items ? (MP_LIST.error ? T('No se pudo cargar la lista de raids') : T('Buscando raids abiertas…')) : T('No hay raids abiertas ahora mismo')}</h3>
      <p>${T('Las raids las crean los streamers en su directo. Cuando alguno abra una, aparecerá aquí; también puedes entrar con su <b>código</b> o su <b>enlace</b>.')}</p>
      <button class="btn primary" data-mp="join-dialog"><img class="ico px" src="assets/ui/espacio_raid.png" width="32" height="32" alt=""> ${T('Unirse con un código')}</button>
      <p class="muted small">${T('¿Eres streamer? Entra en <b>Campaña</b>, elige un nivel y pulsa <b>📡 Crear código para viewers</b>.')}</p>
    </div>`;
    return;
  }
  $('raidList').innerHTML = items.map(e => {
    const hosting = MP.role === 'host' && MP.code === e.code, inside = MP.role === 'viewer' && MP.code === e.code;
    const mine = hosting || (MP.role !== 'host' && e.code === mpHostSaved());     // tu sala, aunque hayas recargado la página
    const action = hosting && campRaid() ? `<button class="btn primary" data-open-own="1">${T('Ver tu raid')}</button>`
      : mine ? `<button class="btn primary" data-reclaim="${esc(e.code)}">${T('Recuperar tu raid')}</button>`
      : inside ? `<button class="btn primary" data-open-sala="1">${T('Volver a la raid')}</button>`
      : `<button class="btn primary" data-joincode="${esc(e.code)}">${e.phase === 'prep' ? T('Unirse') : T('Ver la batalla')}</button>`;
    return `<div class="raidcard ${mine || inside ? 'joined' : ''}" data-code="${esc(e.code)}">
      <div class="rc-head"><b>${esc(e.host)}</b><span class="diff">${'★'.repeat(Math.min(5, Math.ceil(e.diff / 2)))} ${T`nv.${e.diff}`}</span></div>
      <div class="rc-cap">${e.avatar ? `<img class="rc-avatar" src="${esc(e.avatar)}" alt="" referrerpolicy="no-referrer">` : portrait('guerrero', 48)}<div>
        <div class="phase ${e.phase}">${PHASE[e.phase] || e.phase}${e.phase === 'prep' ? ` · <span class="rc-time">${fmtTime(mpLeft(e))}</span>` : ''}</div>
        <div class="muted small">🗺 ${esc(mpTitle(e.title))} · ${T`acto ${e.act} · código <b>${esc(e.code)}</b>`}</div>
        <div class="muted">👥 ${e.viewers === 1 ? T`${e.viewers} viewer` : T`${e.viewers} viewers`} · ${T`${e.players}/${e.max + 1} jugadores`}${mine ? ` · <b class="gold">${T('es tu raid')}</b>` : ''}</div>
      </div></div>
      <div class="rc-actions">${action}</div>
    </div>`;
  }).join('');
}
function mpTickLobby() {
  for (const card of document.querySelectorAll('.raidcard[data-code]')) {
    const e = (MP_LIST.items || []).find(x => x.code === card.dataset.code), t = card.querySelector('.rc-time');
    if (e && t) t.textContent = fmtTime(mpLeft(e));
  }
}
$('raidList').addEventListener('click', e => {
  const j = e.target.closest('[data-joincode]');
  if (j) { Juice.sfx('buff'); mpJoin(j.dataset.joincode); }
  if (e.target.closest('[data-open-own]')) { const r = campRaid(); if (r) openRaid(r.id); else mpReclaim(MP.code); }
  const rc = e.target.closest('[data-reclaim]'); if (rc) mpReclaim(rc.dataset.reclaim);
  if (e.target.closest('[data-open-sala]')) { if (mpRemote()) openRaid('sala'); }
});

/* ---------------- interfaz ---------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mp]'); if (!b) return;
  const a = b.dataset.mp;
  if (a === 'join-dialog') mpJoinDialog();
  else if (a === 'join') mpJoinFromDialog();
  else if (a === 'cancel') closeModal();
  else if (a === 'open') mpHostOpen();
  else if (a === 'close') { if (confirm(T('¿Cerrar la sala? Los viewers se desconectarán y este nivel se perderá.'))) mpHostClose(); }
  else if (a === 'copy-code') mpCopy(MP.code, T('Código'));
  else if (a === 'copy-link') mpCopy(mpLink(MP.code), T('Enlace'));
  else if (a === 'select') b.select();
});

/** Al arrancar: ¿venimos de un enlace ?raid=CÓDIGO o de conectarnos con Twitch a mitad de unirnos? */
async function mpBoot() {
  if (typeof twitchReady !== 'undefined') await twitchReady.catch(() => {});
  const pending = sessionStorage.getItem(MP_PENDING);
  sessionStorage.removeItem(MP_PENDING);
  const fromLink = mpNorm(new URLSearchParams(location.search).get('raid'));
  // ¿eras el streamer de una sala que sigue jugando una raid (recargaste la página o se cerró la pestaña)? La recuperas.
  const own = mpHostSaved();
  if (own && !pending && (!fromLink || fromLink === own)) {
    await mpFetchList();
    if ((MP_LIST.items || []).some(e => e.code === own)) { mpReclaim(own); return; }
    if (MP_LIST.items) mpHostForget();       // la sala ya no tiene raid
  }
  if (pending) mpJoin(pending);
  else if (fromLink.length === 5) mpJoinDialog(fromLink);
}
