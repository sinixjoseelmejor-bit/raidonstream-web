'use strict';
/* =========================================================
   RaidOnStream — motor de batalla (una instancia por raid)
   ========================================================= */

const W = 1280, H = 720;
const FRAME = 32;               // tamaño de cada frame de las hojas de sprites
// Tamaño del tablero: 1 = diseño original (casilla de 40 px, personajes a ×2 = 64 px de alto).
// 0.5 = casillas de 20 px y personajes a ×1 (32 px, el tamaño real del sprite). Las stats no cambian:
// alcance y velocidad van en casillas; todo lo que se mide en píxeles se multiplica por SIZE.
const SIZE = 0.5;
const UI_K = 0.35 + SIZE * 0.65;  // barras, textos y flechas encogen menos que las unidades para seguir siendo legibles
const TILE = 40 * SIZE;         // 1 casilla
const MOVE_PX = 55 * SIZE;      // px/s para velocidad de movimiento 1 (= 1,4 casillas/s)
const MAX_LEVEL = 30;
const EPIC_SCALE = 1.5;         // las unidades épicas se dibujan un 50% más grandes (pero ocupan el mismo sitio)
// Colocación: el streamer coloca su unidad «Capitán» y, como un viewer, 1 unidad más cada 5 min.
// Cada viewer coloca 1 unidad al entrar y gana 1 más cada 5 min (contados desde que entró; se acumulan),
// de cualquier personaje (puede repetir). La preparación dura como mucho 30 min.
// Campaña: el streamer lanza la batalla cuando quiera. Raids de streamers NPC: a partir del minuto 5.
const PREP_ONLINE = 30 * 60;
const PREP_TIME = PREP_ONLINE;  // preparación de una raid de campaña (s)
const LAUNCH_MIN = 5 * 60;
const VIEWER_FIRST = 1;
const VIEWER_EVERY = 5 * 60;
const EPIC_PER_RAID = 3;        // unidades épicas (con pociones) que puede colocar cada jugador en una raid
const NPC_JOIN_WINDOW = 40;     // campaña: los viewers NPC entran en los primeros segundos
const BATTLE_TIME = 120;        // duración máxima de la batalla
const RESULT_TIME = 10;         // segundos mostrando el resultado antes de la siguiente raid

const ANIM = { idle: { cols: 4, fps: 5 }, walk: { cols: 6, fps: 10 }, attack: { cols: 6, fps: 12 } };
const ROW = { down: 0, right: 1, up: 2, left: 3 };
// Los pies de los sprites están en la fila 22 de cada frame de 32 px (la fila 23 es el borde inferior).
const SPRITE_FOOT = 23 / FRAME, SPRITE_HEAD = 4 / FRAME;
// Zonas de despliegue según la dirección del ataque (la elige la seed del mapa).
// dir = sentido aliado → enemigo; face = hacia dónde miran los aliados al empezar.
const ORIENTS = {
  E: { name: T('Oeste → Este'), dir: { x: 1, y: 0 },  face: 'right', ally: { x: 70,  y: 110, w: 330, h: 500 }, enemy: { x: 860, y: 130, w: 300, h: 460 } },
  W: { name: T('Este → Oeste'), dir: { x: -1, y: 0 }, face: 'left',  ally: { x: 880, y: 110, w: 330, h: 500 }, enemy: { x: 120, y: 130, w: 300, h: 460 } },
  S: { name: T('Norte → Sur'),  dir: { x: 0, y: 1 },  face: 'down',  ally: { x: 330, y: 66,  w: 620, h: 170 }, enemy: { x: 360, y: 488, w: 560, h: 186 } },
  N: { name: T('Sur → Norte'),  dir: { x: 0, y: -1 }, face: 'up',    ally: { x: 330, y: 504, w: 620, h: 180 }, enemy: { x: 360, y: 62,  w: 560, h: 186 } },
};
const OPPOSITE = { right: 'left', left: 'right', up: 'down', down: 'up' };
const PROJ_SPEED = { arrow: 520, fire: 340, bomb: 300, heal: 380, fireball: 420, necro: 360, spark: 450, bullet: 950, shell: 300, bone: 480, web: 400, hex: 300 };   // px/s (× SIZE)

// Atributos base (vida y daño por nivel están en stats.js)
const TYPES = {
  caballero: { name: T('Caballero'), desc: T('Tanque'), role: 'armored', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], defVsRanged: [0, 0.2, 0.3, 0.4, 0.5],
    ability: T('Defensa extra contra ataques a distancia') },
  guerrero:  { name: T('Guerrero'), desc: T('Cuerpo a cuerpo'), role: 'melee', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2,
    priority: ['armored'], bonusVs: { armored: [0.3, 0.5, 0.7, 0.85, 1.0] },
    ability: T('Daño extra contra blindados') },
  arquero:   { name: T('Arquero'), desc: T('A distancia'), role: 'ranged', atkSpeed: 0.5, moveSpeed: 1, range: 7, targetRange: 7,
    priority: ['armored', 'melee', 'ranged'], bonusVs: { melee: [0.3, 0.5, 0.7, 0.85, 1.0] }, ranged: true,
    ability: T('Daño extra contra cuerpo a cuerpo') },
  // ---- personajes nuevos: stats y mecánicas del Excel de unidades (v2); los textos son propios ----
  // targetRange = rango de detección del Excel (casillas en las que busca su objetivo preferido)
  ladron:     { name: T('Ladrón'), desc: T('Asesino'), role: 'assassin', atkSpeed: 1, moveSpeed: 2.5, range: 1, targetRange: 75,
    priority: ['ranged', 'support'], evadeRanged: [0.5, 0.6, 0.7, 0.8, 0.9],
    ability: T('Esquiva el 50–90% del daño a distancia'),
    info: T('Corre dos veces y media más que el resto: cruza el campo para cazar primero a las unidades a distancia y después a las de apoyo.') },
  sanador:    { name: T('Sanadora'), desc: T('Apoyo'), role: 'support', atkSpeed: 0.2, moveSpeed: 1.3, range: 3, targetRange: 30,
    priority: ['armored', 'melee', 'ranged', 'support'], heal: true, healRadius: 2, ranged: true, projectile: 'heal',
    ability: T('Cura al aliado herido y a los que tiene a 2 casillas'),
    info: T('Lanza un hechizo sobre un aliado herido (primero blindados, luego cuerpo a cuerpo, a distancia y apoyo). Su «daño» es lo que cura.') },
  abanderado: { name: T('Abanderado'), desc: T('Apoyo'), role: 'support', atkSpeed: 0.5, moveSpeed: 1, range: 3, targetRange: 8,
    priority: ['melee', 'ranged', 'armored'], boost: { r: 2, dur: 3, pct: [[0.3, 0.5, 0.7, 0.8, 1.0], [0.5, 0.7, 0.8, 1.0, 1.2]] },
    ranged: true, projectile: 'spark',
    barLift: 4,                  // la bandera sobresale por encima de la cabeza: barra y nombre más arriba (px del sprite)
    ability: T('Hechizo de +30–100% de daño (épico/capitán: 50–120%) durante 3 s'),
    info: T('Lanza su hechizo al aliado que más daño hace; le afecta a él y a los que tiene a 2 casillas. Si ya no quedan aliados que ataquen, desenvaina y lucha cuerpo a cuerpo.') },
  lancero:    { name: T('Lancero'), desc: T('Cuerpo a cuerpo'), role: 'melee', atkSpeed: 0.5, moveSpeed: 1, range: 1.8, targetRange: 4,
    priority: ['melee'], bonusVs: { armored: [0.3, 0.5, 0.7, 0.85, 1.0] },
    ability: T('Daño extra contra blindados'),
    info: T('Su lanza larga le deja golpear desde casi dos casillas. Busca primero a los enemigos cuerpo a cuerpo.') },
  bombardero: { name: T('Bombardero'), desc: T('A distancia'), role: 'ranged', atkSpeed: 0.5, moveSpeed: 1, range: 3, targetRange: 4,
    priority: ['armored', 'melee', 'ranged'], ranged: true, projectile: 'bomb', splash: 2, bonusVs: { melee: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('Bombas que dañan a todos a 2 casillas · extra contra cuerpo a cuerpo'),
    info: T('Su bomba nunca falla y explota al llegar: daña al objetivo y a todos los enemigos que tiene alrededor. Gana mucho como épica.') },
  mago:       { name: T('Mago'), desc: T('A distancia'), role: 'ranged', atkSpeed: 0.33, moveSpeed: 1, range: 6, targetRange: 6,
    priority: ['armored', 'melee', 'ranged', 'support'], ranged: true, projectile: 'fireball',
    burn: { dps: [2, 3, 4, 5, 6], epicPlus: 2, dur: 5, r: 0.8 },
    ability: T('Bolas de fuego que queman al objetivo y el suelo durante 5 s'),
    info: T('Donde cae la bola de fuego el suelo arde 5 s: el objetivo y los enemigos que pisen el fuego pierden 2–6 PV por segundo (+2 si es épico o capitán).') },
  // ---- segunda tanda: una o dos por rareza (Poco común, Rara, Mítica y Legendaria) ----
  hachero:    { name: T('Hachero'), desc: T('Cuerpo a cuerpo'), role: 'melee', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2,
    priority: ['armored'], cleave: 2, bonusVs: { armored: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('Cada hachazo alcanza a todos los enemigos a 2 casillas del objetivo'),
    info: T('Tiene menos vida que otros luchadores, pero su hacha barre grupos enteros. Golpea un poco más fuerte a los blindados.') },
  cruzado:    { name: T('Cruzado'), desc: T('Tanque'), role: 'armored', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], defVsMelee: 0.5, healBonus: [0.2, 0.4, 0.6, 0.8, 1.0],
    ability: T('Recibe la mitad de daño cuerpo a cuerpo · +20–100% de curación recibida'),
    info: T('No se cubre de los disparos como el Caballero, pero aguanta el doble contra espadas y hachas y pega más fuerte. Junto a una Sanadora o un Monje es casi inmortal.') },
  pretoriano: { name: T('Pretoriano'), desc: T('Tanque'), role: 'armored', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], defVsRanged: [0.3, 0.4, 0.5, 0.6, 0.7], aura: { r: 2, roles: ['armored'], stat: 'def', pct: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('Resiste 30–70% de los disparos · +10–50% defensa a los blindados aliados a 2 casillas'),
    info: T('Forma muro: los Caballeros, Cruzados y demás blindados que tiene al lado aguantan mucho más.') },
  arcabucero: { name: T('Arcabucero'), desc: T('A distancia'), role: 'ranged', atkSpeed: 0.4, moveSpeed: 1, range: 7, targetRange: 7,
    priority: ['ranged', 'armored', 'melee'], ranged: true, projectile: 'bullet',
    bonusVs: { melee: [0.3, 0.5, 0.7, 0.85, 1.0] }, aura: { r: 2, roles: ['ranged'], stat: 'dmg', pct: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('Disparos muy rápidos · +10–50% daño a los aliados a distancia a 2 casillas'),
    info: T('Pega fuerte desde el primer nivel y busca antes a los tiradores enemigos. Ponlo entre tus Arqueros: todos disparan más fuerte.') },
  monje:      { name: T('Monje'), desc: T('Apoyo'), role: 'support', atkSpeed: 1, moveSpeed: 1, range: 2, targetRange: 0,
    priority: [], pulseHeal: { r: 2, every: 6, amt: [[1, 2, 4, 8, 16], [4, 8, 16, 20, 32]] },
    ability: T('Lucha con su bastón y cada 6 s cura a los aliados a 2 casillas'),
    info: T('Se queda justo detrás de la primera fila: su bastón llega una casilla más lejos que una espada. Mientras pelea, cura un poco a todo el que tiene cerca.') },
  cazadora:   { name: T('Cazadora'), desc: T('Cuerpo a cuerpo'), role: 'melee', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2,
    priority: ['melee', 'armored'], bonusVs: { melee: [0.1, 0.2, 0.3, 0.4, 0.5], armored: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('+10–50% daño contra cuerpo a cuerpo y blindados'),
    info: T('Una guerrera de la selva con dos hojas curvas: no tiene un punto débil y aprovecha todas las mejoras de los luchadores.') },
  gelatina:   { name: T('Gelatina'), desc: T('Tanque'), role: 'armored', atkSpeed: 0.33, moveSpeed: 1, range: 1.3, targetRange: 2,
    priority: ['armored'], defVsRanged: [0.3, 0.3, 0.3, 0.3, 0.3], split: { min: 10, cd: 1, max: 6, def: 0.7, dur: 3, type: 'gotita' },
    ability: T('Al recibir un golpe de 10 o más se divide: suelta una gotita y gana +70% defensa 3 s'),
    info: T('Una masa enorme y pegajosa. Cada golpe fuerte le arranca una gotita que pelea a su lado (hasta 6 por batalla). Los disparos se le quedan pegados: resiste un 30%.') },
  juramentado: { name: T('Juramentado'), desc: T('Apoyo'), role: 'support', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], undeadMul: 2, aura: { r: 2, roles: null, stat: 'dmg', pct: [0.2, 0.3, 0.5, 0.7, 0.8] },
    ability: T('+20–80% daño a todos los aliados a 2 casillas · ×2 contra no muertos'),
    info: T('Un caballero sagrado con mucha vida y una espada enorme. Todos los que luchan a su lado pegan más fuerte, y los esqueletos y nigromantes le temen.') },
  canonera:   { name: T('Cañonera'), desc: T('A distancia'), role: 'ranged', atkSpeed: 0.15, moveSpeed: 0.85, range: 13, targetRange: 13,
    priority: [], ranged: true, projectile: 'shell', splash: 2, splashBonus: [5, 15, 30, 45, 60], bigMul: 2,
    ability: T('Proyectiles desde 13 casillas: +5–60 de daño en área · ×2 contra jefes, capitanes y épicas'),
    info: T('Dispara muy despacio pero desde casi cualquier sitio. Si el objetivo muere antes de que llegue el obús, explota igual donde caiga.') },
  // ---- tercera tanda ----
  petardista: { name: T('Petardista'), desc: T('Asesino'), role: 'assassin', atkSpeed: 1, moveSpeed: 1.5, range: 1, targetRange: 0,
    priority: [], kamikaze: { r: 2 }, bonusVs: { armored: [0.1, 0.2, 0.3, 0.4, 0.5] },
    ability: T('Corre hacia el enemigo más cercano y explota: daña a todos a 2 casillas'),
    info: T('Casi no tiene vida, pero su barril hace muchísimo daño. Explota al llegar o en cuanto lo derriban, así que siempre se lleva a alguien por delante.') },
  santa:      { name: T('Santa'), desc: T('Apoyo'), role: 'support', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2,
    priority: [], passive: true, aura: { r: 2, roles: ['melee', 'ranged', 'support', 'assassin'], stat: 'rdef', self: true, pct: [0.35, 0.45, 0.55, 0.65, 0.75] },
    ability: T('Burbuja: los aliados no blindados a 2 casillas reciben 35–75% menos daño a distancia'),
    info: T('No ataca: sigue a los luchadores y los envuelve en una burbuja de luz que frena flechas, balas y hechizos. Los blindados no la necesitan.') },
  vampiro:    { name: T('Vampiro'), desc: T('Tanque'), role: 'armored', atkSpeed: 0.77, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], leech: { r: 2, amt: [[2, 3, 5, 7, 9], [4, 7, 10, 14, 20]] }, killHeal: 0.15,
    ability: T('Cada golpe cura a los vampiros a 2 casillas (él incluido) · al matar recupera un 15% de vida'),
    info: T('Aguanta mucho y se recupera solo mientras pelea. Varios vampiros juntos se curan unos a otros.') },
  gladiador:  { name: T('Gladiador'), desc: T('Cuerpo a cuerpo'), role: 'melee', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 2,
    priority: ['armored'], bonusVs: { armored: [0.1, 0.2, 0.3, 0.4, 0.4] },
    crowd: { r: 2, max: 5, pct: [[0.05, 0.1, 0.15, 0.2, 0.25], [0.1, 0.15, 0.2, 0.25, 0.3]] }, lastStand: { at: 0.5, dur: 2, cleave: 2 },
    ability: T('+5–25% daño y velocidad de ataque por cada enemigo cerca (hasta 5) · bajo el 50% de vida, 2 s invencible'),
    info: T('Cuantos más enemigos le rodean, más rápido y más fuerte pega. La primera vez que baja de la mitad de vida se vuelve invencible 2 s y sus golpes alcanzan a todos a 2 casillas.') },
  hada:       { name: T('Hada'), desc: T('Apoyo'), role: 'support', atkSpeed: 0.2, moveSpeed: 1.5, range: 3, targetRange: 15,
    priority: ['armored', 'melee', 'ranged', 'support'], heal: true, healLowest: true, healRadius: 3, ranged: true, projectile: 'heal',
    ability: T('Cura al aliado más herido y a todos los que tiene a 3 casillas'),
    info: T('Vuela rápido de un lado a otro buscando al que tiene menos vida. Su curación alcanza una zona más grande que la de la Sanadora.') },
  sombra:     { name: T('Sombra'), desc: T('Asesino'), role: 'assassin', atkSpeed: 1, moveSpeed: 2, range: 1, targetRange: 0,
    priority: ['ranged', 'support'], blink: { every: 15, r: [7, 8, 9, 10, 11] }, hideR: 3,
    ability: T('Cada 15 s aparece junto a un tirador o apoyo enemigo a 7–11 casillas'),
    info: T('Salta entre las sombras hasta los enemigos que disparan o curan desde atrás. Si no tiene enemigos a 3 casillas, nadie puede apuntarle.') },
  brujo:      { name: T('Brujo'), desc: T('Apoyo'), role: 'support', atkSpeed: 0.13, moveSpeed: 1, range: 6, targetRange: 6,
    priority: ['armored', 'melee', 'ranged', 'support'], ranged: true, projectile: 'hex', hex: { slow: 0.5, dur: 13, spirit: 'sideral', max: 4 },
    ability: T('Maldice a un enemigo (−50% velocidad 13 s) y deja a su lado un espíritu sideral que lucha por ti'),
    info: T('No hace daño con sus manos: cada orbe que lanza frena al objetivo y hace aparecer un espíritu que le ataca. Puede tener 4 espíritus a la vez.') },
  matatrolls: { name: T('Matatrolls'), desc: T('Tanque'), role: 'armored', atkSpeed: 1, moveSpeed: 1, range: 1, targetRange: 0,
    priority: [], defVsRanged: [0.3, 0.4, 0.6, 0.7, 0.7], defVsBrute: [0.3, 0.4, 0.6, 0.7, 0.7], bruteMul: 2, cleave: 1.5,
    ability: T('Golpes en área · ×2 daño a orcos, trols y ogros · resiste 30–70% de los disparos'),
    info: T('Un veterano de mil batallas contra los pieles verdes. Su hacha alcanza a todos los que tiene alrededor y, desde el nivel 21 o como épica, también aguanta mejor sus golpes.') },
};
for (const t in TYPES) TYPES[t].rarity = UNIT_STATS[t].rarity;
const RARITY = { Common: { name: T('Común'), color: '#b8b8b8', weight: 4 }, Uncommon: { name: T('Poco común'), color: '#6fd06f', weight: 3 },
  Rare: { name: T('Rara'), color: '#5aa8ff', weight: 2 }, Mythic: { name: T('Mítica'), color: '#c77dff', weight: 1.5 },
  Legendary: { name: T('Legendaria'), color: '#ffb347', weight: 1 } };
