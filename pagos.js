'use strict';
/* =========================================================
   RaidOnStream — compras con dinero real (micropagos)
   Pasarela: Stripe Checkout (servidor/src/pagos.js). PAY.enabled = false vuelve a «Aún no disponible».
     1. startPayment(pack) pide al servidor una sesión de pago (POST /pago/sesion) y va a la página de Stripe.
     2. El webhook de Stripe, en el servidor, entrega el pack con grantTo() (servidor/src/cuentas.js): llega a la
        bandeja de la cuenta y nube.js lo suma al perfil. El navegador nunca se da nada a sí mismo.
     3. Al volver (?pago=ok), payReturn() vuelve a leer el perfil.
   El precio que se cobra es el de PACKS en servidor/src/pagos.js: si cambias uno aquí, cámbialo también allí.
   Comprar exige cuenta de Twitch: el perfil tiene que estar en el servidor para no perder lo comprado.
   Los precios son provisionales.
   ========================================================= */
const PAY = {
  enabled: true,
  currency: 'EUR',
  packs: [
    /* Ningún pack baja de 1,99 €: la comisión de Stripe (~1,5 % + 0,25 €) se come el 27 % de 0,99 € y el 14 % de 1,99 €.
       Base: 1,99 € = 200 monedas = 8 llaves (lo mismo que cuestan 8 llaves en la tienda de monedas). Los packs grandes regalan más. */
    // Monedas de oro
    { id: 'coins200',  kind: 'coins', icon: 'moneda',         give: { coins: 200 },  price: 1.99 },
    { id: 'coins550',  kind: 'coins', icon: 'moneda_mano',    give: { coins: 550 },  price: 4.99,  tag: T('+10 % gratis') },
    { id: 'coins1200', kind: 'coins', icon: 'monedas_pila',   give: { coins: 1200 }, price: 9.99,  tag: T('+20 % gratis') },
    { id: 'coins2600', kind: 'coins', icon: 'monedas_pila',   give: { coins: 2600 }, price: 19.99, tag: T('+30 % gratis') },
    // Llaves del cofre de mazmorra (8 llaves = 1 cofre)
    { id: 'keys8',     kind: 'keys',  icon: 'llave',          give: { keys: 8 },     price: 1.99 },
    { id: 'keys24',    kind: 'keys',  icon: 'llaves_manojo',  give: { keys: 24 },    price: 4.99,  tag: T('+20 % gratis') },
    { id: 'keys56',    kind: 'keys',  icon: 'llaves_manojo',  give: { keys: 56 },    price: 9.99,  tag: T('+40 % gratis') },
    { id: 'keys120',   kind: 'keys',  icon: 'cofre_mazmorra', give: { keys: 120 },   price: 19.99, tag: T('El mejor precio') },
    // Espacios de raid: el 4.º y el 5.º (se compran en orden; se enseñan en «Llaves, pociones y espacios»)
    { id: 'slot4',     kind: 'slot',  icon: 'espacio_raid',   give: { slots: 1 },    price: 2.99,  slot: 4 },
    { id: 'slot5',     kind: 'slot',  icon: 'espacio_raid',   give: { slots: 1 },    price: 4.99,  slot: 5 },
  ],
};

const fmtPrice = v => new Intl.NumberFormat(LANG, { style: 'currency', currency: PAY.currency }).format(v);
function packName(p) {
  if (p.kind === 'coins') return T`${p.give.coins} monedas de oro`;
  if (p.kind === 'slot') return T`Espacio de raid ${p.slot}`;
  const n = p.give.keys / CHESTS.mazmorra.keys;
  return n === 1 ? T`${p.give.keys} llaves · 1 cofre de mazmorra` : T`${p.give.keys} llaves · ${n} cofres de mazmorra`;
}

/** Tarjetas de los packs en la Tienda. */
function renderPremiumShop() {
  const el = $('shopPremium'); if (!el) return;
  el.innerHTML = PAY.packs.filter(p => p.kind !== 'slot').map(p => `
    <div class="shopcard premium">${p.tag ? `<span class="pack-tag">${p.tag}</span>` : ''}
      <div class="big-icon">${ico(p.icon, 96)}</div><h3>${packName(p)}</h3>
      <button class="btn primary" data-pack="${p.id}">${fmtPrice(p.price)}</button></div>`).join('');
  $('shopLegal').innerHTML = legalLinks();
  $('menuLegal').innerHTML = legalLinks();
}
$('menuLegal').innerHTML = legalLinks();
$('shopPremium').addEventListener('click', e => {
  const b = e.target.closest('[data-pack]'); if (!b) return;
  S.pack = b.dataset.pack; go('pago');
});

