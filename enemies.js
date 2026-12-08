'use strict';
/* =========================================================
   RaidOnStream — enemigos y jefes de campaña
   Estadísticas tomadas del Excel de enemigos (Excel de diseño).
   El Excel solo da los niveles 1, 5, 10, 20 y 30: los intermedios se interpolan en línea recta.
   Sprites: personajes/enemigos/<id>/<id>_<anim>.png, dibujados por tools/gen_enemies.py.
   `sprite` + `tint` solo se usan si falta la hoja (la de un personaje, teñida).
   ========================================================= */

const ENEMY_LEVELS = [1, 5, 10, 20, 30];

// Campos: role (melee/ranged/armored/assassin), atkSpeed (ataques/s), moveSpeed, range (casillas),
// targetRange (casillas en las que busca su objetivo preferido), priority (roles que prefiere atacar),
// hp / dmg en los niveles de ENEMY_LEVELS. Fuente: nombre de la fila del Excel.
const ENEMY_DEFS = {
  // ---- enemigos ----
  barbaro: { name: T('Bárbaro orco'), desc: T('Cuerpo a cuerpo'), role: 'melee', src: 'Orc Barbarian',
    atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0, priority: [],
    hp: [14, 24, 49, 66, 190], dmg: [6, 10, 21, 28, 80],
    sprite: 'guerrero', tint: '#2f8a2a', alpha: 0.5 },
  arquero_goblin: { name: T('Arquero goblin'), desc: T('A distancia'), role: 'ranged', src: 'Goblin Archer', ranged: true,
    atkSpeed: 0.5, moveSpeed: 1, range: 7, targetRange: 7, priority: [],
    hp: [4, 7, 14, 19, 50], dmg: [2, 3, 7, 9, 27],
    sprite: 'arquero', tint: '#8aa81e', alpha: 0.5 },
  esqueleto: { name: T('Esqueleto blindado'), undead: true, desc: T('Tanque lento'), role: 'armored', src: 'Skeleton Tank',
    atkSpeed: 1, moveSpeed: 0.75, range: 1, targetRange: 0, priority: [],
    hp: [40, 70, 141, 189, 500], dmg: [1, 2, 4, 5, 14],
    sprite: 'caballero', tint: '#e8e2c8', alpha: 0.55 },
  picaro: { name: T('Pícaro goblin'), desc: T('Asesino: rápido, va a por los arqueros'), role: 'assassin', src: 'Goblin Rogue',
    atkSpeed: 1, moveSpeed: 2.5, range: 1, targetRange: 12, priority: ['ranged'],
    hp: [4, 7, 14, 19, 50], dmg: [8, 14, 28, 38, 200],
    sprite: 'guerrero', tint: '#4a2a6a', alpha: 0.55 },

  // ---- enemigos con las tablas completas del Excel de unidades (xl = clave de XL_STATS en stats.js) ----
  // (las mecánicas siguen las descripciones del Excel de unidades v2, con nombres y textos propios)
  chaman: { name: T('Chamán goblin'), desc: T('Apoyo: cura a un enemigo herido y a los que tiene a 2 casillas'), role: 'support', src: 'Healer', xl: 'chaman',
    atkSpeed: 0.2, moveSpeed: 1.3, range: 3, targetRange: 30, priority: ['armored', 'melee', 'ranged', 'support'],
    heal: true, healRadius: 2, ranged: true, projectile: 'heal',
    sprite: 'arquero', tint: '#5a8a2a', alpha: 0.5 },
  bombardero_goblin: { name: T('Bombardero goblin'), desc: T('A distancia: bombas que dañan a todos a 2 casillas'), role: 'ranged', src: 'Bomber', xl: 'bombardero_goblin',
    atkSpeed: 0.5, moveSpeed: 1, range: 3, targetRange: 4, priority: ['armored', 'melee', 'ranged'], ranged: true, projectile: 'bomb', splash: 2,
    bonusVs: { melee: [0.1, 0.2, 0.3, 0.4, 0.5] },
    sprite: 'arquero', tint: '#7a6a2a', alpha: 0.5 },
  berserker_orco: { name: T('Berserker orco'), desc: T('Cuerpo a cuerpo: da más daño a sus aliados cuerpo a cuerpo a 2 casillas'), role: 'melee', src: 'Berserker', xl: 'berserker_orco',
    atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2, priority: ['armored'],
    meleeAura: { r: 2, pct: [0.1, 0.2, 0.3, 0.4, 0.5] }, bonusVs: { armored: [0.1, 0.2, 0.3, 0.4, 0.4] },
    sprite: 'guerrero', tint: '#8a2a1a', alpha: 0.5 },
  siervo: { name: T('Siervo esqueleto'), desc: T('Levantado de los restos por el Nigromante'), role: 'melee', undead: true, src: 'Skeleton Warrior Thrall', xl: 'siervo',
    atkSpeed: 1, moveSpeed: 0.75, range: 1, targetRange: 0, priority: [],
    sprite: 'guerrero', tint: '#e8e2c8', alpha: 0.55, scale: 1.8 },
  // ---- enemigos nuevos (cifras del Excel de enemigos; nombres, aspecto y textos propios) ----
  hostigador: { name: T('Hostigador óseo'), undead: true, desc: T('A distancia: lanza huesos afilados'), role: 'ranged', src: 'Skeleton Spear Throwers',
    ranged: true, projectile: 'bone', atkSpeed: 0.33, moveSpeed: 1, range: 6, targetRange: 6, priority: [],
    hp: [8, 14, 28, 38, 100], dmg: [2, 3, 7, 9, 26],
    sprite: 'arquero', tint: '#e8e2c8', alpha: 0.55 },
  trol_lava: { name: T('Trol de lava'), desc: T('Cuerpo a cuerpo lento: sus puñetazos queman y dejan el suelo ardiendo'), role: 'melee', src: 'Fire Troll',
    atkSpeed: 0.33, moveSpeed: 1, range: 1.3, targetRange: 0, priority: [],
    burn: { dps: [1, 2, 3, 4, 5], epicPlus: 0, dur: 3, r: 0.6 },
    hp: [41, 76, 144, 207, 529], dmg: [7, 14, 28, 32, 73],
    sprite: 'guerrero', tint: '#a8401a', alpha: 0.55, scale: 2.4 },
  oso_escarcha: { name: T('Oso de escarcha'), desc: T('Cuerpo a cuerpo: sus zarpazos congelan y ralentizan un 30%'), role: 'melee', src: 'Ice Bear',
    atkSpeed: 1, moveSpeed: 0.9, range: 1, targetRange: 0, priority: [], slowHit: { pct: 0.3, dur: 2 },
    hp: [60, 110, 190, 240, 480], dmg: [6, 12, 24, 34, 70],
    sprite: 'guerrero', tint: '#dff2ff', alpha: 0.55, scale: 2.3 },
  golem_hielo: { name: T('Gólem de hielo'), desc: T('Tanque: los disparos rebotan en su hielo'), role: 'armored', src: 'Ice Golem',
    atkSpeed: 1, moveSpeed: 0.9, range: 1, targetRange: 0, priority: [], defVsRanged: [0.2, 0.3, 0.4, 0.5, 0.5],
    hp: [70, 114, 222, 285, 600], dmg: [5, 8, 12, 18, 28],
    sprite: 'caballero', tint: '#8ad0ff', alpha: 0.5, scale: 2.4 },
  // gotita: se desprende de la Gelatina (personaje del jugador) al recibir un golpe fuerte
  gotita: { name: T('Gotita'), desc: T('Un trocito de Gelatina con ganas de pelea'), role: 'melee', src: 'Small Blob',
    atkSpeed: 0.5, moveSpeed: 1.2, range: 1, targetRange: 0, priority: [],
    hp: [12, 14, 17, 21, 25], dmg: [7, 8, 9, 11, 13],
    sprite: 'guerrero', tint: '#5ad06a', alpha: 0.6, scale: 1.4 },

  // ---- tanda 3 (cifras del Excel de enemigos; nombres, aspecto y textos propios) ----
  rata: { name: T('Rata gigante'), desc: T('Cuerpo a cuerpo: débil, pero muy rápida'), role: 'melee', src: 'Rat',
    atkSpeed: 1, moveSpeed: 2, range: 1, targetRange: 0, priority: [],
    hp: [10, 17, 35, 47, 130], dmg: [2, 3, 7, 9, 30],
    sprite: 'guerrero', tint: '#7e7064', alpha: 0.5, scale: 1.7 },
  lancero_orco: { name: T('Lancero orco'), desc: T('Cuerpo a cuerpo: su lanza alcanza a 2 casillas'), role: 'melee', src: 'Orc Spearman',
    atkSpeed: 1, moveSpeed: 1, range: 2, targetRange: 0, priority: [],
    hp: [12, 21, 42, 56, 160], dmg: [4, 7, 14, 19, 50],
    sprite: 'guerrero', tint: '#64983a', alpha: 0.5 },
  arana: { name: T('Araña tejedora'), desc: T('A distancia: escupe telarañas que ralentizan un 25%'), role: 'ranged', src: 'Epic Spider',
    ranged: true, projectile: 'web', atkSpeed: 0.4, moveSpeed: 1, range: 8, targetRange: 8, priority: [], slowHit: { pct: 0.25, dur: 2 },
    hp: [16, 28, 56, 75, 225], dmg: [8, 14, 28, 38, 100],
    sprite: 'arquero', tint: '#3a2e48', alpha: 0.6 },
  // el Excel le da 0 de daño: lo que «pega» es la curación (provisional: como el Chamán)
  sacerdote_oseo: { name: T('Sacerdote óseo'), undead: true, desc: T('Apoyo: cura a un enemigo herido y a los que tiene a 1 casilla'), role: 'support', src: 'Skeleton Healer',
    atkSpeed: 0.5, moveSpeed: 0.75, range: 4, targetRange: 30, priority: ['armored', 'melee', 'ranged', 'support'],
    heal: true, healRadius: 1, ranged: true, projectile: 'heal',
    hp: [4, 7, 14, 19, 50], dmg: [2, 4, 8, 16, 32],
    sprite: 'arquero', tint: '#3e5a78', alpha: 0.5 },
  trol_cavernas: { name: T('Trol de las cavernas'), desc: T('Cuerpo a cuerpo: lento de pies, pero cada garrotazo hace mucho daño'), role: 'melee', src: 'Giant Troll',
    atkSpeed: 1, moveSpeed: 1, range: 1.2, targetRange: 0, priority: [],
    hp: [55, 96, 193, 259, 700], dmg: [18, 31, 63, 85, 230],
    sprite: 'guerrero', tint: '#6e7c60', alpha: 0.55, scale: 2.5 },

  // ---- jefes (stats propias: no usan las de capitán) ----
  caudillo: { name: T('Caudillo orco'), desc: T('Jefe cuerpo a cuerpo'), role: 'melee', src: 'Orc Chieftain', boss: true,
    atkSpeed: 1, moveSpeed: 1, range: 1.5, targetRange: 0, priority: [],
    hp: [220, 384, 772, 1036, 2600], dmg: [12, 20, 40, 53, 150],
    sprite: 'guerrero', tint: '#1f5a18', alpha: 0.55 },
  jinete: { undead: true, name: T('Jinete sin cabeza'), desc: T('Jefe a distancia: lento, pero dispara desde muy lejos'), role: 'ranged', src: 'Headless Horseman',
    boss: true, ranged: true, projectile: 'fire',
    atkSpeed: 0.33, moveSpeed: 0.5, range: 15, targetRange: 15, priority: [],
    hp: [312, 545, 1097, 1474, 3000], dmg: [7, 10, 21, 27, 80],
    sprite: 'arquero', tint: '#2a2440', alpha: 0.6, scale: 3.8 },     // el caballo ocupa más ancho que alto: algo más grande
  // jefes nuevos: versión Capitán del Excel, reforzada como un cabecilla (×4 PV, ×1,5 daño) — provisional, sin equilibrar
  nigromante: { name: T('Nigromante'), desc: T('Jefe a distancia: levanta siervos esqueleto de los restos de los caídos'), role: 'support', src: 'Necromancer', xl: 'nigromante', boss: true,
    undead: true, bossMul: [4, 1.5], ranged: true, projectile: 'necro',
    raise: { type: 'siervo', range: 6, max: 8, lvl: [5, 10, 20, 30, 30] },     // como Capitán: siervos de nivel 5/10/20/30/40 (tope 30)
    atkSpeed: 0.2, moveSpeed: 1, range: 4, targetRange: 6, priority: [],
    sprite: 'arquero', tint: '#3a1a4a', alpha: 0.6 },
  bestia: { name: T('Bestia de guerra'), desc: T('Jefe cuerpo a cuerpo: cada 2 s debilita un 40% el ataque de los que tiene a 2 casillas'), role: 'melee', src: 'Warbeast', xl: 'bestia', boss: true,
    bossMul: [4, 1.5], debuff: { r: 2, every: 2, dur: 4, pct: 0.4 }, bonusVs: { armored: [0.2, 0.3, 0.4, 0.6, 0.6] },
    atkSpeed: 1.67, moveSpeed: 1, range: 1.1, targetRange: 0, priority: ['armored'],
    sprite: 'guerrero', tint: '#5a3a1a', alpha: 0.6, scale: 3.6 },
  // jefes nuevos (Excel de jefes)
  licantropo: { name: T('Licántropo'), desc: T('Jefe cuerpo a cuerpo: va a por los de atrás y, por debajo de la mitad de vida, se enfurece'), role: 'melee', src: 'Werewolf', boss: true,
    atkSpeed: 1, moveSpeed: 1.1, range: 1.2, targetRange: 8, priority: ['support', 'ranged'], enrage: { at: 0.5, atk: 0.5, move: 0.4 },
    hp: [330, 576, 1158, 1554, 3000], dmg: [12, 20, 40, 53, 100],
    sprite: 'guerrero', tint: '#5a5a6a', alpha: 0.6, scale: 3.4 },
  rey_osario: { name: T('Rey osario'), undead: true, desc: T('Jefe a distancia: lento, pero cada 7 s levanta dos siervos esqueleto a su lado'), role: 'support', src: 'Ancient Bonelord', boss: true,
    ranged: true, projectile: 'necro', atkSpeed: 0.25, moveSpeed: 0.5, range: 7, targetRange: 7, priority: [],
    summon: { type: 'siervo', every: 7, first: 2, n: 2, max: 14, color: '#7affc0' },
    hp: [120, 200, 400, 600, 1600], dmg: [6, 9, 21, 27, 50], bossMul: [2, 1],     // ×2 PV: sin eso caía de un par de golpes
    sprite: 'arquero', tint: '#2a3a2a', alpha: 0.6 },
  // jefes de los actos 4 y 5 (Excel de jefes). Provisional, sin equilibrar: algunos llevan bossMul para no arrasar.
  coloso: { name: T('Coloso de musgo'), desc: T('Jefe cuerpo a cuerpo: cada puñetazo alcanza a todos los que tiene a 1,5 casillas'), role: 'melee', src: 'Ancient Behemoth', boss: true,
    atkSpeed: 1, moveSpeed: 0.85, range: 1.5, targetRange: 0, priority: [], cleave: 1.5,
    hp: [800, 1500, 3500, 4500, 8000], dmg: [100, 200, 300, 400, 700], bossMul: [0.4, 0.15],   // tal cual (×1, ×1) mataba de un golpe a todo
    sprite: 'caballero', tint: '#7c786e', alpha: 0.55, scale: 4 },
  matriarca: { name: T('Matriarca osaria'), undead: true, desc: T('Jefe a distancia: sus telarañas ralentizan y cada 8 s pone dos arañas tejedoras'), role: 'ranged', src: 'Ancient Bone Spider', boss: true,
    ranged: true, projectile: 'web', atkSpeed: 0.5, moveSpeed: 1, range: 8, targetRange: 8, priority: [], slowHit: { pct: 0.35, dur: 2.5 },
    summon: { type: 'arana', every: 8, first: 3, n: 2, max: 8, lvlOff: -3, color: '#e8e2cc' },
    hp: [312, 545, 1097, 1474, 4000], dmg: [35, 50, 65, 80, 150], bossMul: [1, 0.6],
    sprite: 'arquero', tint: '#c4bc9e', alpha: 0.6, scale: 4 },
  carro_asedio: { name: T('Carro de asedio goblin'), desc: T('Jefe a distancia: muy lento, pero lanza rocas desde 11 casillas que aplastan a todos a 1,5 casillas'), role: 'ranged', src: 'War Wagon', boss: true,
    ranged: true, projectile: 'shell', splash: 1.5, atkSpeed: 0.17, moveSpeed: 0.65, range: 11, targetRange: 11, priority: [],
    hp: [500, 1000, 2000, 3000, 6000], dmg: [80, 100, 120, 160, 350], bossMul: [1, 0.5],
    sprite: 'caballero', tint: '#7a4e30', alpha: 0.6, scale: 4 },
  // el Excel le da 0 de daño: no ataca, anima a los suyos y llama a la tropa
  tamborilero: { name: T('Tamborilero ogro'), desc: T('Jefe de apoyo: no ataca, pero su tambor da más daño a los enemigos a 5 casillas y cada 9 s llama a dos lanceros'), role: 'support', src: 'War Drum', boss: true,
    passive: true, atkSpeed: 0.2, moveSpeed: 0.75, range: 1, targetRange: 0, priority: [],
    aura: { r: 5, pct: [0.2, 0.25, 0.3, 0.4, 0.5] },
    summon: { type: 'lancero_orco', every: 9, first: 4, n: 2, max: 12, color: '#ff8a4a' },
    hp: [500, 1250, 2250, 4000, 8000], dmg: [0, 0, 0, 0, 0],
    sprite: 'guerrero', tint: '#a07a56', alpha: 0.6, scale: 3.8 },
};

// Tablas de 30 niveles (interpolando entre los puntos del Excel)
function expandLevels(pts) {
  const out = [];
  for (let L = 1; L <= 30; L++) {
    let i = 0; while (i < ENEMY_LEVELS.length - 2 && L > ENEMY_LEVELS[i + 1]) i++;
    const l0 = ENEMY_LEVELS[i], l1 = ENEMY_LEVELS[i + 1], t = (L - l0) / (l1 - l0);
    out.push(Math.round(pts[i] + (pts[i + 1] - pts[i]) * t));
  }
  return out;
}
for (const k in ENEMY_DEFS) {
  const d = ENEMY_DEFS[k];
  if (d.xl) {                                   // tabla completa del Excel de unidades
    const [mh, md] = d.bossMul || [1, 1];
    d.hpTable = XL_STATS[d.xl].hp.map(v => Math.round(v * mh)); d.dmgTable = XL_STATS[d.xl].dmg.map(v => Math.round(v * md * 10) / 10);
  } else {
    const [mh, md] = d.bossMul || [1, 1];
    d.hpTable = expandLevels(d.hp).map(v => Math.round(v * mh)); d.dmgTable = expandLevels(d.dmg).map(v => Math.round(v * md * 10) / 10);
  }
}
