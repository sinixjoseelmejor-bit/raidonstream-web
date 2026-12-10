'use strict';
/* =========================================================
   RaidOnStream — perfil guardado en el servidor (servidor/src/cuentas.js). Solo con cuenta de Twitch.

   · La economía (ECON_FIELDS en economia.js: monedas, llaves, pociones, cartas, niveles, espacios, cofres)
     la decide SOLO el servidor: el navegador pide cada acción con cloudAct (econDo en app.js) y copia
     el resultado. Editar el perfil del navegador no sirve de nada: el servidor no lo lee.
   · Lo demás (nombre, avance de la campaña, datos de Twitch) lo guarda el navegador: cada cambio
     (persist) se sube a los pocos segundos y, al cerrar la pestaña, al momento.
   · Al conectarse: si la cuenta ya tiene perfil, se usa ese (en cualquier navegador). Si no, se sube el
     de este navegador (el servidor pone topes) y desde entonces manda el servidor.
   · Las compras y las recompensas de las salas las da el servidor; los avisos (notices) llegan al cargar.
   · P.cloud = { id, dirty }: la cuenta y si hay cambios de nombre o campaña sin subir.
   · La partida a medias (P.campaign.live) no se sube: pesa mucho y solo sirve en este navegador.
   ========================================================= */
const CLOUD_URL = MP_SERVER.replace(/^ws/, 'http');
const CLOUD_KEY = 'ros_cloud_session';
const CLOUD_DELAY = 3000;             // ms desde el último cambio hasta subirlo
const CLOUD = { session: null, busy: null, timer: null, saving: false, gen: 0, retry: 0 };

const cloudOn = () => !!(CLOUD.session && P.cloud && P.cloud.id === CLOUD.session.id);
const cloudToken = () => (cloudOn() ? CLOUD.session.token : null);

function cloudReadSession() {
  try { const s = JSON.parse(localStorage.getItem(CLOUD_KEY)); return s && s.token && s.id ? s : null; } catch { return null; }
}
const sessionExp = s => Number(String(s.token).split('.')[1]) || 0;

async function cloudApi(method, path, body, keepalive = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (CLOUD.session) headers.Authorization = 'Bearer ' + CLOUD.session.token;
  const r = await fetch(CLOUD_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined, keepalive, cache: 'no-store' });
  let data = null; try { data = await r.json(); } catch { }
  return { status: r.status, data: data || {} };
}

/** Lo que se sube: el perfil sin P.cloud ni la partida a medias. */
function cloudCopy() {
  const { cloud, ...rest } = P;
  if (rest.campaign && rest.campaign.live) { const { live, ...c } = rest.campaign; rest.campaign = c; }
  return rest;
}
/** Guarda en el navegador sin marcar cambios para subir. */
function cloudWriteLocal() { localStorage.setItem(SAVE_KEY, JSON.stringify(P)); renderWallet(); }
function fillChars(p) { for (const t in TYPES) p.chars[t] ||= { level: 1, cards: 0, spec: null }; return p; }

/** Enfriamientos: los del servidor (raids online) y los de este navegador (campaña), el más largo de cada personaje. */
function mergeCooldowns(a, b) {
  const out = {}, now = Date.now();
  for (const src of [a, b]) for (const [k, v] of Object.entries(src || {})) if (TYPES[k] && v > now) out[k] = Math.max(out[k] || 0, v);
  return out;
}
/** Copia la economía del servidor en el perfil local. */
function cloudMerge(profile) {
  if (!profile) return;
  fillChars(profile);
  for (const k of ECON_FIELDS) P[k] = profile[k];
  P.cd = mergeCooldowns(P.cd, profile.cd);
  cloudWriteLocal();
}
/** Usa el perfil del servidor entero. Conserva la partida a medias de este navegador si es de la misma campaña. */
function cloudAdopt(profile) {
  const keep = P.campaign && profile.campaign && P.campaign.seed === profile.campaign.seed && P.campaign.act === profile.campaign.act
    ? P.campaign.live : null;
  const p = fillChars(profile);
  if (keep) p.campaign.live = keep;
  if (!p.twitch && P.twitch) p.twitch = P.twitch;
  p.cd = mergeCooldowns(P.cd, profile.cd);
  p.cloud = { id: CLOUD.session.id, dirty: false };
  P = p;
  cloudWriteLocal();
  cloudRedraw();
}
function cloudRedraw() {
  if (typeof renderTwitch === 'function') renderTwitch();
  if (S.screen !== 'raid') go(S.screen, true);
}
/** Vuelve a leer el perfil del servidor (p. ej. tras una recompensa de una sala). */
async function cloudRefresh() {
  if (!cloudOn()) return;
  try {
    const r = await cloudApi('GET', '/perfil');
    if (r.status === 200 && r.data.profile) { cloudMerge(r.data.profile); cloudNotices(r.data.notices); }
  } catch { }
}

