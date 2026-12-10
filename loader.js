'use strict';
// Pantalla de carga: un Guerrero y un orco se pegan encima de la barra mientras cargan las hojas de sprites.
// Al terminar, el Guerrero da el golpe final, el orco cae y la pantalla se desvanece.
// Se carga antes que el resto de scripts: solo usa el DOM y un canvas (engine.js avisa con Loader.tick()).
const Loader = (() => {
  const W = 96, H = 52, GROUND = 44, F = 32;
  const el = document.getElementById('loader');
  const cv = el && el.querySelector('canvas');
  const fill = el && el.querySelector('.ld-fill');
  const pct = el && el.querySelector('.ld-pct');
  const S = { done: 0, total: 0, shown: 0, finished: false, gone: false, t0: performance.now(),
    turn: 0, turnT: 0, hit: false, hp: [1, 1], fx: [], shake: 0, end: null, sheets: null };

  // ---------- sprites del duelo ----------
  function img(src) { return new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); }
  function flash(i) {
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return c;
  }
  async function sheets(dir, id) {
    const [idle, attack] = await Promise.all([img(`${dir}/${id}_idle.png`), img(`${dir}/${id}_attack.png`)]);
    return idle && attack ? { idle, attack, idle_fl: flash(idle), attack_fl: flash(attack) } : null;
  }
  if (document.fonts) document.fonts.load('10px PixelRaid').catch(() => {});   // la fuente pixel de los números
  if (cv) Promise.all([sheets('personajes/guerrero', 'guerrero'), sheets('personajes/enemigos/berserker_orco', 'berserker_orco')])
    .then(([hero, orc]) => { if (hero && orc) S.sheets = { hero, orc }; });

  // ---------- luchadores ----------
  // 0 = Guerrero (mira a la derecha, fila 1), 1 = orco (mira a la izquierda, fila 3)
  const fighters = [{ x: 37, row: 1, dir: 1, kb: 0, fl: 0, anim: 'idle', at: 0, dead: 0 },
                    { x: 61, row: 3, dir: -1, kb: 0, fl: 0, anim: 'idle', at: 0, dead: 0 }];
  const ATK = 0.5, GAP = 0.35;              // 6 frames a 12 fps y pausa entre golpes

  function strike(a, final) {
    const atk = fighters[a], def = fighters[1 - a];
    def.fl = 0.12; def.kb = 3 * atk.dir; S.shake = final ? 0.25 : 0.1;
    const dmg = final ? 99 : 6 + Math.floor(Math.random() * 9);
    S.hp[1 - a] = final ? 0 : Math.max(0.15, S.hp[1 - a] - dmg / 100);
    S.fx.push({ k: 'num', x: def.x, y: GROUND - 33, t: 0, txt: '-' + dmg, crit: final || dmg > 12 });
    for (let i = 0; i < (final ? 14 : 6); i++)
      S.fx.push({ k: 'spark', x: def.x - 4 * atk.dir, y: GROUND - 12, vx: (Math.random() * 40 + 10) * atk.dir, vy: -Math.random() * 50, t: 0,
        c: final ? '#ffd76a' : '#fff3c4' });
  }

  function update(dt) {
    // la barra avanza hacia el progreso real, suavizada
    const target = S.total ? S.done / S.total : 0;
    S.shown += (target - S.shown) * Math.min(1, dt * 8);
    if (S.finished) S.shown = Math.min(1, S.shown + dt * 2);

    for (const f of fighters) { f.at += dt; f.fl = Math.max(0, f.fl - dt); f.kb *= Math.pow(0.001, dt); }
    S.shake = Math.max(0, S.shake - dt);

    if (S.end == null) {
      // por turnos: uno ataca, el otro recibe; si ha terminado la carga, el siguiente golpe del Guerrero es el final
      S.turnT += dt;
      const a = fighters[S.turn];
      if (a.anim !== 'attack' && S.turnT >= GAP) { a.anim = 'attack'; a.at = 0; S.hit = false; }
      if (a.anim === 'attack') {
        const final = S.turn === 0 && S.finished && S.shown > 0.98;
        if (!S.hit && a.at >= ATK * 0.55) { S.hit = true; strike(S.turn, final); if (final) S.end = 0; }
        if (a.at >= ATK) { a.anim = 'idle'; a.at = 0; S.turnT = 0; if (S.end == null) S.turn = 1 - S.turn; }
      }
    } else {
      S.end += dt;
      const orc = fighters[1]; orc.dead = Math.min(1, S.end / 0.45);
      if (S.end > 0.15 && !S.poof) { S.poof = true;
        for (let i = 0; i < 12; i++) S.fx.push({ k: 'smoke', x: orc.x + (Math.random() - 0.5) * 14, y: GROUND - 6 - Math.random() * 10, vx: (Math.random() - 0.5) * 20, vy: -10 - Math.random() * 15, t: 0 }); }
      if (S.end > 0.9 && !S.gone) close();
    }
    S.fx = S.fx.filter(p => { p.t += dt;
      if (p.k !== 'num') { p.x += p.vx * dt; p.y += p.vy * dt; if (p.k === 'spark') p.vy += 160 * dt; }
      return p.t < (p.k === 'num' ? 0.8 : p.k === 'smoke' ? 0.7 : 0.4); });
  }

  function drawFighter(x, f, s) {
    const anim = f.anim === 'attack' ? 'attack' : 'idle';
    const frame = anim === 'attack' ? Math.min(5, Math.floor(f.at * 12)) : Math.floor(f.at * 5) % 4;
    const dx = Math.round(f.x + f.kb - F / 2), dy = GROUND - Math.round(F * 23 / 32);
    x.save();
    if (f.dead) { x.globalAlpha = 1 - f.dead; x.translate(dx + F / 2, dy + F * 0.7); x.rotate(f.dead * 1.3 * -f.dir); x.translate(-(dx + F / 2), -(dy + F * 0.7)); }
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(Math.round(f.x + f.kb) - 7, GROUND, 14, 2);   // sombra
    x.drawImage(s[f.fl > 0 ? anim + '_fl' : anim], frame * F, f.row * F, F, F, dx, dy, F, F);
    x.restore();
  }

  function draw() {
    const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, W, H);
    x.save();
    if (S.shake > 0) x.translate(Math.round((Math.random() - 0.5) * 3), Math.round((Math.random() - 0.5) * 2));
    // suelo
    x.fillStyle = '#2b3a24'; x.fillRect(4, GROUND + 1, W - 8, 3);
    x.fillStyle = '#3d5232'; x.fillRect(4, GROUND, W - 8, 1);
    if (S.sheets) { drawFighter(x, fighters[0], S.sheets.hero); drawFighter(x, fighters[1], S.sheets.orc); }
    // barras de vida sobre las cabezas
    fighters.forEach((f, i) => { if (f.dead >= 1 || !S.sheets) return;
      const bx = Math.round(f.x) - 8, by = GROUND - 30;
      x.globalAlpha = 1 - f.dead;
      x.fillStyle = '#111'; x.fillRect(bx - 1, by - 1, 18, 4);
      x.fillStyle = i ? '#c8413a' : '#4bbf5a'; x.fillRect(bx, by, Math.round(16 * S.hp[i]), 2);
      x.globalAlpha = 1; });
    for (const p of S.fx) {
      if (p.k === 'spark') { x.fillStyle = p.c; x.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
      else if (p.k === 'smoke') { x.globalAlpha = 1 - p.t / 0.7; x.fillStyle = '#9a968a';
        const r = 1 + Math.floor(p.t * 5); x.fillRect(Math.round(p.x) - r, Math.round(p.y) - r, r * 2, r * 2); x.globalAlpha = 1; }
      else { x.globalAlpha = 1 - Math.max(0, p.t - 0.5) / 0.3; x.font = `${p.crit ? 20 : 10}px PixelRaid, monospace`; x.textAlign = 'center';
        const y = Math.round(p.y - p.t * 9); x.fillStyle = '#000'; x.fillText(p.txt, p.x + 1, y + 1);
        x.fillStyle = p.crit ? '#ffd23a' : '#fff'; x.fillText(p.txt, p.x, y); x.globalAlpha = 1; }
    }
    x.restore();
    const v = Math.round(S.shown * 100);
    fill.style.width = v + '%'; pct.textContent = v + '%';
  }

  let last = performance.now();
  function frame(now) {
    if (S.gone) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  function close() {
    S.gone = true;
    el.classList.add('ld-out');
    setTimeout(() => el.remove(), 450);
  }
  if (el) requestAnimationFrame(frame);

  return {
    /** Número de imágenes que se van a cargar. */
    expect(n) { S.total = n; },
    /** Una imagen más cargada (o fallida: también cuenta). */
    tick() { S.done++; },
    /** Todo cargado: el Guerrero remata al orco y la pantalla se va. Sin sprites, se va directamente. */
    finish() {
      S.finished = true; S.done = S.total;
      // sin sprites, o con la pestaña en segundo plano (sin requestAnimationFrame), se va igualmente
      if (el) setTimeout(() => { if (!S.gone) close(); }, S.sheets ? 4000 : 300);
    },
    /** Error de carga: quitar la pantalla para que se vea el mensaje. */
    fail() { if (el && !S.gone) { S.gone = true; el.remove(); } },
  };
})();
