'use strict';
/* =========================================================
   RaidOnStream — iconos de la interfaz (pixel art de PixelLab en assets/ui/).
   ico(nombre, px) da un <img>. Además, cualquier emoji de la tabla EMOJI_ICON que
   aparezca en un texto de la interfaz se cambia solo por su icono (toasts, estados,
   recompensas...), así no queda ningún emoji suelto.
   ========================================================= */
const UI_DIR = 'assets/ui/';
const EMOJI_ICON = {
  '🪙': 'moneda', '🔑': 'llave', '🧪': 'pocion', '🃏': 'carta', '🧰': 'cofre_madera', '🎟': 'ficha',
  '⚔': 'nav_raids', '🛡': 'nav_personajes', '🛒': 'nav_tienda', '🗺': 'nav_campana', '🌋': 'nav_mapas',
  '💀': 'nodo_elite', '☠': 'nodo_elite', '👑': 'nodo_jefe', '🏆': 'trofeo', '🎉': 'trofeo',
  '🔒': 'candado', '🏳': 'bandera_blanca', '❤': 'stat_vida', '⏱': 'stat_velocidad', '🎯': 'stat_alcance', '✚': 'stat_curacion',
};
const EMOJI_RE = new RegExp('(' + Object.keys(EMOJI_ICON).join('|') + ')️?', 'g');

/** <img> de un icono. Con px múltiplo del tamaño original se dibuja nítido (pixelado). */
function ico(name, px = 0, cls = '') {
  const s = px ? ` width="${px}" height="${px}"` : '';
  return `<img class="ico ${px ? 'px' : 'inline'} ${cls}" src="${UI_DIR}${name}.png"${s} alt="" draggable="false">`;
}
/** Cambia los emojis de una cadena HTML por iconos. */
const icoText = html => String(html).replace(EMOJI_RE, (m, e) => ico(EMOJI_ICON[e]));

// Imágenes para el canvas (HUD de batalla)
const uiImgs = {};
function uiImg(name) {
  if (!uiImgs[name]) { const i = new Image(); i.src = UI_DIR + name + '.png'; uiImgs[name] = i; }
  return uiImgs[name].complete && uiImgs[name].naturalWidth ? uiImgs[name] : null;
}

// ---- sustitución automática en el DOM ----
(function () {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'OPTION', 'SELECT', 'TITLE', 'INPUT']);
  function swap(node) {
    const p = node.parentNode;
    if (!p || SKIP.has(p.nodeName) || p.namespaceURI === 'http://www.w3.org/2000/svg' || p.closest?.('[data-noico]')) return;
    const t = node.nodeValue;
    EMOJI_RE.lastIndex = 0;
    if (!EMOJI_RE.test(t)) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = icoText(t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])));
    p.replaceChild(tpl.content, node);
  }
  function scan(root) {
    if (root.nodeType === 3) return swap(root);
    if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = []; while (w.nextNode()) list.push(w.currentNode);
    list.forEach(swap);
  }
  const start = () => {
    scan(document.body);
    new MutationObserver(ms => ms.forEach(m => {
      if (m.type === 'characterData') swap(m.target); else m.addedNodes.forEach(scan);
    })).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
