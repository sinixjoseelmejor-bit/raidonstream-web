'use strict';
/* =========================================================
   Idiomas: español (original), inglés y francés.

   · Los textos se escriben en español en el código y el español es la clave:
       T('Tienda')                      → 'Shop' / 'Boutique'
       T`Llevas ${n} unidades`          → clave 'Llevas {0} unidades' → 'You have {0} units'
   · Las traducciones están en i18n_*.js:  I18N.add({ 'Tienda': ['Shop', 'Boutique'], … })  ([inglés, francés]).
     Si falta una, se ve en español (y en la consola sale un aviso una vez por texto con ?i18n=debug).
   · Tx(texto) traduce un texto ya montado (p. ej. un error que manda el servidor en español):
     busca la clave exacta y, si no, una clave con {0}, {1}… que encaje; las partes variables también se traducen.
   · El HTML fijo de index.html se traduce solo al cargar (textos, title, placeholder y aria-label).
   · El idioma: ?lang=xx en la URL, el elegido en el selector (localStorage) o el del navegador (si no es
     es/en/fr, inglés).
   ========================================================= */
const LANGS = { es: 'Español', en: 'English', fr: 'Français' };
const LANG = (() => {
  const q = new URLSearchParams(location.search).get('lang');
  if (LANGS[q]) { localStorage.setItem('ros_lang', q); return q; }
  const s = localStorage.getItem('ros_lang');
  if (LANGS[s]) return s;
  for (const l of navigator.languages || [navigator.language || 'es']) { const k = String(l).slice(0, 2).toLowerCase(); if (LANGS[k]) return k; }
  return 'en';
})();
document.documentElement.lang = LANG;

const I18N = {
  dict: {},                     // 'texto en español' → texto en LANG
  patterns: null,               // claves con {n}, compiladas para Tx
  debug: new URLSearchParams(location.search).get('i18n') === 'debug',
  missing: new Set(),
  /** Añade traducciones: { 'español': ['inglés', 'francés'] }. */
  add(entries) {
    const i = LANG === 'en' ? 0 : LANG === 'fr' ? 1 : -1;
    if (i < 0) return;
    for (const k in entries) { const v = entries[k][i]; if (v != null && v !== '') this.dict[k] = v; }
    this.patterns = null;
  },
  get(key) {
    if (LANG === 'es') return key;
    const v = this.dict[key];
    if (v != null) return v;
    if (this.debug && key && /[a-záéíóúñ]/i.test(key) && !this.missing.has(key)) { this.missing.add(key); console.warn('[i18n] falta:', key); }
    return key;
  },
};
const fill = (s, v) => s.replace(/\{(\d+)\}/g, (m, i) => (v[i] !== undefined ? v[i] : m));

/** Traduce. Como función, T('texto'); como plantilla, T`texto ${x}` (las partes ${…} se insertan tal cual). */
function T(s, ...v) {
  if (Array.isArray(s) && s.raw) return fill(I18N.get(s.reduce((a, p, i) => a + `{${i - 1}}` + p)), v);
  return s == null ? s : I18N.get(String(s));
}

/** Traduce un texto ya montado en español (de otro sitio, p. ej. el servidor). */
function Tx(s) {
  if (LANG === 'es' || s == null) return s;
  s = String(s);
  if (I18N.dict[s] != null) return I18N.dict[s];
  if (!I18N.patterns) {
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    I18N.patterns = Object.keys(I18N.dict).filter(k => /\{\d+\}/.test(k)).map(k => {
      const order = [];
      const re = new RegExp('^' + k.split(/(\{\d+\})/).map(p => {
        const m = /^\{(\d+)\}$/.exec(p);
        if (m) { order.push(+m[1]); return '(.+?)'; }
        return esc(p);
      }).join('') + '$');
      return { re, order, to: I18N.dict[k], fixed: k.replace(/\{\d+\}/g, '').length };
    }).sort((a, b) => b.fixed - a.fixed);       // primero la clave más concreta ('Nivel {0} · Élite' antes que 'Nivel {0}')
  }
  for (const p of I18N.patterns) {
    const m = p.re.exec(s); if (!m) continue;
    const v = [];
    p.order.forEach((n, i) => { v[n] = Tx(m[i + 1]); });
    return fill(p.to, v);
  }
  return I18N.get(s);
}

/** Traduce el HTML fijo de la página (se llama al final de la carga de los diccionarios). */
function i18nDom(root = document.body) {
  if (LANG === 'es' || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (/\S/.test(n.nodeValue) && !n.parentElement.closest('script, style, [data-no-i18n]')
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) {
    const v = n.nodeValue, t = v.trim(), tr = T(t);
    if (tr !== t) n.nodeValue = v.replace(t, tr);
  }
  for (const el of root.querySelectorAll('[title], [placeholder], [aria-label], [alt]')) {
    for (const a of ['title', 'placeholder', 'aria-label', 'alt']) {
      const v = el.getAttribute(a); if (v && /\S/.test(v)) el.setAttribute(a, T(v.trim()));
    }
  }
  document.title = T(document.title);
}

/** Selector de idioma (barra de arriba). Cambiar recarga la página. */
function i18nPicker() {
  const sel = document.getElementById('langSel'); if (!sel) return;
  sel.innerHTML = Object.entries(LANGS).map(([k, n]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${k.toUpperCase()} · ${n}</option>`).join('');
  sel.onchange = () => { localStorage.setItem('ros_lang', sel.value); location.reload(); };
}

/** Número con el separador de miles del idioma. */
const fmtNum = n => Number(n).toLocaleString(LANG === 'es' ? 'es-ES' : LANG === 'fr' ? 'fr-FR' : 'en-US');
