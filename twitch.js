'use strict';
/* =========================================================
   RaidOnStream — conexión con Twitch.
   OAuth 2.0 "implicit grant" (no hace falta servidor): el botón lleva a la página
   oficial de Twitch, Twitch vuelve a esta misma URL con un token en el #hash y con él
   leemos el usuario (Helix /users). El nombre de Twitch pasa a ser el nombre del jugador.

   Configuración: crea una aplicación en https://dev.twitch.tv/console/apps
   (tipo de cliente "Público", URL de redirección OAuth = la dirección del juego,
   p. ej. http://localhost:8125/) y pega su Client ID aquí abajo. El Client ID es
   público: no es una contraseña.
   ========================================================= */
const TWITCH = {
  clientId: '66nan9vqucsabjrcxzwq57q24yaf4q',   // aplicación "RaidOnStream" en dev.twitch.tv (redirección http://localhost:8125/)
  scopes: [],              // solo identidad pública: no pedimos ningún permiso extra
};
const TW_TOKEN_KEY = 'ros_twitch_token';
const TW_STATE_KEY = 'ros_twitch_state';

// Glitch oficial de Twitch (sin modificar: colores y forma según las normas de marca de Twitch)
const TW_GLITCH = `<svg class="tw-glitch" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/></svg>`;

// siempre la misma dirección (".../index.html" -> ".../"): debe coincidir con una URL registrada en Twitch
const twitchRedirect = () => location.origin + location.pathname.replace(/index\.html$/, '');
const twToken = () => localStorage.getItem(TW_TOKEN_KEY);

function twitchLogin() {
  if (!TWITCH.clientId) {
    toast(T('Falta el <b>Client ID</b> de Twitch: pégalo en <code>twitch.js</code> (los pasos están en el README).'), 'err');
    return;
  }
  const state = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
  sessionStorage.setItem(TW_STATE_KEY, state);
  if (typeof mpBeforeRedirect === 'function') mpBeforeRedirect();   // si estaba uniéndose a una raid, entra al volver
  Juice.sfx('whoosh');
  location.assign(twitchAuthUrl(state));
}
const twitchAuthUrl = state => 'https://id.twitch.tv/oauth2/authorize?' + new URLSearchParams({
  response_type: 'token', client_id: TWITCH.clientId, redirect_uri: twitchRedirect(),
  scope: TWITCH.scopes.join(' '), state,
});

async function twitchUser(token) {
  const r = await fetch('https://api.twitch.tv/helix/users', {
    headers: { Authorization: 'Bearer ' + token, 'Client-Id': TWITCH.clientId },
  });
  if (!r.ok) throw new Error('Helix ' + r.status);
  const u = (await r.json()).data?.[0];
  if (!u) throw new Error('sin usuario');
  return u;
}

/** Twitch pide comprobar el token al arrancar y cada hora. */
async function twitchValidate(token) {
  try {
    const r = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: 'OAuth ' + token } });
    return r.ok ? r.json() : null;
  } catch { return undefined; }            // sin conexión: no lo damos por caducado
}

function twitchApply(u) {
  P.twitch = { id: u.id, login: u.login, name: u.display_name || u.login, avatar: u.profile_image_url };
  P.name = P.twitch.name.slice(0, 20);
  persist();
  if (typeof cloudLogin === 'function') cloudLogin({ twitch: twToken() });   // perfil guardado en el servidor (nube.js)
  renderTwitch();
  if (S.screen === 'menu') renderMenu();
}

function twitchLogout() {
  if (typeof cloudLogout === 'function') cloudLogout();       // sube lo que falte y vuelve a un perfil de invitado
  const t = twToken();
  if (t && TWITCH.clientId) {
    fetch('https://id.twitch.tv/oauth2/revoke', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: TWITCH.clientId, token: t }),
    }).catch(() => {});
  }
  localStorage.removeItem(TW_TOKEN_KEY);
  P.twitch = null; persist();
  renderTwitch();
  if (S.screen === 'menu') renderMenu();
  toast(T('Has desconectado tu cuenta de Twitch.'));
}