// Personaje al azar para un NPC: los más raros salen menos
function randomType(rng = Math.random, skip = []) {
  const ks = Object.keys(TYPES).filter(k => !skip.includes(k)), tot = ks.reduce((a, k) => a + RARITY[TYPES[k].rarity].weight, 0);
  let r = rng() * tot;
  for (const k of ks) { r -= RARITY[TYPES[k].rarity].weight; if (r <= 0) return k; }
  return ks[0];
}
// Atributos de cualquier unidad: personaje del jugador o enemigo de campaña (enemies.js)
const unitDef = t => TYPES[t] || ENEMY_DEFS[t];
// Orcos, trols y ogros (los «pieles verdes» contra los que pelea el Matatrolls): `brute: true` o su nombre de origen
const isBrute = u => { const d = unitDef(u.type); return d.brute ?? (d.brute = /orc|troll|ogre/i.test(d.src || '')); };

// Nivel de la habilidad: mejora en los niveles 5, 10, 20 y 30 (hitos del Excel de nivelado): nv.1-4, 5-9, 10-19, 20-29, 30
const ABILITY_TIERS = [5, 10, 20, 30];
const abilityTier = lvl => ABILITY_TIERS.filter(l => lvl >= l).length;

// Especializaciones de nivel 20: [normal, capitán/épica]
const SPECS = {
  caballero: {
    rompedor: { name: T('Rompedor'), desc: T('+20% daño a blindados'), vs: { armored: [0.2, 0.6] } },
    pesado:   { name: T('Pesado'),   desc: T('+20% defensa, -10% daño'), def: [0.2, 0.2], dmgMul: [0.9, 0.8] },
    martir:   { name: T('Mártir'),   desc: T('Al morir cura 30 PV a aliados cercanos'), deathHeal: [[30, 3], [60, 4]] },
  },
  guerrero: {
    furioso:   { name: T('Furioso'),   desc: T('+30% daño a cuerpo a cuerpo'), vs: { melee: [0.3, 0.6] } },
    arenga:    { name: T('Arenga'),    desc: T('+20% daño a aliados cercanos cada 5 s'), rally: [0.2, 0.4] },
    vengativo: { name: T('Vengativo'), desc: T('Al morir daña a los enemigos cercanos'), deathBlast: true },
  },
  arquero: {
    certero:  { name: T('Certero'),       desc: T('+20% daño a unidades a distancia'), vs: { ranged: [0.2, 0.5] } },
    largo:    { name: T('Largo alcance'), desc: T('+1 de alcance'), extraRange: [1, 4] },
    clavador: { name: T('Clavador'),      desc: T('Ralentiza al objetivo un 30%'), slow: [0.3, 0.75] },
  },
  ladron: {
    verdugo:    { name: T('Verdugo'),    desc: T('+20% (60%) daño a cuerpo a cuerpo'), vs: { melee: [0.2, 0.6] } },
    distractor: { name: T('Distractor'), desc: T('Cada 5 s, aliados a 2 casillas: +30% (60%) defensa a distancia'), rangedDefAura: [0.3, 0.6] },
    veloz:      { name: T('Veloz'),      desc: T('+15% (40%) velocidad'), speedMul: [0.15, 0.4] },
  },
  sanador: {
    amplia:      { name: T('Amplia'),      desc: T('Cura en un radio de 3 (5) casillas'), healRadius: [3, 5] },
    vigorizante: { name: T('Vigorizante'), desc: T('Los curados ganan +15% (30%) defensa 5 s'), defBuff: [0.15, 0.3] },
    maldita:     { name: T('Maldita'),     desc: T('Su hechizo también hace 15 (30) de daño a los enemigos de la zona'), hexDmg: [15, 30] },
  },
  abanderado: {
    maldito:    { name: T('Maldito'),    desc: T('Al morir hace 20 (40) de daño a los enemigos cercanos'), deathExplode: [[20, 2], [40, 2]] },
    poderoso:   { name: T('Poderoso'),   desc: T('Su hechizo alcanza 4 (5) casillas'), boostRadius: [4, 5] },
    amenazante: { name: T('Amenazante'), desc: T('Además, -15% (45%) de daño a los enemigos de la zona'), weaken: [0.15, 0.45] },
  },
  lancero: {
    perforador: { name: T('Perforador'), desc: T('Tras 2 bajas, un golpe de ×10 daño'), killBurst: [10, 10] },
    arrojadizo: { name: T('Arrojadizo'), desc: T('Lanza su arma: pasa a ser a distancia (alcance 3)'), throwRange: [3, 3] },
  },
  bombardero: {
    lejano:     { name: T('Lejano'),     desc: T('Alcance 4 (6)'), rangeSet: [4, 6] },
    rompefilas: { name: T('Rompefilas'), desc: T('+30% (60%) daño a unidades a distancia'), vs: { ranged: [0.3, 0.6] } },
    volatil:    { name: T('Volátil'),    desc: T('Al morir explota: 40 (60) de daño a 2 (4) casillas'), deathExplode: [[40, 2], [60, 4]] },
  },
  mago: {
    brasas:      { name: T('Brasas'),      desc: T('El fuego dura el doble'), burnMul: [2, 2] },
    lejano:      { name: T('Lejano'),      desc: T('+2 (+3) de alcance'), extraRange: [2, 3] },
    purificador: { name: T('Purificador'), desc: T('×3 (×4) daño a no muertos'), undeadMul: [3, 4] },
  },
  hachero: {
    bravo:    { name: T('Bravo'),    desc: T('+30% (60%) daño a cuerpo a cuerpo'), vs: { melee: [0.3, 0.6] } },
    heroico:  { name: T('Heroico'),  desc: T('+20% (40%) daño a aliados cercanos cada 5 s'), rally: [0.2, 0.4] },
    salvaje:  { name: T('Salvaje'),  desc: T('Su hachazo alcanza 3 casillas'), cleaveR: [3, 3] },
  },
  cruzado: {
    duelista: { name: T('Duelista'), desc: T('+25% (40%) daño a cuerpo a cuerpo'), vs: { melee: [0.25, 0.4] } },
    pesado:   { name: T('Pesado'),   desc: T('+20% defensa, -10% daño'), def: [0.2, 0.2], dmgMul: [0.9, 0.8] },
    martir:   { name: T('Mártir'),   desc: T('Al morir cura 30 (60) PV a aliados cercanos'), deathHeal: [[30, 3], [60, 4]] },
  },
  pretoriano: {
    brutal:    { name: T('Brutal'),    desc: T('+30% (60%) daño a blindados'), vs: { armored: [0.3, 0.6] } },
    escudo:    { name: T('Escudo'),    desc: T('Su muro alcanza 3 (4) casillas'), auraR: [3, 4] },
    vengativo: { name: T('Vengativo'), desc: T('Al morir daña a los enemigos cercanos'), deathBlast: true },
  },
  arcabucero: {
    duelista: { name: T('Duelista'), desc: T('+30% (60%) daño a unidades a distancia'), vs: { ranged: [0.3, 0.6] } },
    lejano:   { name: T('Lejano'),   desc: T('+1 (+3) de alcance'), extraRange: [1, 3] },
    clavador: { name: T('Clavador'), desc: T('Ralentiza al objetivo un 30% (60%)'), slow: [0.3, 0.6] },
  },
  monje: {
    amplio:   { name: T('Amplio'),   desc: T('Cura a 3 (4) casillas'), pulseR: [3, 4] },
    luchador: { name: T('Luchador'), desc: T('+30% (60%) daño a cuerpo a cuerpo'), vs: { melee: [0.3, 0.6] } },
    sereno:   { name: T('Sereno'),   desc: T('+20% defensa, -10% daño'), def: [0.2, 0.2], dmgMul: [0.9, 0.8] },
  },
  cazadora: {
    acechante: { name: T('Acechante'), desc: T('Lanza sus hojas: alcance 2 (3)'), rangeSet: [2, 3] },
    princesa:  { name: T('Princesa'),  desc: T('+20% (40%) daño a aliados cercanos cada 5 s'), rally: [0.2, 0.4] },
    veloz:     { name: T('Veloz'),     desc: T('+15% (40%) velocidad'), speedMul: [0.15, 0.4] },
  },
  gelatina: {
    pegajosa: { name: T('Pegajosa'), desc: T('Ralentiza al objetivo un 20% (40%)'), slow: [0.2, 0.4] },
    toxica:   { name: T('Tóxica'),   desc: T('Al morir salpica 20 (40) de daño a 2 casillas'), deathExplode: [[20, 2], [40, 2]] },
    densa:    { name: T('Densa'),    desc: T('+20% defensa, -10% daño'), def: [0.2, 0.2], dmgMul: [0.9, 0.8] },
  },
  juramentado: {
    purificador: { name: T('Purificador'), desc: T('×3 (×4) daño a no muertos'), undeadMul: [3, 4] },
    duelista:    { name: T('Duelista'),    desc: T('+35% (55%) daño a blindados'), vs: { armored: [0.35, 0.55] } },
    grande:      { name: T('Grande'),      desc: T('Su aura alcanza 3 (4) casillas'), auraR: [3, 4] },
  },
  petardista: {
    concentrado: { name: T('Concentrado'), desc: T('+50% (100%) daño, pero solo a 1,5 casillas'), dmgMul: [1.5, 2], kamiR: [1.5, 1.5] },
    raudo:       { name: T('Raudo'),       desc: T('+50% (100%) velocidad'), speedMul: [0.5, 1] },
    volatil:     { name: T('Volátil'),     desc: T('Explota a 3 (4) casillas'), kamiR: [3, 4] },
  },
  santa: {
    devota:   { name: T('Devota'),   desc: T('La burbuja frena un 10% más'), auraPlus: [0.1, 0.1] },
    gloriosa: { name: T('Gloriosa'), desc: T('La burbuja alcanza 4 (5) casillas'), auraR: [4, 5] },
    martir:   { name: T('Mártir'),   desc: T('Al morir hace 15 (40) de daño a los enemigos cercanos'), deathExplode: [[15, 2], [40, 2]] },
  },
  vampiro: {
    sediento: { name: T('Sediento'), desc: T('Al matar: +30% daño y velocidad 5 s'), killFrenzy: [0.3, 0.3] },
    noble:    { name: T('Noble'),    desc: T('+50% (70%) daño a los vampiros aliados a 3 (4) casillas'), vampAura: [[0.5, 3], [0.7, 4]] },
    vengativo:{ name: T('Vengativo'), desc: T('Al morir estalla: 30 (50) de daño a 2 casillas'), deathExplode: [[30, 2], [50, 2]] },
  },
  gladiador: {
    sanguinario: { name: T('Sanguinario'), desc: T('Al matar se cura 20 (40) PV'), killHealFlat: [20, 40] },
    estoico:     { name: T('Estoico'),     desc: T('Su momento invencible protege también a los aliados a 2 casillas'), standAllies: [1, 1] },
    templado:    { name: T('Templado'),    desc: T('+10% defensa por cada enemigo cerca'), crowdDef: [0.1, 0.1] },
  },
  hada: {
    embrujadora: { name: T('Embrujadora'), desc: T('Los enemigos de la zona curada reciben +10% (20%) daño 5 s'), healVuln: [0.1, 0.2] },
    guardiana:   { name: T('Guardiana'),   desc: T('Los curados ganan +10% (20%) defensa 5 s'), defBuff: [0.1, 0.2] },
    salvadora:   { name: T('Salvadora'),   desc: T('+20% (40%) velocidad de ataque y de movimiento'), atkSpeedMul: [0.2, 0.4], speedMul: [0.2, 0.4] },
  },
  sombra: {
    oscura: { name: T('Oscura'), desc: T('Al aparecer, su golpe alcanza a todos a 2 casillas'), blinkAoe: [2, 2] },
    lejana: { name: T('Lejana'), desc: T('Salta 2 casillas más lejos'), blinkPlus: [2, 2] },
    letal:  { name: T('Letal'),  desc: T('+30% (60%) daño a unidades a distancia'), vs: { ranged: [0.3, 0.6] } },
  },
  brujo: {
    profundo: { name: T('Profundo'), desc: T('La maldición frena un 70% (80%)'), hexSlow: [0.7, 0.8] },
    legion:   { name: T('Legión'),   desc: T('Hasta 6 (8) espíritus a la vez'), spiritMax: [6, 8] },
    lejano:   { name: T('Lejano'),   desc: T('+2 (+3) de alcance'), extraRange: [2, 3] },
  },
  matatrolls: {
    campeon:   { name: T('Campeón'),   desc: T('+15% (30%) defensa a los aliados a 2 casillas'), defAura: [0.15, 0.3] },
    arrasador: { name: T('Arrasador'), desc: T('Sus golpes alcanzan 2,5 (3) casillas'), cleaveR: [2.5, 3] },
    veterano:  { name: T('Veterano'),  desc: T('×3 (×4) daño a orcos, trols y ogros'), bruteMul: [3, 4] },
  },
  canonera: {
    lejana:     { name: T('Lejana'),     desc: T('+2 (+4) de alcance'), extraRange: [2, 4] },
    rompefilas: { name: T('Rompefilas'), desc: T('+30% (60%) daño a unidades a distancia'), vs: { ranged: [0.3, 0.6] } },
    volatil:    { name: T('Volátil'),    desc: T('Al morir explota: 40 (60) de daño a 2 (4) casillas'), deathExplode: [[40, 2], [60, 4]] },
  },
};

// ---------- Utilidades ----------
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inRect = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mmss = t => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function fmt(n) { return n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)); }
function pad(r, p) { return { x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p }; }

// ---------- Formaciones enemigas ----------
// Cómo se despliegan los enemigos en su zona. La elige la seed del mapa: el mismo nivel tiene siempre la misma
// formación (en el navegador, en el servidor y en la vista previa de la campaña).
// Zonas en coordenadas de la zona enemiga: f = profundidad (0 = borde que da a los aliados, 1 = fondo),
// s = lateral (-1..1; en las formaciones con lado fuerte, s > 0 es ese lado). Cada rol tiene una o varias zonas
// y sus unidades se reparten entre ellas por turnos. wedge: el ancho crece con la profundidad (punta hacia los aliados).
// boss: dónde va el jefe (s; con dos jefes, `pair` es la separación lateral entre ellos).
const FORMATIONS = {
  horda: { name: T('Horda'), weight: 1, random: true,
    tip: T('Sin orden: cada uno donde cae. Una línea equilibrada aguanta bien.') },
  muro: { name: T('Muro de escudos'), weight: 2,
    tip: T('Tanques delante y sanadores tras ellos: rompe el muro con daño contra tanques y alcanza a los apoyos desde lejos.'),
    roles: {
      armored: [{ f: [0, 0.18], s: [-0.9, 0.9] }],
      melee: [{ f: [0.12, 0.35], s: [-0.9, 0.9] }],
      assassin: [{ f: [0.2, 0.5], s: [-1, -0.75] }, { f: [0.2, 0.5], s: [0.75, 1] }],
      support: [{ f: [0.4, 0.6], s: [-0.3, 0.3] }],
      ranged: [{ f: [0.6, 0.92], s: [-0.7, 0.7] }],
    }, boss: { s: 0, pair: 0.3 } },
  // Tenaza: en cuanto empieza la batalla, el cuerpo a cuerpo de las alas rodea la zona aliada por fuera y cae sobre
  // los tiradores (updateFlank). Lo que funciona es cargar con todo contra un ala.
  tenaza: { name: T('Tenaza'), weight: 2, flank: ['melee', 'armored', 'assassin'],
    tip: T('Sus dos alas rodean tu zona por fuera para caer sobre tus tiradores. Carga con todo contra una de ellas: así solo luchas contra media formación.'),
    roles: {
      armored: [{ f: [0, 0.35], s: [-1, -0.5] }, { f: [0, 0.35], s: [0.5, 1] }],
      melee: [{ f: [0, 0.4], s: [-1, -0.5] }, { f: [0, 0.4], s: [0.5, 1] }],
      assassin: [{ f: [0, 0.25], s: [-1, -0.75] }, { f: [0, 0.25], s: [0.75, 1] }],
      support: [{ f: [0.4, 0.7], s: [-0.9, -0.5] }, { f: [0.4, 0.7], s: [0.5, 0.9] }],
      ranged: [{ f: [0.5, 0.9], s: [-1, -0.45] }, { f: [0.5, 0.9], s: [0.45, 1] }],
    }, boss: { s: 0, pair: 1.3 } },          // con dos jefes, cada uno manda un grupo
  ala: { name: T('Ala fuerte'), weight: 2, sided: true,
    tip: T('Casi todo el cuerpo a cuerpo carga {0}; los de distancia se quedan al otro lado, peor protegidos.'),
    roles: {
      armored: [{ f: [0, 0.35], s: [0.2, 1] }],
      melee: [{ f: [0, 0.45], s: [0.15, 1] }],
      assassin: [{ f: [0.1, 0.4], s: [0.5, 1] }],
      support: [{ f: [0.45, 0.75], s: [-0.4, 0.1] }],
      ranged: [{ f: [0.4, 0.92], s: [-1, -0.2] }],
    }, boss: { s: 0.55, pair: 0.35 } },
  guardia: { name: T('Guardia del jefe'), weight: 2, compact: true,
    tip: T('Todos apiñados alrededor del jefe: el daño en área (bombas, magia, golpes que alcanzan a varios) hace estragos.'),
    roles: {
      armored: [{ f: [0.25, 0.8], s: [-0.32, 0.32] }],
      melee: [{ f: [0.2, 0.85], s: [-0.4, 0.4] }],
      assassin: [{ f: [0.1, 0.3], s: [-0.4, 0.4] }],
      support: [{ f: [0.45, 0.7], s: [-0.18, 0.18] }],
      ranged: [{ f: [0.4, 0.72], s: [-0.25, 0.25] }],
    }, boss: { s: 0, pair: 0.25 } },
  cuna: { name: T('Cuña'), weight: 2,
    tip: T('Una punta de tanques entra por el centro: frénala con tanques propios y atácala por los lados.'),
    roles: {
      armored: [{ f: [0, 0.22], s: [-1, 1], wedge: true }],          // punta estrecha y dura
      melee: [{ f: [0.12, 0.5], s: [-1, 1], wedge: true }],
      assassin: [{ f: [0.3, 0.6], s: [-1, 1], wedge: true }],
      support: [{ f: [0.5, 0.75], s: [-0.5, 0.5], wedge: true }],
      ranged: [{ f: [0.55, 0.92], s: [-1, 1], wedge: true }],
    }, boss: { s: 0, pair: 0.35 } },
};
// ---------- Plan del streamer: casillas marcadas por tipo de unidad ----------
// marks: { índice de casilla (fila × COLS + columna, casillas de CELL px): código }. Solo dentro de la zona aliada.
const MARK_ROLES = {
  t: { name: T('Tanque'), color: '#5a9cff', roles: ['armored'] },
  m: { name: T('Cuerpo a cuerpo'), color: '#ff5a4a', roles: ['melee', 'assassin'] },
  s: { name: T('Apoyo'), color: '#5ad06a', roles: ['support'] },
  d: { name: T('Distancia'), color: '#ffd23a', roles: ['ranged'] },
};
const MAX_MARKS = 1500;
const FLANK_STOP = 2.5;      // Tenaza: casillas a las que un tanque aliado frena a un flanqueador
const FLANK_SPEED = 1.6;     // Tenaza: los flanqueadores cargan más rápido
const FLANK_BLOCK = 'armored'; // Tenaza: solo este rol frena a los flanqueadores
/** Código de marca que le toca a un tipo de unidad. */
const markOf = type => { const role = unitDef(type).role; return Object.keys(MARK_ROLES).find(k => MARK_ROLES[k].roles.includes(role)); };
/** Marcas válidas (también limpia lo que llegue de la red o de una partida guardada). */
function cleanMarks(m) {
  const out = {};
  if (!m || typeof m !== 'object') return out;
  let n = 0;
  for (const k in m) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= COLS * ROWS || !MARK_ROLES[m[k]]) continue;
    out[i] = m[k]; if (++n >= MAX_MARKS) break;
  }
  return out;
}

