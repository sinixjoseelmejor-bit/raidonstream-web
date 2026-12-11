'use strict';
/* =========================================================
   RaidOnStream — «Cómo jugar»: guía por páginas con escenas animadas.

   · Las escenas de batalla son raids de verdad del motor (clase Raid) con mapa y bandos fijos,
     dibujadas con una cámara que sigue la acción: lo que se ve es exactamente el juego.
   · Las demás escenas usan los sprites y los iconos del juego (nada de capturas que se queden viejas).
   · Guia.open(n) abre la guía en la página n. Se cierra con ✕, Esc o haciendo clic fuera.
   · La primera vez el botón brilla («¡Nuevo!») hasta que se abre (localStorage 'ros_guide_seen').
   ========================================================= */
const Guia = (() => {
  // ---------- utilidades de dibujo ----------
  /** Un frame de una hoja de sprites (aliados y enemigos). */
  function sprite(ctx, type, anim, f, x, y, size, dir = 'right') {
    const s = sprites[type] && sprites[type][anim]; if (!s) return;
    const fs = s.fs || FRAME, cols = ANIM[anim].cols;
    ctx.drawImage(s.ally, (f % cols) * fs, ROW[dir] * fs, fs, fs, x, y, size, size);
  }
  /** Busca un hueco libre cerca de (x, y) dentro de la zona aliada. */
  function freeNear(r, x, y) {
    const Z = r.map.allyZone;
    for (let k = 0; k < 60; k++) {
      const a = k * 2.4, d = k * 4, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (inRect(px, py, Z) && !r.map.blocked(px, py)) return [px, py];
    }
    return r.freeSpot();
  }
  /** Raid de demostración: mapa y enemigos fijos, sin HUD ni sonido (Juice.isVisible es falso para ella). */
  function demoRaid(seed, orient, enemies) {
    const map = generateMap(seed, null, orient);
    const r = new Raid({ id: 'guia', captain: STREAMER, difficulty: 3, maxPlayers: 40,
      campaign: { node: 'guia', mapSeed: seed, map, enemies, npc: [0, 0], title: '', titleEs: '' } });
    r.drawHud = () => {};
    return r;
  }
  const STREAMER = 'Streamer';
  const zoneCenter = Z => ({ x: Z.x + Z.w / 2, y: Z.y + Z.h / 2 });
  /** Dibuja la raid con una cámara { x, y, z } en un canvas del tamaño que sea. */
  function drawCam(ctx, r, cam, ghost, opts) {
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    const vw = W / cam.z, vh = H / cam.z;
    const sx = clamp(cam.x - vw / 2, 0, W - vw), sy = clamp(cam.y - vh / 2, 0, H - vh);
    const k = cw / vw;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0c0d11'; ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(k, 0, 0, k, -sx * k, -sy * k);
    ctx.imageSmoothingEnabled = false;
    r.draw(ctx, ghost, false, opts);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { sx, sy, k };
  }
  /** Puntero de ratón en pixel art (coordenadas del canvas). */
  function cursor(ctx, x, y, s, pressed) {
    const P = ['X..........', 'XX.........', 'XWX........', 'XWWX.......', 'XWWWX......', 'XWWWWX.....', 'XWWWWWX....',
      'XWWWWWWX...', 'XWWWWWWWX..', 'XWWWWXXXXX.', 'XWWXWWX....', 'XWX.XWWX...', 'XX..XWWX...', 'X....XWWX..', '.....XWWX..', '......XX...'];
    if (pressed) s *= 0.85;
    P.forEach((row, j) => [...row].forEach((c, i) => {
      if (c === '.') return;
      ctx.fillStyle = c === 'X' ? '#111' : '#fff'; ctx.fillRect(Math.round(x + i * s), Math.round(y + j * s), Math.ceil(s), Math.ceil(s));
    }));
  }
  /** Avanza la raid en pasos de 1/30 s (igual que el bucle del juego), aunque el navegador vaya a pocos FPS. */
  function sim(r, dt) { while (dt > 1e-4) { const k = Math.min(dt, 1 / 30); r.update(k); dt -= k; } }
  const VIEWERS = ['Nyx', 'Bru', 'Kaio', 'Mila', 'Zeta', 'Lua', 'Rho', 'Tami', 'Ike', 'Oso', 'Vera', 'Pim'];
  const ease = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  const canvasStage = (w = 960, h = 540) => `<canvas class="gd-canvas" width="${w}" height="${h}"></canvas>`;

  // ---------- escenas ----------
  // Cada escena: (stage) => { tick(dt), stop?() }. stage es el contenedor del visual de la página.

  /** Batalla completa con la cámara siguiendo la acción; al terminar, otra con otro mapa. */
  function sceneBattle(stage, { seeds, allies, enemies, zoom = 2.3 }) {
    const ctx = stage.querySelector('canvas').getContext('2d');
    let r, cam, endT, n = 0;
    function reset() {
      const seed = seeds[n++ % seeds.length];
      r = demoRaid(seed.s, seed.o, enemies);
      const c = zoneCenter(r.map.allyZone), dir = r.map.dir;
      allies.forEach((a, i) => {
        // tanques delante, a distancia detrás; en filas perpendiculares al ataque
        const row = a.row || 0, col = (i % 5) - 2;
        const [x, y] = freeNear(r, c.x + dir.x * (50 - row * 80) + (dir.x ? 0 : col * 80), c.y + dir.y * (50 - row * 80) + (dir.x ? col * 70 : 0));
        r.addUnit({ owner: a.captain ? STREAMER : VIEWERS[i % VIEWERS.length], type: a.t, level: a.lvl || 12, x, y, epic: !!a.epic, captain: !!a.captain });
      });
      r.units.forEach(u => { u.spawnT = 99; });
      r.startBattle();
      cam = { ...zoneCenter(r.map.allyZone), z: zoom }; endT = 0;
    }
    reset();
    return {
      get raid() { return r; },
      tick(dt) {
        sim(r, dt * 1.5);              // un poco acelerada: es un «gif», no la partida
        const live = r.units.filter(u => !u.dead);
        if (live.length) {
          // la cámara mira el frente: la media de los aliados vivos y su enemigo más cercano
          const al = live.filter(u => u.team === 'ally'), en = live.filter(u => u.team === 'enemy');
          const pts = al.length && en.length ? [...al, ...en.filter(e => al.some(a => dist(a, e) < 320))] : live;
          const tx = pts.reduce((a, u) => a + u.x, 0) / pts.length, ty = pts.reduce((a, u) => a + u.y, 0) / pts.length;
          cam.x += (tx - cam.x) * Math.min(1, dt * 1.8); cam.y += (ty - 20 - cam.y) * Math.min(1, dt * 1.8);
        }
        drawCam(ctx, r, cam);
        if (r.phase === 'result') {
          endT += dt;
          const cw = ctx.canvas.width, ch = ctx.canvas.height, a = Math.min(1, endT * 3);
          ctx.globalAlpha = a; ctx.fillStyle = '#000a'; ctx.fillRect(0, ch / 2 - 46, cw, 92);
          ctx.textAlign = 'center'; ctx.font = `900 ${Math.round(ch / 9)}px PixelRaid, Segoe UI, sans-serif`;
          ctx.lineWidth = 8; ctx.strokeStyle = '#000'; ctx.strokeText(r.result.win ? T('¡VICTORIA!') : T('DERROTA'), cw / 2, ch / 2 + 20);
          ctx.fillStyle = r.result.win ? '#f3c45a' : '#ff6a6a'; ctx.fillText(r.result.win ? T('¡VICTORIA!') : T('DERROTA'), cw / 2, ch / 2 + 20);
          ctx.globalAlpha = 1;
          if (endT > 2.4) reset();
        }
      },
    };
  }

  /** Colocar unidades: el puntero va a la zona azul, se ve la silueta y la unidad cae del cielo. */
  function sceneDeploy(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d');
    const order = ['caballero', 'arquero', 'guerrero', 'sanador', 'mago', 'lancero', 'cruzado', 'bombardero'];
    let r, cam, step, t, from, to, placed;
    function reset() {
      r = demoRaid(4242, 'E', [{ type: 'barbaro', lvl: 2 }, { type: 'arquero_goblin', lvl: 2 }, { type: 'caudillo', lvl: 2, boss: true }]);
      const Z = r.map.allyZone;
      cam = { x: Z.x + Z.w / 2 + 70, y: Z.y + Z.h / 2, z: 1.9 };
      step = 0; t = 0; placed = 0; from = { x: cam.x + 120, y: cam.y + 80 }; next();
    }
    function next() {
      const Z = r.map.allyZone, c = zoneCenter(Z), row = [0, 1, 0, 1, 1, 0, 0, 1][placed % 8];
      const col = Math.floor(placed / 2) - 1.5;
      to = { x: 0, y: 0 };
      [to.x, to.y] = freeNear(r, c.x + 40 - row * 60 + (placed % 2) * 6, c.y + col * 44);
    }
    reset();
    return {
      tick(dt) {
        t += dt; sim(r, dt);
        const type = order[placed % order.length];
        let p, pressed = false, ghost = null;
        if (step === 0) {                                 // el puntero viaja hasta el sitio
          const k = ease(Math.min(1, t / 0.75));
          p = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
          ghost = { x: p.x, y: p.y, type, epic: false };
          if (t >= 1.05) { step = 1; t = 0; }
        } else if (step === 1) {                          // clic
          p = to; pressed = t < 0.15;
          if (t >= 0.12 && !r.units.some(u => u.owner === VIEWERS[placed])) {
            r.addUnit({ owner: VIEWERS[placed], type, level: 10, x: to.x, y: to.y });
            r.rings.push({ x: to.x, y: to.y, r: 26, color: '#7fd0ff', t: 0 });
          }
          if (t >= 0.7) { step = 0; t = 0; from = { ...to }; placed++; if (placed >= 8) { step = 2; } else next(); }
        } else {                                          // fila completa: un momento y vuelta a empezar
          p = from; if (t > 1.6) reset();
        }
        const { sx, sy, k } = drawCam(ctx, r, cam, ghost);
        cursor(ctx, (p.x - sx) * k - 2, (p.y - sy) * k - 2, 2.6, pressed);
      },
    };
  }

  /** Normal, épica y capitán, juntos y de cerca. */
  function sceneEpic(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d');
    const r = demoRaid(4242, 'E', [{ type: 'caudillo', lvl: 1, boss: true }]);
    const c = zoneCenter(r.map.allyZone), xs = [-58, 0, 62];
    const [x0, y0] = freeNear(r, c.x, c.y);
    const kinds = [{}, { epic: true }, { captain: true }];
    kinds.forEach((o, i) => r.addUnit({ owner: o.captain ? STREAMER : VIEWERS[i], type: 'guerrero', level: 10, x: x0 + xs[i], y: y0, ...o }));
    r.units.forEach(u => { u.spawnT = 99; });
    const cam = { x: x0 + 2, y: y0 - 14, z: 4.2 };
    const labels = stage.querySelectorAll('.gd-tag');
    return {
      tick(dt) {
        sim(r, dt);
        const { sx, sy, k } = drawCam(ctx, r, cam);
        // etiquetas pegadas debajo de cada unidad
        r.roster.forEach((u, i) => { const l = labels[i]; if (!l) return;
          l.style.left = ((u.x - sx) * k / ctx.canvas.width * 100) + '%'; l.style.top = ((u.y - sy) * k / ctx.canvas.height * 100 + 3) + '%'; });
      },
    };
  }

  /** Cinco papeles, cada uno con sus personajes atacando por turnos. */
  function sceneRoles(stage) {
    const cards = [...stage.querySelectorAll('.gd-role')].map(el => ({ el, ctx: el.querySelector('canvas').getContext('2d'),
      types: el.dataset.types.split(','), name: el.querySelector('.gd-role-who') }));
    let t = 0;
    return {
      tick(dt) {
        t += dt;
        cards.forEach((c, i) => {
          const slot = Math.floor((t + i * 0.7) / 2.4), type = c.types[slot % c.types.length], local = (t + i * 0.7) % 2.4;
          const anim = local < 1.2 ? 'attack' : 'idle', fps = anim === 'attack' ? ANIM.attack.fps : ANIM.idle.fps;
          const f = Math.floor(local * fps);
          c.ctx.imageSmoothingEnabled = false; c.ctx.clearRect(0, 0, 96, 96);
          sprite(c.ctx, type, anim, anim === 'attack' ? Math.min(f, ANIM.attack.cols - 1) : f, 0, 0, 96, 'right');
          const nm = TYPES[type].name; if (c.name.textContent !== nm) c.name.textContent = nm;
        });
      },
    };
  }

  /** Los cuatro biomas; a mitad de cada uno se enseña la lógica del terreno. */
  function sceneTerrain(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d'), cap = stage.querySelector('.gd-cap');
    const maps = Object.keys(BIOMES).map((b, i) => {
      const m = generateMap([7, 31, 77, 123][i] || 9, b, 'E');
      const art = document.createElement('canvas'); art.width = W; art.height = H;
      const g = art.getContext('2d'); g.drawImage(m.canvas, 0, 0); drawZones(g, m);
      [...m.solids].sort((a, c) => a.base - c.base).forEach(s => drawSolid(g, s));
      const logic = document.createElement('canvas'); logic.width = W; logic.height = H;
      const l = logic.getContext('2d'); l.drawImage(art, 0, 0); l.fillStyle = '#0006'; l.fillRect(0, 0, W, H); drawCellOverlay(l, m);
      return { art, logic, name: m.biomeName };
    });
    let t = 0;
    return {
      tick(dt) {
        t += dt;
        const SPAN = 4.2, i = Math.floor(t / SPAN) % maps.length, loc = t % SPAN, m = maps[i];
        const cw = ctx.canvas.width, ch = ctx.canvas.height;
        ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 1;
        ctx.drawImage(m.art, 0, 0, cw, ch);
        const la = clamp((loc - 1.8) / 0.35, 0, 1) * clamp((SPAN - 0.25 - loc) / 0.35, 0, 1);
        if (la > 0) { ctx.globalAlpha = la; ctx.drawImage(m.logic, 0, 0, cw, ch); ctx.globalAlpha = 1; }
        const fade = Math.max(clamp(1 - loc / 0.3, 0, 1), clamp((loc - (SPAN - 0.3)) / 0.3, 0, 1));
        if (fade > 0) { ctx.fillStyle = `rgba(0,0,0,${fade})`; ctx.fillRect(0, 0, cw, ch); }
        const txt = `${m.name}${la > 0.5 ? ' · ' + T('terreno (lógica)') : ''}`;
        if (cap.textContent !== txt) cap.textContent = txt;
        stage.classList.toggle('logic', la > 0.5);
      },
    };
  }

  /** Primera seed de mapa (desde `from`) con la formación `key`. */
  function seedFor(key, from = 1) { let s = from; while (enemyFormation(s, { x: 1, y: 0 }).key !== key) s++; return s; }
  // tropa de demostración: de todo un poco, para que se vea dónde va cada tipo en cada formación
  const DEMO_FOE = ['barbaro', 'barbaro', 'barbaro', 'rata', 'rata', 'lancero_orco', 'esqueleto', 'esqueleto', 'golem_hielo',
    'arquero_goblin', 'arquero_goblin', 'hostigador', 'bombardero_goblin', 'picaro', 'picaro', 'chaman', 'sacerdote_oseo', 'jabali', 'barbaro', 'arquero_goblin'];
  const FORM_ORDER = ['muro', 'tenaza', 'ala', 'guardia', 'cuna', 'horda'];
  const FORM_SHORT = {
    horda: () => T('sin orden: una línea equilibrada aguanta'),
    muro: () => T('tanques delante: daño contra blindados'),
    tenaza: () => T('dos alas: cubre los dos flancos'),
    ala: () => T('carga por un lado: refuerza ese lado'),
    guardia: () => T('apiñados: daño en área'),
    cuna: () => T('punta de tanques: frénala y atácala por los lados'),
  };
  /** Las seis formaciones, una tras otra, mirando el campamento enemigo. */
  function sceneFormations(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d'), cap = stage.querySelector('.gd-cap');
    const raids = FORM_ORDER.map((k, i) => {
      const r = demoRaid(seedFor(k, 50 + i * 37), 'E', [...DEMO_FOE.map(type => ({ type, lvl: 4 })), { type: 'caudillo', lvl: 3, boss: true }]);
      r.units.forEach(u => { u.spawnT = 99; });
      const Z = r.map.enemyZone;
      return { k, r, cam: { x: Z.x + Z.w / 2, y: Z.y + Z.h / 2, z: 1.65 } };
    });
    let t = 0;
    return {
      tick(dt) {
        t += dt;
        const SPAN = 3.6, i = Math.floor(t / SPAN) % raids.length, loc = t % SPAN, R = raids[i];
        sim(R.r, dt);
        drawCam(ctx, R.r, R.cam);
        const cw = ctx.canvas.width, ch = ctx.canvas.height;
        const fade = Math.max(clamp(1 - loc / 0.3, 0, 1), clamp((loc - (SPAN - 0.3)) / 0.3, 0, 1));
        if (fade > 0) { ctx.fillStyle = `rgba(0,0,0,${fade})`; ctx.fillRect(0, 0, cw, ch); }
        const txt = `🛡 ${FORMATIONS[R.k].name} — ${FORM_SHORT[R.k]()}`;
        if (cap.textContent !== txt) cap.textContent = txt;
      },
    };
  }

  /** El plan del streamer: arrastra por la zona azul, elige el tipo en el menú y los viewers caen en sus casillas. */
  function scenePlan(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d'), menu = stage.querySelector('.gd-mmenu');
    // [esquina inicial, esquina final, código]: tanques delante, apoyo en medio, distancia detrás
    const STEPS = [[{ x: 392, y: 250 }, { x: 352, y: 470 }, 't'], [{ x: 300, y: 320 }, { x: 262, y: 400 }, 's'], [{ x: 228, y: 270 }, { x: 160, y: 450 }, 'd']];
    const DROP = ['caballero', 'arquero', 'cruzado', 'sanador', 'mago', 'caballero', 'arquero', 'santa', 'bombardero', 'arquero'];
    const items = [...menu.querySelectorAll('[data-c]')];
    let r, cam, st, t, p, sel, n, dropped;
    function reset() {
      r = demoRaid(4242, 'E', [{ type: 'barbaro', lvl: 2 }, { type: 'arquero_goblin', lvl: 2 }, { type: 'caudillo', lvl: 2, boss: true }]);
      const Z = r.map.allyZone;
      cam = { x: Z.x + Z.w / 2 + 30, y: Z.y + Z.h / 2, z: 2.2 };
      st = 'move'; t = 0; n = 0; dropped = 0; sel = null; p = { x: 300, y: 560 };
    }
    reset();
    return {
      tick(dt) {
        t += dt; sim(r, dt);
        const S = STEPS[n];
        let pressed = false, brush = null;
        if (st === 'move') {                              // el puntero va a la esquina de la selección
          const k = ease(Math.min(1, t / 0.6)), from = n ? STEPS[n - 1][1] : { x: 300, y: 560 };
          p = { x: from.x + (S[0].x - from.x) * k, y: from.y + (S[0].y - from.y) * k };
          if (t >= 0.8) { st = 'drag'; t = 0; }
        } else if (st === 'drag') {                       // arrastra: recuadro y casillas seleccionadas
          const k = ease(Math.min(1, t / 0.9)); pressed = true;
          p = { x: S[0].x + (S[1].x - S[0].x) * k, y: S[0].y + (S[1].y - S[0].y) * k };
          sel = { x0: S[0].x, y0: S[0].y, x1: p.x, y1: p.y };
          brush = { cells: selCells(sel), color: '#fff', rect: sel };
          if (t >= 1.1) { st = 'menu'; t = 0; }
        } else if (st === 'menu') {                       // sale el menú y se elige el tipo
          brush = { cells: selCells(sel), color: '#fff' };
          pressed = t > 1.0 && t < 1.15;
          if (t >= 1.15) {
            selCells(sel).forEach(i => { r.marks[i] = S[2]; });
            n++; t = 0; st = n < STEPS.length ? 'move' : 'drop';
          }
        } else if (st === 'drop') {                       // los viewers pulsan «Al azar»: cada uno cae en lo suyo
          if (dropped < DROP.length && t > 0.35) {
            t = 0; r.addUnit({ owner: VIEWERS[dropped], type: DROP[dropped], level: 10 }); dropped++;
          } else if (dropped >= DROP.length && t > 2) reset();
        }
        const { sx, sy, k } = drawCam(ctx, r, cam, null, { brush });
        // el menú, junto al puntero (en % del lienzo)
        const show = st === 'menu';
        menu.classList.toggle('on', show);
        if (show) {
          const cw = ctx.canvas.width, ch = ctx.canvas.height;
          menu.style.left = ((p.x - sx) * k / cw * 100 + 1.5) + '%'; menu.style.top = Math.min(48, (p.y - sy) * k / ch * 100 - 10) + '%';
          items.forEach(b => b.classList.toggle('hl', t > 0.45 && b.dataset.c === S[2]));
        }
        if (st !== 'drop') cursor(ctx, (p.x - sx) * k - 2, (p.y - sy) * k - 2, 2.6, pressed);
      },
    };
    /** Casillas libres de la zona azul dentro del recuadro. */
    function selCells(q) {
      const A = r.map.allyZone, out = [];
      for (let y = Math.floor(Math.min(q.y0, q.y1) / CELL); y <= Math.floor(Math.max(q.y0, q.y1) / CELL); y++)
        for (let x = Math.floor(Math.min(q.x0, q.x1) / CELL); x <= Math.floor(Math.max(q.x0, q.x1) / CELL); x++) {
          const mx = (x + 0.5) * CELL, my = (y + 0.5) * CELL;
          if (inRect(mx, my, A) && !r.map.blocked(mx, my)) out.push(y * COLS + x);
        }
      return out;
    }
  }

  /** Cofres que se abren por turnos. */
  function sceneChests(stage) {
    const items = [...stage.querySelectorAll('.gd-chest')];
    let t = 0, cur = -1;
    return {
      tick(dt) {
        t += dt;
        const i = Math.floor(t / 1.3) % items.length;
        if (i !== cur) {
          cur = i;
          items.forEach((el, n) => el.classList.toggle('open', n === i));
          const b = items[i].querySelector('.gd-burst'); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
        }
      },
    };
  }

  /** Cartas que vuelan al personaje, la barra se llena y sube de nivel. */
  function sceneLevel(stage) {
    const ctx = stage.querySelector('canvas').getContext('2d'), fill = stage.querySelector('.gd-bar i'),
      lvl = stage.querySelector('.gd-lvl b'), fly = stage.querySelector('.gd-fly'), pop = stage.querySelector('.gd-lvl');
    let t = 0, level = 4, cards = 0, cardT = 0;
    const NEED = 4;
    return {
      tick(dt) {
        t += dt; cardT += dt;
        ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, 128, 128);
        sprite(ctx, 'caballero', 'idle', Math.floor(t * ANIM.idle.fps), 0, 0, 128, 'down');
        if (cardT > 0.7) {
          cardT = 0;
          if (cards < NEED) {
            cards++;
            const c = document.createElement('img'); c.src = UI_DIR + 'carta.png'; c.className = 'gd-card';
            c.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px'); fly.appendChild(c); setTimeout(() => c.remove(), 900);
          } else {
            cards = 0; level = level >= 30 ? 4 : level + 1; lvl.textContent = level;
            pop.classList.remove('pop'); void pop.offsetWidth; pop.classList.add('pop');
          }
          fill.style.width = (cards / NEED * 100) + '%';
        }
      },
    };
  }

  /** Mapa de campaña: el héroe avanza de nodo en nodo hasta el jefe. */
  function sceneCampaign(stage) {
    const hero = stage.querySelector('.gd-hero'), hctx = hero.querySelector('canvas').getContext('2d');
    const path = stage.dataset.path.split(',').map(Number), nodes = stage.querySelectorAll('.gd-node');
    let t = 0, at = 0;
    const place = i => { const n = nodes[path[i]]; hero.style.left = n.style.left; hero.style.top = n.style.top; };
    place(0);
    return {
      tick(dt) {
        t += dt;
        hctx.imageSmoothingEnabled = false; hctx.clearRect(0, 0, 64, 64);
        sprite(hctx, 'caballero', 'walk', Math.floor(t * ANIM.walk.fps), 0, 0, 64, 'right');
        const step = Math.floor(t / 1.1);
        if (step !== at) {
          at = step;
          const i = at % (path.length + 2);              // dos pasos de pausa en el jefe antes de volver a empezar
          if (i === 0) nodes.forEach(n => n.classList.remove('done'));
          if (i < path.length) { if (i > 0) nodes[path[i - 1]].classList.add('done'); place(i); }
          else if (i === path.length) nodes[path[path.length - 1]].classList.add('beat');
          if (i === 0) nodes.forEach(n => n.classList.remove('beat'));
        }
      },
    };
  }

  /** Unirse con código y chatear. */
  function sceneOnline(stage) {
    const code = stage.querySelector('.gd-code-in'), btn = stage.querySelector('.gd-join'), tabs = stage.querySelectorAll('.gd-tab'),
      msgs = stage.querySelectorAll('.gd-msg');
    const CODE = 'KQ7P';
    let t = 0;
    return {
      tick(dt) {
        t = (t + dt) % 9;
        const typed = clamp(Math.floor((t - 0.4) / 0.25), 0, CODE.length);
        code.textContent = CODE.slice(0, typed) + (typed < CODE.length && (t * 2 % 1) < 0.5 ? '▌' : '');
        btn.classList.toggle('press', t > 1.7 && t < 1.95);
        tabs.forEach((el, i) => el.classList.toggle('on', t > 2.1 + i * 1.1));
        msgs.forEach((el, i) => el.classList.toggle('on', t > 2.6 + i * 1.2));
      },
    };
  }

  // ---------- páginas ----------
  const B = s => icoText(s);
  const PAGES = [
    { icon: 'nav_raids', title: () => T('¿De qué va?'),
      visual: () => `<div class="gd-stage">${canvasStage()}<div class="gd-badge">${T('Batalla real del juego')}</div></div>`,
      scene: st => sceneBattle(st, {
        seeds: [{ s: 1207, o: 'E' }, { s: 5150, o: 'W' }, { s: 333, o: 'E' }],
        allies: [{ t: 'caballero', row: 0, captain: true, lvl: 14 }, { t: 'cruzado', row: 0 }, { t: 'guerrero', row: 0 }, { t: 'hachero', row: 0 }, { t: 'lancero', row: 0 },
          { t: 'arquero', row: 1 }, { t: 'mago', row: 1, epic: true }, { t: 'sanador', row: 1 }, { t: 'bombardero', row: 1 }, { t: 'abanderado', row: 1 }],
        enemies: [{ type: 'barbaro', lvl: 4 }, { type: 'barbaro', lvl: 4 }, { type: 'barbaro', lvl: 4 }, { type: 'esqueleto', lvl: 4 },
          { type: 'arquero_goblin', lvl: 4 }, { type: 'arquero_goblin', lvl: 4 }, { type: 'chaman', lvl: 4 }, { type: 'caudillo', lvl: 3, boss: true }] }),
      body: () => B(`<p class="gd-lead">${T('Un streamer abre una <b>raid</b>. Sus viewers entran desde el navegador, <b>despliegan a sus héroes</b> y, cuando suena el cuerno, la batalla se juega sola.')}</p>
        <div class="gd-flow"><span>${ico('espacio_raid', 32)}${T('Entra en una raid')}</span><i>➜</i><span>${ico('nav_personajes', 32)}${T('Coloca tus héroes')}</span><i>➜</i><span>${ico('nodo_jefe', 32)}${T('Derrota al jefe')}</span></div>
        <p>${T('<b>Ganas</b> si cae el jefe del campamento. <b>Pierdes</b> si caen todos tus héroes o se acaban los 2 minutos de batalla.')}</p>`),
      tip: () => T('¿Sin streamer a mano? La <b>Campaña</b> se juega solo: viewers de mentira se unen a tu raid.') },

    { icon: 'nav_campana', title: () => T('La pantalla de raid'),
      visual: () => `<div class="gd-stage gd-ui">
        <div class="gd-ui-tabs"><span class="on">⚔ Raid 1</span><span>⚔ Raid 2</span><span class="add">+</span><em class="gd-n" style="--d:3">4</em></div>
        <div class="gd-ui-cols">
          <div class="gd-ui-side"><b>★ ${T('Tu raid')}</b><div class="gd-ui-btns"><span>${T('Épica')}</span><span>🎲</span><span class="gold">⚔</span></div>
            <div class="gd-ui-list">${['caballero', 'guerrero', 'arquero', 'mago'].map(t => `<div>${portrait(t, 30)}<small>${TYPES[t].name}</small></div>`).join('')}</div><em class="gd-n" style="--d:0">1</em></div>
          <div class="gd-ui-board"><div class="gd-ui-zone"></div><div class="gd-ui-camp"></div><em class="gd-n" style="--d:1">2</em></div>
          <div class="gd-ui-chat"><b>💬</b><p></p><p></p><p class="me"></p><p></p><em class="gd-n" style="--d:2">3</em></div>
        </div></div>`,
      scene: st => ({ tick() { animatePortraits(); } }),
      body: () => B(`<ol class="gd-steps">
        <li><b>${T('Tu lado')}</b> — ${T('tus personajes y los botones: <b>Épica</b>, <b>🎲 Al azar</b>, <b>⚔ ¡Empezar!</b> (si eres el streamer) y <b>Terreno</b>.')}</li>
        <li><b>${T('El tablero')}</b> — ${T('la <b>zona azul</b> es tuya; el campamento enemigo está al otro lado.')}</li>
        <li><b>${T('El chat')}</b> — ${T('habla con el resto de la raid (se oculta en ventanas pequeñas).')}</li>
        <li><b>${T('Pestañas')}</b> — ${T('puedes estar en <b>3 raids a la vez</b> (hasta 5 con espacios de la tienda).')}</li></ol>`),
      tip: () => T('Marca <b>Terreno</b> para ver qué casillas bloquean, ralentizan o queman.') },

    { icon: 'espacio_raid', title: () => T('Coloca a tus héroes'),
      visual: () => `<div class="gd-stage short">${canvasStage()}</div>`,
      scene: sceneDeploy,
      body: () => B(`<ol class="gd-steps">
        <li>${T('Elige un personaje en tu lista.')}</li>
        <li>${T('Pasa el ratón por la <b>zona azul</b>: verás su silueta.')}</li>
        <li>${T('Haz clic y cae al campo de batalla.')}</li></ol>
        <p>${T('Al entrar colocas <b>1 unidad</b> y ganas <b>1 más cada 5 minutos</b>; se acumulan y puedes repetir personaje.')}</p>
        <div class="gd-note">${ico('stat_velocidad', 32)}<div><b>${T('No hace falta esperar 30 minutos')}</b>
          <p>${T('La preparación dura <b>como mucho</b> 30 minutos y luego la batalla empieza sola. Mientras tanto puedes hacer otra cosa: jugar otras raids, subir personajes o abrir cofres; la raid sigue su cuenta. Y si eres el streamer, aprovecha para charlar con tus viewers mientras van llegando.')}</p>
          <p>${T('Y si el streamer ve que ya podéis ganar, pulsa <b>⚔ ¡Empezar!</b> y la batalla arranca en ese momento.')}</p></div></div>`),
      tip: () => T('Tanques delante, tiradores detrás. ¿Prisa? <b>🎲 Al azar</b> la coloca por ti (en las casillas que marcó el streamer, si las hay).') },

    { icon: 'pocion', title: () => T('Normal, épica y capitán'),
      visual: () => `<div class="gd-stage">${canvasStage()}
        <span class="gd-tag">${T('Normal')}</span><span class="gd-tag epic">✦ ${T('Épica')}</span><span class="gd-tag cap">★ ${T('Capitán')}</span></div>`,
      scene: sceneEpic,
      body: () => B(`<div class="gd-cards3">
        <div><h4>${T('Normal')}</h4><p>${T('Gratis. Las stats de siempre.')}</p></div>
        <div class="epic"><h4>✦ ${T('Épica')}</h4><p>${T('Marca <b>Épica</b> antes de colocarla: stats épicas y un 50 % más grande. Cuesta <b>🧪 5 pociones</b>; como mucho <b>3 por raid</b>.')}</p></div>
        <div class="cap"><h4>★ ${T('Capitán')}</h4><p>${T('La primera unidad del streamer: stats de capitán y un aura dorada. Solo hay uno por raid.')}</p></div></div>`),
      tip: () => T('Puedes guardar hasta <b>100 pociones</b>. Gástalas en las raids difíciles: élites y jefes.') },

    { icon: 'nav_personajes', title: () => T('Cada héroe tiene un papel'),
      visual: () => `<div class="gd-stage gd-roles">${[
        ['armored', T('Tanque'), T('Aguanta golpes en primera fila'), 'caballero,cruzado,pretoriano,gelatina'],
        ['melee', T('Cuerpo a cuerpo'), T('Mucho daño de cerca'), 'guerrero,lancero,hachero,cazadora'],
        ['ranged', T('A distancia'), T('Dispara desde atrás'), 'arquero,mago,bombardero,arcabucero'],
        ['support', T('Apoyo'), T('Cura o potencia a los aliados'), 'sanador,abanderado,monje,juramentado'],
        ['assassin', T('Asesino'), T('Corre a por los tiradores'), 'ladron,sombra,petardista'],
      ].map(([k, n, d, ts]) => `<div class="gd-role ${k}" data-types="${ts.split(',').filter(t => TYPES[t]).join(',')}">
          <canvas width="96" height="96"></canvas><b>${n}</b><span class="gd-role-who"></span><small>${d}</small></div>`).join('')}</div>`,
      scene: sceneRoles,
      body: () => B(`<p>${T('Los héroes eligen objetivo, se mueven y atacan solos. Tu decisión es <b>a quién</b> mandas y <b>dónde</b> lo pones.')}</p>
        <ul class="gd-vs"><li>${T('<b>Guerrero</b> y <b>Lancero</b> hacen daño extra a los blindados.')}</li>
        <li>${T('<b>Arquero</b> hace daño extra a los de cuerpo a cuerpo.')}</li>
        <li>${T('<b>Caballero</b> se defiende mejor de los disparos.')}</li></ul>`),
      tip: () => T('Mira la habilidad de cada uno en <b>Personajes</b>: ahí está la letra pequeña.') },

    { icon: 'nav_mapas', title: () => T('El terreno cuenta'),
      visual: () => `<div class="gd-stage gd-terrain">${canvasStage()}<div class="gd-cap"></div>
        <div class="gd-legend"><span class="b">${T('Infranqueable')}</span><span class="s">${T('Agua: mitad de velocidad')}</span><span class="f">${T('Fuego: quema')}</span></div></div>`,
      scene: sceneTerrain,
      body: () => B(`<p>${T('Cada raid genera un <b>mapa nuevo</b> en uno de cuatro biomas. El ataque puede ir hacia cualquier lado: la <b>flecha azul</b> te lo dice.')}</p>
        <ul class="gd-vs"><li>${T('Los <b>ríos</b> solo se cruzan por los puentes: los héroes los rodean solos.')}</li>
        <li>${T('El <b>agua</b> ralentiza a la mitad y el <b>suelo ardiente</b> quema.')}</li>
        <li>${T('Las <b>flechas</b> pasan por encima de todo.')}</li></ul>`),
      tip: () => T('En <b>Mapas</b> puedes probar seeds y ver la lógica de cualquier mapa.') },

    { icon: 'nodo_elite', title: () => T('Formaciones enemigas'),
      visual: () => `<div class="gd-stage">${canvasStage()}<div class="gd-cap"></div></div>`,
      scene: sceneFormations,
      body: () => B(`<p>${T('Los enemigos no se colocan al azar: cada nivel tiene una <b>formación</b>, y cada formación trae más de sus tipos (un Muro trae tanques; una Guardia, sanadores).')}</p>
        <ul class="gd-vs">${FORM_ORDER.map(k => `<li><b>${FORMATIONS[k].name}</b>: ${FORM_SHORT[k]()}.</li>`).join('')}</ul>`),
      tip: () => T('La formación sale en el mapa de campaña antes de empezar y junto a la raid mientras colocas. ¡Léela antes de elegir héroes!') },

    { icon: 'guia', title: () => T('El plan del streamer'),
      visual: () => `<div class="gd-stage">${canvasStage()}
        <div class="gd-mmenu">${Object.keys(MARK_ROLES).map(c => `<span data-c="${c}"><i style="background:${MARK_ROLES[c].color}"></i>${MARK_ROLES[c].name}</span>`).join('')}
          <span>🧽 ${T('Borrar')}</span></div></div>`,
      scene: scenePlan,
      body: () => B(`<p>${T('Si eres el streamer, <b>arrastra el ratón por la zona azul</b> para seleccionar casillas y elige en el menú qué va ahí: <b>tanque</b>, <b>cuerpo a cuerpo</b>, <b>apoyo</b> o <b>distancia</b>.')}</p>
        <ul class="gd-vs"><li>${T('Tus viewers ven <b>brillar</b> las casillas del tipo de su personaje.')}</li>
        <li>${T('<b>🎲 Al azar</b> (y los viewers de la campaña) colocan directamente en ellas.')}</li>
        <li>${T('Un clic sin arrastrar sigue colocando tu unidad, como siempre.')}</li></ul>`),
      tip: () => T('Con muchos viewers se gana casi igual sin plan; cuando vais justos, el plan marca la diferencia.') },

    { icon: 'cofre_bronce', title: () => T('Gana y abre cofres'),
      visual: () => `<div class="gd-stage gd-chests">${[
        ['bronce', T('Bronce'), T('Al ganar')], ['plata', T('Plata'), T('MVP')], ['oro', T('Oro'), T('MVP en élite o jefe')],
        ['consuelo', T('Consuelo'), T('Al perder')], ['mazmorra', T('Mazmorra'), T('🔑 8 llaves')],
      ].map(([k, n, w]) => `<div class="gd-chest"><div class="gd-cbox"><i class="gd-burst"></i>
          <img class="c" src="${UI_DIR}cofre_${k}.png" alt=""><img class="o" src="${UI_DIR}cofre_${k}_abierto.png" alt=""></div>
          <b>${n}</b><small>${B(w)}</small></div>`).join('')}</div>`,
      scene: sceneChests,
      body: () => B(`<p>${T('Si ganáis, cada jugador se lleva <b>🃏 1 carta por cada unidad</b> que colocó y un <b>cofre de bronce</b>.')}</p>
        <p>${T('El <b>MVP</b> (quien más daño o curación hizo) se lleva uno de <b>plata</b>, o de <b>oro</b> en élites y jefes. Si perdéis, cofre de <b>consuelo</b>.')}</p>
        <p>${T('Dentro: 🪙 monedas, 🔑 llaves, 🧪 pociones y cartas de personajes.')}</p>`),
      tip: () => T('Más unidades colocadas = más cartas. ¡No te dejes ninguna sin poner!') },

    { icon: 'carta', title: () => T('Sube de nivel'),
      visual: () => `<div class="gd-stage gd-level"><div class="gd-fly"></div><canvas width="128" height="128"></canvas>
        <div class="gd-lvl">${T('Nivel')} <b>4</b></div><div class="gd-bar"><i></i></div>
        <div class="gd-miles"><span>5</span><span>10</span><span class="spec">20</span><span>30</span></div></div>`,
      scene: sceneLevel,
      body: () => B(`<p>${T('En <b>Personajes</b>, gasta <b>🃏 cartas</b> de ese héroe y <b>🪙 monedas</b> para subirlo de nivel (hasta el 30): más vida y más daño.')}</p>
        <ul class="gd-vs"><li>${T('Su habilidad mejora en los niveles <b>5, 10, 20 y 30</b>.')}</li>
        <li>${T('En el <b>nivel 20</b> eliges una <b>especialización</b> que cambia cómo juega.')}</li>
        <li>${T('Empiezas con Caballero, Guerrero y Arquero; los demás se desbloquean con cartas suyas.')}</li></ul>`),
      tip: () => T('En la <b>Tienda</b> salen 3 ofertas de cartas cada hora.') },

    { icon: 'nodo_jefe', title: () => T('La campaña'),
      visual: () => {
        // nodos: [x%, y%, tipo]; el camino del héroe va por índices
        const N = [[8, 50, 'r'], [24, 25, 'r'], [24, 75, 'r'], [40, 25, 'e'], [40, 75, 'r'], [56, 50, 'r'], [72, 25, 'r'], [72, 75, 'e'], [90, 50, 'b']];
        const L = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5], [5, 6], [5, 7], [6, 8], [7, 8]];
        const icon = { r: 'nav_raids', e: 'nodo_elite', b: 'nodo_jefe' };
        return `<div class="gd-stage gd-camp" data-path="0,1,3,5,7,8">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">${L.map(([a, b]) => `<line x1="${N[a][0]}" y1="${N[a][1]}" x2="${N[b][0]}" y2="${N[b][1]}"/>`).join('')}</svg>
          ${N.map(([x, y, k]) => `<div class="gd-node ${k}" style="left:${x}%;top:${y}%"><img src="${UI_DIR}${icon[k]}.png" alt=""></div>`).join('')}
          <div class="gd-hero"><canvas width="64" height="64"></canvas></div></div>`;
      },
      scene: sceneCampaign,
      body: () => B(`<p>${T('Aquí tú eres el streamer: tu primera unidad es tu <b>Capitán ★</b> y lanzas la batalla cuando quieras.')}</p>
        <ul class="gd-vs"><li>${T('Cada acto tiene <b>12 niveles</b>, con jefes en el <b>6</b> y en el <b>12</b>. Después empieza otro acto más difícil.')}</li>
        <li>${T('Tras cada nivel eliges el siguiente camino. Los <b>💀 élites</b> son más duros y dan mejores premios.')}</li>
        <li>${T('<b>Ojo:</b> si pierdes un nivel, la campaña vuelve a empezar desde el acto 1.')}</li></ul>`),
      tip: () => T('Si cierras el navegador a mitad de un nivel, al volver sigue donde lo dejaste.') },

    { icon: 'nav_raids', title: () => T('Juega con tu streamer'),
      visual: () => `<div class="gd-stage gd-online">
        <div class="gd-join-box"><b>${T('Unirse a la raid')}</b><div class="gd-code">${T('Código')}: <span class="gd-code-in"></span></div><span class="gd-join">${T('Unirse')}</span>
          <div class="gd-tabs"><span class="gd-tab">⚔ 1</span><span class="gd-tab">⚔ 2</span><span class="gd-tab">⚔ 3</span></div></div>
        <div class="gd-chatmock">${[['Nyx', T('¡dentro! pongo un tanque')], ['Bru', T('arqueros detrás, que viene el jefe')], ['Kaio', T('épica de mago lista ✦')], ['Mila', T('¡a por él! ⚔')]]
          .map(([w, m]) => `<p class="gd-msg"><b>${w}</b> ${m}</p>`).join('')}</div></div>`,
      scene: sceneOnline,
      body: () => B(`<ul class="gd-vs"><li>${T('Conecta tu cuenta de <b>Twitch</b> en el menú, o juega con un nombre de invitado.')}</li>
        <li>${T('Entra con <b>Unirse a la raid</b> y el código o el enlace que da el streamer, o elige una en <b>Raids online</b>.')}</li>
        <li>${T('¿Eres streamer? En un nivel de la campaña pulsa <b>📡 Crear código para viewers</b> y pásalo a tu chat.')}</li></ul>`),
      tip: () => T('¡Ya lo sabes todo! Lo demás se aprende jugando.'),
      cta: true },
  ];

  // ---------- ventana ----------
  let el = null, page = 0, scene = null, raf = 0, last = 0;
  function build() {
    el = document.createElement('div'); el.className = 'gd-wrap hidden'; el.id = 'guia';
    el.innerHTML = `<div class="gd-box" role="dialog" aria-modal="true" aria-labelledby="gdTitle">
      <header class="gd-head"><h2 id="gdTitle">${ico('guia', 32)} ${T('Cómo jugar')}</h2><button class="gd-x" title="${T('Cerrar')}" aria-label="${T('Cerrar')}">✕</button></header>
      <div class="gd-main"><nav class="gd-nav"></nav><article class="gd-page"></article></div>
      <footer class="gd-foot"><button class="btn" data-gd="prev">◀ ${T('Anterior')}</button><div class="gd-dots"></div><button class="btn primary" data-gd="next">${T('Siguiente')} ▶</button></footer></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('.gd-x')) return close();
      const nav = e.target.closest('[data-page]'); if (nav) return show(+nav.dataset.page);
      const b = e.target.closest('[data-gd]'); if (!b) return;
      if (b.dataset.gd === 'prev') show(page - 1);
      else if (b.dataset.gd === 'next') page < PAGES.length - 1 ? show(page + 1) : close();
      else { close(); go(b.dataset.gd); }
    });
    // deslizar en pantallas táctiles
    let sx = null;
    el.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', e => { if (sx == null) return; const d = e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(d) > 60) show(page + (d < 0 ? 1 : -1)); });
  }
  function show(i) {
    i = clamp(i, 0, PAGES.length - 1);
    const dirCls = i >= page ? 'fwd' : 'back';
    page = i; scene = null;
    const p = PAGES[i], art = el.querySelector('.gd-page');
    el.querySelector('.gd-nav').innerHTML = PAGES.map((q, n) =>
      `<button class="${n === i ? 'on' : ''}" data-page="${n}">${ico(q.icon, 32)}<span>${q.title()}</span></button>`).join('');
    el.querySelector('.gd-dots').innerHTML = PAGES.map((_, n) => `<i class="${n === i ? 'on' : n < i ? 'seen' : ''}" data-page="${n}"></i>`).join('');
    art.className = 'gd-page ' + dirCls;
    art.innerHTML = `<div class="gd-num">${i + 1} / ${PAGES.length}</div><h3>${p.title()}</h3>${p.visual()}
      <div class="gd-text">${p.body()}</div><p class="gd-tip">${ico('trofeo', 32)}<span>${B(p.tip())}</span></p>
      ${p.cta ? `<div class="gd-cta"><button class="btn big primary" data-gd="campana">${ico('nav_campana', 32)} ${T('Jugar la campaña')}</button>
        <button class="btn big" data-gd="lobby">${ico('nav_raids', 32)} ${T('Raids online')}</button></div>` : ''}`;
    void art.offsetWidth; art.classList.add('in');
    el.querySelector('[data-gd="prev"]').disabled = i === 0;
    el.querySelector('[data-gd="next"]').textContent = i === PAGES.length - 1 ? T('¡A jugar!') : `${T('Siguiente')} ▶`;
    const navOn = el.querySelector('.gd-nav .on'); if (navOn) navOn.scrollIntoView({ block: 'nearest' });
    animatePortraits();
    if (p.scene && Object.keys(sprites).length) {
      try { scene = p.scene(art.querySelector('.gd-stage')); } catch (err) { console.warn('[guía] escena', err); }
    }
  }
  function loop(now) {
    const dt = clamp((now - last) / 1000, 0, 0.1); last = now;
    if (scene) { try { scene.tick(dt); } catch (err) { console.warn('[guía] escena', err); scene = null; } }
    raf = requestAnimationFrame(loop);
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(page + 1);
    else if (e.key === 'ArrowLeft') show(page - 1);
  }
  function open(i = 0) {
    if (!el) build();
    el.classList.remove('hidden'); document.addEventListener('keydown', onKey);
    page = i; show(i);
    last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    localStorage.setItem('ros_guide_seen', '1');
    document.querySelectorAll('[data-guia]').forEach(b => b.classList.remove('nuevo'));
  }
  function close() {
    if (!el) return;
    el.classList.add('hidden'); scene = null; cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey);
  }

  document.addEventListener('click', e => { if (e.target.closest('[data-guia]')) open(0); });
  if (!localStorage.getItem('ros_guide_seen')) document.querySelectorAll('[data-guia]').forEach(b => b.classList.add('nuevo'));
  return { open, close, get scene() { return scene; } };
})();