/** Avisos del servidor (compras, regalos): lo dado ya está en el perfil, aquí solo se cuenta. */
function cloudNotices(list) {
  for (const n of list || []) {
    const parts = Object.entries(n.give || {}).filter(([k]) => k !== 'slots').map(([k, v]) => `+${v} ${k === 'coins' ? '🪙' : k === 'keys' ? '🔑' : '🧪'}`);
    if (parts.length) toast(T`Has recibido ${parts.join(' ')}`, 'win');
    if (n.give && n.give.slots) setTimeout(() => {
      Juice.sfx('levelUp'); Juice.confetti(70);
      Juice.banner(T`¡${P.slots} raids a la vez!`, T('Nuevo espacio de raid desbloqueado'), 'gold', ico('espacio_raid', 144));
    }, 400);
  }
  if (list && list.length) Juice.sfx('buy');
}

/** Pide una acción de la economía al servidor (la llama econDo). */
async function cloudAct(a, args) {
  try {
    const r = await cloudApi('POST', '/accion', { a, args });
    if (r.data.profile) cloudMerge(r.data.profile);
    if (r.status === 200) return r.data.out;
    if (r.status === 401) { localStorage.removeItem(CLOUD_KEY); CLOUD.session = null; if (twToken()) cloudLogin({ twitch: twToken() }); }
    return { err: r.data.err || 'Sin conexión con el servidor.' };
  } catch { return { err: 'Sin conexión con el servidor.' }; }
}

/** Conecta con la cuenta (cred: { twitch: token } o, solo en local, { dev: nombre }) y carga el perfil. */
function cloudLogin(cred) {
  if (CLOUD.busy) return CLOUD.busy;
  CLOUD.busy = (async () => {
    try {
      const want = cred.dev ? 'dev:' + cred.dev : P.twitch ? 'tw:' + P.twitch.id : null;
      let s = cloudReadSession();
      if (!s || (want && s.id !== want) || sessionExp(s) < Date.now() + 864e5) {
        CLOUD.session = null;
        const r = await cloudApi('POST', '/cuenta/entrar', cred);
        if (r.status !== 200) throw new Error(r.data.err || 'HTTP ' + r.status);
        s = { token: r.data.token, id: r.data.id };
        localStorage.setItem(CLOUD_KEY, JSON.stringify(s));
      }
      CLOUD.session = s;
      await cloudPull();
      CLOUD.retry = 0;
    } catch (e) {
      console.warn('[nube] sin conexión con el servidor:', e.message);
      CLOUD.retry = Math.min(CLOUD.retry + 1, 6);
      setTimeout(() => { if (!cloudOn() && (P.twitch || cred.dev)) cloudLogin(cred.dev ? cred : { twitch: twToken() }); }, 5000 * 2 ** CLOUD.retry);
    } finally { CLOUD.busy = null; }
  })();
  return CLOUD.busy;
}