/** Formación de los enemigos para la seed de mapa `seed` y el sentido de ataque `dir`:
 *  { key, side (1 o -1: lado fuerte), name, tip } */
// Las formaciones son cosa de niveles altos: los principiantes juegan contra enemigos sueltos (Horda, sin aviso).
// Nivel de enemigos < FORM_FROM: nunca. Entre FORM_FROM y FORM_ALL: la mitad de los niveles. Desde FORM_ALL: siempre.
// En la campaña: acto 1 nunca, segunda mitad del acto 2 a veces, acto 3 en adelante siempre.
const FORM_FROM = 12, FORM_ALL = 15;
function enemyFormation(seed, dir, lvl = MAX_LEVEL) {
  if (lvl < FORM_FROM || (lvl < FORM_ALL && mulberry32(seed * 53 + 3)() < 0.5))
    return { key: 'horda', side: 1, none: true, name: FORMATIONS.horda.name, tip: FORMATIONS.horda.tip };
  const rng = mulberry32(seed * 29 + 11);               // azar aparte: no cambia el mapa ni los enemigos
  const keys = Object.keys(FORMATIONS), total = keys.reduce((a, k) => a + FORMATIONS[k].weight, 0);
  let r = rng() * total, key = keys[0];
  for (const k of keys) { r -= FORMATIONS[k].weight; if (r <= 0) { key = k; break; } }
  const side = rng() < 0.5 ? -1 : 1, F = FORMATIONS[key];
  // en pantalla: en los mapas este-oeste el lateral es arriba/abajo; en los norte-sur, izquierda/derecha
  const where = dir.x ? (side > 0 ? T('por abajo') : T('por arriba')) : (side > 0 ? T('por la derecha') : T('por la izquierda'));
  return { key, side, name: F.name, tip: F.sided ? F.tip.replace('{0}', where) : F.tip };
}

// ---------- Sprites ----------
const sprites = {};
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => { Loader.tick(); res(i); };
    i.onerror = () => { Loader.tick(); rej(new Error(T`No se pudo cargar ${src}`)); }; i.src = src; });
}
function tint(img, color, alpha) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = alpha; x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height); return c;
}
async function loadSprites() {
  // todas las hojas a la vez (una a una tardaba varios segundos en la primera visita)
  await Promise.all(Object.keys(TYPES).map(async t => {
    const anims = {};
    await Promise.all(Object.keys(ANIM).map(async a => {
      const img = await loadImg(`personajes/${t}/${t}_${a}.png`);
      // la épica conserva sus colores: se distingue por el tamaño (EPIC_SCALE) y por el ✦ de su nombre
      anims[a] = { ally: img, enemy: tint(img, '#b01830', 0.45), flash: tint(img, '#ffffff', 0.8), epic: img };
    }));
    sprites[t] = anims;               // el personaje solo aparece en `sprites` cuando tiene todas sus hojas
  }));
  // enemigos de campaña: sus hojas en personajes/enemigos/<id>/ (generadas con tools/gen_enemies.py).
  // Si falta alguna, se usa la hoja de un personaje teñida (`sprite` + `tint` en enemies.js).
  await Promise.all(Object.keys(ENEMY_DEFS).map(async k => {
    const d = ENEMY_DEFS[k]; sprites[k] = {};
    for (const a in ANIM) {
      let img;
      try { img = await loadImg(`personajes/enemigos/${k}/${k}_${a}.png`); }
      catch { img = tint(sprites[d.sprite][a].ally, d.tint, d.alpha); }
      // fs: tamaño de cada frame (32, o más en los jefes épicos dibujados con más detalle)
      sprites[k][a] = { enemy: img, ally: img, flash: tint(img, '#ffffff', 0.8), fs: img.height / 4 };
    }
  }));
}

// =========================================================
//  Raid
// =========================================================
let uid = 0;
class Raid {
  /**
   * @param {object} o  { id, captain, difficulty, maxPlayers, captainType }
   * Eventos (asignar desde fuera): onEnd(raid, win), onLog(raid, text)
   */
  constructor(o) {
    Object.assign(this, { id: o.id, captain: o.captain, difficulty: o.difficulty, maxPlayers: o.maxPlayers,
      captainType: o.captainType || pick(Object.keys(TYPES)) });
    // Raid de campaña: mapa y enemigos fijos, no se repite, el jugador es el capitán
    this.campaign = o.campaign || null;          // { node, mapSeed, enemies: [{ type, lvl, boss }], npc: [min, max] }
    this.round = 0;
    this.autoStart = false;                      // campaña: al acabar la preparación espera al streamer (salvo «Inicio automático»)
    this.onEnd = null; this.onLog = null;
    this.startPrep();
  }

  // jugadores distintos (streamer incluido) y viewers distintos (sin el streamer)
  get playerCount() { return new Set(this.roster.map(u => u.owner)).size; }
  get viewerCount() { return new Set(this.roster.filter(u => !u.captain && !this.isStreamer(u.owner)).map(u => u.owner)).size; }
  get prepElapsed() { return this.prepTotal - this.timer; }
  /** Preparación acabada sin «Start auto»: la batalla espera al streamer y los viewers ya no colocan unidades. */
  get prepOver() { return this.phase === 'prep' && !!this.campaign && !this.autoStart && this.timer <= 0; }
  get canLaunch() { return this.phase === 'prep' && (this.campaign || this.prepElapsed >= LAUNCH_MIN); }

  // ---------- Cupo de unidades (sin contar el Capitán) ----------
  /** ¿Es `owner` el streamer de esta raid de campaña? */
  isStreamer(owner) { return !!this.campaign && owner === this.captain; }
  unitsOf(owner) { return this.roster.filter(u => u.owner === owner && !u.captain).length; }
  /** Apunta cuándo entra un viewer (las unidades se cuentan desde ahí). */
  join(owner) { if (this.phase === 'prep' && this.joinAt[owner] == null) this.joinAt[owner] = this.prepElapsed; }
  /** Segundo de preparación desde el que cuenta el cupo de `owner` y unidades que tiene de salida. */
  quotaBase(owner) {
    if (this.isStreamer(owner)) return [0, 0];                 // el streamer: su Capitán y 1 más cada 5 min
    const j = this.joinAt[owner] ?? this.firstAt[owner];
    return [j ?? this.prepElapsed, VIEWER_FIRST];
  }
  /** Unidades que `owner` puede tener colocadas en el instante `at` (segundos de preparación). */
  unitQuota(owner, at = this.prepElapsed) {
    const [base, first] = this.quotaBase(owner);
    return first + Math.floor(Math.max(0, at - base) / VIEWER_EVERY);
  }
  /** Segundos hasta que `owner` gane otra unidad. */
  nextUnitIn(owner) {
    const [base] = this.quotaBase(owner);
    const k = Math.floor(Math.max(0, this.prepElapsed - base) / VIEWER_EVERY) + 1;
    return base + k * VIEWER_EVERY - this.prepElapsed;
  }
  /** ¿Puede `owner` colocar otra unidad ahora mismo? (el Capitán del streamer no cuenta) */
  canPlaceMore(owner) {
    if (this.phase !== 'prep') return false;
    if (this.prepOver && !this.isStreamer(owner)) return false;
    if (this.isStreamer(owner) && !this.roster.some(u => u.owner === owner && u.captain)) return true;
    const n = this.unitsOf(owner);
    return n < this.unitQuota(owner) && (n > 0 || this.isStreamer(owner) || this.viewerCount < this.maxPlayers);
  }

  startPrep() {
    this.round++;
    this.mapSeed = this.campaign ? this.campaign.mapSeed : randInt(1, 999999);   // seed de mapa nueva en cada raid
    this.map = (this.campaign && this.campaign.map) || generateMap(this.mapSeed);   // el servidor recibe el mapa ya hecho
    this.fields = {}; this.fieldT = 0; this.marks = {};
    this.units = []; this.roster = []; this.projectiles = []; this.floaters = []; this.particles = []; this.rings = []; this.fires = []; this.corpses = [];
    this.time = 0; this.shake = 0; this.result = null;
    this.freeze = 0; this.punch = null; this.bannerT = 99; this.resultT = 0; this.confetti = []; this.lastTick = null; this.bossHitT = 0;
    this.prepTotal = this.campaign ? PREP_TIME : PREP_ONLINE;
    this.phase = 'prep'; this.timer = this.prepTotal;
    this.firstAt = {};                           // viewer -> segundo de preparación en que colocó su primera unidad
    this.joinAt = {};                            // viewer -> segundo de preparación en que entró
    if (this.campaign) {
      // viewers NPC: entran en los primeros segundos con 1 unidad y después ponen 1 más cada 5 min
      const npcCount = randInt(...this.campaign.npc);
      this.npcQueue = Array.from({ length: npcCount }, () => ({ t: rand(2, Math.min(NPC_JOIN_WINDOW, this.prepTotal - 3)), name: null }))
        .sort((a, b) => a.t - b.t);
    } else {
      // el streamer (NPC) lanza la raid en algún momento entre el minuto 5 y el 30, más a menudo pronto
      this.launchAt = LAUNCH_MIN + (PREP_ONLINE - LAUNCH_MIN) * Math.random() ** 2;
      // viewers NPC: la mayoría entra al principio; colocan 2 unidades y después las que van ganando, con algo de retraso
      const n = randInt(Math.floor(this.maxPlayers * 0.4), this.maxPlayers - 2);
      this.npcs = Array.from({ length: n }, () => {
        const joinAt = Math.random() ** 1.6 * Math.max(10, this.launchAt - 15);
        return { name: null, joinAt, nextAt: joinAt, gone: false };
      });
    }

    const d = this.difficulty;
    const lvl = clamp(d, 1, MAX_LEVEL);
    const Z = this.map.enemyZone, dir = this.map.dir;
    const zc = { x: Z.x + Z.w / 2, y: Z.y + Z.h / 2 }, half = dir.x ? Z.w / 2 : Z.h / 2;
    const plan = this.campaign ? this.campaign.enemies
      : [...Array.from({ length: 3 + d * 2 }, () => ({ type: pick(['guerrero', 'guerrero', 'caballero', 'arquero', 'lancero', 'ladron', 'bombardero']), lvl })),
         { type: 'guerrero', lvl, boss: true, name: 'Jefe' }];
    // formación (ver FORMATIONS): la misma para el mismo mapa
    this.formation = enemyFormation(this.mapSeed, dir, lvl);
    const F = FORMATIONS[this.formation.key], side = this.formation.side;
    const depth = dir.x ? Z.w : Z.h, wide = dir.x ? Z.h : Z.w;
    // (f, s) de la formación → punto del mapa. f crece desde el borde que da a los aliados hacia el fondo.
    const toXY = (f, s) => {
      const a = (f - 0.5) * depth, l = s * side * wide / 2;
      return { x: zc.x + dir.x * a + (dir.x ? 0 : l), y: zc.y + dir.y * a + (dir.x ? l : 0) };
    };
    const inZone = p => ({ x: clamp(p.x, Z.x + 10, Z.x + Z.w - 10), y: clamp(p.y, Z.y + 20, Z.y + Z.h - 6) });
    const seen = {};                                  // unidades ya colocadas de cada rol (para repartirlas entre sus zonas)
    const bosses = plan.filter(p => p.boss).length;
    let nBoss = 0;
    for (const e of plan) {
      let x, y;
      // el jefe, al fondo del campamento; los de a distancia, un poco más atrás que el resto
      // (en los mapas norte-sur, menos al fondo: el sprite del jefe es alto y no debe quedar bajo el HUD)
      if (e.boss) {                 // con dos jefes, uno a cada lado
        const back = dir.x ? half - 40 : half - 90, k = nBoss++;
        if (F.random) {
          const off = bosses > 1 ? (k ? 45 : -45) : 0;
          x = zc.x + dir.x * back + (dir.x ? 0 : off); y = zc.y + dir.y * back + (dir.x ? 20 + off : 0);
        } else {
          // la guardia rodea al jefe: él en el centro; en las demás, al fondo
          const f = F.compact ? 0.55 : 0.5 + back / depth;
          const s = F.boss.s + (bosses > 1 ? (k ? 1 : -1) * F.boss.pair / 2 : 0);
          ({ x, y } = inZone(toXY(f, s)));
          if (dir.x) y += 20;
        }
      }
      else if (F.random) for (let k = 0; k < 30; k++) {
        const back = unitDef(e.type).ranged ? TILE : 0;
        x = clamp(rand(Z.x + 30, Z.x + Z.w - 30) + dir.x * back, Z.x + 10, Z.x + Z.w - 10);
        y = clamp(rand(Z.y + 30, Z.y + Z.h - 10) + dir.y * back, Z.y + 20, Z.y + Z.h - 6);
        if (!this.map.blocked(x, y)) break;
      }
      else {
        const role = unitDef(e.type).role, list = F.roles[role] || F.roles.melee;
        const R = list[(seen[role] = (seen[role] || 0) + 1) % list.length];
        // si no hay sitio libre en su zona (obstáculos), la zona se va ensanchando
        for (let k = 0; k < 40; k++) {
          const grow = Math.floor(k / 10) * 0.12;
          const f = rand(R.f[0] - grow, R.f[1] + grow);
          let s = rand(R.s[0] - grow, R.s[1] + grow);
          if (R.wedge) s *= Math.min(1, 0.08 + f * 0.95);
          ({ x, y } = inZone(toXY(clamp(f, 0.03, 0.97), clamp(s, -1, 1))));
          if (!this.map.blocked(x, y)) break;
        }
      }
      const eu = this.makeUnit(e.type, 'enemy', x, y, e.boss ? (e.name || (ENEMY_DEFS[e.type] && ENEMY_DEFS[e.type].name) || 'Jefe') : null, e.lvl, { boss: !!e.boss, mult: e.mult });
      // Tenaza: el cuerpo a cuerpo de cada ala rodea por su borde (1 o -1: lado del mapa en que está)
      if (F.flank && !e.boss && F.flank.includes(eu.role)) eu.flank = Math.sign(dir.x ? y - zc.y : x - zc.x) || 1;
      this.units.push(eu);
    }
    // unidad del capitán (en campaña el capitán eres tú y colocas tus unidades)
    if (!this.campaign) this.addUnit({ owner: this.captain, type: this.captainType, level: clamp(d + 2, 1, MAX_LEVEL), captain: true });
  }

  sfx(name) { if (Juice.isVisible(this)) Juice.sfx(name); }

  /** Estado completo de la partida para guardarlo (campaña: continuar otro día). Las referencias entre
   *  unidades (objetivo, invocador...) se guardan como ids. Los efectos visuales no se guardan. */
  saveState() {
    const ref = u => (u ? u.id : null);
    const keep = new Set(this.roster);
    return {
      v: 1, phase: this.phase, timer: this.timer, prepTotal: this.prepTotal, time: this.time, round: this.round, autoStart: this.autoStart,
      difficulty: this.difficulty, firstAt: this.firstAt, joinAt: this.joinAt, npcQueue: this.npcQueue || [],
      units: this.units.filter(u => !u.dead || keep.has(u)).map(u => ({ ...u, target: ref(u.target), summoner: ref(u.summoner),
        burnFrom: ref(u.burnFrom), spec: u.specKey || null, state: u.dead ? 'idle' : u.state === 'attack' ? 'idle' : u.state })),
      roster: this.roster.map(u => u.id),
      projectiles: this.projectiles.map(p => ({ ...p, target: ref(p.target), from: ref(p.from) })),
      fires: this.fires.map(f => ({ ...f, from: ref(f.from) })),
      corpses: this.corpses, marks: this.marks,
    };
  }
  /** Recupera una partida guardada con saveState (sobre una raid recién creada con la misma campaña). */
  loadState(st) {
    const byId = new Map(st.units.map(u => [u.id, u]));
    const get = id => (id == null ? null : byId.get(id) || null);
    st.units.forEach(u => {
      u.target = get(u.target); u.summoner = get(u.summoner); u.burnFrom = get(u.burnFrom);
      u.spec = u.spec && SPECS[u.type] ? SPECS[u.type][u.spec] || null : null;
      u.hpShow = u.hp; u.spawnT = null; u.hitT = 0; u.flash = 0;
    });
    Object.assign(this, { phase: st.phase, timer: st.timer, prepTotal: st.prepTotal, time: st.time, round: st.round,
      difficulty: st.difficulty, firstAt: st.firstAt || {}, joinAt: st.joinAt || {},
      npcQueue: (st.npcQueue || []).map(q => (typeof q === 'number' ? { t: q, name: null } : q)) });
    if (typeof st.autoStart === 'boolean') this.autoStart = st.autoStart;
    this.units = st.units;
    this.roster = st.roster.map(get).filter(Boolean);
    this.projectiles = st.projectiles.map(p => ({ ...p, target: get(p.target), from: get(p.from) })).filter(p => p.target && p.from);
    this.fires = st.fires.map(f => ({ ...f, from: get(f.from) }));
    this.corpses = st.corpses || [];
    this.marks = cleanMarks(st.marks);
    this.fields = {}; this.fieldT = 0; this.bannerT = 99;
    uid = Math.max(uid, ...st.units.map(u => u.id + 1));       // las unidades nuevas no repiten id
  }

  /** "Foto" del estado para mandarla por la red (la saca el servidor; los clientes la dibujan con applySnap).
   *  unidad: [id, tipo, aliada, x, y, pv, pvMax, estado, dir, muerta, dueño, nivel, flags, animT, daño+curación]
   *  flags: 1 épica · 2 capitán · 4 jefe · 8 está en la lista de jugadores (roster).
   *  `full`: para alguien que acaba de llegar (no marca como enviados los números flotantes). */
  snapshot(full = false) {
    const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
    const roster = new Set(this.roster);
    const fresh = list => full ? list.filter(x => x.t < 0.3) : list.filter(x => !x._s);
    const mark = list => { if (!full) list.forEach(x => { x._s = 1; }); return list; };
    return {
      t: 'snap', ph: this.phase, tm: r1(this.timer), pt: this.prepTotal, as: this.autoStart ? 1 : 0, fa: this.firstAt, ja: this.joinAt, res: this.result, sh: r2(this.shake),
      u: this.units.map(u => [u.id, u.type, u.team === 'ally' ? 1 : 0, r1(u.x), r1(u.y), r1(u.hp), r1(u.maxHp), u.state, u.dir,
        u.dead ? 1 : 0, u.owner || '', u.lvl, (u.epic ? 1 : 0) | (u.captain ? 2 : 0) | (u.boss ? 4 : 0) | (roster.has(u) ? 8 : 0),
        r2(u.animT), Math.round(u.dmg + u.healed)]),
      p: this.projectiles.map(p => [p.kind, r1(p.x), r1(p.y), p.target.id, Math.round(p.speed), r2(p.prog || 0)]),
      f: mark(fresh(this.floaters)).map(f => [Math.round(f.x), Math.round(f.y), f.text, f.color, Math.round(f.vx || 0), f.big ? 1 : 0, f.huge ? 1 : 0]),
      rg: mark(fresh(this.rings.filter(x => !x.spawn))).map(x => [Math.round(x.x), Math.round(x.y), Math.round(x.r), x.color]),
      fi: this.fires.map(f => [Math.round(f.x), Math.round(f.y), Math.round(f.r), r1(f.until - this.time), r2(f.seed || 0)]),
      c: this.corpses.map(c => [Math.round(c.x), Math.round(c.y)]),
    };
  }
  addShake(v) { this.shake = Math.max(this.shake, v); }

