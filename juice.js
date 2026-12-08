'use strict';
/* =========================================================
   RaidOnStream — "juice": sonidos sintetizados, partículas de interfaz,
   números animados, iconos que vuelan a la cartera y celebraciones.
   No usa archivos de audio: todo se genera con Web Audio.
   ========================================================= */
const Juice = (() => {
  // ---------------- Sonido ----------------
  let ac = null, master = null, noiseBuf = null;
  let muted = localStorage.getItem('ros_muted') === '1';
  const VOL = 0.45;
  const lastPlay = {};
  let recent = [];

  function audio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = muted ? 0 : VOL;
      const comp = ac.createDynamicsCompressor();
      master.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  // el navegador solo deja sonar audio tras un gesto del usuario
  addEventListener('pointerdown', audio, { passive: true });
  addEventListener('keydown', audio, { passive: true });

  function tone({ f = 440, f2 = 0, type = 'square', dur = 0.1, vol = 0.15, at = 0, attack = 0.004 }) {
    const t0 = ac.currentTime + at;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.03);
  }
  function noise({ dur = 0.15, vol = 0.2, at = 0, f = 1200, f2 = 0, q = 1, filter = 'bandpass' }) {
    const t0 = ac.currentTime + at;
    const s = ac.createBufferSource(), bq = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    bq.type = filter; bq.Q.value = q; bq.frequency.setValueAtTime(f, t0);
    if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(bq); bq.connect(g); g.connect(master);
    s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.03);
  }
  const arp = (notes, step, o) => notes.forEach((f, i) => tone({ ...o, f, at: (o.at || 0) + i * step }));

  // Cada sonido: [intervalo mínimo entre repeticiones (s), función]
  const SFX = {
    click:    [0.03, () => { tone({ f: 520, f2: 880, type: 'square', dur: 0.06, vol: 0.06 }); }],
    hover:    [0.05, () => { tone({ f: 1400, type: 'sine', dur: 0.035, vol: 0.025 }); }],
    tab:      [0.03, () => { tone({ f: 700, f2: 1000, type: 'triangle', dur: 0.07, vol: 0.08 }); }],
    whoosh:   [0.08, () => { noise({ dur: 0.18, vol: 0.06, f: 400, f2: 2400, q: 2 }); }],
    error:    [0.15, () => { tone({ f: 190, f2: 120, type: 'sawtooth', dur: 0.2, vol: 0.08 }); tone({ f: 140, f2: 90, type: 'square', dur: 0.2, vol: 0.05, at: 0.06 }); }],
    coin:     [0.045, () => { tone({ f: 988, type: 'square', dur: 0.06, vol: 0.06 }); tone({ f: 1319, type: 'square', dur: 0.14, vol: 0.06, at: 0.055 }); }],
    key:      [0.06, () => { tone({ f: 1760, f2: 2640, type: 'triangle', dur: 0.09, vol: 0.08 }); tone({ f: 2640, type: 'sine', dur: 0.15, vol: 0.05, at: 0.06 }); }],
    potion:   [0.06, () => { [0, 0.05, 0.1].forEach((a, i) => tone({ f: 300 + i * 160, f2: 700 + i * 200, type: 'sine', dur: 0.07, vol: 0.07, at: a })); }],
    card:     [0.05, () => { noise({ dur: 0.08, vol: 0.06, f: 3000, q: 0.8 }); tone({ f: 660, f2: 990, type: 'triangle', dur: 0.08, vol: 0.06 }); }],
    buy:      [0.1, () => { arp([784, 988, 1175, 1568], 0.06, { type: 'square', dur: 0.12, vol: 0.06 }); }],
    chestHit: [0.05, () => { noise({ dur: 0.12, vol: 0.18, f: 300, filter: 'lowpass' }); tone({ f: 140, f2: 70, type: 'sine', dur: 0.15, vol: 0.2 }); }],
    charge:   [0.3, () => { tone({ f: 200, f2: 900, type: 'sawtooth', dur: 0.75, vol: 0.04 }); noise({ dur: 0.75, vol: 0.05, f: 500, f2: 4000, q: 4 }); }],
    chestOpen:[0.2, () => { noise({ dur: 0.5, vol: 0.25, f: 2000, f2: 200, filter: 'lowpass' }); tone({ f: 90, f2: 40, type: 'sine', dur: 0.4, vol: 0.3 });
                arp([523, 659, 784, 1047, 1319], 0.05, { type: 'triangle', dur: 0.3, vol: 0.08, at: 0.05 }); }],
    reveal:   [0.08, () => { tone({ f: 784, f2: 1568, type: 'sine', dur: 0.18, vol: 0.09 }); tone({ f: 2093, type: 'triangle', dur: 0.25, vol: 0.04, at: 0.1 }); }],
    revealBig:[0.1, () => { arp([659, 831, 988, 1319, 1661], 0.045, { type: 'square', dur: 0.2, vol: 0.06 }); noise({ dur: 0.4, vol: 0.05, f: 6000, q: 0.5 }); }],
    levelUp:  [0.3, () => { arp([523, 659, 784, 1047, 1319, 1568], 0.07, { type: 'square', dur: 0.16, vol: 0.06 });
                [1047, 1319, 1568].forEach(f => tone({ f, type: 'triangle', dur: 0.7, vol: 0.05, at: 0.45 })); }],
    place:    [0.04, () => { noise({ dur: 0.12, vol: 0.14, f: 600, filter: 'lowpass' }); tone({ f: 220, f2: 80, type: 'sine', dur: 0.14, vol: 0.14 }); }],
    placeEpic:[0.08, () => { noise({ dur: 0.15, vol: 0.14, f: 600, filter: 'lowpass' }); arp([659, 988, 1319], 0.04, { type: 'triangle', dur: 0.2, vol: 0.06 }); }],
    hit:      [0.035, () => { noise({ dur: 0.06, vol: 0.07, f: 1800 + Math.random() * 800, q: 1.2 }); }],
    hitHeavy: [0.06, () => { noise({ dur: 0.12, vol: 0.14, f: 500, filter: 'lowpass' }); tone({ f: 110, f2: 45, type: 'sine', dur: 0.14, vol: 0.18 }); }],
    shoot:    [0.05, () => { noise({ dur: 0.07, vol: 0.035, f: 3500, f2: 1500, q: 3 }); }],
    boom:     [0.08, () => { noise({ dur: 0.35, vol: 0.2, f: 900, f2: 120, filter: 'lowpass' }); tone({ f: 80, f2: 35, type: 'sine', dur: 0.3, vol: 0.22 }); }],
    heal:     [0.08, () => { tone({ f: 660 + Math.random() * 80, f2: 1100, type: 'sine', dur: 0.16, vol: 0.04 }); }],
    buff:     [0.12, () => { arp([523, 784, 1047], 0.04, { type: 'triangle', dur: 0.12, vol: 0.05 }); }],
    death:    [0.06, () => { tone({ f: 420, f2: 70, type: 'sawtooth', dur: 0.22, vol: 0.045 }); }],
    bossDie:  [0.5, () => { noise({ dur: 0.9, vol: 0.3, f: 1200, f2: 60, filter: 'lowpass' }); tone({ f: 70, f2: 25, type: 'sine', dur: 0.9, vol: 0.35 }); }],
    tick:     [0.2, () => { tone({ f: 1200, type: 'square', dur: 0.04, vol: 0.05 }); }],
    horn:     [1, () => { [[196, 0], [262, 0.18], [330, 0.36]].forEach(([f, a]) => { tone({ f, type: 'sawtooth', dur: a === 0.36 ? 0.7 : 0.2, vol: 0.06, at: a }); tone({ f: f / 2, type: 'square', dur: a === 0.36 ? 0.7 : 0.2, vol: 0.04, at: a }); });
                noise({ dur: 0.3, vol: 0.12, f: 200, filter: 'lowpass', at: 0.36 }); }],
    victory:  [1, () => { arp([523, 659, 784], 0.12, { type: 'square', dur: 0.14, vol: 0.07 });
                [523, 659, 784, 1047].forEach(f => tone({ f, type: 'square', dur: 0.9, vol: 0.045, at: 0.4 }));
                noise({ dur: 0.8, vol: 0.05, f: 7000, q: 0.5, at: 0.4 }); }],
    defeat:   [1, () => { arp([392, 330, 262, 196], 0.2, { type: 'triangle', dur: 0.3, vol: 0.09 }); tone({ f: 98, type: 'sawtooth', dur: 0.9, vol: 0.04, at: 0.8 }); }],
  };

  function sfx(name, { force = false } = {}) {
    if (muted) return;
    const s = SFX[name]; if (!s) return;
    if (!audio() || ac.state !== 'running') return;
    const now = ac.currentTime;
    if (!force && lastPlay[name] && now - lastPlay[name] < s[0]) return;
    recent = recent.filter(t => now - t < 0.1);
    if (recent.length > 10) return;                  // no saturar en batallas grandes
    recent.push(now); lastPlay[name] = now;
    s[1]();
  }
  function setMuted(m) {
    muted = m; localStorage.setItem('ros_muted', m ? '1' : '0');
    if (master) master.gain.value = m ? 0 : VOL;
  }

  // ---------------- Capa de partículas ----------------
  const fx = document.createElement('canvas');
  fx.id = 'fxLayer';
  const fc = fx.getContext('2d');
  let parts = [], running = false, lastT = 0;
  function resize() { fx.width = innerWidth * devicePixelRatio; fx.height = innerHeight * devicePixelRatio; }
  addEventListener('resize', resize);
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(fx); resize(); });
  if (document.body) { document.body.appendChild(fx); resize(); }

  const PALETTES = {
    gold: ['#ffe07a', '#f3c45a', '#fff4c0', '#ffb030'],
    confetti: ['#ff5a6a', '#ffd23a', '#4cd964', '#5ab0ff', '#c77dff', '#ff8a3a'],
    blue: ['#8fc4ff', '#d8ecff', '#5a9aff'],
    purple: ['#c58aff', '#e8d0ff', '#9a5aff'],
    green: ['#6cff8a', '#d0ffd8', '#3ad060'],
    red: ['#ff5a5a', '#ffb0a0', '#c02a2a'],
  };
  function burst(x, y, { n = 24, colors = 'gold', speed = 380, gravity = 900, size = 6, life = 0.9, shape = 'sq', spread = Math.PI * 2, dir = -Math.PI / 2 } = {}) {
    const pal = PALETTES[colors] || colors;
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread, v = speed * (0.35 + Math.random() * 0.65);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: gravity, t: 0, life: life * (0.6 + Math.random() * 0.6),
        s: size * (0.6 + Math.random() * 0.8), c: pal[(Math.random() * pal.length) | 0], shape,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14 });
    }
    start();
  }
  function center(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function burstEl(el, opts) { if (!el) return; const c = center(el); burst(c.x, c.y, opts); }
  function confetti(n = 120) {
    for (let i = 0; i < n; i++) {
      parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 160, vy: 120 + Math.random() * 200,
        g: 120, t: 0, life: 2.5 + Math.random() * 1.5, s: 6 + Math.random() * 6, c: PALETTES.confetti[i % 6], shape: 'confetti',
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, wob: Math.random() * 6 });
    }
    start();
  }
  function star(c, r) {
    c.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.35 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    c.closePath(); c.fill();
  }
  function start() { if (!running) { running = true; lastT = performance.now(); requestAnimationFrame(frame); } }
  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    const k = devicePixelRatio;
    fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, fx.width, fx.height);
    fc.setTransform(k, 0, 0, k, 0, 0);
    parts = parts.filter(p => {
      p.t += dt; if (p.t >= p.life) return false;
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.shape === 'confetti') { p.vx *= 0.99; p.x += Math.sin(p.t * 4 + p.wob) * 40 * dt; }
      else { p.vx *= 0.985; }
      const a = Math.min(1, (p.life - p.t) / 0.3);
      fc.globalAlpha = a; fc.fillStyle = p.c;
      fc.save(); fc.translate(p.x, p.y); fc.rotate(p.rot);
      if (p.shape === 'star') { fc.globalCompositeOperation = 'lighter'; star(fc, p.s); }
      else if (p.shape === 'confetti') fc.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2 * Math.abs(Math.cos(p.t * 6 + p.wob)) + 1);
      else fc.fillRect(-p.s / 2, -p.s / 2, p.s, p.s);
      fc.restore();
      return true;
    });
    fc.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(frame); else { running = false; fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, fx.width, fx.height); }
  }

  // ---------------- Iconos que vuelan ----------------
  const WALLET_SFX = { wCoins: 'coin', wKeys: 'key', wPotions: 'potion', wTokens: 'coin' };
  /** Lanza `n` iconos desde `from` (elemento o {x,y}) hasta el elemento `to`, en arco. */
  function flyTo(from, to, icon, n = 6, { onArrive, delay = 0 } = {}) {
    const target = typeof to === 'string' ? document.getElementById(to) : to;
    if (!target) return;
    const a = from && from.getBoundingClientRect ? center(from) : from || { x: innerWidth / 2, y: innerHeight / 2 };
    const sound = WALLET_SFX[target.id];
    n = Math.max(1, Math.min(14, n));
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'fly-icon';
      if (/^[a-z_]+$/.test(icon)) el.innerHTML = `<img src="assets/ui/${icon}.png" width="32" height="32" alt="">`; else el.textContent = icon;
      document.body.appendChild(el);
      const b = center(target);
      const sx = a.x + (Math.random() - 0.5) * 60, sy = a.y + (Math.random() - 0.5) * 40;
      const mx = (sx + b.x) / 2 + (Math.random() - 0.5) * 200, my = Math.min(sy, b.y) - 80 - Math.random() * 120;
      const dur = 650 + Math.random() * 250, d = delay + i * 60;
      el.animate([
        { transform: `translate(${a.x}px,${a.y}px) scale(0.2)`, opacity: 0 },
        { transform: `translate(${sx}px,${sy}px) scale(1.3)`, opacity: 1, offset: 0.15 },
        { transform: `translate(${mx}px,${my}px) scale(1.1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${b.x}px,${b.y}px) scale(0.6)`, opacity: 0.9 },
      ], { duration: dur, delay: d, easing: 'cubic-bezier(.45,0,.6,1)', fill: 'both' }).onfinish = () => {
        el.remove();
        bump(target.closest('span') || target);
        burst(b.x, b.y, { n: 5, size: 4, speed: 160, gravity: 300, life: 0.4 });
        if (sound) sfx(sound, { force: i % 2 === 0 });
        if (onArrive) onArrive(i);
      };
    }
  }

  // ---------------- Números y sacudidas ----------------
  const shown = new WeakMap();
  /** Anima el número de un elemento hasta `value` (contador que sube o baja). */
  function countTo(el, value, dur = 650) {
    if (!el) return;
    const st = shown.get(el);
    const from = st ? st.cur : value;
    if (st && st.raf) cancelAnimationFrame(st.raf);
    if (from === value) { el.textContent = value; shown.set(el, { cur: value }); return; }
    const host = el.closest('span') || el;
    host.classList.remove('gain', 'loss'); void host.offsetWidth;
    host.classList.add(value > from ? 'gain' : 'loss');
    const t0 = performance.now(), s = { cur: from };
    shown.set(el, s);
    const stepFn = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      s.cur = Math.round(from + (value - from) * e); el.textContent = s.cur;
      if (k < 1) s.raf = requestAnimationFrame(stepFn); else { s.cur = value; s.raf = 0; }
    };
    s.raf = requestAnimationFrame(stepFn);
  }
  function restartClass(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  const bump = el => restartClass(el, 'j-bump');
  const shake = el => restartClass(el, 'j-shake');

  /** Cartel grande en el centro de la pantalla (subida de nivel, acto completado...). */
  function banner(title, sub = '', kind = 'gold', icon = '') {
    const d = document.createElement('div');
    d.className = 'j-banner ' + kind;
    d.innerHTML = `<div class="j-rays"></div><div class="j-banner-in">${icon ? `<div class="j-banner-icon">${icon}</div>` : ''}<div class="j-banner-title">${title}</div>${sub ? `<div class="j-banner-sub">${sub}</div>` : ''}</div>`;
    document.body.appendChild(d);
    d.addEventListener('click', () => d.remove());
    setTimeout(() => d.classList.add('out'), 1900);
    setTimeout(() => d.remove(), 2400);
  }

  /** Escalonado de entrada de las tarjetas de una rejilla. */
  function stagger(container) {
    if (!container) return;
    [...container.children].forEach((c, i) => c.style.setProperty('--i', i));
    container.classList.remove('j-stagger'); void container.offsetWidth; container.classList.add('j-stagger');
    clearTimeout(container._stT);
    container._stT = setTimeout(() => container.classList.remove('j-stagger'), 600 + container.children.length * 50);
  }

  // ---------------- Botones: onda, sonido de clic y de paso ----------------
  const CLICKABLE = '.btn, .topbar nav button, .tab, .pickcard, .logo, [data-node], .menu-chars canvas';
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest(CLICKABLE);
    if (!b || b.disabled) return;
    if (b.matches('.btn')) {
      const r = b.getBoundingClientRect(), w = Math.max(r.width, r.height) * 2;
      const rip = document.createElement('span');
      rip.className = 'j-ripple';
      rip.style.cssText = `width:${w}px;height:${w}px;left:${e.clientX - r.left - w / 2}px;top:${e.clientY - r.top - w / 2}px`;
      b.appendChild(rip); setTimeout(() => rip.remove(), 550);
    }
    sfx(b.matches('.tab, .topbar nav button') ? 'tab' : 'click');
  });
  let lastHover = null;
  document.addEventListener('pointerover', e => {
    const b = e.target.closest('.btn.big, .pickcard, .topbar nav button, .raidcard, .chestcard, .shopcard, .charcard, [data-node]');
    if (b === lastHover) return;
    lastHover = b;
    if (b && !b.disabled) sfx('hover');
  });

  return { sfx, setMuted, get muted() { return muted; }, burst, burstEl, confetti, flyTo, countTo, bump, shake, banner, stagger, center,
    isVisible: () => false };
})();