async function cloudPull() {
  const r = await cloudApi('GET', '/perfil');
  if (r.status === 401) { localStorage.removeItem(CLOUD_KEY); CLOUD.session = null; throw new Error('sesión caducada'); }
  if (r.status !== 200) throw new Error(r.data.err || 'HTTP ' + r.status);
  const { profile, notices } = r.data, id = CLOUD.session.id;
  const mine = P.cloud && P.cloud.id === id;
  if (!profile) {
    // cuenta sin perfil: se sube el de este navegador (si no es de otra cuenta), con los topes del servidor
    if (P.cloud && !mine) { const tw = P.twitch; P = newProfile(); if (tw) { P.twitch = tw; P.name = tw.name.slice(0, 20); } }
    P.cloud = { id, dirty: false };
    const up = await cloudApi('PUT', '/perfil', { profile: cloudCopy(), import: true });
    if (up.status !== 200) throw new Error(up.data.err || 'HTTP ' + up.status);
    cloudAdopt(up.data.profile);
    toast(T('Tu progreso se guarda ahora en tu cuenta.'), 'win');
  } else if (mine && P.cloud.dirty) {
    cloudMerge(profile);                                // nombre o campaña sin subir: se suben ahora
    await cloudSave();
  } else cloudAdopt(profile);
  cloudNotices(notices);
  if ((P.chests || []).length) setTimeout(openPendingChests, 1500);    // cofres ganados que no se llegaron a abrir
}

/** Lo llama persist(): hay cambios de nombre o campaña, se suben en unos segundos. */
function cloudDirty() {
  if (!cloudOn()) return;
  P.cloud.dirty = true; CLOUD.gen++;
  clearTimeout(CLOUD.timer);
  CLOUD.timer = setTimeout(cloudSave, CLOUD_DELAY);
}

async function cloudSave(keepalive = false) {
  if (!cloudOn() || !P.cloud.dirty) return;
  if (CLOUD.saving && !keepalive) { clearTimeout(CLOUD.timer); CLOUD.timer = setTimeout(cloudSave, 1000); return; }
  CLOUD.saving = true;
  const gen = CLOUD.gen;
  try {
    const r = await cloudApi('PUT', '/perfil', { profile: cloudCopy() }, keepalive);
    if (!cloudOn()) return;
    if (r.status === 200) {
      if (CLOUD.gen === gen) P.cloud.dirty = false;
      cloudMerge(r.data.profile);
    } else if (r.status === 401) {
      localStorage.removeItem(CLOUD_KEY); CLOUD.session = null;
      if (twToken()) cloudLogin({ twitch: twToken() });
    } else throw new Error(r.data.err || 'HTTP ' + r.status);
  } catch (e) {
    console.warn('[nube] no se pudo guardar:', e.message);
    clearTimeout(CLOUD.timer); CLOUD.timer = setTimeout(cloudSave, 30000);
  } finally { CLOUD.saving = false; }
}

/** «Borrar progreso» con cuenta: se borra en el servidor y se empieza de cero. */
async function cloudReset() {
  const r = await cloudApi('DELETE', '/perfil');
  if (r.status !== 200) { toast(T('Sin conexión con el servidor.'), 'err'); return; }
  const tw = P.twitch, id = P.cloud.id;
  P = newProfile(); if (tw) { P.twitch = tw; P.name = tw.name.slice(0, 20); }
  P.cloud = { id, dirty: false };
  const up = await cloudApi('PUT', '/perfil', { profile: cloudCopy(), import: true });
  if (up.status === 200) cloudAdopt(up.data.profile); else cloudWriteLocal();
}

/** Al desconectar Twitch: se sube lo que falte y el navegador vuelve a un perfil de invitado. */
function cloudLogout() {
  if (cloudOn() && P.cloud.dirty) cloudSave(true);
  clearTimeout(CLOUD.timer);
  CLOUD.session = null;
  localStorage.removeItem(CLOUD_KEY);
  if (P.cloud) { P = newProfile(); cloudWriteLocal(); cloudRedraw(); }
}

// al cerrar o esconder la pestaña: se sube ya (keepalive deja terminar la petición)
addEventListener('pagehide', () => cloudSave(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') cloudSave(true); });

// al arrancar, si ya hay sesión de Twitch
twitchReady.then(() => { if (twToken() && P.twitch) cloudLogin({ twitch: twToken() }); }).catch(() => {});