/** Vuelta desde Twitch: el token llega en el #hash, los errores en la ?query. */
async function twitchCallback() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  if (!hash.has('access_token') && !query.has('error')) return false;
  history.replaceState(null, '', twitchRedirect());          // el token no se queda en la barra de direcciones
  const expected = sessionStorage.getItem(TW_STATE_KEY);
  sessionStorage.removeItem(TW_STATE_KEY);
  if (query.has('error')) {
    const why = query.get('error') === 'access_denied' ? T('has cancelado la conexión') : (query.get('error_description') || query.get('error'));
    toast(T`Twitch: no se ha conectado (${esc(why)}).`, 'err');
    return true;
  }
  if (!expected || hash.get('state') !== expected) { toast(T('Twitch: la respuesta no es válida, vuelve a intentarlo.'), 'err'); return true; }
  const token = hash.get('access_token');
  try {
    const u = await twitchUser(token);
    localStorage.setItem(TW_TOKEN_KEY, token);
    twitchApply(u);
    const t = toast(`<span class="tw-ok">${TW_GLITCH}</span> ${T`¡Conectado como <b>${esc(P.twitch.name)}</b>!`}`, 'win');
    t.classList.add('tw-toast');
  } catch (e) {
    toast(T`Twitch: no se pudo leer tu usuario (${esc(Tx(e.message))}).`, 'err');
  }
  return true;
}

async function twitchCheck() {
  const t = twToken();
  if (!t) return;
  if (!P.twitch) {                           // hay sesión de Twitch pero el perfil no la tiene (p. ej. perfil reiniciado): se recupera
    try { twitchApply(await twitchUser(t)); } catch { localStorage.removeItem(TW_TOKEN_KEY); }
    return;
  }
  const v = await twitchValidate(t);
  if (v === null) {                          // caducado o revocado
    if (typeof cloudLogout === 'function') cloudLogout();
    localStorage.removeItem(TW_TOKEN_KEY);
    P.twitch = null; persist(); renderTwitch();
    if (S.screen === 'menu') renderMenu();
    toast(T('Tu sesión de Twitch ha caducado. Vuelve a conectarte.'), 'err');
  }
}

// ---------- interfaz ----------
const twButton = (label = T('Conectar con Twitch'), cls = '') =>
  `<button class="tw-btn ${cls}" data-tw="login" type="button">${TW_GLITCH}<span>${label}</span></button>`;

function renderTwitch() {
  const on = !!P.twitch;
  // barra superior
  $('twitchChip').innerHTML = on
    ? `<button class="tw-chip" data-tw="menu" type="button" title="${T`Conectado con Twitch como ${esc(P.twitch.login)}`}">
         <img src="${esc(P.twitch.avatar)}" alt="" referrerpolicy="no-referrer"><span>${esc(P.twitch.name)}</span>${TW_GLITCH}</button>`
    : twButton(T('Conectar'), 'small');
  // menú principal
  $('twitchBox').innerHTML = on
    ? `<div class="tw-profile">
         <img class="tw-avatar" src="${esc(P.twitch.avatar)}" alt="" referrerpolicy="no-referrer">
         <div><div class="tw-name">${esc(P.twitch.name)}</div>
           <div class="tw-sub">${TW_GLITCH} ${T('Conectado con Twitch')}</div></div>
         <button class="tw-out" data-tw="logout" type="button">${T('Desconectar')}</button>
       </div>`
    : `${twButton(T('Conectar con Twitch'), 'big')}
       <div class="tw-or"><span>${T('o juega como invitado')}</span></div>`;
  $('guestName').classList.toggle('hidden', on);
  // sin cuenta de Twitch no se muestran monedas, llaves, pociones ni raids (solo el botón de sonido)
  document.querySelector('.wallet').classList.toggle('guest', !on);
  $('menuStats').classList.toggle('hidden', !on);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-tw]'); if (!b) return;
  const a = b.dataset.tw;
  if (a === 'login') twitchLogin();
  else if (a === 'logout') twitchLogout();
  else if (a === 'menu') go('menu');
});

const twitchReady = (async function twitchInit() {
  renderTwitch();
  const back = await twitchCallback();
  if (!back) await twitchCheck();
  setInterval(twitchCheck, 60 * 60 * 1000);
})();