  makeUnit(type, team, x, y, owner, lvl, opts = {}) {
    const b = unitDef(type), st = UNIT_STATS[type];
    lvl = clamp(lvl, 1, MAX_LEVEL);
    const boss = !!opts.boss, captain = !!(opts.captain || boss), epic = !!opts.epic;
    const spec = opts.spec && lvl >= 20 && SPECS[type] ? SPECS[type][opts.spec] : null;
    const si = captain || epic ? 1 : 0;
    let hp, dmg;
    if (!st) {
      // enemigo de campaña: tablas propias. Un enemigo normal hecho cabecilla: ×4 PV y ×1,5 daño
      hp = b.hpTable[lvl - 1]; dmg = b.dmgTable[lvl - 1];
      if (boss && !b.boss && !b.champion) { hp *= 4; dmg *= 1.5; }   // los campeones de élite usan su tabla tal cual
    } else {
      hp = (captain ? st.captainHp : epic ? st.epicHp : st.viewerHp)[lvl - 1];
      dmg = (captain ? st.captainDmg : epic ? st.epicDmg : st.viewerDmg)[lvl - 1];
    }
    if (spec && spec.dmgMul) dmg *= spec.dmgMul[si];
    if (opts.mult > 0 && opts.mult !== 1) { hp = Math.round(hp * opts.mult); dmg *= opts.mult; }   // actos altos de la campaña y parejas de jefes
    let baseRange = epic ? st.epicRange : b.range;
    if (spec && spec.rangeSet) baseRange = spec.rangeSet[si];
    if (spec && spec.throwRange) baseRange = spec.throwRange[si];        // Lancero arrojadizo: pasa a distancia
    const extra = spec && spec.extraRange ? spec.extraRange[si] : 0;
    const thrower = !!(spec && spec.throwRange);
    const u = {
      id: uid++, type, team, x, y, owner, lvl, boss, captain, epic, spec, specKey: spec ? opts.spec : null, si, player: !!opts.player,
      role: thrower ? 'ranged' : b.role, maxHp: hp, atk: dmg, baseAtk: dmg,
      range: (baseRange + extra) * TILE + 4 * SIZE, targetRange: (b.targetRange + extra) * TILE,
      speed: b.moveSpeed * MOVE_PX * (boss && !b.boss && !b.champion ? 0.8 : 1) * (1 + (spec && spec.speedMul ? spec.speedMul[si] : 0)),
      cd: 1 / (b.atkSpeed * (1 + (spec && spec.atkSpeedMul ? spec.atkSpeedMul[si] : 0))), ranged: !!b.ranged || thrower, tier: abilityTier(lvl),
      dir: team === 'ally' ? this.map.face : OPPOSITE[this.map.face], state: 'idle', animT: Math.random(), cdT: Math.random() * 0.6,
      hit: false, target: null, dead: false, deadT: 0, dmg: 0, healed: 0, kills: 0, flash: 0, burstUsed: false, blade: false,
      defUntil: 0, defPct: 0, rdefUntil: 0, rdefPct: 0, weakUntil: 0, weakPct: 0, burnUntil: 0, burnDps: 0, burnFrom: null, burnAcc: 0,
      slowUntil: 0, slowPct: 0, rallyUntil: 0, rallyPct: 0, rallyT: 0,
      body: (b.scale || (boss ? 3.2 : captain ? 2.3 : 2)) * SIZE,   // tamaño que ocupa en el tablero (separación)
    };
    u.scale = u.body * (epic && !captain ? EPIC_SCALE : 1);         // tamaño con el que se dibuja
    u.hp = u.maxHp;
    return u;
  }

  /** Añade una unidad aliada. Devuelve un mensaje de error o null. */
  addUnit({ owner, type, level, x, y, epic = false, spec = null, captain = false, player = false }) {
    if (this.phase !== 'prep') return T('Solo puedes colocar unidades durante la preparación.');
    if (this.prepOver && !this.isStreamer(owner)) return T('La preparación ha terminado: espera a que el streamer lance la batalla.');
    // Stats: normales por defecto; épicas solo si el viewer paga pociones; Capitán solo para la única unidad del streamer.
    if (captain) {                      // el streamer coloca una sola unidad Capitán (nunca épica)
      if (this.roster.some(u => u.owner === owner && u.captain)) return T('Ya colocaste a tu Capitán.');
      epic = false;
    } else {
      if (epic && this.roster.filter(u => u.owner === owner && u.epic).length >= EPIC_PER_RAID)
        return T`Ya tienes ${EPIC_PER_RAID} unidades épicas en esta raid.`;                            // viewers (y el streamer tras su Capitán): 1 al entrar y 1 más cada 5 min
      this.join(owner);
      const n = this.unitsOf(owner);
      if (!n && !this.isStreamer(owner) && this.viewerCount >= this.maxPlayers) return T('La raid está llena.');
      if (n >= this.unitQuota(owner)) return !n ? T`Tu siguiente unidad llega en ${mmss(this.nextUnitIn(owner))}.`
        : n === 1 ? T`Ya colocaste tu unidad. La siguiente, en ${mmss(this.nextUnitIn(owner))}.`
        : T`Ya colocaste tus ${n} unidades. La siguiente, en ${mmss(this.nextUnitIn(owner))}.`;
    }
    if (x == null) [x, y] = this.freeSpot(type);
    if (!inRect(x, y, this.map.allyZone)) return T('Coloca la unidad dentro de la zona azul.');
    if (this.map.blocked(x, y)) return T('No puedes colocar una unidad ahí.');
    const u = this.makeUnit(type, 'ally', x, y, owner, level, { epic, spec, captain, player });
    this.units.push(u); this.roster.push(u);
    if (!captain && this.firstAt[owner] == null) this.firstAt[owner] = this.prepElapsed;
    u.spawnT = 0;                                   // cae desde arriba y levanta polvo al aterrizar
    return null;
  }

  /** Sitio libre en la zona aliada, lejos de las demás unidades. Con `type`, si el streamer marcó casillas
   *  para ese tipo de unidad (tanque, cuerpo a cuerpo...), busca entre ellas. */
  freeSpot(type) {
    const code = type && unitDef(type) && markOf(type);
    const cells = code ? Object.keys(this.marks || {}).filter(k => this.marks[k] === code).map(Number) : [];
    let best = null, bestD = -1;
    for (let i = 0; i < 20; i++) {
      const Z = this.map.allyZone;
      let cx, cy;
      if (cells.length) {
        const c = cells[Math.floor(Math.random() * cells.length)];
        cx = (c % COLS + rand(0.2, 0.8)) * CELL; cy = (Math.floor(c / COLS) + rand(0.3, 0.9)) * CELL;
        if (!inRect(cx, cy, Z)) continue;
      } else { cx = rand(Z.x + 25, Z.x + Z.w - 25); cy = rand(Z.y + 50, Z.y + Z.h - 10); }
      if (this.map.blocked(cx, cy)) continue;
      const d = Math.min(999, ...this.roster.map(u => Math.hypot(u.x - cx, u.y - cy)));
      if (d > bestD) { bestD = d; best = [cx, cy]; }
    }
    return best || (cells.length ? this.freeSpot() : best);
  }

  /** Viewers NPC de una raid online: entran, colocan sus 2 unidades y luego 1 más cada vez que la ganan. */
  updateNpcViewers() {
    const el = this.prepElapsed;
    for (const n of this.npcs) {
      if (n.gone || el < n.nextAt) continue;
      if (!n.name) {                                   // entra ahora
        if (this.viewerCount >= this.maxPlayers) { n.gone = true; continue; }
        n.name = npcName(this); n.level = clamp(this.difficulty + randInt(-2, 2), 1, MAX_LEVEL);
      }
      if (!this.canPlaceMore(n.name)) {                // aún sin cupo: vuelve cuando gane la siguiente unidad
        n.nextAt = el + this.nextUnitIn(n.name) + (Math.random() < 0.2 ? rand(60, 240) : rand(2, 45)); continue;
      }
      const err = this.addUnit({ owner: n.name, type: randomType(),
        level: clamp(n.level + randInt(-1, 1), 1, MAX_LEVEL), epic: Math.random() < 0.08 });
      if (err) { n.gone = true; continue; }
      n.nextAt = el + rand(1, 6);                      // la segunda unidad, unos segundos después
    }
  }
  /** Avanza la preparación `sec` segundos de golpe (para que las raids del lobby no empiecen todas a la vez). */
  advancePrep(sec) {
    for (let t = 0; t < sec && this.phase === 'prep'; t += 1) this.update(1);
    this.particles = []; this.rings = [];
  }

  startBattle() {
    if (this.phase !== 'prep') return;
    this.phase = 'battle'; this.timer = BATTLE_TIME;
    this.bannerT = 0; this.sfx('horn');
  }

  endBattle(win) {
    this.phase = 'result'; this.timer = RESULT_TIME;
    // MVP: el jugador cuyas unidades (sumadas) hicieron más daño
    const byOwner = {};
    this.roster.forEach(u => { byOwner[u.owner] = (byOwner[u.owner] || 0) + u.dmg + u.healed; });   // curar también cuenta
    const mvp = Object.entries(byOwner).sort((a, b) => b[1] - a[1])[0];
    this.result = { win, mvp: mvp && mvp[1] > 0 ? mvp[0] : null };
    this.resultT = 0; this.sfx(win ? 'victory' : 'defeat');
    if (win) this.celebrate();
    if (this.onEnd) this.onEnd(this, win);
  }
  celebrate() {
    for (let i = 0; i < 140; i++) this.confetti.push({ x: rand(0, W), y: rand(-300, -10), vx: rand(-40, 40), vy: rand(80, 200),
      r: rand(0, 6), vr: rand(-8, 8), s: rand(5, 10), c: pick(['#ff5a6a', '#ffd23a', '#4cd964', '#5ab0ff', '#c77dff', '#ff8a3a']), w: rand(0, 6) });
  }

