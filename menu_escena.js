'use strict';
// Escena del menú principal: en vez de una fila de retratos, pequeñas historias graciosas entre héroes y enemigos
// (un enemigo dormido al que despiertan, un jefe que acaba huyendo de los refuerzos, un desfile que cae como un dominó…).
// Usa las hojas de sprites ya cargadas (`sprites`, engine.js). Solo corre mientras se ve el menú.
const MenuEscena = (() => {
  const H = 84, GROUND = 72, F = 32;
  const cv = document.getElementById('menuScene');
  const ctx = cv && cv.getContext('2d');
  const COIN = new Image(); COIN.src = 'assets/ui/moneda_mano.png';
  let W = 240, coin = null, actors = [], fx = [], events = [], t = 0, dur = 0, fade = 0, shake = 0, last = 0, running = false, queue = [], uidA = 0;

  const heroes = () => Object.keys(TYPES).filter(k => sprites[k]);
  const enemies = big => Object.keys(ENEMY_DEFS).filter(k => sprites[k] && !!ENEMY_DEFS[k].boss === big);
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  const pickN = (a, n) => [...a].sort(() => Math.random() - 0.5).slice(0, n);

  // ---------- actores ----------
  function actor(type, x, o = {}) {
    const a = { id: ++uidA, type, x, dir: o.dir || 'right', anim: 'idle', at: Math.random(), tx: null, speed: 0, rate: 1,
      enemy: !!ENEMY_DEFS[type], sleep: false, bubble: null, hopT: 0, flashT: 0, ang: 0, angTo: 0, ...o };
    actors.push(a); return a;
  }
  /** Andar hasta x (px/s). rate: velocidad de la animación (de puntillas, carrera…). */
  function go(a, x, speed, rate = 1) { a.tx = x; a.speed = speed; a.rate = rate; a.anim = 'walk'; a.dir = x > a.x ? 'right' : 'left'; a.sleep = false; }
  /** Andar hasta x tardando `secs` segundos (así la historia dura lo mismo en el móvil y en el ordenador). */
  function goIn(a, x, secs, rate = 1) { go(a, x, Math.max(1, Math.abs(x - a.x) / secs), rate); }
  function stop(a, dir) { a.tx = null; a.anim = 'idle'; a.rate = 1; if (dir) a.dir = dir; }
  function say(a, txt, d = 1.4) { a.bubble = { txt, t: 0, d }; }
  function hop(a) { a.hopT = 0.35; }
  function attack(a) { a.anim = 'attack'; a.at = 0; a.tx = null; }
  /** Recibe un golpe: destello blanco, chispas y retrocede un poco. */
  function hit(a) {
    a.flashT = 0.15; const back = a.dir === 'right' ? -1 : 1; a.x += back * 3;
    for (let i = 0; i < 7; i++) fx.push({ x: a.x - back * 5, y: GROUND - 10, vx: (Math.random() - 0.5) * 70, vy: -20 - Math.random() * 40, t: 0, life: 0.35, c: i % 2 ? '#fff6c0' : '#ffb03a', s: 1 });
  }
  /** Se cae de bruces hacia donde mira (y se queda en el suelo hasta levantarse). */
  function fall(a) { a.angTo = (a.dir === 'right' ? 1 : -1) * Math.PI / 2; a.anim = 'idle'; a.tx = null; puff(a.x + (a.dir === 'right' ? 8 : -8), 5); }
  function getUp(a) { a.angTo = 0; hop(a); }
  function puff(x, n = 8, color = '#c9b48a') {
    for (let i = 0; i < n; i++) fx.push({ x, y: GROUND - 2, vx: (Math.random() - 0.5) * 50, vy: -10 - Math.random() * 25, t: 0, life: 0.5, c: color, s: 2 });
  }
  /** Bailar `secs` segundos: saltitos girando de un lado a otro (y notas musicales). */
  function dance(a, secs, step = 0.4) {
    for (let k = 0; k * step < secs; k++) setTimeoutScene(() => {
      hop(a); a.dir = a.dir === 'right' ? 'left' : 'right';
      fx.push({ x: a.x + (Math.random() - 0.5) * 10, y: GROUND - 26, vx: (Math.random() - 0.5) * 10, vy: -18, t: 0, life: 0.8, c: '#f3c45a', s: 2 });
    }, k * step);
    if (ENEMY_DEFS[a.type]?.boss) setTimeoutScene(() => rumble(0.8), 0);
  }
  function rumble(k = 1) { shake = Math.max(shake, k); }
  const at = (time, fn) => events.push({ time, fn });
  // jefes grandes (hoja de más de 32 px) que caben en la escena
  const bigBosses = () => Object.keys(ENEMY_DEFS).filter(k => sprites[k] && ENEMY_DEFS[k].boss && sprites[k].idle.fs > F && k !== 'carro_asedio');

  // ---------- historias ----------
  const STORIES = {
    // Un enemigo duerme; los héroes se acercan de puntillas, uno estornuda, el enemigo sale corriendo y lo persiguen
    siesta() {
      const e = actor(pickOne(enemies(false)), W * 0.62, { dir: 'left', sleep: true });
      const hs = pickN(heroes(), 3).map((h, i) => actor(h, -20 - i * 22));
      hs.forEach((h, i) => goIn(h, W * 0.22 - i * 22, 3.2, 0.45));
      at(0.6, () => say(e, 'Zzz', 3.2));
      at(4.2, () => { hs.forEach(h => goIn(h, h.x + W * 0.12, 2, 0.3)); });
      at(6.2, () => { hs.forEach(h => stop(h)); say(hs[2], '¡Achís!', 1.1); hop(hs[2]); });
      at(7.0, () => { e.sleep = false; hop(e); say(e, '!', 0.8); e.dir = 'left'; });
      at(7.8, () => { go(e, W + 40, 95, 2.2); e.dir = 'right'; say(e, '¡Socorro!', 1.2); puff(e.x); });
      at(8.3, () => { say(hs[0], '¡A por él!', 1.2); hs.forEach((h, i) => setTimeoutScene(() => go(h, W + 60 + i * 20, 80, 2), i * 0.15)); });
      dur = 11;
    },
    // Un héroe pasea cantando; un jefe le ruge y el héroe huye. El jefe se ríe… y el héroe vuelve con sus amigos: ahora huye el jefe
    refuerzos() {
      const ks = pickN(heroes(), 5);
      const h = actor(ks[0], -16);
      const boss = actor(pickOne(bigBosses()), W + 30, { dir: 'left' });
      goIn(h, W * 0.32, 3);
      at(0.4, () => say(h, '♪ ♫', 2.6));
      at(2.0, () => goIn(boss, W * 0.74, 2.6));
      at(3.3, () => { stop(h, 'right'); say(h, '?', 0.9); });
      at(4.8, () => { say(boss, '¡GRRR!', 1.3); hop(boss); rumble(1.5); });
      at(5.4, () => { say(h, '!!', 0.7); hop(h); });
      at(6.1, () => { go(h, -30, 120, 2.6); puff(h.x); goIn(boss, W * 0.5, 1.4); });
      at(7.6, () => { stop(boss, 'left'); say(boss, '¡Ja, ja!', 1.4); });
      at(9.2, () => {   // vuelve con refuerzos: el héroe delante y los demás detrás
        const crew = [h, ...ks.slice(1).map((k, i) => actor(k, -30 - (i + 1) * 18))];
        h.x = -12;
        crew.forEach((c, i) => goIn(c, W * 0.3 - i * 16, 1.1, 2.2));
      });
      at(10.4, () => { stop(h, 'right'); say(h, '¡Ese!', 1); hop(h); });
      at(11.2, () => say(boss, '…', 0.9));
      at(12.2, () => { boss.dir = 'right'; say(boss, '¡Mamá!', 1.3); go(boss, W + 70, 110, 2.6); puff(boss.x, 10); });
      at(12.6, () => actors.filter(a => !a.enemy).forEach((c, i) => setTimeoutScene(() => go(c, W + 60 + i * 18, 90, 2.2), i * 0.08)));
      dur = 15;
    },
    // Desfile: los héroes marchan y el jefe grita «¡Alto!»; el último va distraído, choca… y caen todos como fichas de dominó
    desfile() {
      const line = pickN(heroes(), 5).map((k, i) => actor(k, -16 - i * 27));
      const last = line[line.length - 1], lead = line[0];
      const stopX = i => W * 0.74 - i * 27;
      line.slice(0, -1).forEach((a, i) => goIn(a, stopX(i), 4, 0.9));
      goIn(last, stopX(4) + 7, 4.6, 0.9);        // el despistado sigue andando un poco más
      at(0.8, () => say(lead, '¡Un, dos!', 1.4));
      at(2.6, () => say(last, '♪', 2));
      at(3.6, () => say(lead, '¡Alto!', 1.2));
      at(4.6, () => { say(last, '¡Uy!', 1); line.slice(0, -1).reverse().forEach((a, i) => setTimeoutScene(() => fall(a), i * 0.18)); });
      at(5.6, () => { stop(last, 'right'); hop(last); });
      at(6.6, () => say(lead, '…', 1));
      at(7.8, () => line.slice(0, -1).forEach((a, i) => setTimeoutScene(() => getUp(a), i * 0.15)));
      at(8.6, () => { lead.dir = 'left'; say(lead, '¡Ejem!', 1.2); });
      at(9.8, () => say(last, 'Perdón…', 1.2));
      at(11.0, () => { lead.dir = 'right'; line.forEach(a => go(a, a.x + W, 40, 0.9)); });
      dur = 13.5;
    },
    // Duelo: héroe y enemigo pelean cara a cara… hasta que llega un jefe enorme y huyen los dos juntos
    duelo() {
      const c = W * 0.42;
      const h = actor(pickOne(heroes()), -16);
      const e = actor(pickOne(enemies(false)), W + 16, { dir: 'left' });
      goIn(h, c - 11, 2.2); goIn(e, c + 11, 2.2);
      at(2.3, () => { stop(h, 'right'); stop(e, 'left'); });
      at(2.6, () => say(h, '¡En guardia!', 1.2));
      at(3.8, () => say(e, '¡Grr!', 0.9));
      at(4.8, () => attack(h)); at(5.05, () => hit(e));
      at(5.5, () => attack(e)); at(5.75, () => hit(h));
      at(6.2, () => attack(h)); at(6.45, () => hit(e));
      let boss;
      at(6.9, () => { boss = actor(pickOne(bigBosses()), W + 40, { dir: 'left' }); goIn(boss, c + 52, 2.6); });
      at(7.6, () => { e.dir = 'right'; say(h, '?', 1); say(e, '?', 1); });
      at(9.6, () => { say(boss, '¡GRRR!', 1.2); hop(boss); rumble(1.5); });
      at(10.1, () => { say(h, '!', 0.6); say(e, '!', 0.6); hop(h); hop(e); });
      at(10.7, () => { go(h, -40, 120, 2.6); go(e, -30, 120, 2.6); puff(h.x); puff(e.x); });
      at(12.0, () => say(boss, '¿Y la pelea?', 1.6));
      dur = 14;
    },
    // Persecución de ida y vuelta: cada vez el que perseguía huye de alguien más grande… y al final todos huyen de una gotita
    persecucion() {
      const ks = pickN(heroes(), 3), small = enemies(false);
      const tiny = sprites.gotita ? 'gotita' : pickOne(small);
      const h = actor(ks[0], -16), e = actor(pickOne(small.filter(k => k !== tiny)), -50);
      const run = (a, x, secs) => { goIn(a, x, secs, 2.4); puff(a.x); };
      at(0.1, () => { run(h, W + 30, 2.3); run(e, W + 10, 2.5); });
      at(0.8, () => say(e, '¡Grr!', 1));
      at(3.0, () => {   // vuelta: el enemigo huye de tres héroes
        e.x = W + 16; run(e, -40, 2.4); say(e, '¡Socorro!', 1.2);
        const crew = [h, ...ks.slice(1).map(k => actor(k, W + 40))];
        crew.forEach((c, i) => { c.x = W + 40 + i * 20; run(c, -60 - i * 20, 2.8); });
      });
      let boss;
      at(6.2, () => {   // ida: los héroes huyen de un jefe
        actors.filter(a => !a.enemy).forEach((c, i) => { c.x = -16 - i * 20; run(c, W + 40 + i * 20, 2.6); });
        boss = actor(pickOne(bigBosses()), -90); run(boss, W + 60, 3);
        setTimeoutScene(() => say(boss, '¡GRRR!', 1.2), 1.1);
      });
      at(9.6, () => {   // vuelta: el jefe huye… de una gotita
        boss.x = W + 30; run(boss, -50, 2.2); say(boss, '¡Mamá!', 1.2);
        const g = actor(tiny, W + 70, { dir: 'left' }); goIn(g, W * 0.45, 2.1, 2.4);
        setTimeoutScene(() => { stop(g, 'left'); }, 2.15);
        setTimeoutScene(() => { say(g, '¡Je!', 1.2); hop(g); }, 2.4);
      });
      dur = 14;
    },
    // Baile: un héroe y un enemigo se encuentran para pelear… pero el héroe se pone a bailar y acaban bailando todos
    baile() {
      const c = W * 0.45;
      const h = actor(pickOne(heroes()), -16), e = actor(pickOne(enemies(false)), W + 16, { dir: 'left' });
      goIn(h, c - 13, 2.2); goIn(e, c + 13, 2.2);
      at(2.3, () => { stop(h, 'right'); stop(e, 'left'); });
      at(2.6, () => { say(e, '¡Grr!', 1); attack(e); });
      at(3.8, () => { say(h, '♪ ♫', 4); dance(h, 3.6); });
      at(4.6, () => say(e, '?', 1));
      at(6.0, () => { say(e, '♪', 3); dance(e, 6.4); });
      let boss;
      at(7.0, () => { boss = actor(pickOne(bigBosses()), W + 40, { dir: 'left' }); goIn(boss, c + 54, 2); });
      at(7.4, () => dance(h, 5));
      at(9.2, () => say(boss, '…', 1));
      at(10.4, () => { say(boss, '♪ ♫', 2); dance(boss, 2.5, 0.5); });
      dur = 13;
    },
    // Emboscada: un enemigo sigue de puntillas a un héroe; cada vez que el héroe se gira, el enemigo disimula… hasta el «¡Bu!»
    emboscada() {
      const h = actor(pickOne(heroes()), -16), e = actor(pickOne(enemies(false)), -50);
      const leg = (to, secs) => { goIn(h, to, secs, 0.8); goIn(e, to - 30, secs, 0.45); };
      leg(W * 0.32, 2.8);
      at(3.1, () => { stop(h, 'left'); say(h, '?', 1); stop(e, 'left'); say(e, '♪', 1.4); });
      at(4.6, () => leg(W * 0.52, 1.8));
      at(6.7, () => { stop(h, 'left'); say(h, '¿?', 1); stop(e, 'left'); say(e, '♪ ♫', 1.4); });
      at(8.2, () => { h.dir = 'right'; goIn(e, h.x - 16, 1, 0.45); });
      at(9.3, () => stop(e, 'right'));
      at(9.5, () => { say(e, '¡Bu!', 1); hop(e); rumble(1); });
      at(9.8, () => { say(h, '!!', 0.8); h.dir = 'left'; hop(h); });
      at(10.1, () => { fall(h); h.angTo = Math.PI / 2; });   // se cae de espaldas, lejos del enemigo
      at(10.6, () => { say(e, '¡Ja, ja!', 1.3); hop(e); });
      at(11.6, () => { getUp(h); say(h, '¡Oye!', 1); });
      at(12.0, () => { go(e, -40, 90, 2.4); e.dir = 'left'; puff(e.x); });
      at(12.3, () => go(h, -60, 90, 2.4));
      dur = 14;
    },
    // Tesoro: un héroe y un enemigo ven una moneda a la vez, se pelean por ella… y un tercero se la lleva
    tesoro() {
      const c = W * 0.5;
      coin = { x: c, held: null };
      const h = actor(pickOne(heroes()), -16), e = actor(pickOne(enemies(false)), W + 16, { dir: 'left' });
      goIn(h, c - 50, 2.4); goIn(e, c + 50, 2.4);
      at(2.5, () => { say(h, '!', 0.8); say(e, '!', 0.8); hop(h); hop(e); });
      at(3.3, () => { goIn(h, c - 11, 0.7, 2.4); goIn(e, c + 11, 0.7, 2.4); });
      at(4.1, () => { stop(h, 'right'); stop(e, 'left'); say(h, '¡Mía!', 0.9); });
      at(5.2, () => say(e, '¡Mía!', 1));
      for (let i = 0; i < 4; i++) {
        at(5.6 + i * 0.55, () => { attack(h); attack(e); puff(c, 6); });
        at(5.85 + i * 0.55, () => { hit(h); hit(e); });
      }
      // el ladrón: cualquiera, héroe o enemigo
      let th;
      at(6.0, () => { th = actor(pickOne([...heroes(), ...enemies(false)].filter(k => k !== h.type && k !== e.type)), W + 20, { dir: 'left' }); goIn(th, c, 2.2, 0.5); });
      at(8.3, () => { coin.held = th; say(th, '¡Je, je!', 1.2); go(th, W + 40, 70, 2.2); });
      at(9.3, () => { stop(h, 'right'); stop(e, 'right'); say(h, '?', 1); say(e, '?', 1); });
      at(10.6, () => { say(e, '¡Eh!', 1); go(h, W + 60, 90, 2.4); go(e, W + 40, 90, 2.4); puff(c, 8); });
      dur = 13;
    },
  };
  // temporizador dentro de la escena (se cancela al cambiar de historia)
  function setTimeoutScene(fn, d) { events.push({ time: t + d, fn }); }

  function nextStory() {
    actors = []; fx = []; events = []; t = 0; fade = 0; shake = 0; coin = null;
    if (!queue.length) queue = Object.keys(STORIES).sort(() => Math.random() - 0.5);
    STORIES[queue.shift()]();
  }

  // ---------- bucle ----------
  function update(dt) {
    t += dt;
    events.sort((a, b) => a.time - b.time);
    while (events.length && events[0].time <= t) events.shift().fn();
    for (const a of actors) {
      a.at += dt * (a.anim === 'walk' ? a.rate : 1);
      if (a.tx != null) {
        const d = a.tx - a.x, step = a.speed * dt;
        if (Math.abs(d) <= step) { a.x = a.tx; stop(a); } else a.x += Math.sign(d) * step;
      }
      if (a.anim === 'attack' && a.at >= 0.5) { a.anim = 'idle'; a.at = 0; }
      a.hopT = Math.max(0, a.hopT - dt);
      a.flashT = Math.max(0, a.flashT - dt);
      a.ang += (a.angTo - a.ang) * Math.min(1, dt * 14);
      if (a.bubble && (a.bubble.t += dt) > a.bubble.d) a.bubble = null;
      // los jefes hacen temblar el suelo al andar
      if (ENEMY_DEFS[a.type]?.boss && a.anim === 'walk' && a.x > -10 && a.x < W + 10 && (shake = Math.max(shake, 0.5)) && Math.random() < dt * 6) fx.push({ x: a.x + (Math.random() - 0.5) * 16, y: GROUND, vx: 0, vy: -8, t: 0, life: 0.4, c: '#8a7a5a', s: 2 });
    }
    shake = Math.max(0, shake - dt * 3);
    fx = fx.filter(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; return p.t < p.life; });
    if (t > dur - 0.6) fade = Math.min(1, (t - (dur - 0.6)) / 0.6);
    if (t >= dur && running) nextStory();
  }

  function draw() {
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0) ctx.translate(Math.round((Math.random() - 0.5) * 2 * shake), Math.round((Math.random() - 0.5) * shake));
    ctx.globalAlpha = 1 - fade;
    // suelo: una franja de hierba con sombra
    ctx.fillStyle = '#00000040'; ctx.fillRect(0, GROUND + 1, W, 3);
    for (const a of [...actors].sort((p, q) => p.x - q.x)) drawActor(a);
    if (coin && COIN.complete && COIN.naturalWidth) {
      const cx = coin.held ? coin.held.x : coin.x, cy = coin.held ? GROUND - 22 : GROUND - 9 + Math.sin(t * 4) * 1.5;
      ctx.drawImage(COIN, Math.round(cx - 6), Math.round(cy), 12, 12);
      if (!coin.held && Math.random() < 0.06) fx.push({ x: cx + (Math.random() - 0.5) * 10, y: cy + Math.random() * 6, vx: 0, vy: -10, t: 0, life: 0.5, c: '#fff6c0', s: 1 });
    }
    for (const p of fx) { ctx.globalAlpha = (1 - fade) * (1 - p.t / p.life); ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s); }
    ctx.globalAlpha = 1 - fade;
    for (const a of actors) if (a.bubble) drawBubble(a);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawActor(a) {
    const set = sprites[a.type] && sprites[a.type][a.sleep ? 'idle' : a.anim]; if (!set) return;
    const fs = set.fs || F, img = a.flashT > 0 && set.flash ? set.flash : a.enemy ? set.enemy : set.ally;
    const cols = ANIM[a.anim].cols;
    let f = a.sleep ? 0 : Math.floor(a.at * ANIM[a.anim].fps) % cols;
    if (a.anim === 'attack') f = Math.min(cols - 1, Math.floor(a.at * ANIM.attack.fps));
    const lift = a.hopT > 0 ? Math.sin((1 - a.hopT / 0.35) * Math.PI) * 8 : 0;
    const x = Math.round(a.x), y = GROUND - lift;
    ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.ellipse(x, GROUND, fs * 0.22, 2.2, 0, 0, 7); ctx.fill();   // sombra
    ctx.save();
    ctx.translate(x, Math.round(y));
    if (a.sleep) ctx.scale(1 + Math.sin(t * 2) * 0.03, 1 - Math.sin(t * 2) * 0.04);          // respira dormido
    if (a.ang) ctx.rotate(a.ang);                                                             // caído en el suelo
    ctx.drawImage(img, f * fs, ROW[a.dir] * fs, fs, fs, -fs / 2, -Math.round(fs * SPRITE_FOOT), fs, fs);
    ctx.restore();
  }

  function drawBubble(a) {
    const set = sprites[a.type] && sprites[a.type].idle; const fs = (set && set.fs) || F;
    const b = a.bubble, k = Math.min(1, b.t / 0.12);
    const txt = /[a-z]/i.test(b.txt) ? T(b.txt) : b.txt;
    ctx.font = '10px PixelRaid, monospace';
    const w = Math.ceil(ctx.measureText(txt).width) + 6, h = 12;
    const bx = Math.round(Math.max(2, Math.min(W - w - 2, a.x - w / 2))), by = Math.round(GROUND - fs * (SPRITE_FOOT - SPRITE_HEAD) - h - 6 - (1 - k) * 4);
    ctx.globalAlpha = (1 - fade) * Math.min(1, (b.d - b.t) / 0.2) * k;
    ctx.fillStyle = '#100000'; ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
    ctx.fillStyle = '#fdf7e0'; ctx.fillRect(bx, by, w, h);
    const px = Math.max(bx + 2, Math.min(bx + w - 3, Math.round(a.x)));
    ctx.fillStyle = '#100000'; ctx.fillRect(px - 1, by + h + 1, 3, 1); ctx.fillRect(px, by + h + 2, 1, 1);   // piquito
    ctx.fillStyle = '#fdf7e0'; ctx.fillRect(px - 1, by + h, 3, 1);
    ctx.fillStyle = '#2a1608'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(txt, bx + w / 2, by + 10);
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    update(dt); draw();
    requestAnimationFrame(frame);
  }

  function resize() {
    // ancho lógico según el sitio: en el móvil se ve más de cerca (menos píxeles de ancho = personajes más grandes)
    const cssW = cv.clientWidth || 960;
    const k = cssW < 500 ? 2 : 4;
    W = Math.max(160, Math.round(cssW / k));
    cv.width = W; cv.height = H;
  }

  // clic: el personaje bajo el ratón da un salto y dice algo
  cv && cv.addEventListener('click', e => {
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width;
    const a = actors.filter(p => Math.abs(p.x - x) < 12).sort((p, q) => Math.abs(p.x - x) - Math.abs(q.x - x))[0];
    if (!a) return;
    hop(a); say(a, pickOne(a.enemy ? ['¡Grr!', '¡Ay!', '¿Eh?'] : ['¡Hey!', '¡Ja!', '¡A la raid!']), 1);
    Juice.burst(e.clientX, e.clientY, { n: 8, shape: 'star', speed: 160, gravity: 200, size: 6, life: 0.5 });
    Juice.sfx('placeEpic');
  });

  return {
    /** Arranca (o sigue) la escena; se para sola al salir del menú. */
    start() {
      if (!cv || running) return;
      if (!heroes().length) { setTimeout(() => S.screen === 'menu' && this.start(), 300); return; }
      resize(); running = true; last = performance.now();
      if (!actors.length) nextStory();
      requestAnimationFrame(frame);
    },
    stop() { running = false; },
    resize() { if (cv) resize(); },
    /** Para grabar vídeos (tools/video_menu.mjs): una historia concreta, avanzando el tiempo a mano. */
    _grabar: {
      historias: () => Object.keys(STORIES),
      empezar(nombre, ancho = 240) { running = false; W = ancho; cv.width = W; cv.height = H; actors = []; fx = []; events = []; t = 0; fade = 0; shake = 0; coin = null; STORIES[nombre](); return dur; },
      paso(dt) { update(dt); draw(); },
      canvas: cv,
    },
  };
})();
window.addEventListener('resize', () => MenuEscena.resize());