/** Página de pago. Sin pasarela: «Aún no disponible». */
function renderCheckout() {
  const p = PAY.packs.find(x => x.id === S.pack) || PAY.packs[0];
  $('payBox').innerHTML = `
    <div class="big-icon">${ico(p.icon, 128)}</div>
    <h3>${packName(p)}</h3>
    <div class="pay-price">${fmtPrice(p.price)}</div>
    <div class="muted small">${T('IVA incluido')}</div>
    ${PAY.enabled && !cloudOn()
      ? `<div class="pay-soon">${T('Conecta tu cuenta de Twitch para comprar')}</div>
         <p class="muted">${T('Lo que compres se guarda en tu cuenta y no se pierde aunque cambies de navegador.')}</p>${twButton(T('Conectar con Twitch'))}`
      : PAY.enabled
      ? `<label class="check pay-check"><input type="checkbox" id="payTerms"> <span>${T`He leído y acepto las ${legalLink('cgv', T('condiciones de venta'))} y la ${legalLink('remboursement', T('política de reembolsos'))}.`}</span></label>
         <label class="check pay-check"><input type="checkbox" id="payWaive"> <span>${p.kind === 'slot'
           ? T('Pido la entrega inmediata y acepto perder mi derecho de desistimiento en cuanto se active el espacio de raid.')
           : T('Pido la entrega inmediata y acepto perder mi derecho de desistimiento en cuanto se abonen las monedas o llaves.')}</span></label>
         <p class="muted small">${T('Si eres menor de edad, pide permiso a tu padre, madre o tutor antes de comprar.')}</p>
         <button class="btn big primary" id="payGo" disabled>${T('Pagar')}</button>`
      : `<div class="pay-soon">${T('Aún no disponible')}</div>
         <p class="muted">${T('Las compras con dinero real llegarán pronto. Mientras tanto, consigue monedas y llaves en las raids y los cofres.')}</p>`}
    <button class="btn" data-go="tienda">${T('← Volver a la tienda')}</button>
    ${legalLinks()}`;
  const g = $('payGo');
  if (g) {
    const ok = () => { g.disabled = !($('payTerms').checked && $('payWaive').checked); };
    $('payTerms').onchange = $('payWaive').onchange = ok;
    g.onclick = () => { if (!g.disabled) startPayment(p); };
  }
}

/** Enlaces a las páginas legales (legal.html, en el idioma del juego). */
function legalLink(anchor, text) { return `<a href="legal.html?lang=${LANG}#${anchor}" target="_blank" rel="noopener">${text}</a>`; }
function legalLinks() {
  return `<div class="legal-links">${[['cgv', T('Condiciones de venta')], ['remboursement', T('Reembolsos')],
    ['confidentialite', T('Privacidad')], ['mentions', T('Aviso legal')], ['contact', T('Contacto')]]
    .map(([a, t]) => legalLink(a, t)).join(' · ')}</div>`;
}

/** Pide al servidor una página de pago de Stripe y va a ella. Al volver, la URL lleva ?pago=ok o ?pago=cancelado. */
async function startPayment(pack) {
  if (!cloudOn()) { toast(T('Conecta tu cuenta de Twitch para comprar'), 'err'); return; }
  const g = $('payGo'); if (g) g.disabled = true;
  try {
    const r = await cloudApi('POST', '/pago/sesion', { pack: pack.id, volver: location.origin + location.pathname });
    if (r.status === 200 && r.data.url) { location.href = r.data.url; return; }
    toast(r.data.err || T('Sin conexión con el servidor.'), 'err');
  } catch { toast(T('Sin conexión con el servidor.'), 'err'); }
  if (g) g.disabled = false;
}

/** Vuelta de Stripe: el webhook entrega el pack en el servidor; se vuelve a leer el perfil unas veces hasta que llega. */
(function payReturn() {
  const q = new URLSearchParams(location.search), st = q.get('pago');
  if (!st) return;
  q.delete('pago');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  if (st !== 'ok') { setTimeout(() => toast(T('Pago cancelado.'), 'err'), 800); return; }
  setTimeout(() => toast(T('¡Gracias por tu compra! Llegará en unos segundos.'), 'win'), 800);
  [2000, 5000, 10000, 20000].forEach(ms => setTimeout(() => cloudRefresh(), ms));
})();