  // ---------- Simulación ----------
  update(dt) {
    if (this.freeze > 0) { this.freeze -= dt; return; }   // hit-stop: un instante congelado en los golpes gordos
    this.bannerT += dt; this.resultT += dt; this.bossHitT = Math.max(0, this.bossHitT - dt);
    if (this.punch && (this.punch.t += dt) > 0.5) this.punch = null;
    if (this.confetti.length) this.confetti = this.confetti.filter(c => { c.vy += 60 * dt; c.x += (c.vx + Math.sin(this.time * 3 + c.w) * 40) * dt; c.y += c.vy * dt; c.r += c.vr * dt; return c.y < H + 20; });
    this.timer -= dt;
    if (this.phase !== 'result' && this.timer <= 10 && this.timer > 0) {          // tic-tac de los últimos 10 s
      const sec = Math.ceil(this.timer);
      if (sec !== this.lastTick) { this.lastTick = sec; this.sfx('tick'); }
    }
    if (this.phase === 'prep') {
      if (this.campaign) {
        while (this.npcQueue.length && this.prepElapsed >= this.npcQueue[0].t) {
          const q = this.npcQueue.shift(), name = q.name || npcName(this);
          const err = this.addUnit({ owner: name, type: randomType(),
            level: clamp(this.difficulty + randInt(-2, 2), 1, MAX_LEVEL), epic: Math.random() < 0.08 });
          if (!err) {                                  // vuelve cuando gane la siguiente unidad
            this.npcQueue.push({ t: this.prepElapsed + this.nextUnitIn(name) + rand(2, 40), name });
            this.npcQueue.sort((a, b) => a.t - b.t);
          }
        }
      } else {
        this.updateNpcViewers();
        if (this.prepElapsed >= this.launchAt) this.startBattle();   // el streamer lanza la raid
      }
      if (this.phase === 'prep' && this.timer <= 0) { if (this.autoStart || !this.campaign) this.startBattle(); else this.timer = 0; }
    } else if (this.phase === 'result') {
      if (this.timer <= 0) { if (this.campaign) this.timer = 0; else this.startPrep(); }
    }
    this.time += dt;
    if (this.phase === 'battle') {
      // campos de distancia para rodear ríos, lagos y obstáculos (se recalculan cada 0,4 s)
      this.fieldT -= dt;
      if (this.fieldT <= 0) {
        this.fieldT = 0.4;
        const live = this.units.filter(u => !u.dead);
        this.fields.ally = distanceField(this.map, live.filter(u => u.team === 'enemy'));
        this.fields.enemy = distanceField(this.map, live.filter(u => u.team === 'ally'));
      }
    }
    this.units.forEach(u => this.updateUnit(u, dt));
    if (this.phase === 'battle') this.separate();

    this.projectiles = this.projectiles.filter(p => {
      const t = p.target, tx = t.x, ty = t.y - 22 * (t.scale / 2);
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
      p.angle = Math.atan2(dy, dx);
      p.d0 = p.d0 || d; p.prog = clamp(1 - d / p.d0, 0, 1);
      if (d < 12 * SIZE + 2 || t.dead) { if (!t.dead || p.kind === 'shell') this.land(p); return false; }
      p.x += dx / d * p.speed * dt; p.y += dy / d * p.speed * dt;
      if ((p.kind === 'fireball' || p.kind === 'fire' || p.kind === 'bomb' || p.kind === 'necro' || p.kind === 'hex' || p.kind === 'shell') && Math.random() < 0.7)
        this.particles.push({ x: p.x + rand(-2, 2), y: p.y - (p.kind === 'bomb' ? Math.sin((p.prog || 0) * Math.PI) * 26 * UI_K : p.kind === 'shell' ? Math.sin((p.prog || 0) * Math.PI) * 60 * UI_K : 0), vx: rand(-15, 15), vy: rand(-40, -10),
          t: 0, life: rand(0.2, 0.45), color: p.kind === 'necro' || p.kind === 'hex' ? '#b07aff' : p.kind === 'bomb' || p.kind === 'shell' ? '#bdb6a8' : pick(['#ffb040', '#ff7a2a', '#fff0a0']), g: -30 });
      return true;
    });
    this.floaters = this.floaters.filter(f => (f.t += dt) < (f.huge ? 1.8 : 0.9));
    this.rings = this.rings.filter(r => (r.t += dt) < 0.6);
    this.fires = this.fires.filter(f => f.until > this.time);
    if (this.phase === 'battle') this.fires.forEach(f => this.units.forEach(o => {     // el suelo en llamas quema a quien lo pisa
      if (!o.dead && o.team === f.team && dist(o, f) <= f.r) this.ignite(o, f.dps, 1, f.from); }));
    this.particles = this.particles.filter(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 300) * dt; return p.t < p.life; });
    this.units = this.units.filter(u => !u.dead || u.deadT < 1.5);
    this.shake = Math.max(0, this.shake - dt);

    if (this.phase === 'battle') {
      const allies = this.units.some(u => u.team === 'ally' && !u.dead);
      const enemies = this.units.some(u => u.team === 'enemy' && !u.dead);
      const boss = this.units.some(u => u.boss && !u.dead);
      if (!enemies || !boss) this.endBattle(true);
      else if (!allies || this.timer <= 0) this.endBattle(false);
    }
  }

  nearest(u, list) {
    let best = null, bd = Infinity;
    for (const o of list) { const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2; if (d < bd) { bd = d; best = o; } }
    return best;
  }
  chooseTarget(u, foes) {
    const look = Math.max(u.range, u.targetRange);
    for (const role of unitDef(u.type).priority) {
      const inR = foes.filter(o => o.role === role && dist(u, o) <= look);
      if (inR.length) return this.nearest(u, inR);
    }
    return this.nearest(u, foes);
  }

  /** Parte visual de una unidad (animación, caída, golpe, barra de vida). Devuelve true si está muerta. */
  animUnit(u, dt) {
    u.animT += dt; u.flash = Math.max(0, u.flash - dt);
    if (u.spawnT != null && u.spawnT < 1) {
      const before = u.spawnT; u.spawnT += dt;
      if (before < 0.28 && u.spawnT >= 0.28) {          // aterriza
        this.rings.push({ x: u.x, y: u.y, r: 14 * u.scale, t: 0, color: u.epic ? '#c58aff' : u.captain ? '#ffd86a' : '#d8ecff', spawn: true });
        this.burst(u.x, u.y - 2 * SIZE, u.epic ? '#c58aff' : '#cfc2a0', 10);
        this.sfx(u.epic || u.captain ? 'placeEpic' : 'place');
        if (u.player || u.captain) this.addShake(0.12);
      }
    }
    if (u.hitT > 0) u.hitT = Math.max(0, u.hitT - dt);
    if (u.hpShow == null) u.hpShow = u.hp;
    if (u.hpShow > u.hp) { u.hpLag = (u.hpLag || 0) + dt; if (u.hpLag > 0.35) u.hpShow = Math.max(u.hp, u.hpShow - u.maxHp * 1.2 * dt); }
    else { u.hpShow = u.hp; u.hpLag = 0; }
    if (u.dead) { u.deadT += dt; return true; }
    return false;
  }

  updateUnit(u, dt) {
    if (this.animUnit(u, dt)) return;
    u.cdT -= dt * (1 + this.crowdBonus(u));            // Gladiador: ataca más rápido rodeado
    if (u.state === 'attack') {
      const f = Math.floor(u.animT * ANIM.attack.fps);
      if (!u.hit && f >= 3) { u.hit = true; if (u.target && !u.target.dead) this.doHit(u, u.target); }
      if (f >= ANIM.attack.cols) setState(u, 'idle');
      return;
    }
    if (this.phase !== 'battle') { setState(u, 'idle'); return; }
    // suelo ardiente: quema un % de la vida máxima por segundo
    if (this.map.cellAt(u.x, u.y) === C_BURN) {
      u.burnT = (u.burnT || 0) + dt;
      if (u.burnT >= 0.5) { u.burnT = 0; this.damage(u, u.maxHp * BURN_PCT * 0.5, null, '#ffa040'); if (u.dead) return; }
    }
    if (u.spec && u.spec.rally) {
      u.rallyT -= dt;
      if (u.rallyT <= 0) {
        u.rallyT = 5;
        this.units.forEach(o => { if (!o.dead && o.team === u.team && dist(u, o) <= 3 * TILE) {
          o.rallyPct = Math.max(o.rallyUntil > this.time ? o.rallyPct : 0, u.spec.rally[u.si]); o.rallyUntil = this.time + 5; } });
        this.rings.push({ x: u.x, y: u.y, r: 3 * TILE, t: 0, color: '#ffcf4a' });
      }
    }
    const def = unitDef(u.type);
    if (u.burnUntil > this.time) {                       // quemadura del Mago: daño cada segundo
      u.burnAcc += dt;
      if (u.burnAcc >= 1) { u.burnAcc -= 1; this.damage(u, u.burnDps, u.burnFrom, '#ffa040'); if (u.dead) return; }
    }
    if (def.meleeAura) this.updateMeleeAura(u, def, dt);
    if (def.debuff) this.updateDebuff(u, def, dt);
    if (def.aura) this.updateAura(u, def, dt);
    if (def.pulseHeal) this.updatePulseHeal(u, def, dt);
    if (u.spec && u.spec.rangedDefAura) this.updateRangedDefAura(u, dt);
    if (u.spec && (u.spec.vampAura || u.spec.defAura)) this.updateSpecAura(u, dt);
    // los enemigos esperan en su campamento hasta que alguien se acerque (o pasen 6 s)
    if (u.team === 'enemy' && !u.aggro) {
      const close = this.units.some(o => !o.dead && o.team === 'ally' && dist(o, u) < 300 * SIZE);
      if (close || u.flank || BATTLE_TIME - this.timer > 6) u.aggro = true; else return;   // las alas de la Tenaza salen ya
    }
    if (def.summon && this.updateSummon(u, def, dt)) return;
    if (def.raise && this.updateRaise(u, def)) return;
    if ((def.heal || def.boost) && !u.blade && this.updateCaster(u, def, dt)) return;
    if (def.passive) { this.updatePassive(u, dt); return; }
    const foes = this.units.filter(o => !o.dead && o.team !== u.team && !this.isHidden(o));
    if (def.blink && this.updateBlink(u, def, dt, foes)) return;
    if (!foes.length) { setState(u, 'idle'); return; }
    if (u.flank && this.updateFlank(u, foes, dt)) return;
    if (!u.target || u.target.dead || u.target.team === u.team || Math.random() < 0.02) u.target = this.chooseTarget(u, foes);
    const t = u.target, dx = t.x - u.x, dy = t.y - u.y, d = Math.hypot(dx, dy);
    const reach = u.range + ((t.boss ? 18 : 0) + (u.boss ? 10 : 0)) * SIZE;
    u.dir = faceDir(dx, dy);
    if (d <= reach) {
      if (u.cdT <= 0) { setState(u, 'attack'); u.hit = false; u.cdT = u.cd; } else setState(u, 'idle');
    } else {
      setState(u, 'walk');
      let sp = u.speed * (u.slowUntil > this.time ? 1 - u.slowPct : 1) * (u.hasteUntil > this.time ? 1 + u.hastePct : 1);
      if (this.map.cellAt(u.x, u.y) === C_SLOW) sp *= SLOW_FACTOR;
      // si hay algo en medio, seguir el campo de distancias
      let goal = t;
      if (!lineClear(this.map, u, t)) {
        const f = this.fields[u.team], st = f && stepToward(this.map, f, u.x, u.y);
        if (st) goal = st;
      }
      const gx = goal.x - u.x, gy = goal.y - u.y, gd = Math.hypot(gx, gy) || 1;
      u.dir = faceDir(gx, gy);
      this.moveUnit(u, gx / gd * sp * dt, gy / gd * sp * dt);
    }
  }

  /**
   * Lanzadores de apoyo. Sanadora/chamán: hechizo de curación sobre un aliado herido (por prioridad de rol).
   * Abanderado: hechizo de +daño sobre el aliado que más pega. Sin objetivo, siguen al grupo.
   * Devuelve false si el Abanderado se queda sin aliados que ataquen (entonces lucha él).
   */
  updateCaster(u, def, dt) {
    const mates = this.units.filter(o => !o.dead && o.team === u.team && o !== u);
    const look = Math.max(u.range, u.targetRange);
    let t = null;
    if (def.heal) {
      const prio = r => { const i = def.priority.indexOf(r); return i < 0 ? 9 : i; };
      // Hada: primero los más heridos (por debajo del 25%, 50%, 75%) y, dentro de cada grupo, por rol
      const band = o => def.healLowest ? Math.ceil(o.hp / o.maxHp * 4) : 0;
      t = mates.filter(o => o.hp < o.maxHp * 0.97 && dist(u, o) <= look)
        .sort((a, b) => band(a) - band(b) || prio(a.role) - prio(b.role) || a.hp / a.maxHp - b.hp / b.maxHp)[0];
    } else {
      const fighters = mates.filter(o => o.role !== 'support');
      if (!fighters.length) {                          // nadie más ataca: desenvaina la espada
        u.blade = true; u.ranged = false; u.range = TILE + 4 * SIZE; u.target = null;
        this.floaters.push({ x: u.x, y: u.y - 60 * (u.scale / 2), text: '¡A la espada!', color: '#ffd86a', t: 0 });
        return false;
      }
      t = fighters.filter(o => dist(u, o) <= look).sort((a, b) => b.atk - a.atk)[0];
    }
    let keep = u.range * 0.85;
    if (!t) {                                          // sin objetivo: ir detrás del aliado más cercano
      t = this.nearest(u, mates.filter(o => o.role !== 'support')) || this.nearest(u, mates);
      keep = 2 * TILE;
      if (!t) { setState(u, 'idle'); return true; }
      u.target = null;
    } else u.target = t;
    const dx = t.x - u.x, dy = t.y - u.y, d = Math.hypot(dx, dy);
    u.dir = faceDir(dx, dy);
    if (u.target && d <= u.range) {
      if (u.cdT <= 0) { setState(u, 'attack'); u.hit = false; u.cdT = u.cd; } else setState(u, 'idle');
      return true;
    }
    if (d <= keep) { setState(u, 'idle'); return true; }
    setState(u, 'walk');
    let sp = u.speed * (u.slowUntil > this.time ? 1 - u.slowPct : 1);
    if (this.map.cellAt(u.x, u.y) === C_SLOW) sp *= SLOW_FACTOR;
    let goal = t;
    if (!lineClear(this.map, u, t)) { const f = this.fields[u.team], st = f && stepToward(this.map, f, u.x, u.y); if (st) goal = st; }
    const gx = goal.x - u.x, gy = goal.y - u.y, gd = Math.hypot(gx, gy) || 1;
    u.dir = faceDir(gx, gy);
    this.moveUnit(u, gx / gd * sp * dt, gy / gd * sp * dt);
    return true;
  }
  /** Tamborilero: no ataca nunca; va detrás de los suyos y se queda a un par de casillas. */
  updatePassive(u, dt) {
    const t = this.nearest(u, this.units.filter(o => !o.dead && o.team === u.team && o !== u && o.role !== 'support'));
    if (!t || dist(u, t) <= 2 * TILE) { setState(u, 'idle'); return; }
    setState(u, 'walk');
    let sp = u.speed * (u.slowUntil > this.time ? 1 - u.slowPct : 1);
    if (this.map.cellAt(u.x, u.y) === C_SLOW) sp *= SLOW_FACTOR;
    let goal = t;
    if (!lineClear(this.map, u, t)) { const f = this.fields[u.team], st = f && stepToward(this.map, f, u.x, u.y); if (st) goal = st; }
    const gx = goal.x - u.x, gy = goal.y - u.y, gd = Math.hypot(gx, gy) || 1;
    u.dir = faceDir(gx, gy);
    this.moveUnit(u, gx / gd * sp * dt, gy / gd * sp * dt);
  }
  /** Berserker: los aliados cuerpo a cuerpo cercanos hacen más daño (pasivo). */
  updateMeleeAura(u, def, dt) {
    u.auraT = (u.auraT || 0) - dt;
    if (u.auraT > 0) return;
    u.auraT = 1;
    const pct = def.meleeAura.pct[u.tier];
    this.units.forEach(o => { if (!o.dead && o.team === u.team && o !== u && o.role === 'melee' && dist(u, o) <= def.meleeAura.r * TILE) {
      o.rallyPct = Math.max(o.rallyUntil > this.time ? o.rallyPct : 0, pct); o.rallyUntil = this.time + 1.2; } });
  }
  /** Bestia de guerra: cada pocos segundos debilita el ataque de los enemigos que tiene cerca. */
  updateDebuff(u, def, dt) {
    if (this.phase !== 'battle') return;
    const D = def.debuff;
    u.debT = (u.debT ?? 1) - dt;
    if (u.debT > 0) return;
    u.debT = D.every;
    let hit = false;
    this.units.forEach(o => { if (!o.dead && o.team !== u.team && dist(u, o) <= D.r * TILE) {
      o.weakPct = Math.max(o.weakUntil > this.time ? o.weakPct : 0, D.pct); o.weakUntil = this.time + D.dur; hit = true; } });
    if (hit) this.rings.push({ x: u.x, y: u.y, r: D.r * TILE, t: 0, color: '#ff4a4a' });
  }
  /** Auras pasivas: Pretoriano (defensa a blindados), Arcabucero (daño a tiradores), Juramentado (daño a todos). */
  updateAura(u, def, dt) {
    u.auraT2 = (u.auraT2 || 0) - dt;
    if (u.auraT2 > 0) return;
    u.auraT2 = 1;
    const A = def.aura, pct = A.pct[u.tier] + (u.spec && u.spec.auraPlus ? u.spec.auraPlus[u.si] : 0);
    const r = (u.spec && u.spec.auraR ? u.spec.auraR[u.si] : A.r) * TILE;
    this.units.forEach(o => {
      if (o.dead || o.team !== u.team || (o === u && !A.self) || dist(u, o) > r || (A.roles && !A.roles.includes(o.role))) return;
      if (A.stat === 'rdef') { o.rdefPct = Math.max(o.rdefUntil > this.time ? o.rdefPct : 0, pct); o.rdefUntil = this.time + 1.2; }   // Santa: burbuja
      else if (A.stat === 'def') { o.defPct = Math.max(o.defUntil > this.time ? o.defPct : 0, pct); o.defUntil = this.time + 1.2; }
      else { o.rallyPct = Math.max(o.rallyUntil > this.time ? o.rallyPct : 0, pct); o.rallyUntil = this.time + 1.2; }
    });
  }
  /** Vampiro noble (daño a los vampiros aliados) y Matatrolls campeón (defensa a los aliados cercanos). */
  updateSpecAura(u, dt) {
    u.saT = (u.saT || 0) - dt;
    if (u.saT > 0) return;
    u.saT = 1;
    const sp = u.spec;
    this.units.forEach(o => {
      if (o.dead || o.team !== u.team || o === u) return;
      if (sp.vampAura && o.type === 'vampiro' && dist(u, o) <= sp.vampAura[u.si][1] * TILE) {
        o.rallyPct = Math.max(o.rallyUntil > this.time ? o.rallyPct : 0, sp.vampAura[u.si][0]); o.rallyUntil = this.time + 1.2; }
      if (sp.defAura && dist(u, o) <= 2 * TILE) { o.defPct = Math.max(o.defUntil > this.time ? o.defPct : 0, sp.defAura[u.si]); o.defUntil = this.time + 1.2; }
    });
  }
  /** Gladiador: enemigos a su alrededor (como mucho 5). */
  crowdCount(u) {
    const C = unitDef(u.type).crowd;
    if (!C || this.phase !== 'battle') return 0;
    let n = 0;
    for (const o of this.units) if (!o.dead && o.team !== u.team && dist(u, o) <= C.r * TILE && ++n >= C.max) break;
    return n;
  }
  crowdBonus(u) {
    const C = unitDef(u.type).crowd;
    return C ? this.crowdCount(u) * C.pct[u.captain || u.epic ? 1 : 0][u.tier] : 0;
  }
  /** Sombra: no se le puede apuntar si no tiene enemigos a `hideR` casillas (se calcula una vez por paso). */
  isHidden(o) {
    if (this._hidT !== this.time) {
      this._hidT = this.time; this._hid = new Set();
      for (const s of this.units) {
        const r = !s.dead && unitDef(s.type).hideR;
        if (r && this.phase === 'battle' && !this.units.some(e => !e.dead && e.team !== s.team && dist(e, s) <= r * TILE)) this._hid.add(s);
      }
    }
    return this._hid.has(o);
  }
  /** Sombra: cada pocos segundos aparece junto a un tirador o apoyo enemigo. */
  updateBlink(u, def, dt, foes) {
    u.blinkT = (u.blinkT ?? 1) - dt;
    if (u.blinkT > 0) return false;
    const r = (def.blink.r[u.tier] + (u.spec && u.spec.blinkPlus ? u.spec.blinkPlus[u.si] : 0)) * TILE;
    const t = this.nearest(u, foes.filter(o => (o.role === 'ranged' || o.role === 'support') && dist(u, o) <= r));
    if (!t) { u.blinkT = 1; return false; }
    const dx = u.x - t.x, dy = u.y - t.y, d = Math.hypot(dx, dy) || 1;
    let x = t.x + dx / d * 0.8 * TILE, y = t.y + dy / d * 0.8 * TILE;
    if (this.map.blocked(x, y)) { x = t.x; y = t.y; }
    this.burst(u.x, u.y - 8 * SIZE, '#6a5a9a', 10); this.rings.push({ x: u.x, y: u.y, r: TILE, t: 0, color: '#8a6aff' });
    u.x = x; u.y = y; u.target = t; u.blinkT = def.blink.every; u.cdT = 0;
    if (u.spec && u.spec.blinkAoe) u.blinkStrike = true;
    this.burst(x, y - 8 * SIZE, '#8a6aff', 14); this.rings.push({ x, y, r: TILE, t: 0, color: '#c0a8ff' });
    this.sfx('buff');
    return false;
  }
  /** Brujo: el orbe maldice al objetivo y deja a su lado un espíritu sideral (como mucho `max` a la vez). */
  hexHit(u, t, H) {
    const slow = u.spec && u.spec.hexSlow ? u.spec.hexSlow[u.si] : H.slow;
    t.slowUntil = this.time + H.dur; t.slowPct = Math.max(t.slowUntil > this.time ? t.slowPct : 0, slow);
    this.rings.push({ x: t.x, y: t.y, r: TILE, t: 0, color: '#b07aff' });
    this.floaters.push({ x: t.x, y: t.y - 60 * (t.scale / 2), text: T('¡Maldito!'), color: '#c79aff', t: 0 });
    const max = u.spec && u.spec.spiritMax ? u.spec.spiritMax[u.si] : H.max;
    if (this.units.filter(o => !o.dead && o.summoner === u).length >= max) return;
    const a = Math.random() * Math.PI * 2;
    let x = t.x + Math.cos(a) * TILE, y = t.y + Math.sin(a) * TILE;
    if (this.map.blocked(x, y)) { x = t.x; y = t.y; }
    const o = this.makeUnit(H.spirit, u.team, x, y, null, u.lvl, { mult: u.captain || u.epic ? 1.5 : 1 });
    o.aggro = true; o.summoner = u; o.target = t; this.units.push(o);
    this.burst(x, y - 8 * SIZE, '#b07aff', 12);
  }
  /** Petardista: explota y daña a todos los enemigos de alrededor. */
  explode(u) {
    if (u.exploded) return;
    u.exploded = true;
    const def = unitDef(u.type), r = (u.spec && u.spec.kamiR ? u.spec.kamiR[u.si] : def.kamikaze.r) * TILE;
    this.rings.push({ x: u.x, y: u.y, r, t: 0, color: '#ff9a3a' }); this.rings.push({ x: u.x, y: u.y, r: r * 0.5, t: 0.1, color: '#fff0a0' });
    this.burst(u.x, u.y - 6 * SIZE, '#ffb04a', 20); this.burst(u.x, u.y - 6 * SIZE, '#5a5048', 10);
    this.addShake(0.2); this.sfx('boom');
    this.units.filter(o => !o.dead && o.team !== u.team && dist(o, u) <= r).forEach(o => this.damage(o, this.computeDamage(u, o), u));
    if (!u.dead) this.damage(u, u.hp + 1, null);
  }
  /** Monje: cada pocos segundos cura un poco a todos los aliados que tiene cerca (él incluido). */
  updatePulseHeal(u, def, dt) {
    const H = def.pulseHeal;
    u.pulseT = (u.pulseT ?? H.every * 0.5) - dt;
    if (u.pulseT > 0) return;
    u.pulseT = H.every;
    const amt = H.amt[u.captain || u.epic ? 1 : 0][u.tier], r = (u.spec && u.spec.pulseR ? u.spec.pulseR[u.si] : H.r) * TILE;
    const hurt = this.units.filter(o => !o.dead && o.team === u.team && dist(u, o) <= r && o.hp < o.maxHp);
    if (!hurt.length) return;
    this.rings.push({ x: u.x, y: u.y, r, t: 0, color: '#9affb0' }); this.sfx('heal');
    hurt.forEach(o => this.heal(o, amt, u));
  }
  /** Rey osario: cada pocos segundos levanta esqueletos a su lado, sin necesitar restos. */
  updateSummon(u, def, dt) {
    const S = def.summon;
    u.sumT = (u.sumT ?? S.first ?? S.every) - dt;
    if (u.sumT > 0 || (u.summoned || 0) >= S.max) return false;
    u.sumT = S.every;
    for (let i = 0; i < S.n && (u.summoned || 0) < S.max; i++) {
      const a = Math.random() * Math.PI * 2, x = u.x + Math.cos(a) * 1.5 * TILE, y = u.y + Math.sin(a) * 1.5 * TILE;
      if (this.map.blocked(x, y)) continue;
      const o = this.makeUnit(S.type, u.team, x, y, null, clamp(u.lvl + (S.lvlOff || 0), 1, MAX_LEVEL));
      o.aggro = true; o.summoner = u; this.units.push(o);
      u.summoned = (u.summoned || 0) + 1;
      this.burst(x, y - 8 * SIZE, S.color || '#9a6aff', 12);
      this.rings.push({ x, y, r: TILE, t: 0, color: S.color || '#9a6aff' });
    }
    setState(u, 'attack'); u.hit = true;          // animación de invocar, sin golpe
    return true;
  }
  /** Ladrón distractor: cada 5 s, defensa a distancia para los aliados cercanos. */
  updateRangedDefAura(u, dt) {
    u.rdT = (u.rdT || 0) - dt;
    if (u.rdT > 0) return;
    u.rdT = 5;
    const v = u.spec.rangedDefAura[u.si];
    this.units.forEach(o => { if (!o.dead && o.team === u.team && dist(u, o) <= 2 * TILE) {
      o.rdefPct = Math.max(o.rdefUntil > this.time ? o.rdefPct : 0, v); o.rdefUntil = this.time + 5; } });
    this.rings.push({ x: u.x, y: u.y, r: 2 * TILE, t: 0, color: '#7ad8ff' });
  }
  /** Nigromante: si hay restos a su alcance, los consume y levanta un siervo esqueleto (máximo por batalla). */
  updateRaise(u, def) {
    const R = def.raise;
    if ((u.raised || 0) >= R.max || u.cdT > 0 || !this.corpses.length) return false;
    const c = this.nearest(u, this.corpses.filter(c => dist(u, c) <= R.range * TILE));
    if (!c) return false;
    this.corpses.splice(this.corpses.indexOf(c), 1);
    u.raised = (u.raised || 0) + 1; u.cdT = u.cd;
    u.dir = faceDir(c.x - u.x, c.y - u.y); setState(u, 'attack'); u.hit = true;     // animación de lanzar, sin disparo
    const o = this.makeUnit(R.type, u.team, c.x, c.y, null, clamp(R.lvl[u.tier], 1, MAX_LEVEL));
    o.aggro = true; o.summoner = u; this.units.push(o);
    this.burst(c.x, c.y - 8 * SIZE, '#9a6aff', 12);
    this.rings.push({ x: c.x, y: c.y, r: TILE, t: 0, color: '#9a6aff' });
    return true;
  }

  // Movimiento con colisión contra el terreno (desliza por los bordes)
  /**
   * Tenaza: al empezar la batalla, el cuerpo a cuerpo de cada ala rodea la zona aliada por fuera, por su lado
   * (flankPoint), y desde ahí cae sobre los de distancia y los apoyos. Solo lo frena un tanque aliado que se le cruce
   * (a FLANK_STOP casillas); un tirador o un apoyo, solo si lo tiene pegado, y entonces se lo come. Los tanques en los
   * bordes de la zona aliada la paran.
   * Devuelve true si la unidad sigue flanqueando.
   */
  /** Punto de giro de la pinza: por fuera de la zona aliada, en el lado `side`, a la altura de su centro
   *  (si ahí hay obstáculo o se sale del mapa, se acerca al borde de la zona). */
  flankPoint(side) {
    const A = this.map.allyZone, d = this.map.dir, ax = A.x + A.w / 2, ay = A.y + A.h / 2;
    for (let out = 3; out >= -1; out--) {
      const o = out * TILE;
      const x = d.x ? ax : (side > 0 ? A.x + A.w + o : A.x - o), y = d.x ? (side > 0 ? A.y + A.h + o : A.y - o) : ay;
      if (x > TILE && x < W - TILE && y > TILE && y < H - TILE && !this.map.blocked(x, y)) return { x, y };
    }
    return { x: ax, y: ay };
  }
  /** Punto de giro y campo de distancias hasta él para cada lado (se calcula una vez por raid: el mapa no cambia). */
  flankRoute(side) {
    const k = side > 0 ? 'p' : 'n', R = (this.flankR ||= {});
    if (!R[k]) { const p = this.flankPoint(side); R[k] = { p, f: distanceField(this.map, [p]) }; }
    return R[k];
  }
  updateFlank(u, foes, dt) {
    const stop = (FLANK_STOP + u.range / TILE) * TILE, soft = o => o.role === 'ranged' || o.role === 'support';
    const block = this.nearest(u, foes.filter(o => o.role === FLANK_BLOCK ? dist(u, o) <= stop : soft(o) && dist(u, o) <= u.range + TILE));
    if (block) { u.flank = 0; u.target = block; return false; }                // interceptada: pelea normal
    const R = this.flankRoute(u.flank), wx = R.p.x, wy = R.p.y;
    u.flankPt = R.p;
    if (Math.hypot(wx - u.x, wy - u.y) < 2 * TILE) {                            // ha rodeado: a por la retaguardia
      const back = foes.filter(soft);
      u.flank = 0; u.target = this.nearest(u, back.length ? back : foes); return false;
    }
    setState(u, 'walk');
    let sp = u.speed * FLANK_SPEED * (u.slowUntil > this.time ? 1 - u.slowPct : 1);
    if (this.map.cellAt(u.x, u.y) === C_SLOW) sp *= SLOW_FACTOR;
    let goal = { x: wx, y: wy };
    if (!lineClear(this.map, u, goal)) {                                        // obstáculos: su propio camino hasta el punto
      const st = stepToward(this.map, R.f, u.x, u.y) || (this.fields[u.team] && stepToward(this.map, this.fields[u.team], u.x, u.y));
      if (st) goal = st;
    }
    const gx = goal.x - u.x, gy = goal.y - u.y, gd = Math.hypot(gx, gy) || 1;
    u.dir = faceDir(gx, gy);
    this.moveUnit(u, gx / gd * sp * dt, gy / gd * sp * dt);
    return true;
  }

  moveUnit(u, mx, my) {
    if (!this.map.blocked(u.x + mx, u.y + my)) { u.x += mx; u.y += my; }
    else if (!this.map.blocked(u.x + mx, u.y)) u.x += mx;
    else if (!this.map.blocked(u.x, u.y + my)) u.y += my;
  }

  computeDamage(from, t) {
    const fb = unitDef(from.type), tb = unitDef(t.type);
    let mult = 1;
    if (fb.bonusVs && fb.bonusVs[t.role]) mult += fb.bonusVs[t.role][from.tier];
    if (from.spec && from.spec.vs && from.spec.vs[t.role]) mult += from.spec.vs[t.role][from.si];
    if (from.rallyUntil > this.time) mult += from.rallyPct;
    if (tb.undead) mult *= from.spec && from.spec.undeadMul ? from.spec.undeadMul[from.si] : fb.undeadMul || 1;
    if (fb.bigMul && (t.boss || t.captain || t.epic)) mult *= fb.bigMul;   // Cañonera: ×2 a jefes, capitanes y épicas
    if (fb.bruteMul && isBrute(t)) mult *= from.spec && from.spec.bruteMul ? from.spec.bruteMul[from.si] : fb.bruteMul;   // Matatrolls
    if (fb.crowd) mult += this.crowdBonus(from);                          // Gladiador rodeado
    if (t.vulnUntil > this.time) mult *= 1 + t.vulnPct;                   // Hada embrujadora
    if (from.weakUntil > this.time) mult *= 1 - from.weakPct;            // debilitado (Bestia, Abanderado amenazante)
    let def = 0;
    if (from.ranged && tb.defVsRanged) def += tb.defVsRanged[t.tier];
    if (from.ranged && tb.evadeRanged) def += tb.evadeRanged[t.tier];     // Ladrón: esquiva disparos
    if (!from.ranged && tb.defVsMelee) def += tb.defVsMelee;              // Cruzado: aguanta el cuerpo a cuerpo
    if (tb.defVsBrute && isBrute(from) && (t.epic || t.captain || t.lvl >= 21)) def += tb.defVsBrute[t.tier];   // Matatrolls
    if (t.spec && t.spec.crowdDef) def += this.crowdCount(t) * t.spec.crowdDef[t.si];     // Gladiador templado
    if (from.ranged && t.rdefUntil > this.time) def += t.rdefPct;
    if (t.defUntil > this.time) def += t.defPct;
    if (t.spec && t.spec.def) def += t.spec.def[t.si];
    return from.atk * mult * (1 - Math.min(0.9, def));
  }

  doHit(u, t) {
    const def = unitDef(u.type);
    if ((def.heal || def.boost) && !u.blade) {          // hechizo de apoyo (curar o dar daño)
      this.projectiles.push({ x: u.x, y: u.y - 22 * (u.scale / 2), target: t, from: u, dmg: u.atk, kind: def.projectile,
        heal: !!def.heal, boost: !!def.boost, speed: (PROJ_SPEED[def.projectile] || 400) * SIZE });
      return;
    }
    if (def.kamikaze) { this.explode(u); return; }      // Petardista: llega y revienta
    let dmg = this.computeDamage(u, t);
    if (u.spec && u.spec.killBurst && u.kills >= 2 && !u.burstUsed) {   // Lancero perforador
      u.burstUsed = true; dmg *= u.spec.killBurst[u.si];
      this.floaters.push({ x: u.x, y: u.y - 60 * (u.scale / 2), text: '¡Perforación!', color: '#ffd86a', t: 0 });
    }
    const kind = u.blade ? null : (u.spec && u.spec.throwRange) ? 'arrow' : def.projectile || 'arrow';
    if (u.ranged) { this.projectiles.push({ x: u.x, y: u.y - 22 * (u.scale / 2), target: t, from: u, dmg, kind,
      speed: (PROJ_SPEED[kind] || 520) * SIZE }); this.sfx('shoot'); }
    else { this.applyHit(u, t, dmg); if (u.boss) this.addShake(0.3); }
  }
  /** Un proyectil llega a su objetivo. */
  land(p) {
    if (p.heal) this.healArea(p.from, p.target, p.dmg);
    else if (p.boost) this.boostArea(p.from, p.target);
    else this.applyHit(p.from, p.target, p.dmg);
  }
  /** Daño de un golpe más sus efectos: área (splash) y fuego (burn). */
  applyHit(u, t, dmg) {
    const def = unitDef(u.type);
    if (def.hex) { this.hexHit(u, t, def.hex); if (dmg > 0) this.damage(t, dmg, u); return; }   // Brujo
    this.damage(t, dmg, u);
    if (def.leech) {                                    // Vampiro: cada golpe cura a los vampiros cercanos
      const amt = def.leech.amt[u.captain || u.epic ? 1 : 0][u.tier];
      this.units.filter(o => !o.dead && o.team === u.team && o.type === u.type && dist(o, u) <= def.leech.r * TILE).forEach(o => this.heal(o, amt, u));
    }
    let cleave = def.cleave && (u.spec && u.spec.cleaveR ? u.spec.cleaveR[u.si] : def.cleave);
    if (def.lastStand && u.invulnUntil > this.time) cleave = Math.max(cleave || 0, def.lastStand.cleave);   // Gladiador invencible
    if (u.blinkStrike) { cleave = Math.max(cleave || 0, u.spec.blinkAoe[u.si]); u.blinkStrike = false; }      // Sombra oscura
    if (cleave) {                                       // Hachero: el hachazo barre a los de alrededor
      this.rings.push({ x: t.x, y: t.y, r: cleave * TILE, t: 0, color: '#e8e0d0' });
      this.units.filter(o => !o.dead && o.team === t.team && o !== t && dist(o, t) <= cleave * TILE)
        .forEach(o => this.damage(o, this.computeDamage(u, o), u));
    }
    if (def.splash) {
      const extra = def.splashBonus ? def.splashBonus[u.tier] : 0;
      if (extra) this.damage(t, extra, u, '#ffb04a');
      this.rings.push({ x: t.x, y: t.y, r: def.splash * TILE, t: 0, color: '#ff9a3a' });
      this.rings.push({ x: t.x, y: t.y, r: def.splash * TILE * 0.5, t: 0.1, color: '#fff0a0' });
      this.burst(t.x, t.y - 6 * SIZE, '#ffb04a', 16); this.burst(t.x, t.y - 6 * SIZE, '#5a5048', 8);
      this.addShake(0.15); this.sfx('boom');
      this.units.filter(o => !o.dead && o.team === t.team && o !== t && dist(o, t) <= def.splash * TILE)
        .forEach(o => this.damage(o, this.computeDamage(u, o) + extra, u));
    }
    if (def.slowHit) { t.slowUntil = this.time + def.slowHit.dur; t.slowPct = Math.max(t.slowUntil > this.time ? t.slowPct : 0, def.slowHit.pct); }
    if (def.burn) {
      const dps = def.burn.dps[u.tier] + (u.captain || u.epic ? def.burn.epicPlus : 0);
      const dur = def.burn.dur * (u.spec && u.spec.burnMul ? u.spec.burnMul[u.si] : 1);
      this.ignite(t, dps, dur, u);
      this.fires.push({ x: t.x, y: t.y, r: def.burn.r * TILE, until: this.time + dur, dps, team: t.team, from: u, seed: Math.random() * 9 });
    }
  }
  /** Prende fuego a una unidad: `dps` de daño cada segundo durante `dur` s (no se acumula, se queda con el mayor). */
  ignite(o, dps, dur, from) {
    if (o.dead) return;
    if (o.burnUntil <= this.time) o.burnAcc = 0;
    o.burnUntil = Math.max(o.burnUntil, this.time + dur); o.burnDps = Math.max(o.burnUntil > this.time ? o.burnDps : 0, dps); o.burnFrom = from;
  }
  /** Hechizo de curación: el objetivo y los aliados a su alrededor. */
  healArea(from, t, amount) {
    if (t.dead) return;
    const sp = from.spec, r = (sp && sp.healRadius ? sp.healRadius[from.si] : unitDef(from.type).healRadius || 0) * TILE;
    this.rings.push({ x: t.x, y: t.y, r: Math.max(r, TILE * 0.6), t: 0, color: '#6cff8a' }); this.sfx('heal');
    this.units.filter(o => !o.dead && o.team === t.team && (o === t || dist(o, t) <= r)).forEach(o => {
      this.heal(o, amount, from);
      if (sp && sp.defBuff) { o.defPct = Math.max(o.defUntil > this.time ? o.defPct : 0, sp.defBuff[from.si]); o.defUntil = this.time + 5; }
    });
    if (sp && sp.healVuln) this.units.forEach(o => { if (!o.dead && o.team !== t.team && dist(o, t) <= Math.max(r, 2 * TILE)) {
      o.vulnPct = Math.max(o.vulnUntil > this.time ? o.vulnPct : 0, sp.healVuln[from.si]); o.vulnUntil = this.time + 5; } });
    if (sp && sp.hexDmg) this.units.filter(o => !o.dead && o.team !== t.team && dist(o, t) <= Math.max(r, 2 * TILE))
      .forEach(o => this.damage(o, sp.hexDmg[from.si], from, '#c08aff'));
  }
  /** Hechizo del Abanderado: +daño durante unos segundos al objetivo y a los aliados de alrededor. */
  boostArea(from, t) {
    if (t.dead) return;
    const B = unitDef(from.type).boost, sp = from.spec;
    const r = (sp && sp.boostRadius ? sp.boostRadius[from.si] : B.r) * TILE;
    const pct = B.pct[from.captain || from.epic ? 1 : 0][from.tier];
    this.rings.push({ x: t.x, y: t.y, r, t: 0, color: '#ffcf4a' }); this.sfx('buff');
    this.floaters.push({ x: t.x, y: t.y - 60 * (t.scale / 2), text: `+${Math.round(pct * 100)}%`, color: '#ffd86a', t: 0, big: true });
    this.units.forEach(o => { if (!o.dead && o.team === t.team && (o === t || dist(o, t) <= r)) {
      o.rallyPct = Math.max(o.rallyUntil > this.time ? o.rallyPct : 0, pct); o.rallyUntil = this.time + B.dur; } });
    if (sp && sp.weaken) this.units.forEach(o => { if (!o.dead && o.team !== t.team && dist(o, t) <= r) {
      o.weakPct = Math.max(o.weakUntil > this.time ? o.weakPct : 0, sp.weaken[from.si]); o.weakUntil = this.time + B.dur; } });
  }
  heal(t, amount, from) {
    if (t.dead) return;
    const hb = unitDef(t.type).healBonus;
    if (hb) amount *= 1 + hb[t.tier];                   // Cruzado: le sienta mejor la curación
    const h = Math.min(amount, t.maxHp - t.hp);
    if (h <= 0) return;
    t.hp += h; if (from) from.healed += h;
    this.floaters.push({ x: t.x + rand(-6, 6) * SIZE, y: t.y - 50 * (t.scale / 2), text: '+' + fmt(h), color: '#6cff8a', t: 0 });
    this.burst(t.x, t.y - 12 * SIZE, '#7dff9a', 6);
  }

  damage(t, amount, from, color) {
    if (t.dead) return;
    if (t.invulnUntil > this.time && from) {            // Gladiador (y aliados del estoico): invencible un momento
      if (Math.random() < 0.3) this.floaters.push({ x: t.x, y: t.y - 50 * (t.scale / 2), text: T('¡Inmune!'), color: '#ffe07a', t: 0 });
      return;
    }
    const dmg = Math.max(0.1, amount);
    t.hp -= dmg; t.flash = 0.12; t.hitT = 0.18;
    if (from) { const dx = t.x - from.x, dy = t.y - from.y, d = Math.hypot(dx, dy) || 1; t.kbx = dx / d; t.kby = dy / d; from.dmg += dmg; }
    const heavy = dmg >= t.maxHp * 0.15 || (from && from.boss);
    if (t.boss) this.bossHitT = 0.25;
    if (from) this.sfx(heavy ? 'hitHeavy' : 'hit');
    if (from && from.spec && from.spec.slow) { t.slowUntil = this.time + 2; t.slowPct = from.spec.slow[from.si]; }
    this.floaters.push({ x: t.x + rand(-8, 8) * SIZE, y: t.y - 50 * (t.scale / 2), text: fmt(dmg), vx: rand(-30, 30), big: heavy,
      color: color || (t.team === 'ally' ? '#ff8a7a' : heavy ? '#ffd23a' : '#ffffff'), t: 0 });
    this.burst(t.x, t.y - 10 * t.scale, t.team === 'ally' ? '#c03a3a' : '#e8e0d0', 4);
    const tdef = unitDef(t.type);
    if (t.hp > 0 && tdef.split && dmg >= tdef.split.min) this.split(t, tdef.split);
    if (t.hp > 0 && tdef.lastStand && !t.stood && t.hp < t.maxHp * tdef.lastStand.at) {    // Gladiador: última resistencia
      t.stood = true;
      const until = this.time + tdef.lastStand.dur;
      t.invulnUntil = until;
      if (t.spec && t.spec.standAllies) this.units.forEach(o => { if (!o.dead && o.team === t.team && dist(o, t) <= 2 * TILE) o.invulnUntil = Math.max(o.invulnUntil || 0, until); });
      this.rings.push({ x: t.x, y: t.y, r: 2 * TILE, t: 0, color: '#ffe07a' }); this.addShake(0.2);
      this.floaters.push({ x: t.x, y: t.y - 70 * (t.scale / 2), text: T('¡Invencible!'), color: '#ffe07a', t: 0, big: true });
    }
    if (t.hp > 0 && tdef.enrage && !t.enraged && t.hp < t.maxHp * tdef.enrage.at) {     // Licántropo: se enfurece
      t.enraged = true; t.cd /= 1 + tdef.enrage.atk; t.speed *= 1 + tdef.enrage.move;
      this.rings.push({ x: t.x, y: t.y, r: 2 * TILE, t: 0, color: '#ff3a3a' }); this.addShake(0.3);
      this.floaters.push({ x: t.x, y: t.y - 70 * (t.scale / 2), text: '¡Furia!', color: '#ff5a4a', t: 0, big: true });
    }
    if (t.hp <= 0) {
      t.hp = 0; t.dead = true; t.state = 'idle';
      if (from) {
        from.kills++;
        const fd = unitDef(from.type);
        if (!from.dead && fd.killHeal) this.heal(from, from.maxHp * fd.killHeal, from);                 // Vampiro
        if (!from.dead && from.spec && from.spec.killHealFlat) this.heal(from, from.spec.killHealFlat[from.si], from);   // Gladiador sanguinario
        if (from.spec && from.spec.killFrenzy) {                                                         // Vampiro sediento
          const p = from.spec.killFrenzy[from.si];
          from.rallyPct = Math.max(from.rallyUntil > this.time ? from.rallyPct : 0, p); from.rallyUntil = this.time + 5;
          from.hastePct = p; from.hasteUntil = this.time + 5;
        }
      }
      this.burst(t.x, t.y - 10 * t.scale, '#ffffff', 14);
      this.burst(t.x, t.y - 10 * t.scale, t.team === 'ally' ? '#8fc4ff' : '#ff8a6a', 8);
      this.rings.push({ x: t.x, y: t.y, r: 10 * t.scale, t: 0, color: '#ffffff' });
      this.sfx(t.boss ? 'bossDie' : 'death');
      if (t.boss) { this.addShake(0.8); this.freeze = 0.18; this.punch = { x: t.x, y: t.y - 20 * SIZE, t: 0 };
        this.floaters.push({ x: t.x, y: t.y - 90 * SIZE, text: '¡JEFE DERROTADO!', color: '#ffd23a', t: 0, big: true, huge: true }); }
      else if (t.player || (t.captain && t.team === 'ally')) { this.addShake(0.25); this.freeze = 0.06; }
      this.onDeath(t);
    }
  }

  /** Gelatina: un golpe fuerte le arranca una gotita que lucha a su lado, y se endurece un momento. */
  split(t, S) {
    if ((t.splitCd || 0) > this.time || (t.splits || 0) >= S.max) return;
    t.splitCd = this.time + S.cd; t.splits = (t.splits || 0) + 1;
    t.defPct = Math.max(t.defUntil > this.time ? t.defPct : 0, S.def); t.defUntil = this.time + S.dur;
    const a = Math.random() * Math.PI * 2;
    let x = t.x + Math.cos(a) * 0.8 * TILE, y = t.y + Math.sin(a) * 0.8 * TILE;
    if (this.map.blocked(x, y)) { x = t.x; y = t.y; }
    const o = this.makeUnit(S.type, t.team, x, y, null, t.lvl);
    o.aggro = true; o.summoner = t; this.units.push(o);
    this.burst(x, y - 6 * SIZE, '#8aff9a', 8);
  }

  onDeath(u) {
    if (!u.summoner && !u.boss) this.corpses.push({ x: u.x, y: u.y, team: u.team });   // restos que puede levantar el Nigromante
    if (unitDef(u.type).kamikaze && !u.exploded) this.explode(u);        // Petardista derribado: explota igual
    if (!u.spec) return;
    if (u.spec.deathExplode) {
      const [dmg, radius] = u.spec.deathExplode[u.si];
      this.rings.push({ x: u.x, y: u.y, r: radius * TILE, t: 0, color: '#ff6a3a' });
      this.burst(u.x, u.y - 8 * SIZE, '#ffa040', 16);
      this.units.filter(o => !o.dead && o.team !== u.team && dist(u, o) <= radius * TILE).forEach(o => this.damage(o, dmg, u));
    }
    if (u.spec.deathHeal) {
      const [heal, radius] = u.spec.deathHeal[u.si];
      this.rings.push({ x: u.x, y: u.y, r: radius * TILE, t: 0, color: '#6cff8a' });
      this.units.forEach(o => { if (!o.dead && o.team === u.team && dist(u, o) <= radius * TILE) {
        const h = Math.min(heal, o.maxHp - o.hp); if (h <= 0) return;
        o.hp += h; this.floaters.push({ x: o.x, y: o.y - 50 * (o.scale / 2), text: '+' + fmt(h), color: '#6cff8a', t: 0 }); } });
    }
    if (u.spec.deathBlast) {
      this.rings.push({ x: u.x, y: u.y, r: 1.5 * TILE, t: 0, color: '#ff6a3a' });
      this.units.filter(o => !o.dead && o.team !== u.team && dist(u, o) <= 1.5 * TILE).forEach(o => this.damage(o, u.baseAtk, u));
    }
  }

  burst(x, y, color, n) {
    const k = 0.4 + SIZE * 0.6;
    for (let i = 0; i < n; i++) this.particles.push({ x, y, vx: rand(-90, 90) * k, vy: rand(-140, -20) * k, t: 0, life: rand(0.3, 0.7), color });
  }

  separate() {
    const live = this.units.filter(u => !u.dead);
    const prev = live.map(u => [u.x, u.y]);
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const min = 9 * (a.body + b.body) / 2;     // tamaño de cuerpo: una épica no ocupa más sitio
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
      if (d < min) {
        const push = (min - d) / 2, nx = dx / d, ny = dy / d;
        const wa = a.boss ? 0.2 : 1, wb = b.boss ? 0.2 : 1;
        a.x -= nx * push * wa; a.y -= ny * push * wa; b.x += nx * push * wb; b.y += ny * push * wb;
      }
    }
    live.forEach((u, i) => {
      u.x = clamp(u.x, 20, W - 20); u.y = clamp(u.y, 60, H - 10);
      if (this.map.blocked(u.x, u.y)) [u.x, u.y] = prev[i];      // nadie acaba dentro de un obstáculo
    });
  }

  // ---------- Dibujo ----------
  /** opts.markRole: código de marca del personaje elegido (sus casillas se resaltan); opts.brush: casillas bajo el pincel. */
  draw(ctx, ghost, showCells = false, opts = {}) {
    ctx.save();
    if (this.shake > 0) { const k = Math.min(1, this.shake) ** 1.5 * 22; ctx.translate(rand(-k, k), rand(-k, k)); }
    if (this.punch) {                                // zoom de impacto
      const z = 1 + 0.07 * Math.max(0, 1 - this.punch.t / 0.5) ** 2;
      ctx.translate(this.punch.x, this.punch.y); ctx.scale(z, z); ctx.translate(-this.punch.x, -this.punch.y);
    }
    ctx.drawImage(this.map.canvas, 0, 0);
    if (showCells) drawCellOverlay(ctx, this.map);
    if (this.phase === 'prep') { drawZones(ctx, this.map); drawGrid(ctx, this.map); drawMarks(ctx, this.marks, opts.markRole, opts.brush); }
    const list = [...this.units].sort((a, b) => a.y - b.y);
    this.corpses.forEach(c => drawRemains(ctx, c));
    this.fires.forEach(f => drawFire(ctx, f, this.time));
    list.forEach(u => drawShadow(ctx, u));
    // unidades y elementos altos del mapa, ordenados por profundidad
    const depth = [...list.map(u => ({ y: u.y, u })), ...this.map.solids.map(s => ({ y: s.base, s }))].sort((a, b) => a.y - b.y);
    depth.forEach(d => d.u ? drawUnit(ctx, d.u) : drawSolid(ctx, d.s));
    if (ghost && this.phase === 'prep' && inRect(ghost.x, ghost.y, this.map.allyZone) && !this.map.blocked(ghost.x, ghost.y)) {
      const s = FRAME * 2 * SIZE * (ghost.epic ? EPIC_SCALE : 1); ctx.globalAlpha = 0.55;
      ctx.drawImage(sprites[ghost.type].idle[ghost.epic ? 'epic' : 'ally'], 0, ROW[this.map.face] * FRAME, FRAME, FRAME, ghost.x - s / 2, ghost.y - s * SPRITE_FOOT, s, s);
      ctx.globalAlpha = 1;
    }
    this.projectiles.forEach(p => drawArrow(ctx, p));
    this.rings.forEach(r => { ctx.globalAlpha = 1 - r.t / 0.6; ctx.strokeStyle = r.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r * (0.4 + r.t), r.r * (0.4 + r.t) * 0.45, 0, 0, 7); ctx.stroke(); });
    this.particles.forEach(p => { ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.color; const d = p.t < 0.08 ? 4 : SIZE < 1 ? 2 : 3; ctx.fillRect(p.x - d / 2, p.y - d / 2, d, d); });
    ctx.globalAlpha = 1;
    list.forEach(u => drawBars(ctx, u));
    this.floaters.forEach(f => {
      const life = f.huge ? 1.8 : 0.9, k = Math.min(1, f.t / 0.14);
      const pop = (f.huge ? 2.2 : f.big ? 1.7 : 1.35) - (f.huge ? 0.9 : f.big ? 0.45 : 0.35) * (1 - (1 - k) ** 3);   // aparece grande y se asienta
      const rise = f.huge ? f.t * 14 : f.t * 40 * UI_K + (f.big ? 4 : 0), x = f.x + (f.vx || 0) * f.t;
      const txt = /[a-z]/i.test(f.text) ? T(f.text) : f.text;   // «¡A la espada!»…: se guardan en español y se traducen aquí
      ctx.globalAlpha = Math.min(1, (life - f.t) / 0.35); ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round((15 * UI_K + 2) * pop)}px PixelRaid, Segoe UI, sans-serif`;
      ctx.lineWidth = f.big ? 4 : 3; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.strokeText(txt, x, f.y - rise);
      ctx.fillStyle = f.color; ctx.fillText(txt, x, f.y - rise);
    });
    ctx.globalAlpha = 1;
    ctx.restore();
    this.drawHud(ctx);
  }

  drawHud(ctx) {
    const info = this.phase === 'prep' && !this.campaign;   // línea extra: cuándo puede lanzarla el streamer
    ctx.fillStyle = '#0d0f14cc'; roundRect(ctx, W / 2 - 250, 10, 500, info ? 54 : 44, 12); ctx.fill();
    ctx.textAlign = 'center'; ctx.font = 'bold 20px PixelRaid, Segoe UI, sans-serif';
    const phaseTxt = { prep: T('PREPARACIÓN'), battle: T('¡BATALLA!'), result: this.result && this.result.win ? T('VICTORIA') : T('DERROTA') }[this.phase];
    ctx.fillStyle = this.phase === 'battle' ? '#ff7a5a' : '#f3c45a';
    fitText(ctx, `${this.campaign ? this.campaign.title : T`Raid de ${this.captain}`} · ${phaseTxt}`, W / 2 - 40, info ? 36 : 39, 380, 'bold', 20);
    const t = Math.max(0, Math.ceil(this.timer));
    const urgent = t <= 10 && this.phase !== 'result' && !this.prepOver;
    ctx.fillStyle = urgent ? '#ff5a5a' : '#fff';
    const tx = W / 2 + 200, ty = info ? 36 : 39;
    ctx.font = 'bold 20px PixelRaid, Segoe UI, sans-serif';
    ctx.save(); ctx.translate(tx, ty - 7);
    if (urgent) { const z = 1 + 0.35 * Math.max(0, 1 - (Math.ceil(this.timer) - this.timer) * 3); ctx.scale(z, z); }
    ctx.fillText(this.prepOver ? '--:--' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, 0, 7); ctx.restore();
    if (info) {
      const el = this.prepElapsed, early = el < LAUNCH_MIN;
      ctx.font = '12px PixelRaid, Segoe UI, sans-serif'; ctx.fillStyle = early ? '#c9c2b0' : '#ffcf6a';
      fitText(ctx, early ? T`El streamer podrá lanzarla en ${mmss(LAUNCH_MIN - el)} · si no, empieza sola en ${mmss(this.timer)}`
        : T`El streamer puede lanzarla en cualquier momento · como tarde en ${mmss(this.timer)}`, W / 2, 56, 490, '', 12);
    }
    ctx.textAlign = 'left'; ctx.font = '12px PixelRaid, Segoe UI, sans-serif';
    ctx.fillStyle = '#0d0f14aa'; roundRect(ctx, 10, H - 30, 230, 22, 6); ctx.fill();
    ctx.fillStyle = '#d8d2c0'; ctx.fillText(`${this.map.biomeName} · seed ${this.map.seed}`, 18, H - 15);
    ctx.textAlign = 'center';
    const a = this.units.filter(u => u.team === 'ally' && !u.dead).length;
    const e = this.units.filter(u => u.team === 'enemy' && !u.dead).length;
    ctx.font = 'bold 16px PixelRaid, Segoe UI, sans-serif';
    ctx.fillStyle = '#0d0f14cc'; roundRect(ctx, 14, 14, 150, 34, 10); ctx.fill(); roundRect(ctx, W - 164, 14, 150, 34, 10); ctx.fill();
    const hudIcon = (n, x) => { const im = uiImg(n); if (im) ctx.drawImage(im, x, 15, 32, 32); };
    hudIcon('nav_personajes', 18); hudIcon('nodo_elite', W - 160);
    ctx.fillStyle = '#8fc4ff'; fitText(ctx, T`Aliados: ${a}`, 104, 37, 104, 'bold', 16);
    ctx.fillStyle = '#ff8a8a'; fitText(ctx, T`Enemigos: ${e}`, W - 74, 37, 104, 'bold', 16);
    if (this.share) {                                  // raid abierta a viewers: código y web para unirse (lo ve el directo)
      const s = this.share, w = 310, x = W - w - 14, y = H - 66;
      ctx.fillStyle = '#0d0f14dd'; roundRect(ctx, x, y, w, 56, 10); ctx.fill();
      ctx.strokeStyle = '#9146ff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.textAlign = 'left'; ctx.font = 'bold 13px PixelRaid, Segoe UI, sans-serif'; ctx.fillStyle = '#c9b8ff';
      ctx.font = '900 28px PixelRaid, Consolas, monospace'; const cw = ctx.measureText(s.code).width;
      fitText(ctx, T('¡ÚNETE A LA RAID!'), x + 12, y + 23, w - 34 - cw, 'bold', 13);
      ctx.font = '12px PixelRaid, Segoe UI, sans-serif'; ctx.fillStyle = '#e8e4d8'; ctx.fillText(s.site, x + 12, y + 43);
      ctx.textAlign = 'right'; ctx.font = '900 28px PixelRaid, Consolas, monospace'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4; ctx.strokeStyle = '#7a4f10'; ctx.strokeText(s.code, x + w - 12, y + 38);
      ctx.fillStyle = '#ffd86a'; ctx.fillText(s.code, x + w - 12, y + 38);
      ctx.textAlign = 'center';
    }
    const bosses = this.units.filter(u => u.boss).slice(0, 2);       // con dos jefes, una barra para cada uno
    if (this.phase === 'battle') bosses.forEach((boss, i) => {
      const nb = bosses.length, cx = nb > 1 ? W / 2 + (i ? 1 : -1) * 190 : W / 2;
      const sh = this.bossHitT > 0 ? this.bossHitT * 14 : 0;
      const bw = nb > 1 ? 340 : 360, bx = cx - bw / 2 + rand(-sh, sh), by = H - 34 + rand(-sh, sh) * 0.5;
      ctx.fillStyle = '#0d0f14cc'; roundRect(ctx, bx - 8, by - 20, bw + 16, 36, 8); ctx.fill();
      ctx.fillStyle = '#3a1010'; ctx.fillRect(bx, by, bw, 8);
      ctx.fillStyle = this.bossHitT > 0.15 ? '#ffffff' : '#ffd86a'; ctx.fillRect(bx, by, bw * Math.max(0, boss.hpShow ?? boss.hp) / boss.maxHp, 8);
      ctx.fillStyle = '#e8453c'; ctx.fillRect(bx, by, bw * Math.max(0, boss.hp) / boss.maxHp, 8);
      ctx.fillStyle = '#ffffff33'; ctx.fillRect(bx, by, bw * Math.max(0, boss.hp) / boss.maxHp, 3);
      ctx.font = 'bold 12px PixelRaid, Segoe UI, sans-serif'; ctx.fillStyle = '#ffb0a0'; ctx.fillText(T`${T(boss.owner || 'Jefe')} · nv.${boss.lvl}`, cx, by - 5);
    });
    if (this.phase === 'battle' && this.bannerT < 1.8) {          // «¡A la batalla!»
      const bt = this.bannerT, inK = Math.min(1, bt / 0.25), out = Math.max(0, (bt - 1.3) / 0.5);
      const z = (1 + 1.6 * (1 - easeOutBack(inK))) * (1 + out * 0.4);
      ctx.save(); ctx.globalAlpha = Math.min(1, inK * 2) * (1 - out);
      ctx.fillStyle = '#0008'; ctx.fillRect(0, H / 2 - 60 * (1 - out), W, 120 * (1 - out));
      ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.rotate(-0.04 * (1 - inK));
      ctx.font = '900 72px PixelRaid, Segoe UI, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      const go = T('¡A LA BATALLA!'), gw = ctx.measureText(go).width;
      if (gw > W - 80) ctx.scale((W - 80) / gw, (W - 80) / gw);
      ctx.lineWidth = 10; ctx.strokeStyle = '#3a0c06'; ctx.strokeText(go, 0, 0);
      const g = ctx.createLinearGradient(0, -36, 0, 36); g.addColorStop(0, '#ffe07a'); g.addColorStop(1, '#ff7a3a');
      ctx.fillStyle = g; ctx.fillText(go, 0, 0);
      ctx.restore(); ctx.textBaseline = 'alphabetic';
    }
    if (this.confetti.length) this.confetti.forEach(c => {
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c;
      ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2 * Math.abs(Math.cos(c.r * 2)) + 1); ctx.restore(); });
    if (this.phase === 'result') {
      const win = this.result.win, k = Math.min(1, this.resultT / 0.45), z = 0.3 + 0.7 * easeOutBack(k);
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.globalAlpha = Math.min(1, k * 2);
      if (win) {                                               // rayos girando detrás
        ctx.save(); ctx.rotate(this.time * 0.4); ctx.globalAlpha *= 0.22; ctx.fillStyle = '#ffd86a';
        for (let i = 0; i < 14; i++) { ctx.rotate(Math.PI * 2 / 14); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-40, -420); ctx.lineTo(40, -420); ctx.fill(); }
        ctx.restore();
      }
      ctx.scale(z, z);
      ctx.fillStyle = '#0d0f14e8'; roundRect(ctx, -230, -70, 460, 140, 16); ctx.fill();
      ctx.strokeStyle = win ? '#f3c45a' : '#e26050'; ctx.lineWidth = 3; ctx.stroke();
      ctx.font = '900 46px PixelRaid, Segoe UI, sans-serif'; ctx.lineJoin = 'round';
      ctx.lineWidth = 7; ctx.strokeStyle = win ? '#7a4f10' : '#4a1010'; ctx.strokeText(win ? T('¡VICTORIA!') : T('DERROTA'), 0, -12);
      ctx.fillStyle = win ? '#f3c45a' : '#e26050'; ctx.fillText(win ? T('¡VICTORIA!') : T('DERROTA'), 0, -12);
      ctx.font = '16px PixelRaid, Segoe UI, sans-serif'; ctx.fillStyle = '#e8e4d8';
      if (this.result.mvp) {
        const label = T`MVP: ${this.result.mvp}`, tw = ctx.measureText(label).width, im = uiImg('nodo_jefe');
        if (im) ctx.drawImage(im, -tw / 2 - 30, 2, 24, 24);
        ctx.fillText(label, 0, 20);
      }
      fitText(ctx, this.campaign ? T('Vuelve al mapa de campaña') : T`Siguiente raid en ${t} s`, 0, 46, 440, '', 16);
      ctx.restore();
    }
  }
}

// ---------- Funciones de dibujo ----------
function easeOutBack(k) { const c = 1.9; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; }
function setState(u, s) { if (u.state !== s) { u.state = s; u.animT = 0; } }
function faceDir(dx, dy) { return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); }
/** fillText que encoge la letra si el texto (traducido) no cabe en `maxW` px. */
function fitText(ctx, text, x, y, maxW, weight, px, family = 'PixelRaid, Segoe UI, sans-serif') {
  let size = px;
  ctx.font = `${weight} ${size}px ${family}`.trim();
  const w = ctx.measureText(text).width;
  if (w > maxW) { size = Math.max(8, Math.floor(px * maxW / w)); ctx.font = `${weight} ${size}px ${family}`.trim(); }
  ctx.fillText(text, x, y);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
/** Cuadrícula de casillas: tenue en todo el mapa y algo más marcada en la zona de despliegue. */
function drawGrid(ctx, map) {
  const A = map.allyZone;
  ctx.save(); ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.beginPath();
  for (let x = CELL; x < W; x += CELL) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
  for (let y = CELL; y < H; y += CELL) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
  ctx.stroke();
  const x0 = Math.ceil(A.x / CELL) * CELL, y0 = Math.ceil(A.y / CELL) * CELL;
  ctx.strokeStyle = 'rgba(200,225,255,0.16)'; ctx.beginPath();
  for (let x = x0; x <= A.x + A.w; x += CELL) { ctx.moveTo(x + 0.5, A.y); ctx.lineTo(x + 0.5, A.y + A.h); }
  for (let y = y0; y <= A.y + A.h; y += CELL) { ctx.moveTo(A.x, y + 0.5); ctx.lineTo(A.x + A.w, y + 0.5); }
  ctx.stroke(); ctx.restore();
}
/** Casillas marcadas por el streamer. Las del tipo del personaje elegido brillan; las demás se atenúan. */
function drawMarks(ctx, marks, hl, brush) {
  const pulse = 0.5 + Math.sin(performance.now() / 260) * 0.5;
  for (const k in marks) {
    const i = +k, c = marks[k], x = (i % COLS) * CELL, y = Math.floor(i / COLS) * CELL;
    const on = !hl || hl === c;
    ctx.globalAlpha = on ? (hl ? 0.38 + pulse * 0.22 : 0.4) : 0.14;
    ctx.fillStyle = MARK_ROLES[c].color; ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    if (on) { ctx.globalAlpha = 0.85; ctx.strokeStyle = MARK_ROLES[c].color; ctx.strokeRect(x + 1.5, y + 1.5, CELL - 3, CELL - 3); }
  }
  if (brush) {                                       // casillas seleccionadas (y el recuadro mientras se arrastra)
    ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.strokeStyle = brush.color || '#fff';
    brush.cells.forEach(i => ctx.strokeRect((i % COLS) * CELL + 1, Math.floor(i / COLS) * CELL + 1, CELL - 2, CELL - 2));
    const R = brush.rect;
    if (R) { ctx.setLineDash([6, 4]); ctx.strokeRect(Math.min(R.x0, R.x1), Math.min(R.y0, R.y1), Math.abs(R.x1 - R.x0), Math.abs(R.y1 - R.y0)); ctx.setLineDash([]); }
    ctx.lineWidth = 1;
  }
  ctx.globalAlpha = 1;
}
function drawZones(ctx, map) {
  const A = map.allyZone, E = map.enemyZone;
  const pulse = 0.5 + Math.sin(performance.now() / 300) * 0.15;
  ctx.fillStyle = `rgba(80,150,255,${0.18 * pulse + 0.06})`;
  roundRect(ctx, A.x, A.y, A.w, A.h, 14); ctx.fill();
  ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.strokeStyle = '#9cc8ff'; ctx.stroke();
  ctx.fillStyle = 'rgba(220,40,60,0.10)';
  roundRect(ctx, E.x, E.y, E.w, E.h, 14); ctx.fill();
  ctx.strokeStyle = '#ff8a8a'; ctx.stroke(); ctx.setLineDash([]);
  ctx.font = 'bold 14px PixelRaid, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#dcebff';
  fitText(ctx, T('ZONA DE DESPLIEGUE'), A.x + A.w / 2, A.y + 22, A.w - 16, 'bold', 14);
  // flecha con la dirección del ataque
  const d = map.dir, cx = A.x + A.w / 2 + d.x * (A.w / 2 + 34), cy = A.y + A.h / 2 + d.y * (A.h / 2 + 34);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.atan2(d.y, d.x)); ctx.globalAlpha = 0.5 + pulse * 0.6;
  ctx.fillStyle = '#9cc8ff'; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-8, -14); ctx.lineTo(-2, 0); ctx.lineTo(-8, 14); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawShadow(ctx, u) {
  ctx.globalAlpha = u.dead ? Math.max(0, 1 - u.deadT / 1.2) * 0.3 : 0.3;
  ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(u.x, u.y, 7 * u.scale, 2.6 * u.scale, 0, 0, 7); ctx.fill();
  if (u.captain && !u.boss && !u.dead) drawCaptainAura(ctx, u);
  else if (!u.dead && (u.boss || u.player)) {
    ctx.globalAlpha = 0.6 + Math.sin(performance.now() / 200) * 0.2; ctx.strokeStyle = u.boss ? '#ff4040' : '#f3c45a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(u.x, u.y, 9 * u.scale, 3.4 * u.scale, 0, 0, 7); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
// Aura del Capitán: luz dorada en el suelo y detrás del cuerpo, sin teñir el sprite.
// Se dibuja con las sombras (por debajo de todas las unidades); las chispas que suben van encima (drawCaptainMotes).
function drawCaptainAura(ctx, u) {
  const t = performance.now() / 1000, pulse = 0.5 + 0.5 * Math.sin(t * 3), s = FRAME * u.scale;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  // charco de luz en el suelo
  const rg = 15 * u.scale;
  let g = ctx.createRadialGradient(u.x, u.y, 0, u.x, u.y, rg);
  g.addColorStop(0, `rgba(255,220,100,${0.85 + 0.15 * pulse})`); g.addColorStop(0.45, 'rgba(255,180,50,0.45)'); g.addColorStop(1, 'rgba(255,150,30,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(u.x, u.y, rg, rg * 0.4, 0, 0, 7); ctx.fill();
  // haz de luz que sube desde los pies
  const hh = s * 1.05, hw = 9 * u.scale;
  g = ctx.createLinearGradient(0, u.y, 0, u.y - hh);
  g.addColorStop(0, `rgba(255,210,90,${0.5 + 0.2 * pulse})`); g.addColorStop(0.6, 'rgba(255,190,70,0.16)'); g.addColorStop(1, 'rgba(255,190,70,0)');
  ctx.fillStyle = g; ctx.beginPath();
  ctx.moveTo(u.x - hw, u.y); ctx.lineTo(u.x - hw * 0.55, u.y - hh); ctx.lineTo(u.x + hw * 0.55, u.y - hh); ctx.lineTo(u.x + hw, u.y);
  ctx.ellipse(u.x, u.y, hw, hw * 0.4, 0, 0, Math.PI); ctx.fill();
  // resplandor detrás del cuerpo
  const cy = u.y - s * 0.3, R = s * (0.62 + 0.08 * pulse);
  g = ctx.createRadialGradient(u.x, cy, 0, u.x, cy, R);
  g.addColorStop(0, 'rgba(255,225,130,0.7)'); g.addColorStop(0.5, 'rgba(255,190,70,0.3)'); g.addColorStop(1, 'rgba(255,170,40,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(u.x, cy, R * 0.85, R, 0, 0, 7); ctx.fill();
  ctx.restore();
  // anillo que gira despacio
  ctx.globalAlpha = 0.8 + 0.2 * pulse; ctx.strokeStyle = '#ffe07a'; ctx.lineWidth = 2;
  ctx.setLineDash([5 * u.scale, 3 * u.scale]); ctx.lineDashOffset = -t * 12;
  ctx.beginPath(); ctx.ellipse(u.x, u.y, 11 * u.scale, 4.2 * u.scale, 0, 0, 7); ctx.stroke();
  ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.globalAlpha = 1;
}
function drawCaptainMotes(ctx, u) {
  const t = performance.now() / 1000, s = FRAME * u.scale;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const ph = (t * 0.5 + i / 9 + u.id * 0.13) % 1;
    const x = u.x + Math.sin(i * 2.4 + t * 1.7) * 9 * u.scale, y = u.y - ph * s * 1.1;
    ctx.globalAlpha = Math.sin(ph * Math.PI); ctx.fillStyle = i % 3 ? '#ffd65a' : '#fff6c8';
    const d = i % 3 ? 2 : 3; ctx.fillRect(Math.round(x), Math.round(y), d, d);
  }
  ctx.restore();
}
const DIRV = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] };
function drawUnit(ctx, u) {
  const a = ANIM[u.state], set = sprites[u.type][u.state];
  const img = u.flash > 0 ? set.flash : u.team === 'enemy' ? set.enemy : u.epic ? set.epic : set.ally;
  let f = Math.floor(u.animT * a.fps);
  f = u.state === 'attack' ? Math.min(f, a.cols - 1) : f % a.cols;
  const fs = set.fs || FRAME, s = fs * u.scale;                // mismo tamaño de píxel en todas las hojas
  // juice: caída al colocarla, aplastamiento y retroceso al recibir un golpe, embestida al atacar, desplome al morir
  let sx = 1, sy = 1, ox = 0, oy = 0, alpha = u.dead ? Math.max(0, 1 - u.deadT / 1.2) : 1;
  if (u.spawnT != null && u.spawnT < 0.5) {
    if (u.spawnT < 0.28) { const k = u.spawnT / 0.28; oy = -(1 - k * k) * 140 * SIZE; sx = 0.85; sy = 1.2; alpha = Math.min(1, k * 4); }
    else { const q = (u.spawnT - 0.28) / 0.22, sq = Math.sin(q * Math.PI) * 0.35 * (1 - q * 0.5); sx = 1 + sq; sy = 1 - sq; }
  }
  if (u.hitT > 0) { const k = u.hitT / 0.18; sx *= 1 + 0.2 * k; sy *= 1 - 0.16 * k; ox += (u.kbx || 0) * 7 * SIZE * k; oy += (u.kby || 0) * 4 * SIZE * k; }
  if (u.state === 'attack' && !u.ranged && !u.dead) {
    const k = Math.sin(Math.min(1, u.animT * ANIM.attack.fps / ANIM.attack.cols) * Math.PI), v = DIRV[u.dir];
    ox += v[0] * 6 * SIZE * k * (u.scale / 2); oy += v[1] * 4 * SIZE * k * (u.scale / 2);
  }
  if (u.dead) { const k = Math.min(1, u.deadT * 2.5); sy *= 1 - 0.45 * k; sx *= 1 + 0.25 * k; }
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.translate(Math.round(u.x + ox), Math.round(u.y + oy)); ctx.scale(sx, sy);
  ctx.drawImage(img, f * fs, ROW[u.dir] * fs, fs, fs, -s / 2, -s * SPRITE_FOOT, s, s);
  ctx.restore();
  if (u.captain && !u.boss && !u.dead) drawCaptainMotes(ctx, u);
}
function drawBars(ctx, u) {
  if (u.dead || (u.spawnT != null && u.spawnT < 0.28)) return;
  const s = ((sprites[u.type] && sprites[u.type].idle.fs) || FRAME) * u.scale, top = u.y - s * (SPRITE_FOOT - SPRITE_HEAD) - 6 * UI_K - (unitDef(u.type).barLift || 0) * u.scale;
  const bw = Math.round((u.boss ? 70 : 34) * UI_K), bh = UI_K < 1 ? 3 : 4;
  const bx = Math.round(u.x - bw / 2), by = Math.round(top + (u.boss ? 4 : 2) * UI_K);
  ctx.fillStyle = '#000a'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
  if (u.hpShow > u.hp) { ctx.fillStyle = u.hitT > 0 ? '#ffffff' : '#ffd86a'; ctx.fillRect(bx, by, bw * u.hpShow / u.maxHp, bh); }   // vida perdida que se vacía con retraso
  ctx.fillStyle = u.team === 'ally' ? '#4cd964' : '#e8453c';
  ctx.fillRect(bx, by, bw * u.hp / u.maxHp, bh);
  if (u.owner) {
    ctx.font = `bold ${Math.round((u.boss ? 13 : 11) * UI_K + 2)}px PixelRaid, Segoe UI, sans-serif`; ctx.textAlign = 'center';
    const label = `${u.captain && !u.boss ? '★ ' : ''}${u.epic ? '✦ ' : ''}${u.team === 'enemy' ? T(u.owner) : u.owner} · ${u.lvl}`;
    ctx.lineWidth = 3; ctx.strokeStyle = '#000c'; ctx.strokeText(label, u.x, by - 3);
    ctx.fillStyle = u.boss ? '#ff9a7a' : u.player ? '#ffd86a' : u.epic ? '#d9b0ff' : '#ffffff';
    ctx.fillText(label, u.x, by - 3);
  }
}
function drawRemains(ctx, c) {                   // restos en el suelo (los levanta el Nigromante)
  ctx.save(); ctx.globalAlpha = 0.75; ctx.strokeStyle = '#d8d2bc'; ctx.lineWidth = 1.5; const k = 5 * SIZE;
  ctx.beginPath(); ctx.moveTo(c.x - k, c.y - k * 0.4); ctx.lineTo(c.x + k, c.y + k * 0.4); ctx.moveTo(c.x - k, c.y + k * 0.4); ctx.lineTo(c.x + k, c.y - k * 0.4); ctx.stroke();
  ctx.fillStyle = '#e8e2cc'; ctx.beginPath(); ctx.arc(c.x + k * 1.3, c.y - k * 0.6, k * 0.55, 0, 7); ctx.fill();
  ctx.restore();
}
function drawFire(ctx, f, time) {                // suelo en llamas del Mago
  const left = f.until - time, a = Math.min(1, left / 0.6);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
  g.addColorStop(0, `rgba(255,150,40,${0.55 * a})`); g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r, f.r * 0.5, 0, 0, 7); ctx.fill();
  for (let i = 0; i < 5; i++) {                  // llamitas
    const ph = (time * 2.2 + i / 5 + f.seed) % 1, ang = i * 1.3 + f.seed;
    const x = f.x + Math.cos(ang) * f.r * 0.55, y = f.y + Math.sin(ang) * f.r * 0.25 - ph * 8 * SIZE;
    ctx.globalAlpha = a * (1 - ph); ctx.fillStyle = ph < 0.4 ? '#fff0a0' : '#ff8a2a';
    ctx.fillRect(Math.round(x), Math.round(y), 2, 3);
  }
  ctx.restore();
}
function drawOrb(ctx, p, outer, inner, core, r) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(UI_K, UI_K);
  ctx.globalAlpha = 0.35; ctx.fillStyle = outer; ctx.beginPath(); ctx.arc(0, 0, r * 1.9, 0, 7); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = inner; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.fillStyle = core; ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.3, r * 0.45, 0, 7); ctx.fill();
  ctx.restore();
}
function drawArrow(ctx, p) {
  if (p.kind === 'heal') return drawOrb(ctx, p, '#5aff8a', '#8affaa', '#f0fff4', 4);
  if (p.kind === 'fireball') return drawOrb(ctx, p, '#ff6a1a', '#ffaa3a', '#fff2b0', 4.5);
  if (p.kind === 'spark') return drawOrb(ctx, p, '#ffcf4a', '#ffe08a', '#ffffff', 3);
  if (p.kind === 'necro') return drawOrb(ctx, p, '#8a3aff', '#b07aff', '#d8ffd0', 5);
  if (p.kind === 'hex') return drawOrb(ctx, p, '#5a2aa0', '#a070ff', '#f0e0ff', 5.5);     // orbe sideral del Brujo
  if (p.kind === 'bomb') {                       // bomba con mecha, en parábola
    const lift = Math.sin((p.prog || 0) * Math.PI) * 26 * UI_K;
    ctx.save(); ctx.translate(p.x, p.y - lift); ctx.scale(UI_K, UI_K);
    ctx.fillStyle = '#2a2a30'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#6a6a74'; ctx.fillRect(-3, -3, 2, 2);
    ctx.fillStyle = Math.sin(performance.now() / 40) > 0 ? '#ffe070' : '#ff7a2a'; ctx.fillRect(2, -8, 3, 3);
    ctx.restore(); return;
  }
  if (p.kind === 'shell') {                      // obús de la Cañonera: parábola alta
    const lift = Math.sin((p.prog || 0) * Math.PI) * 60 * UI_K;
    ctx.save(); ctx.translate(p.x, p.y - lift); ctx.scale(UI_K, UI_K);
    ctx.fillStyle = '#1e1e24'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
    ctx.fillStyle = '#7a7a86'; ctx.fillRect(-3, -4, 3, 2);
    ctx.restore(); return;
  }
  if (p.kind === 'bullet') {                     // bala del Arcabucero: rápida, con estela
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0); ctx.scale(UI_K, UI_K);
    ctx.globalAlpha = 0.5; ctx.strokeStyle = '#fff2c0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(0, 0); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = '#3a3a40'; ctx.beginPath(); ctx.arc(1, 0, 2.5, 0, 7); ctx.fill();
    ctx.restore(); return;
  }
  if (p.kind === 'bone') {                       // hueso afilado (Hostigador óseo) que gira en el aire
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(performance.now() / 70); ctx.scale(UI_K, UI_K);
    ctx.strokeStyle = '#eee6cc'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.stroke();
    ctx.fillStyle = '#eee6cc'; [-6, 6].forEach(x => { ctx.beginPath(); ctx.arc(x, -1.5, 2, 0, 7); ctx.arc(x, 1.5, 2, 0, 7); ctx.fill(); });
    ctx.restore(); return;
  }
  if (p.kind === 'web') {                        // bola de telaraña (Araña tejedora, Matriarca): gira con sus hilos
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(performance.now() / 120); ctx.scale(UI_K, UI_K);
    ctx.strokeStyle = 'rgba(240,240,248,0.8)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(-Math.cos(a) * 7, -Math.sin(a) * 7); ctx.lineTo(Math.cos(a) * 7, Math.sin(a) * 7); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, 7); ctx.stroke();
    ctx.fillStyle = '#f4f4fa'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, 7); ctx.fill();
    ctx.restore(); return;
  }
  if (p.kind === 'fire') {                       // bola de fuego (Jinete sin cabeza)
    const fl = Math.sin(performance.now() / 60) * 1.5;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0); ctx.scale(UI_K, UI_K);
    ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff6a1a'; ctx.beginPath(); ctx.ellipse(-8, 0, 14 + fl, 7, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#ff9a2a'; ctx.beginPath(); ctx.arc(0, 0, 7 + fl * 0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff0a0'; ctx.beginPath(); ctx.arc(1, 0, 3.5, 0, 7); ctx.fill();
    ctx.restore(); return;
  }
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0); ctx.scale(UI_K, UI_K);
  ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(6, 0); ctx.stroke();
  ctx.fillStyle = '#d8d8d8'; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(4, -3); ctx.lineTo(4, 3); ctx.fill();
  ctx.fillStyle = '#f0f0f0'; ctx.fillRect(-13, -2, 4, 4);
  ctx.restore();
}

// ---------- Nombres de NPC ----------
const NPC_NAMES = ['PixelPanda', 'LunaGamer', 'ElTio_Fer', 'xXSombraXx', 'Cafecito', 'Rayo_MX', 'NachoQueso', 'ValeKawaii',
  'DonPepe77', 'Kirito_ES', 'MagaRoja', 'TacoLoco', 'Brisa', 'ZetaPlay', 'Mr_Nube', 'Gatuno', 'Pulpo_Rey', 'Nerea_TV',
  'Chispa', 'Lobo_Gris', 'Manchita', 'Turbo_Juan', 'Sir_Pan', 'Neko_Chan', 'ByteRunner', 'Orion', 'Kala', 'Quesadilla'];
function npcName(raid) {
  const used = new Set([...raid.roster.map(u => u.owner), ...(raid.npcs || []).map(n => n.name)]);
  const free = NPC_NAMES.filter(n => !used.has(n));
  return free.length ? pick(free) : 'Viewer' + randInt(100, 999);
}
