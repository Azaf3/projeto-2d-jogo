// Canvas principal onde o jogo acontece.
const canvas = document.getElementById("gameCanvas");
// Contexto 2D usado para desenhar tudo na tela.
const ctx = canvas.getContext("2d");
// Versão de cache para forçar recarga das imagens.
const ASSET_CACHE_BUSTER = Date.now();

// Estado das teclas de movimento.
const keys = {
  left: false,
  right: false,
  jump: false
};

// Plataforma superior usada para salto tático.
// Plataformas por fase — cada fase tem layout diferente
const PHASE_PLATFORMS = {
  1: [
    { x: 180, y: 230, width: 120, height: 14 },
    { x: 410, y: 210, width: 100, height: 14 },
    { x: 570, y: 235, width: 90,  height: 14 },
  ],
  2: [
    { x: 150, y: 230, width: 110, height: 14 },
    { x: 400, y: 210, width: 130, height: 14 },
  ],
  3: [
    { x: 120, y: 230, width: 90,  height: 14 },
    { x: 340, y: 205, width: 120, height: 14 },
    { x: 560, y: 230, width: 110, height: 14 },
  ],
  4: [
    { x: 160, y: 225, width: 100, height: 14 },
    { x: 400, y: 205, width: 140, height: 14 },
    { x: 570, y: 230, width: 90,  height: 14 },
  ],
};
const TOP_PLATFORM = { x: 300, y: 274, width: 140, height: 12 }; // fallback

// Estado do paralaxe: offset acumulado por camada.
const PARALLAX = {
  far:  0,
  mid:  0,
  near: 0,
  lastPlayerX: 40
};


// Sistema de animação — sheet: 1536x1024
// Row 0 (y=66-212):  WALK  — 10 frames, step=139
// Row 1 (y=276-395): RUN+ATTACK
// Row 2 (y=465-589): DASH
// Row 3 (y=654-850): SHIELD+BURST
// Row 4 (y=876-979): DEATH

function buildFrames(y1, y2, xStart, step, count, w) {
  const h = y2 - y1;
  const hw = Math.floor(w / 2);
  return Array.from({length: count}, (_, i) => ({
    x: Math.max(0, xStart + i * step - hw),
    y: y1,
    w: w,
    h: h
  }));
}

const ANIM_DEFS = {
  idle:   { frames: buildFrames(66, 212,  76, 139,  4, 110), fps:  6, loop: true  },
  walk:   { frames: buildFrames(66, 212,  76, 139, 10, 110), fps: 12, loop: true  },
  run:    { frames: buildFrames(276,395,  79, 140,  8, 110), fps: 16, loop: true  },
  attack: { frames: buildFrames(276,395, 973, 162,  2, 160), fps: 12, loop: false },
  dash:   { frames: buildFrames(465,589, 119, 261,  6, 200), fps: 16, loop: false },
  shield: { frames: [
    {x:  53, y:654, w:117, h:196},
    {x: 174, y:654, w:116, h:196},
    {x: 294, y:654, w:280, h:196},
    {x: 767, y:654, w:280, h:196},
  ], fps: 10, loop: false },
  burst: { frames: [
    {x: 294, y:654, w:280, h:196},
    {x: 767, y:654, w:300, h:196},
    {x:1132, y:654, w:200, h:196},
    {x:1132, y:654, w:370, h:196},
  ], fps: 10, loop: false },
  hit:   { frames: buildFrames(66, 212, 76, 139, 2, 110), fps: 14, loop: false },
  death: { frames: [{x:94, y:876, w:400, h:103}],         fps:  8, loop: false },
};

const PLAYER_ANIM = {
  current: 'idle',
  frame: 0,
  timer: 0,
  locked: false,
  lockUntil: 0,
};

function setAnim(name, now) {
  if (PLAYER_ANIM.locked && now < PLAYER_ANIM.lockUntil) return;
  if (PLAYER_ANIM.current === name) return;
  PLAYER_ANIM.current = name;
  PLAYER_ANIM.frame = 0;
  PLAYER_ANIM.timer = 0;
}

function setAnimLocked(name, now) {
  const def = ANIM_DEFS[name];
  if (!def) return;
  PLAYER_ANIM.current = name;
  PLAYER_ANIM.frame = 0;
  PLAYER_ANIM.timer = 0;
  PLAYER_ANIM.locked = true;
  PLAYER_ANIM.lockUntil = now + (def.frames.length / def.fps) * 1000;
}

function updateAnim(deltaTime, now) {
  if (PLAYER_ANIM.lockUntil > 0 && now >= PLAYER_ANIM.lockUntil) {
    PLAYER_ANIM.locked = false;
    PLAYER_ANIM.lockUntil = 0;
  }
  const def = ANIM_DEFS[PLAYER_ANIM.current];
  if (!def) return;
  PLAYER_ANIM.timer += deltaTime;
  const frameDuration = 1000 / def.fps;
  if (PLAYER_ANIM.timer >= frameDuration) {
    PLAYER_ANIM.timer -= frameDuration;
    if (PLAYER_ANIM.frame < def.frames.length - 1) {
      PLAYER_ANIM.frame += 1;
    } else if (def.loop) {
      PLAYER_ANIM.frame = 0;
    }
  }
}

function chooseAnim(now) {
  if (PLAYER_ANIM.locked && now < PLAYER_ANIM.lockUntil) return;
  if (GAME.lose) { setAnim('death', now); return; }
  if (!player.grounded) { setAnim('run', now); return; }
  if (isDashActive(now)) { setAnim('dash', now); return; }
  if (keys.left || keys.right) { setAnim('walk', now); return; }
  setAnim('idle', now);
}

function drawJinwooFrame(cx, cy, scaleX, scaleY, flipX, flashColor) {
  const sheet = sprites.jinwooSheet;
  if (!sheet || !sheet.complete || sheet.naturalWidth === 0) return false;
  const def = ANIM_DEFS[PLAYER_ANIM.current] || ANIM_DEFS.idle;
  const frameIdx = Math.min(PLAYER_ANIM.frame, def.frames.length - 1);
  const f = def.frames[frameIdx];
  const scale = 80 / f.h;
  const dw = Math.round(f.w * scale);
  const dh = 80;
  ctx.save();
  ctx.translate(cx, cy);
  if (flipX) ctx.scale(-1, 1);
  ctx.scale(scaleX, scaleY);
  ctx.drawImage(sheet, f.x, f.y, f.w, f.h, -dw / 2, -dh / 2, dw, dh);
  if (flashColor) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = flashColor;
    ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
  return true;
}

// Lista de sprites e fundos carregados do projeto.
const sprites = {
  backgroundDay: loadSprite("assets/images/bg_day.svg"),
  backgroundNight: loadSprite("assets/images/bg_night.svg"),
  backgroundPhase1: loadSprite("assets/images/floresta-nv1.png"),
  backgroundPhase2: loadSprite("assets/images/mapa-nv2.png"),
  backgroundPhase3: loadSprite("assets/images/mapa-nv3.png"),
  backgroundFinal: loadSprite("assets/images/mapa-final.png"),
  protagonistFallback: loadSprite("assets/images/lucio.svg"),
  creature: loadSprite("assets/images/globlin.png"),
  creatureFallback: loadSprite("assets/images/enemy_creature.svg"),
  sentinel: loadSprite("assets/images/mago.png"),
  sentinelFallback: loadSprite("assets/images/enemy_sentinel.svg"),
  boss: loadSprite("assets/images/beru.png"),
  bossFallback: loadSprite("assets/images/enemy_boss.svg"),
  crystal: loadSprite("assets/images/crystal.svg"),
  crystalSecret: loadSprite("assets/images/crystal_secret.svg"),
  portal: loadSprite("assets/images/portal1.png"),
  portalPhase2: loadSprite("assets/images/portal-nv2.png"),
  portalPhase3: loadSprite("assets/images/portal-nv3.png"),
  jinwooSheet: loadSprite("assets/images/jinwoo-sheet.png"),
  beruSheet: loadSprite("assets/images/beru-sheet.png"),
  tileset: loadSprite("assets/images/Tilesetv3.png"),
  torch: loadSprite("assets/images/spr_torch.png"),
  uiHpFrame:    loadSprite("assets/ui/hp-bar-frame.png"),
  uiMpFrame:    loadSprite("assets/ui/mp-bar-frame.png"),
  uiXpFrame:    loadSprite("assets/ui/xp-bar-frame.png"),
  uiBossFrame:  loadSprite("assets/ui/boss-bar-frame.png"),
  uiPanel:      loadSprite("assets/ui/panel-frame.png"),
  uiLevelBadge: loadSprite("assets/ui/level-badge.png"),
  uiSkillK:     loadSprite("assets/ui/skill-k.png"),
  uiSkillX:     loadSprite("assets/ui/skill-x.png"),
  uiSkillC:     loadSprite("assets/ui/skill-c.png"),
  uiSkillV:     loadSprite("assets/ui/skill-v.png"),
};

// Carrega imagem com cache-buster para evitar sprite antigo.
function loadSprite(src) {
  const image = new Image();
  const queryJoin = src.includes("?") ? "&" : "?";
  image.src = `${src}${queryJoin}v=${ASSET_CACHE_BUSTER}`;
  return image;
}


// Sistema de som sintético via Web Audio API.
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) audioCtx = new AudioCtx();
  return audioCtx;
}

function playSound(type) {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;

    if (type === 'shoot') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.12);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now); osc.stop(now + 0.12);
    } else if (type === 'hit') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.15);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now); osc.stop(now + 0.15);
    } else if (type === 'dash') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.1);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now); osc.stop(now + 0.1);
    } else if (type === 'burst') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(80, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.2);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.5);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.start(now); osc.stop(now + 0.5);
    } else if (type === 'crystal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.15);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now); osc.stop(now + 0.2);
    } else if (type === 'levelup') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(550, now + 0.1);
      osc.frequency.setValueAtTime(660, now + 0.2);
      osc.frequency.setValueAtTime(880, now + 0.3);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.start(now); osc.stop(now + 0.45);
    } else if (type === 'portal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(200, now);
      osc.frequency.exponentialRampToValueAtTime(800, now + 0.3);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now); osc.stop(now + 0.3);
    } else if (type === 'enemy_die') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.25);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now); osc.stop(now + 0.25);
    }
  } catch(e) {}
}


// Sistema de combo: hits consecutivos multiplicam pontos.
const COMBO = { count: 0, timer: 0, maxTimer: 2200, multiplier: 1 };

function addComboHit(now) {
  COMBO.count += 1;
  COMBO.timer = COMBO.maxTimer;
  COMBO.multiplier = Math.min(8, 1 + Math.floor(COMBO.count / 3));
}

function updateCombo(deltaTime) {
  if (COMBO.timer > 0) {
    COMBO.timer -= deltaTime;
    if (COMBO.timer <= 0) {
      COMBO.count = 0;
      COMBO.multiplier = 1;
    }
  }
}

function drawCombo(now) {
  if (COMBO.count < 2) return;
  const alpha = Math.min(1, COMBO.timer / 500);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `bold ${18 + COMBO.multiplier * 2}px Arial`;
  ctx.fillStyle = COMBO.multiplier >= 4 ? '#fb7185' : COMBO.multiplier >= 2 ? '#fde68a' : '#a5f3fc';
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = 12;
  ctx.textAlign = 'center';
  ctx.fillText(`${COMBO.count} HIT! x${COMBO.multiplier}`, canvas.width / 2, 60);
  ctx.textAlign = 'left';
  ctx.restore();
}

// Desenha sprite quando a imagem está pronta.
function drawSprite(image, x, y, width, height) {
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, x, y, width, height);
    return true;
  }

  return false;
}

// Estado global da partida (fase, score, entidades e flags).
const GAME = {
  storySeen: false,
  running: false,
  phase: 1,
  maxPhase: 4,
  score: 0,
  xp: 0,
  level: 1,
  message: "Pressione Enter para iniciar a jornada.",
  messageTimer: 0,
  playerProjectiles: [],
  enemyProjectiles: [],
  particles: [],
  enemies: [],
  crystals: [],
  hazards: [],
  portal: { x: 590, y: 250, width: 70, height: 90, enabled: false },
  orbs: [],
  nightMode: false,
  nightTimer: 0,
  dayNightInterval: 8000,
  lastTime: performance.now(),
  shakeTime: 0,
  shakePower: 0,
  damageFlash: 0,
  burstWaveUntil: 0,
  burstWaveMaxRadius: 0,
  burstWaveX: 0,
  burstWaveY: 0,
  win: false,
  lose: false
};

// Temas visuais de cada fase.
const PHASE_THEME = {
  1: { name: "Dungeon 1 - Caverna", skyTop: "#111827", skyBottom: "#1f2937", fog: "rgba(148, 163, 184, 0.10)", ground: "#292524", platform: "#57534e", platformAccent: "#22d3ee" },
  2: { name: "Dungeon 2 - Ruinas", skyTop: "#1e1b4b", skyBottom: "#312e81", fog: "rgba(196, 181, 253, 0.14)", ground: "#3f3f46", platform: "#71717a", platformAccent: "#a78bfa" },
  3: { name: "Dungeon 3 - Abismo", skyTop: "#0f172a", skyBottom: "#164e63", fog: "rgba(34, 211, 238, 0.12)", ground: "#1f2937", platform: "#334155", platformAccent: "#38bdf8" },
  4: { name: "Dungeon Final - Ninho do Beru", skyTop: "#1f2937", skyBottom: "#7f1d1d", fog: "rgba(248, 113, 113, 0.12)", ground: "#3f3f46", platform: "#52525b", platformAccent: "#fb7185" }
};

// Atributos base do personagem e habilidades.
const player = {
  x: 40,
  y: 330,
  width: 52,
  height: 64,
  vx: 0,
  vy: 0,
  speed: 1.6,
  jumpForce: 13.5,
  gravity: 0.32,
  grounded: false,
  facing: 1,
  hp: 100,
  maxHp: 100,
  mana: 100,
  maxMana: 100,
  fireDamage: 20,
  shootCost: 8,
  shootCooldown: 260,
  lastShotAt: 0,
  shieldActiveUntil: 0,
  shieldCooldown: 5000,
  lastShieldAt: -99999,
  shieldCost: 25,
  dashActiveUntil: 0,
  dashCooldown: 1300,
  lastDashAt: -99999,
  dashCost: 10,
  burstCooldown: 9500,
  lastBurstAt: -99999,
  burstCost: 45,
  burstDamage: 170,
  invulnerableUntil: 0,
  // Estado de animação
  hitFlashUntil: 0,
  abilityFlash: { color: null, until: 0 },
  squashTimer: 0,
  walkCycle: 0
};

// Teste simples de colisão entre dois retângulos.
function rectsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

// Define mensagem temporária exibida ao jogador.
function setMessage(text, duration = 1800) { GAME.message = text; GAME.messageTimer = duration; }

// Cria partículas para reforçar impactos visuais.
function spawnImpactParticles(x, y, options = {}) {
  const {
    count = 10,
    color = "#fef08a",
    glowColor = "#fde047",
    spread = 2.8,
    size = 2.6,
    lifetime = 320
  } = options;

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const force = (0.8 + Math.random() * 1.3) * spread;
    GAME.particles.push({
      x,
      y,
      vx: Math.cos(angle) * force,
      vy: Math.sin(angle) * force,
      size: size * (0.75 + Math.random() * 0.7),
      life: lifetime * (0.75 + Math.random() * 0.45),
      maxLife: lifetime,
      color,
      glowColor
    });
  }
}

// Atualiza movimento e tempo de vida das partículas.
function updateParticles(deltaTime) {
  const t = deltaTime / 16.67;
  for (let i = GAME.particles.length - 1; i >= 0; i -= 1) {
    const p = GAME.particles[i];
    p.life -= deltaTime;
    if (p.life <= 0) {
      GAME.particles.splice(i, 1);
      continue;
    }

    p.x += p.vx * t;
    p.y += p.vy * t;
    p.vy += 0.05 * t;
    p.vx *= 0.985;
    p.vy *= 0.985;
  }
}

// Adiciona tremor de tela para dar peso aos impactos.
function addScreenShake(power = 4, duration = 120) {
  GAME.shakePower = Math.max(GAME.shakePower, power);
  GAME.shakeTime = Math.max(GAME.shakeTime, duration);
}

// Calcula deslocamento atual do tremor de tela.
function getScreenShakeOffset() {
  if (GAME.shakeTime <= 0 || GAME.shakePower <= 0) return { x: 0, y: 0 };
  return { x: (Math.random() * 2 - 1) * GAME.shakePower, y: (Math.random() * 2 - 1) * GAME.shakePower };
}

// Templates com status e tamanho dos inimigos.
const ENEMY_TEMPLATES = {
  creature: { width: 84, height: 84, maxHp: 65, speed: 0.8, damage: 10, dir: () => (Math.random() > 0.5 ? 1 : -1), shotCooldown: 0, color: "#b91c1c" },
  sentinel: { width: 62, height: 96, maxHp: 95, speed: 0.45, damage: 13, dir: () => (Math.random() > 0.5 ? 1 : -1), shotCooldown: 1600, lastShotAt: 0, color: "#7c3aed" },
  boss: { width: 130, height: 130, maxHp: 780, speed: 0.45, damage: 12, dir: -1, shotCooldown: 2000, lastShotAt: 0, color: "#111827" }
};

// Configurações visuais e paleta de cores.
const CONFIG = {
  colors: {
    bg: "rgba(2, 6, 23, 0.7)",
    text: "#e2e8f0",
    subtext: "#cbd5e1",
    hint: "#93c5fd",
    light: "#dbeafe",
    hp: "#ef4444",
    mana: "#3b82f6",
    shield: "#a5f3fc",
    shield_glow: "#67e8f9",
    player: "#60a5fa",
    enemy_bar: "#111827",
    hazard: "#dc2626",
    hazard_spikes: "#fecaca",
    projectile: "#fde68a",
    projectile_glow: "#fef08a",
    enemy_shot_core: "#f5d0fe",
    enemy_shot_glow: "#a855f7",
    enemy_shot_trail: "#c084fc",
    portal_on: "#a78bfa",
    portal_off: "#475569",
    portal_text: "#ddd6fe"
  }
};

// Configuração de conteúdo de cada fase.
const PHASE_CONFIG = {
  1: { crystals: [[180, 310], [350, 310], [540, 310, true]], enemies: [["creature", 260, 300], ["creature", 480, 300]], message: "Dungeon 1 - Caverna: derrote os gobilins e avance.", messageTimer: 2600 },
  2: { crystals: [[160, 310], [400, 310], [560, 310]], hazards: [[260, 370, 80, 12], [370, 370, 80, 12], [480, 370, 70, 12]], enemies: [["creature", 200, 300], ["sentinel", 460, 300]], message: "Dungeon 2 - Ruinas: elites guardam os portais.", messageTimer: 2600 },
  3: { crystals: [[140, 310], [340, 240], [540, 310, true]], hazards: [[240, 370, 100, 12], [420, 370, 120, 12]], enemies: [["creature", 160, 300], ["sentinel", 380, 300], ["sentinel", 520, 300]], message: "Dungeon 3 - Abismo: sobrevivencia total.", messageTimer: 3000 },
  4: { enemies: [["boss", 420, 260], ["creature", 200, 300]], hazards: [[180, 370, 140, 12], [380, 370, 140, 12]], message: "Dungeon Final: Beru apareceu no ninho.", messageTimer: 3200 }
};

// Aplica ganho de XP e subida de nível quando necessário.
function gainXp(value) {
  GAME.xp += value;
  const targetXp = GAME.level * 40;
  if (GAME.xp >= targetXp) {
    GAME.xp -= targetXp;
    GAME.level += 1;
    player.fireDamage += 4;
    player.maxMana += 5;
    player.mana = Math.min(player.maxMana, player.mana + 20);
    setMessage(`Level Up! Nível ${GAME.level} - força aumentada.`, 1700);
    playSound('levelup');
  }
}

// Cria inimigo a partir do template da fase.
function createEnemy(type, x, y) {
  const enemyType = ENEMY_TEMPLATES[type] ? type : "boss";
  const template = ENEMY_TEMPLATES[enemyType];
  const dir = typeof template.dir === "function" ? template.dir() : template.dir;

  return {
    type: enemyType,
    x,
    y: Math.min(y, groundY() - template.height),
    ...template,
    dir,
    hp: template.maxHp,
    sideStepDir: Math.random() > 0.5 ? 1 : -1
  };
}

// Cria item coletável comum ou raro.
function createCrystal(x, y, secret = false) {
  return {
    x,
    y,
    width: 18,
    height: 24,
    collected: false,
    secret,
    color: secret ? "#f59e0b" : "#60a5fa"
  };
}

// Cria armadilha que causa dano por contato.
function createHazard(x, y, w, h) {
  return { x, y, width: w, height: h, damage: 12 };
}

// Cria orbe de recuperação dropado por inimigos.
function dropOrb(x, y, type) {
  GAME.orbs = GAME.orbs || [];
  GAME.orbs.push({
    x: x + (Math.random() * 30 - 15),
    y: y,
    vy: -3 - Math.random() * 2,
    type, // 'mana' ou 'hp'
    width: 14, height: 14,
    collected: false,
    pulse: Math.random() * Math.PI * 2
  });
}


// ============================================================
// SISTEMA DE TILEMAP — Dark Dungeon (Raou) 16x16px
// Tile ID: 0=vazio, 1=chão pedra, 2=parede tijolo, 3=plataforma madeira
//          4=chão madeira, 5=parede escura, 6=decoração tocha, 7=ponte
// ============================================================
const TILE_SIZE = 16;
const TILE_SCALE = 2.5; // tiles renderizados em 40x40px
const TS = TILE_SIZE;
const TSR = Math.round(TILE_SIZE * TILE_SCALE); // tamanho renderizado

// Mapeamento de tile ID -> posição no tileset (col, row, largura, altura em tiles)
// Linhas/colunas são 1-indexed conforme o mapeamento do usuário
const TILE_DEFS = {
  1:  { sx: (5-1)*TS,  sy: (15-1)*TS, sw: TS, sh: TS }, // chão pedra roxa
  2:  { sx: (1-1)*TS,  sy: (17-1)*TS, sw: TS, sh: TS }, // parede tijolo roxo
  3:  { sx: (8-1)*TS,  sy: (9-1)*TS,  sw: TS, sh: TS }, // plataforma madeira
  4:  { sx: (5-1)*TS,  sy: (32-1)*TS, sw: TS, sh: TS }, // piso madeira
  5:  { sx: (12-1)*TS, sy: (24-1)*TS, sw: TS, sh: TS }, // parede escura
  6:  { sx: (7-1)*TS,  sy: (25-1)*TS, sw: TS, sh: TS }, // tocha (decorativo)
  7:  { sx: (6-1)*TS,  sy: (44-1)*TS, sw: TS, sh: TS }, // ponte/grade
  8:  { sx: (11-1)*TS, sy: (39-1)*TS, sw: TS, sh: TS }, // piso dungeon escuro
  9:  { sx: (9-1)*TS,  sy: (19-1)*TS, sw: TS, sh: TS }, // parede com janela
};

// Tiles sólidos para colisão
const SOLID_TILES = new Set([1, 2, 3, 4, 5, 7, 8, 9]);
// Tiles que são plataforma (colisão só de cima)
const PLATFORM_TILES = new Set([3, 7]);

// Mapas por fase — grade de tiles
// Cada array é uma linha, da cima para baixo
// Canvas = 730px x 430px, TILE renderizado = 40px
// Grade: 18 colunas x 10 linhas aprox
const PHASE_MAPS = {
  // 0=vazio 1=chão pedra 2=parede tijolo 6=tocha 8=piso dungeon 9=parede janela
  1: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,6,0,0,0,0,0,0,0,0,0,0,0,6,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2],
  ],
  2: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,6,0,0,0,0,0,0,0,0,0,0,0,0,0,6,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8],
    [5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5],
  ],
  3: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,6,0,0,0,0,0,0,0,0,0,6,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9],
  ],
  4: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,6,0,0,0,0,0,0,0,0,0,0,0,0,0,6,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2],
  ],
};

// Tocha animada
const TORCH_ANIM = { frame: 0, timer: 0, fps: 8, frames: 3, frameW: 28, frameH: 27 };

function updateTorchAnim(deltaTime) {
  TORCH_ANIM.timer += deltaTime;
  if (TORCH_ANIM.timer >= 1000 / TORCH_ANIM.fps) {
    TORCH_ANIM.timer = 0;
    TORCH_ANIM.frame = (TORCH_ANIM.frame + 1) % TORCH_ANIM.frames;
  }
}

function getTileAt(col, row) {
  const map = PHASE_MAPS[GAME.phase] || PHASE_MAPS[1];
  if (row < 0 || row >= map.length || col < 0 || col >= map[0].length) return 0;
  return map[row][col];
}

function getTileAtPixel(px, py) {
  const col = Math.floor(px / TSR);
  const row = Math.floor(py / TSR);
  return getTileAt(col, row);
}

function isSolidAt(px, py) {
  const tileId = getTileAtPixel(px, py);
  return SOLID_TILES.has(tileId) && !PLATFORM_TILES.has(tileId);
}

function isPlatformAt(px, py) {
  const tileId = getTileAtPixel(px, py);
  return PLATFORM_TILES.has(tileId);
}

function drawTilemap() {
  const map = PHASE_MAPS[GAME.phase] || PHASE_MAPS[1];
  const sheet = sprites.tileset;
  if (!sheet || !sheet.complete || sheet.naturalWidth === 0) return;

  const gY = groundY();

  for (let row = 0; row < map.length; row++) {
    for (let col = 0; col < map[row].length; col++) {
      const tileId = map[row][col];
      if (tileId === 0) continue;

      // Calcular posição real no canvas
      // Linha 8 do mapa = groundY, linhas menores ficam acima
      const GROUND_ROW = 8;
      const dy = gY + (row - GROUND_ROW) * TSR;
      const dx = col * TSR;

      if (tileId === 6) {
        // Tocha animada — posicionada como decoração nas paredes
        const torch = sprites.torch;
        if (torch && torch.complete && torch.naturalWidth > 0) {
          ctx.drawImage(
            torch,
            TORCH_ANIM.frame * TORCH_ANIM.frameW, 0,
            TORCH_ANIM.frameW, TORCH_ANIM.frameH,
            dx, dy - TSR * 0.5, TSR, TSR
          );
          const glow = ctx.createRadialGradient(dx + TSR/2, dy, 2, dx + TSR/2, dy, TSR * 2);
          glow.addColorStop(0, 'rgba(255,160,50,0.25)');
          glow.addColorStop(1, 'rgba(255,100,0,0)');
          ctx.save();
          ctx.fillStyle = glow;
          ctx.fillRect(dx - TSR, dy - TSR * 2, TSR * 3, TSR * 3);
          ctx.restore();
        }
        continue;
      }

      const def = TILE_DEFS[tileId];
      if (!def) continue;
      ctx.drawImage(sheet, def.sx, def.sy, def.sw, def.sh, dx, dy, TSR, TSR);
    }
  }
}

function getTilemapGroundY() {
  // Retorna o Y do topo da primeira linha de chão (linha 8, índice 7)
  const map = PHASE_MAPS[GAME.phase] || PHASE_MAPS[1];
  for (let row = map.length - 1; row >= 0; row--) {
    // Procura de baixo para cima a primeira linha completamente sólida
    const line = map[row];
    const solidCount = line.filter(t => SOLID_TILES.has(t) && !PLATFORM_TILES.has(t)).length;
    if (solidCount >= line.length * 0.7) {
      return row * TSR;
    }
  }
  return canvas.height - 80;
}

// Altura do chão jogável.
const groundY = () => canvas.height - 55;
// Verifica se o escudo está ativo agora.
const isShieldActive = (now) => now < player.shieldActiveUntil;
// Verifica se o dash está ativo agora.
const isDashActive = (now) => now < player.dashActiveUntil;

// Reseta entidades e monta a fase escolhida.
function setPhase(phaseNumber) {
  Object.assign(GAME, {
    phase: phaseNumber,
    playerProjectiles: [],
    enemyProjectiles: [],
    particles: [],
    enemies: [],
    crystals: [],
    hazards: [],
    nightMode: false,
    nightTimer: 0
  });
  GAME.portal.enabled = false;
  GAME.orbs = [];
  Object.assign(player, { x: 60, y: groundY() - player.height - 1, vx: 0, vy: 0 });
  if (phaseNumber === 4) { player.hp = player.maxHp; player.mana = player.maxMana; setMessage("HP e Mana restaurados para a batalha final!", 2500); }
  PARALLAX.far = 0; PARALLAX.mid = 0; PARALLAX.near = 0; PARALLAX.lastPlayerX = 30;

  const config = PHASE_CONFIG[phaseNumber] || PHASE_CONFIG[4];

  GAME.crystals = (config.crystals || []).map(([x, y, secret]) => createCrystal(x, y, secret));
  GAME.hazards = (config.hazards || []).map(([x, y, w, h]) => createHazard(x, y, w, h));
  GAME.enemies = (config.enemies || []).map(([type, x, y]) => createEnemy(type, x, y));
  setMessage(config.message, config.messageTimer);
}

// Resume totais e coletados para regras e HUD.
function crystalStats() {
  return GAME.crystals.reduce(
    (stats, crystal) => {
      const keyPrefix = crystal.secret ? "secret" : "normal";
      stats.total += 1;
      stats[`${keyPrefix}Total`] += 1;
      if (crystal.collected) {
        stats.collected += 1;
        stats[`${keyPrefix}Collected`] += 1;
      }
      return stats;
    },
    { total: 0, collected: 0, normalTotal: 0, normalCollected: 0, secretTotal: 0, secretCollected: 0 }
  );
}

// Libera portal ou encerra partida quando cumprir objetivos.
function unlockPortalIfReady() {
  if (GAME.phase === 4) {
    if (GAME.enemies.length === 0) {
      GAME.win = true;
      GAME.running = false;
      setMessage("Vitória! A maldição foi quebrada.", 999999);
    }
    return;
  }

  const stats = crystalStats();
  if (stats.total > 0 && stats.collected === stats.total && GAME.enemies.length === 0) {
    if (!GAME.portal.enabled) playSound('portal');
    GAME.portal.enabled = true;
  }
}

// Aplica dano no jogador com regras de proteção.
function applyDamageToPlayer(amount, now) {
  if (now < player.invulnerableUntil) {
    return;
  }

  const damage = isShieldActive(now) ? Math.ceil(amount * 0.3) : amount;
  player.hp -= damage;
  player.invulnerableUntil = now + 700;
  GAME.damageFlash = 160;
  setAnimLocked('hit', now);
  playSound('hit');

  if (player.hp <= 0) {
    player.hp = 0;
    GAME.lose = true;
    GAME.running = false;
    setMessage("Jin-Woo foi derrotado. Pressione R para tentar novamente.", 999999);
  }
}

// Validação padrão para uso de habilidades.
function canUseAbility(now, lastUseAt, cooldown, cost, noManaMessage) {
  if (!GAME.running || GAME.lose || GAME.win) {
    return false;
  }

  if (now - lastUseAt < cooldown) {
    return false;
  }

  if (player.mana < cost) {
    setMessage(noManaMessage, 900);
    return false;
  }

  return true;
}

// Entrega pontuação e XP ao derrotar inimigos.
function rewardEnemyDefeat(enemy) {
  GAME.score += enemy.type === "boss" ? 500 : enemy.type === "sentinel" ? 140 : 90;
  gainXp(enemy.type === "boss" ? 60 : 22);
}

// K: ataque base de fogo com baixo custo e recarga curta.
function shoot(now) {
  if (!canUseAbility(now, player.lastShotAt, player.shootCooldown, player.shootCost, "Mana insuficiente para magia de fogo.")) {
    return;
  }

  player.lastShotAt = now;
  player.mana -= player.shootCost;
  setAnimLocked('attack', now);
  playSound('shoot');

  GAME.playerProjectiles.push({
    x: player.facing > 0 ? player.x + player.width : player.x - 12,
    y: player.y + 12,
    width: 12,
    height: 8,
    speed: 5.8 * player.facing,
    damage: player.fireDamage
  });
}

// X: escudo temporário que reduz o dano recebido.
function useShield(now) {
  if (!canUseAbility(now, player.lastShieldAt, player.shieldCooldown, player.shieldCost, "Mana insuficiente para escudo.")) {
    return;
  }

  player.lastShieldAt = now;
  player.mana -= player.shieldCost;
  setAnimLocked('shield', now);
  player.shieldActiveUntil = now + 2000;
  spawnImpactParticles(player.x + player.width / 2, player.y + player.height / 2, {
    count: 26,
    color: "#a5f3fc",
    glowColor: "#22d3ee",
    spread: 3.6,
    size: 3.3,
    lifetime: 460
  });
  setMessage("Habilidade especial ativada!", 1200);
}

// C: impulso rápido para reposicionamento e evasão.
function useDash(now) {
  if (!canUseAbility(now, player.lastDashAt, player.dashCooldown, player.dashCost, "Mana insuficiente para impulso etéreo.")) {
    return;
  }

  player.lastDashAt = now;
  player.mana -= player.dashCost;
  setAnimLocked('dash', now);
  playSound('dash');
  player.dashActiveUntil = now + 180;
  spawnImpactParticles(player.x + player.width / 2, player.y + player.height / 2, {
    count: 16,
    color: "#bfdbfe",
    glowColor: "#60a5fa",
    spread: 4.8,
    size: 2.8,
    lifetime: 220
  });
}

// V: habilidade suprema focada em controle e dano no chefão.
function useMonarchBurst(now) {
  if (!canUseAbility(now, player.lastBurstAt, player.burstCooldown, player.burstCost, "Mana insuficiente para Ruptura Monarca.")) {
    return;
  }

  player.lastBurstAt = now;
  player.mana -= player.burstCost;
  setAnimLocked('burst', now);
  playSound('burst');
  player.invulnerableUntil = Math.max(player.invulnerableUntil, now + 1200);
  GAME.burstWaveUntil = now + 520;
  GAME.burstWaveMaxRadius = 260;
  GAME.burstWaveX = player.x + player.width / 2;
  GAME.burstWaveY = player.y + player.height / 2;
  addScreenShake(9, 240);
  spawnImpactParticles(GAME.burstWaveX, GAME.burstWaveY, {
    count: 42,
    color: "#fda4af",
    glowColor: "#fb7185",
    spread: 5.8,
    size: 4.2,
    lifetime: 520
  });

  let hitBoss = false;
  let defeated = 0;

  for (let i = GAME.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = GAME.enemies[i];
    const isBoss = enemy.type === "boss";
    const damage = isBoss ? player.burstDamage : GAME.phase === 4 ? 70 : 45;
    enemy.hp -= damage;

    if (isBoss) {
      hitBoss = true;
      enemy.lastShotAt = now + 900;
      addScreenShake(8, 220);
      spawnImpactParticles(enemy.x + enemy.width / 2, enemy.y + enemy.height / 2, {
        count: 24,
        color: "#fda4af",
        glowColor: "#fb7185",
        spread: 4.2,
        size: 3.9,
        lifetime: 420
      });
    }

    if (enemy.hp <= 0) {
      GAME.enemies.splice(i, 1);
      defeated += 1;
      rewardEnemyDefeat(enemy);
    }
  }

  if (GAME.phase === 4 && GAME.enemyProjectiles.length > 0) {
    GAME.enemyProjectiles = [];
  }

  if (hitBoss) {
    setMessage("Ruptura Monarca atingiu Beru!", 1300);
  } else if (defeated > 0) {
    setMessage(`Ruptura Monarca derrotou ${defeated} inimigo(s)!`, 1300);
  } else {
    setMessage("Ruptura Monarca ativada!", 1100);
  }
}

// Atualiza física, pulo e limites do personagem.
function updatePlayer(now) {
  let speed = player.speed;
  if (isDashActive(now)) {
    speed = player.speed * 2.2;
  }

  player.vx = 0;
  if (keys.left) {
    player.vx = -speed;
    player.facing = -1;
  }
  if (keys.right) {
    player.vx = speed;
    player.facing = 1;
  }

  if (keys.jump && player.grounded) {
    player.vy = -player.jumpForce;
    player.grounded = false;
  }

  player.vy += player.gravity;
  player.x += player.vx;
  player.y += player.vy;

  // Atualiza ciclo de caminhada
  if (player.grounded && (keys.left || keys.right)) {
    player.walkCycle += 0.18;
  }
  if (!player.grounded) {
    player.squashTimer = 120;
  }
  if (player.squashTimer > 0) player.squashTimer -= 16.67;

  const dx = player.x - PARALLAX.lastPlayerX;
  PARALLAX.far  += dx * 0.08;
  PARALLAX.mid  += dx * 0.22;
  PARALLAX.near += dx * 0.42;
  PARALLAX.lastPlayerX = player.x;

  if (player.x < 0) {
    player.x = 0;
  }
  if (player.x + player.width > canvas.width) {
    player.x = canvas.width - player.width;
  }

  const gY = groundY();
  if (player.y + player.height >= gY) {
    player.y = gY - player.height;
    player.vy = 0;
    player.grounded = true;
  }

  const platforms = PHASE_PLATFORMS[GAME.phase] || PHASE_PLATFORMS[1];
  for (const plat of platforms) {
    if (
      player.vy >= 0 &&
      player.x + player.width > plat.x &&
      player.x < plat.x + plat.width &&
      player.y + player.height <= plat.y + 18 &&
      player.y + player.height >= plat.y
    ) {
      player.y = plat.y - player.height;
      player.vy = 0;
      player.grounded = true;
      break;
    }
  }
}

// Move projéteis do jogador e aplica dano.
function updatePlayerProjectiles(now) {
  for (let i = GAME.playerProjectiles.length - 1; i >= 0; i -= 1) {
    const projectile = GAME.playerProjectiles[i];
    projectile.x += projectile.speed;

    if (projectile.x > canvas.width + 20 || projectile.x < -20) {
      GAME.playerProjectiles.splice(i, 1);
      continue;
    }

    let hit = false;
    for (let j = GAME.enemies.length - 1; j >= 0; j -= 1) {
      const enemy = GAME.enemies[j];
      if (rectsOverlap(projectile, enemy)) {
        spawnImpactParticles(projectile.x + projectile.width / 2, projectile.y + projectile.height / 2, {
          count: 9,
          color: "#fde68a",
          glowColor: "#f59e0b",
          spread: 2.3,
          size: 2.2,
          lifetime: 260
        });
        addScreenShake(1.8, 70);
        enemy.hp -= projectile.damage;
        enemy.hitFlashUntil = performance.now() + 150;
        if (enemy.type === 'boss') setBeruAnim('damage', now);
        addComboHit(now);
        hit = true;

        if (enemy.hp <= 0) {
          GAME.enemies.splice(j, 1);
          rewardEnemyDefeat(enemy);
          playSound('enemy_die');
          spawnImpactParticles(enemy.x + enemy.width/2, enemy.y + enemy.height/2, {
            count: enemy.type === 'boss' ? 60 : 20,
            color: enemy.type === 'boss' ? '#fb7185' : '#fde68a',
            glowColor: enemy.type === 'boss' ? '#f43f5e' : '#f59e0b',
            spread: enemy.type === 'boss' ? 7 : 4,
            size: enemy.type === 'boss' ? 4.5 : 3,
            lifetime: enemy.type === 'boss' ? 700 : 380
          });
          const dropX = enemy.x + enemy.width / 2;
          const dropY = enemy.y + enemy.height / 2;
          dropOrb(dropX, dropY, Math.random() > 0.5 ? 'mana' : 'hp');
          if (enemy.type === 'boss') { dropOrb(dropX, dropY, 'hp'); dropOrb(dropX, dropY, 'mana'); }
        }
        break;
      }
    }

    if (hit) {
      GAME.playerProjectiles.splice(i, 1);
    }
  }
}

// Move projéteis inimigos e trata colisão.
function updateEnemyProjectiles(now) {
  for (let i = GAME.enemyProjectiles.length - 1; i >= 0; i -= 1) {
    const projectile = GAME.enemyProjectiles[i];
    projectile.prevX = projectile.x;
    projectile.prevY = projectile.y;
    projectile.x += projectile.vx;
    projectile.y += projectile.vy;

    if (
      projectile.x < -30 ||
      projectile.x > canvas.width + 30 ||
      projectile.y < -30 ||
      projectile.y > canvas.height + 30
    ) {
      GAME.enemyProjectiles.splice(i, 1);
      continue;
    }

    if (rectsOverlap(projectile, player)) {
      const isBossImpact = projectile.size && projectile.size > 10;
      spawnImpactParticles(projectile.x + projectile.width / 2, projectile.y + projectile.height / 2, {
        count: isBossImpact ? 16 : 11,
        color: projectile.coreColor || "#f5d0fe",
        glowColor: projectile.glowColor || "#a855f7",
        spread: isBossImpact ? 3.6 : 2.8,
        size: isBossImpact ? 3.4 : 2.5,
        lifetime: isBossImpact ? 360 : 300
      });
      addScreenShake(isBossImpact ? 6 : 3.4, isBossImpact ? 170 : 110);
      applyDamageToPlayer(projectile.damage, now);
      GAME.enemyProjectiles.splice(i, 1);
    }
  }
}

// Disparo dos inimigos com mira no jogador.
function enemyShoot(enemy, now) {
  if (!enemy.shotCooldown) {
    return;
  }

  if (now - (enemy.lastShotAt || 0) < enemy.shotCooldown) {
    return;
  }

  enemy.lastShotAt = now;

  const dx = player.x + player.width / 2 - (enemy.x + enemy.width / 2);
  const dy = player.y + player.height / 2 - (enemy.y + enemy.height / 2);
  const len = Math.max(1, Math.hypot(dx, dy));

  const speed = enemy.type === "boss" ? 3.8 : 2.8;
  const hpRatio = enemy.hp / enemy.maxHp;
  const beruEnraged = enemy.type === "boss" && hpRatio <= 0.45;
  const isBossShot = enemy.type === "boss";
  GAME.enemyProjectiles.push({
    x: enemy.x + enemy.width / 2,
    y: enemy.y + enemy.height / 2,
    width: 10,
    height: 10,
    vx: (dx / len) * speed,
    vy: (dy / len) * speed,
    damage: enemy.damage,
    color: isBossShot ? "#7f1d1d" : "#8b5cf6",
    glowColor: isBossShot ? "#fb7185" : CONFIG.colors.enemy_shot_glow,
    trailColor: isBossShot ? "#fda4af" : CONFIG.colors.enemy_shot_trail,
    coreColor: isBossShot ? "#ffe4e6" : CONFIG.colors.enemy_shot_core,
    size: isBossShot ? 12 : 10
  });
}

// IA dos inimigos: movimento, ataque e contato.
function updateEnemies(now) {
  const aggressionMultiplier = GAME.nightMode ? 1.25 : 1;

  for (const enemy of GAME.enemies) {
    if (enemy.type === "creature") {
      enemy.x += enemy.speed * enemy.dir * aggressionMultiplier;
      if (enemy.x < 60) {
        enemy.x = 60;
        enemy.dir = 1;
      }
      if (enemy.x + enemy.width > canvas.width - 60) {
        enemy.x = canvas.width - 60 - enemy.width;
        enemy.dir = -1;
      }
    }

    if (enemy.type === "sentinel") {
      enemy.x += enemy.speed * enemy.sideStepDir;
      if (enemy.x < 130) {
        enemy.x = 130;
        enemy.sideStepDir = 1;
      }
      if (enemy.x + enemy.width > canvas.width - 130) {
        enemy.x = canvas.width - 130 - enemy.width;
        enemy.sideStepDir = -1;
      }
    }

    if (enemy.type === "boss") {
      const hpRatio = enemy.hp / enemy.maxHp;
      const beruEnraged = hpRatio <= 0.45;
      const beruSpeed = enemy.speed * (beruEnraged ? 1.2 : 1) * aggressionMultiplier;
      const targetX = player.x + player.width / 2;
      if (targetX < enemy.x) {
        enemy.x -= beruSpeed;
      } else {
        enemy.x += beruSpeed;
      }

      enemy.x = Math.max(80, Math.min(canvas.width - enemy.width - 40, enemy.x));

      if (beruEnraged && Math.abs(targetX - enemy.x) < 120 && Math.random() < 0.05) {
        enemy.x += targetX < enemy.x ? -18 : 18;
      }
    }

    enemyShoot(enemy, now);

    if (rectsOverlap(enemy, player)) {
      applyDamageToPlayer(Math.ceil(enemy.damage * aggressionMultiplier), now);
    }
  }
}

// Processa coleta de itens no mapa.
function updateCrystals() {
  for (const crystal of GAME.crystals) {
    if (!crystal.collected && rectsOverlap(player, crystal)) {
      crystal.collected = true;
      GAME.score += crystal.secret ? 180 : 100;
      gainXp(crystal.secret ? 18 : 10);
      setMessage(crystal.secret ? "Item raro encontrado!" : "Item coletado!", 1200);
      playSound('crystal');
    }
  }
}

// Aplica dano ao encostar em perigos.
function updateHazards(now) {
  for (const hazard of GAME.hazards) {
    if (rectsOverlap(player, hazard)) {
      applyDamageToPlayer(hazard.damage, now);
    }
  }
}

// Gerencia transição de fase ao entrar no portal.
function updatePortal() {
  if (!GAME.portal.enabled) {
    return;
  }

  if (rectsOverlap(player, GAME.portal)) {
    if (GAME.phase < GAME.maxPhase) {
      setPhase(GAME.phase + 1);
    }
  }
}

// Alterna ciclo dia/noite nas fases avançadas.
function updateDayNight(deltaTime) {
  if (GAME.phase < 3 || GAME.win || GAME.lose) {
    return;
  }

  GAME.nightTimer += deltaTime;
  if (GAME.nightTimer >= GAME.dayNightInterval) {
    GAME.nightTimer = 0;
    GAME.nightMode = !GAME.nightMode;
    setMessage(GAME.nightMode ? "Anoiteceu: inimigos mais agressivos!" : "Amanheceu: visibilidade normal.", 1700);
  }
}


function updateOrbs() {
  if (!GAME.orbs) return;
  const gY = groundY();
  for (let i = GAME.orbs.length - 1; i >= 0; i--) {
    const orb = GAME.orbs[i];
    if (orb.collected) { GAME.orbs.splice(i, 1); continue; }
    orb.vy += 0.2;
    orb.y += orb.vy;
    if (orb.y + orb.height >= gY) { orb.y = gY - orb.height; orb.vy *= -0.4; }
    if (rectsOverlap(orb, player)) {
      orb.collected = true;
      if (orb.type === 'hp') {
        player.hp = Math.min(player.maxHp, player.hp + 15);
      } else {
        player.mana = Math.min(player.maxMana, player.mana + 20);
      }
      playSound('crystal');
      spawnImpactParticles(orb.x, orb.y, {
        count: 8, color: orb.type === 'hp' ? '#ef4444' : '#3b82f6',
        glowColor: orb.type === 'hp' ? '#f97316' : '#38bdf8',
        spread: 2.5, size: 2, lifetime: 220
      });
    }
  }
}

function drawOrbs(now) {
  if (!GAME.orbs) return;
  for (const orb of GAME.orbs) {
    if (orb.collected) continue;
    orb.pulse = (orb.pulse || 0) + 0.08;
    const pulse = 0.7 + Math.sin(orb.pulse) * 0.3;
    const color = orb.type === 'hp' ? '#ef4444' : '#3b82f6';
    const glow  = orb.type === 'hp' ? '#f97316' : '#38bdf8';
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(orb.x + orb.width/2, orb.y + orb.height/2, 7, 0, Math.PI*2);
    ctx.fill();
    ctx.globalAlpha = 0.6 * pulse;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(orb.x + orb.width/2 - 2, orb.y + orb.height/2 - 2, 2.5, 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
  }
}

// Reduz timer sem deixar ficar negativo.
function updateTimer(val, dt) {
  return Math.max(0, val - dt);
}

// Loop de atualização da lógica por frame.
function update(deltaTime, now) {
  GAME.messageTimer = updateTimer(GAME.messageTimer, deltaTime);
  GAME.damageFlash = updateTimer(GAME.damageFlash, deltaTime);
  GAME.shakeTime = updateTimer(GAME.shakeTime, deltaTime);
  if (GAME.shakeTime <= 0) {
    GAME.shakePower = 0;
  } else {
    GAME.shakePower = Math.max(0, GAME.shakePower - deltaTime * 0.018);
  }
  if (!GAME.messageTimer) GAME.message = "";

  if (!GAME.running) return;

  updatePlayer(now);
  updatePlayerProjectiles(now);
  updateEnemyProjectiles(now);
  updateEnemies(now);
  updateCrystals();
  updateHazards(now);
  updateParticles(deltaTime);
  updateDayNight(deltaTime);
  unlockPortalIfReady();
  updatePortal();
  player.mana = Math.min(player.maxMana, player.mana + 0.035 * deltaTime);
  updateTorchAnim(deltaTime);
  const boss = GAME.enemies.find(e => e.type === 'boss');
  if (boss) updateBeruAnim(deltaTime, now, boss);
  updateCombo(deltaTime);
  updateOrbs();
  chooseAnim(now);
  updateAnim(deltaTime, now);
}

// Desenha elemento de paralaxe repetindo tile horizontalmente.
function drawParallaxLayer(color, stripeH, yStart, offsetX, alpha, tileW) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  const off = ((offsetX % tileW) + tileW) % tileW;
  for (let x = -tileW + off; x < canvas.width + tileW; x += tileW) {
    ctx.fillRect(x, yStart, tileW - 2, stripeH);
  }
  ctx.restore();
}

// Desenha fundo e elementos de cenário da fase com paralaxe.
function drawBackground() {
  const theme = PHASE_THEME[GAME.phase] || PHASE_THEME[1];
  const drewCustomBackground = false;
  // Gradiente de fundo baseado no tema da fase
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, theme.skyTop);
  g.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const gY = groundY();

  // Camada FAR: elementos muito distantes (montanhas/pilares grandes)
  const farColors = { 1: "rgba(20,40,20,0.18)", 2: "rgba(30,20,60,0.18)", 3: "rgba(10,30,50,0.18)", 4: "rgba(60,10,10,0.18)" };
  const farColor = farColors[GAME.phase] || farColors[1];
  drawParallaxLayer(farColor, 80, gY - 80, -PARALLAX.far, 0.9, 180);

  // Camada MID: estruturas de média distância
  const midColors = { 1: "rgba(15,35,15,0.28)", 2: "rgba(25,15,55,0.28)", 3: "rgba(8,25,45,0.28)", 4: "rgba(50,8,8,0.28)" };
  const midColor = midColors[GAME.phase] || midColors[1];
  drawParallaxLayer(midColor, 50, gY - 50, -PARALLAX.mid, 0.85, 110);

  // Camada NEAR: detalhes próximos ao chão
  const nearColors = { 1: "rgba(10,28,10,0.35)", 2: "rgba(20,10,45,0.35)", 3: "rgba(5,20,40,0.35)", 4: "rgba(40,5,5,0.35)" };
  const nearColor = nearColors[GAME.phase] || nearColors[1];
  drawParallaxLayer(nearColor, 28, gY - 28, -PARALLAX.near, 0.8, 70);

  if (!drewCustomBackground) {
    ctx.fillStyle = theme.fog;
    ctx.fillRect(0, 40, canvas.width, 130);
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, gY, canvas.width, canvas.height - gY);
  } else {
    ctx.fillStyle = "rgba(2, 6, 23, 0.22)";
    ctx.fillRect(0, gY, canvas.width, canvas.height - gY);
  }

  const pulse = 0.5 + Math.sin(performance.now() / 240) * 0.5;
  const SIDE_H = 10;
  const platforms = PHASE_PLATFORMS[GAME.phase] || PHASE_PLATFORMS[1];

  for (const plat of platforms) {
    const { x, y, width, height } = plat;

    // Superfície superior com gradiente de pedra
    const platG = ctx.createLinearGradient(x, y, x, y + height);
    platG.addColorStop(0, '#94a3b8');
    platG.addColorStop(0.3, theme.platform);
    platG.addColorStop(1, '#1e293b');
    ctx.fillStyle = platG;
    ctx.fillRect(x, y, width, height);

    // Detalhes de textura (linhas de pedra)
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 1;
    for (let tx = x + 20; tx < x + width - 10; tx += 20) {
      ctx.beginPath();
      ctx.moveTo(tx, y + 2);
      ctx.lineTo(tx, y + height - 2);
      ctx.stroke();
    }
    ctx.restore();

    // Face lateral inferior 3D
    ctx.save();
    const sideG = ctx.createLinearGradient(x, y + height, x, y + height + SIDE_H);
    sideG.addColorStop(0, '#334155');
    sideG.addColorStop(1, '#0f172a');
    ctx.fillStyle = sideG;
    ctx.beginPath();
    ctx.moveTo(x, y + height);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x + width + 4, y + height + SIDE_H);
    ctx.lineTo(x + 4, y + height + SIDE_H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Borda brilhante no topo
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${0.25 + pulse * 0.15})`;
    ctx.fillRect(x + 2, y, width - 4, 2);
    ctx.restore();

    // Glow colorido por fase
    ctx.save();
    ctx.globalAlpha = 0.3 + pulse * 0.2;
    ctx.strokeStyle = theme.platformAccent;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = theme.platformAccent;
    ctx.shadowBlur = 8 + pulse * 6;
    ctx.strokeRect(x, y, width, height);
    ctx.restore();
  }

  if (!drewCustomBackground) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.4)";
    for (let i = 0; i < 6; i += 1) {
      const x = 30 + i * 120;
      const h = 24 + ((i + GAME.phase) % 3) * 12;
      ctx.fillRect(x, gY - h, 18, h);
    }
  }

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "12px Arial";
  ctx.fillText(theme.name, 12, canvas.height - 38);
}

// Desenha sombra elíptica projetada no chão abaixo de uma entidade.
function drawGroundShadow(entityX, entityW, entityY, entityH, alpha = 0.38) {
  const gY = groundY();
  const distFromGround = Math.max(0, gY - (entityY + entityH));
  const shrink = Math.max(0.2, 1 - distFromGround / 180);
  const shadowW = entityW * 0.7 * shrink;
  const shadowH = 7 * shrink;
  const cx = entityX + entityW / 2;
  const fadeAlpha = alpha * shrink;
  ctx.save();
  ctx.globalAlpha = fadeAlpha;
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.beginPath();
  ctx.ellipse(cx, gY - 2, shadowW / 2, shadowH / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Desenha sprite com flip, squash/stretch e flash de habilidade.
function drawSpriteAnimated(image, cx, cy, w, h, flipX, scaleX, scaleY, flashColor, now) {
  ctx.save();
  ctx.translate(cx, cy);
  if (flipX) ctx.scale(-1, 1);
  ctx.scale(scaleX, scaleY);
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    if (flashColor) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = flashColor;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.restore();
}

// Renderiza personagem com animação de spritesheet.
function drawPlayer(now) {
  drawGroundShadow(player.x, player.width, player.y, player.height, 0.42);

  // Squash & stretch
  const inAir = !player.grounded;
  const scaleX = inAir ? 0.88 : (player.squashTimer > 0 ? 1.14 : 1.0);
  const scaleY = inAir ? 1.14 : (player.squashTimer > 0 ? 0.86 : 1.0);

  // Bob de caminhada
  const bobY = (player.grounded && (keys.left || keys.right))
    ? Math.sin(player.walkCycle) * 2.5 : 0;

  // Shake ao tomar dano
  const hitShakeX = (now < player.hitFlashUntil) ? (Math.random() * 6 - 3) : 0;

  // Flash de habilidade ou dano
  const flashColor = null;

  const flipX = player.facing < 0;

  const cx = player.x + player.width / 2 + hitShakeX;
  const cy = player.y + player.height / 2 + bobY;

  const usedSheet = drawJinwooFrame(cx, cy, scaleX, scaleY, flipX, flashColor);

  if (!usedSheet && sprites.protagonistFallback && sprites.protagonistFallback.complete && sprites.protagonistFallback.naturalWidth > 0) {
    drawSpriteAnimated(sprites.protagonistFallback, cx, cy, 60, 80, flipX, scaleX, scaleY, flashColor, now);
  }

  ctx.fillStyle = CONFIG.colors.light;
  ctx.font = "12px Arial";
  ctx.fillText("Jin-Woo", player.x + hitShakeX, player.y - 6 + bobY);
  if (isDashActive(now)) {
    const trailAlpha = 0.35 + Math.sin(now / 35) * 0.15;
    ctx.save();
    ctx.globalAlpha = trailAlpha;
    ctx.fillStyle = "#93c5fd";
    const trailX = player.facing > 0 ? player.x - 30 : player.x + player.width + 8;
    ctx.fillRect(trailX, player.y + 12, 28, player.height - 24);
    ctx.restore();
  }
  if (isShieldActive(now)) {
    const pulse = 0.55 + Math.sin(now / 70) * 0.25;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = CONFIG.colors.shield;
    ctx.shadowColor = CONFIG.colors.shield_glow;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(
      player.x + player.width / 2,
      player.y + player.height / 2,
      player.width / 2 + 14,
      player.height / 2 + 10,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();
  }
}


// Sistema de animação do Beru
const BERU_ANIMS = {
  idle:    { x:0,   y:64,  fw:128, fh:112, frames:6, fps:5,  loop:true  },
  walk:    { x:0,   y:238, fw:128, fh:84,  frames:6, fps:6,  loop:true  },
  run:     { x:768, y:238, fw:153, fh:84,  frames:5, fps:8,  loop:true  },
  damage:  { x:768, y:608, fw:153, fh:86,  frames:5, fps:8,  loop:false },
  death:   { x:0,   y:724, fw:384, fh:77,  frames:4, fps:5,  loop:false },
  enraged: { x:768, y:875, fw:153, fh:86,  frames:5, fps:8,  loop:true  },
};

const BERU_STATE = {
  current: 'idle',
  frame: 0,
  timer: 0,
  locked: false,
  lockUntil: 0,
  attackTimer: 0,
};

function updateBeruAnim(deltaTime, now, enemy) {
  if (!enemy) return;
  const hpRatio = enemy.hp / enemy.maxHp;
  const enraged = hpRatio <= 0.45;

  // Unlock
  if (BERU_STATE.locked && now >= BERU_STATE.lockUntil) {
    BERU_STATE.locked = false;
  }

  // Escolher animação baseada no estado
  if (!BERU_STATE.locked) {
    const dx = Math.abs(player.x - enemy.x);
    if (enraged) {
      BERU_STATE.current = dx < 150 ? 'enraged' : 'run';
    } else {
      BERU_STATE.current = dx < 300 ? 'walk' : 'idle';
    }
  }

  // Avançar frame
  const def = BERU_ANIMS[BERU_STATE.current] || BERU_ANIMS.idle;
  BERU_STATE.timer += deltaTime;
  const dur = 1000 / def.fps;
  if (BERU_STATE.timer >= dur) {
    BERU_STATE.timer -= dur;
    if (BERU_STATE.frame < def.frames - 1) {
      BERU_STATE.frame++;
    } else if (def.loop) {
      BERU_STATE.frame = 0;
    }
  }
}

function setBeruAnim(name, now) {
  const def = BERU_ANIMS[name];
  if (!def) return;
  BERU_STATE.current = name;
  BERU_STATE.frame = 0;
  BERU_STATE.timer = 0;
  BERU_STATE.locked = true;
  BERU_STATE.lockUntil = now + (def.frames / def.fps) * 1000;
}

function drawBeruSprite(enemy, now) {
  const sheet = sprites.beruSheet;
  if (!sheet || !sheet.complete || sheet.naturalWidth === 0) return false;

  const def = BERU_ANIMS[BERU_STATE.current] || BERU_ANIMS.idle;
  const frameIdx = Math.min(BERU_STATE.frame, def.frames - 1);
  const sx = def.x + frameIdx * def.fw;
  const sy = def.y;

  // Escalar para o tamanho do boss no jogo
  const scale = enemy.height / def.fh;
  const dw = Math.round(def.fw * scale);
  const dh = enemy.height;

  const hpRatio = enemy.hp / enemy.maxHp;
  const enraged = hpRatio <= 0.45;
  const facingLeft = (player.x + player.width / 2) < (enemy.x + enemy.width / 2);

  ctx.save();
  ctx.translate(enemy.x + enemy.width / 2, enemy.y + enemy.height / 2);
  if (facingLeft) ctx.scale(-1, 1);

  // Pulso de escala quando enraivecido
  if (enraged) {
    const pulse = 1 + Math.sin(now / 120) * 0.03;
    ctx.scale(pulse, pulse);
  }

  ctx.drawImage(sheet, sx, sy, def.fw, def.fh, -dw/2, -dh/2, dw, dh);

  // Flash vermelho quando enraivecido
  if (enraged) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(255,0,0,${0.12 + Math.sin(now/80)*0.08})`;
    ctx.fillRect(-dw/2, -dh/2, dw, dh);
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.restore();
  return true;
}

// Renderiza inimigos com flip de direção, pulso de enraivecimento e flash de dano.
function drawEnemies(now) {
  const spriteMap = { creature: sprites.creature, sentinel: sprites.sentinel, boss: sprites.boss };
  const enemyName = { creature: "Goblin", sentinel: "Mago", boss: "Beru" };
  for (const enemy of GAME.enemies) {
    const enemySprite = spriteMap[enemy.type] || sprites.bossFallback;
    const isCreature = enemy.type === "creature";
    const isSentinel = enemy.type === "sentinel";
    const isBoss = enemy.type === "boss";
    const renderW = isCreature ? enemy.width + 24 : isSentinel ? enemy.width + 28 : enemy.width + 24;
    const renderH = isCreature ? enemy.height + 24 : isSentinel ? enemy.height + 30 : enemy.height + 24;
    const renderX = isCreature ? enemy.x - 12 : isSentinel ? enemy.x - 14 : enemy.x - 12;
    const renderY = isCreature ? enemy.y - 34 : isSentinel ? enemy.y - 42 : enemy.y - 12;
    const barY = isCreature ? enemy.y - 24 : isSentinel ? enemy.y - 22 : enemy.y - 10;
    const labelY = isCreature ? enemy.y - 28 : isSentinel ? enemy.y - 26 : enemy.y - 14;

    drawGroundShadow(enemy.x, enemy.width, enemy.y, enemy.height, 0.32);

    // Flip: inimigos viram em direção ao jogador
    const facingLeft = (player.x + player.width / 2) < (enemy.x + enemy.width / 2);

    // Beru enraivecido: pulso de escala e flash vermelho
    const hpRatio = enemy.hp / enemy.maxHp;
    const enraged = isBoss && hpRatio <= 0.45;
    const bossScale = enraged ? 1 + Math.sin((now || performance.now()) / 120) * 0.04 : 1;
    const bossFlash = enraged ? `rgba(255,50,50,${0.15 + Math.sin((now || performance.now()) / 80) * 0.1})` : null;

    // Flash ao tomar dano
    const hitFlash = (enemy.hitFlashUntil && (now || performance.now()) < enemy.hitFlashUntil)
      ? 'rgba(255,255,255,0.7)' : bossFlash;

    const cx = renderX + renderW / 2;
    const cy = renderY + renderH / 2;
    const drewBeru = isBoss && drawBeruSprite(enemy, now);
    if (!drewBeru) {
      drawSpriteAnimated(enemySprite, cx, cy, renderW, renderH, facingLeft, bossScale, bossScale, hitFlash, now);
    }

    const lifeRatio = Math.max(0, enemy.hp / enemy.maxHp);
    ctx.fillStyle = CONFIG.colors.enemy_bar;
    ctx.fillRect(enemy.x, barY, enemy.width, 6);
    ctx.fillStyle = CONFIG.colors.hp;
    ctx.fillRect(enemy.x, barY, enemy.width * lifeRatio, 6);
    ctx.fillStyle = CONFIG.colors.text;
    ctx.font = "11px Arial";
    ctx.fillText(enemyName[enemy.type] || "Inimigo", enemy.x, labelY);
  }
}

// Desenha cristal estilo diamante com facetas e brilho.
function drawCrystalShape(cx, cy, w, h, color, glowColor, pulse, now) {
  ctx.save();
  ctx.translate(cx, cy);

  // Sombra no chão
  ctx.save();
  ctx.globalAlpha = 0.25 * pulse;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.55, w * 0.45, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Glow externo
  ctx.save();
  ctx.globalAlpha = 0.35 * pulse;
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 18;
  ctx.fillStyle = glowColor;
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.55, h * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Corpo do cristal (forma de diamante)
  const hw = w / 2, hh = h / 2;
  ctx.save();
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 10;

  // Face principal
  const bodyG = ctx.createLinearGradient(-hw, -hh, hw, hh);
  bodyG.addColorStop(0, 'rgba(255,255,255,0.9)');
  bodyG.addColorStop(0.25, color);
  bodyG.addColorStop(0.75, glowColor);
  bodyG.addColorStop(1, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = bodyG;
  ctx.beginPath();
  ctx.moveTo(0, -hh);        // topo
  ctx.lineTo(hw, 0);         // direita
  ctx.lineTo(0, hh);         // base
  ctx.lineTo(-hw, 0);        // esquerda
  ctx.closePath();
  ctx.fill();

  // Faceta superior esquerda
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(-hw * 0.5, -hh * 0.1);
  ctx.lineTo(-hw, 0);
  ctx.closePath();
  ctx.fill();

  // Faceta superior direita
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(hw * 0.5, -hh * 0.1);
  ctx.lineTo(hw, 0);
  ctx.closePath();
  ctx.fill();

  // Reflexo interno
  ctx.fillStyle = `rgba(255,255,255,${0.15 + pulse * 0.2})`;
  ctx.beginPath();
  ctx.moveTo(-hw * 0.2, -hh * 0.6);
  ctx.lineTo(hw * 0.1, -hh * 0.2);
  ctx.lineTo(-hw * 0.1, hh * 0.1);
  ctx.lineTo(-hw * 0.35, -hh * 0.2);
  ctx.closePath();
  ctx.fill();

  // Borda brilhante
  ctx.strokeStyle = `rgba(255,255,255,${0.4 + pulse * 0.3})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(hw, 0);
  ctx.lineTo(0, hh);
  ctx.lineTo(-hw, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Brilho no topo (estrela)
  if (pulse > 0.7) {
    const starAlpha = (pulse - 0.7) / 0.3;
    ctx.save();
    ctx.globalAlpha = starAlpha * 0.8;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 8;
    const ss = 3;
    ctx.beginPath();
    ctx.moveTo(0, -hh - ss); ctx.lineTo(0.8, -hh - 0.8);
    ctx.lineTo(ss, -hh); ctx.lineTo(0.8, -hh + 0.8);
    ctx.lineTo(0, -hh + ss); ctx.lineTo(-0.8, -hh + 0.8);
    ctx.lineTo(-ss, -hh); ctx.lineTo(-0.8, -hh - 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

// Renderiza cristais animados estilo diamante.
function drawCrystals(now) {
  for (const crystal of GAME.crystals) {
    if (crystal.collected) continue;

    const pulse = 0.5 + Math.sin(now / 220 + crystal.x * 0.01) * 0.5;
    const floatY = Math.sin(now / 600 + crystal.x * 0.02) * 4;

    const cx = crystal.x + crystal.width / 2;
    const cy = crystal.y + crystal.height / 2 + floatY;
    const w = crystal.width * 1.4;
    const h = crystal.height * 1.4;

    if (crystal.secret) {
      drawCrystalShape(cx, cy, w * 1.2, h * 1.2, '#f59e0b', '#fbbf24', pulse, now);
    } else {
      drawCrystalShape(cx, cy, w, h, '#60a5fa', '#93c5fd', pulse, now);
    }
  }
}

// Renderiza armadilhas do cenário.
function drawHazards() {
  for (const h of GAME.hazards) {
    ctx.fillStyle = CONFIG.colors.hazard;
    ctx.fillRect(h.x, h.y, h.width, h.height);
    ctx.fillStyle = CONFIG.colors.hazard_spikes;
    for (let x = h.x; x < h.x + h.width; x += 12)
      ctx.fillRect(x, h.y - 8, 6, 8);
  }
}

// Renderiza projéteis com glow e trilhas.
function drawProjectiles(now) {
  ctx.save();
  ctx.fillStyle = CONFIG.colors.projectile;
  ctx.shadowColor = CONFIG.colors.projectile_glow;
  ctx.shadowBlur = 8;
  for (const p of GAME.playerProjectiles) ctx.fillRect(p.x, p.y, p.width, p.height);
  ctx.restore();

  for (const p of GAME.enemyProjectiles) {
    const cx = p.x + p.width / 2;
    const cy = p.y + p.height / 2;
    const size = p.size || p.width;
    const trailStartX = (p.prevX ?? p.x) + p.width / 2;
    const trailStartY = (p.prevY ?? p.y) + p.height / 2;
    const flicker = 0.55 + Math.sin(now / 90 + cx * 0.02) * 0.25;

    ctx.save();
    ctx.strokeStyle = p.trailColor || CONFIG.colors.enemy_shot_trail;
    ctx.globalAlpha = 0.35 + flicker * 0.4;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(trailStartX, trailStartY);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.45 + flicker * 0.35;
    ctx.fillStyle = p.glowColor || CONFIG.colors.enemy_shot_glow;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.95, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.9;
    ctx.fillStyle = p.coreColor || CONFIG.colors.enemy_shot_core;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Renderiza partículas temporárias de impacto.
function drawParticles() {
  for (const p of GAME.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = p.glowColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Portal animado com efeito de energia giratória.
function drawPortal(now) {
  const p = GAME.portal;
  const cx = p.x + p.width / 2;
  const cy = p.y + p.height / 2;
  const rx = p.width / 2;
  const ry = p.height / 2;
  const t = now / 1000;
  const enabled = p.enabled;

  // Cores por fase
  const phaseColors = {
    1: { inner: '#a78bfa', outer: '#6d28d9', glow: '#7c3aed', ring: '#c4b5fd' },
    2: { inner: '#38bdf8', outer: '#0369a1', glow: '#0ea5e9', ring: '#7dd3fc' },
    3: { inner: '#34d399', outer: '#065f46', glow: '#10b981', ring: '#6ee7b7' },
    4: { inner: '#fb7185', outer: '#9f1239', glow: '#e11d48', ring: '#fda4af' },
  };
  const col = phaseColors[GAME.phase] || phaseColors[1];
  const alpha = enabled ? 1 : 0.45;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Sombra no chão
  ctx.save();
  ctx.globalAlpha = alpha * 0.3;
  const shadowG = ctx.createRadialGradient(cx, cy + ry * 0.9, 2, cx, cy + ry * 0.9, rx * 1.2);
  shadowG.addColorStop(0, 'rgba(0,0,0,0.6)');
  shadowG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadowG;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.9, rx * 1.2, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Glow externo pulsante
  const glowPulse = 0.5 + Math.sin(t * 2) * 0.3;
  // Glow externo simples
  ctx.save();
  ctx.globalAlpha = alpha * glowPulse * 0.4;
  ctx.shadowColor = col.glow;
  ctx.shadowBlur = 30;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.3, ry * 1.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = col.inner;
  ctx.fill();
  ctx.restore();

  // Fundo do portal (elipse escura com gradiente)
  const bgG = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
  bgG.addColorStop(0, enabled ? col.inner : '#1e1b4b');
  bgG.addColorStop(0.5, enabled ? col.outer : '#0f0f1a');
  bgG.addColorStop(1, '#050508');
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = bgG;
  ctx.fill();

  if (enabled) {
    // Espiral interna giratória
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 3; i++) {
      const angle = t * (2 + i * 0.5) + (i * Math.PI * 2 / 3);
      const x1 = Math.cos(angle) * rx * 0.6;
      const y1 = Math.sin(angle) * ry * 0.6;
      const spiralG = ctx.createLinearGradient(-x1, -y1, x1, y1);
      spiralG.addColorStop(0, 'rgba(255,255,255,0)');
      spiralG.addColorStop(0.5, col.ring);
      spiralG.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = spiralG;
      ctx.lineWidth = 3;
      ctx.shadowColor = col.ring;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(-x1, -y1);
      ctx.quadraticCurveTo(0, 0, x1, y1);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Partículas subindo
    for (let i = 0; i < 6; i++) {
      const pAngle = (t * 0.8 + i * Math.PI / 3) % (Math.PI * 2);
      const px2 = cx + Math.cos(pAngle) * rx * 0.5;
      const py2 = cy + Math.sin(pAngle) * ry * 0.5 - ((t * 40 + i * 20) % (ry * 2));
      const ps = 2.5 - (((t * 40 + i * 20) % (ry * 2)) / (ry * 2)) * 2;
      if (ps > 0) {
        ctx.save();
        ctx.globalAlpha = alpha * (1 - (t * 40 + i * 20) % (ry * 2) / (ry * 2));
        ctx.fillStyle = col.ring;
        ctx.shadowColor = col.ring;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(px2, py2, ps, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Anel externo animado
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * (enabled ? 1.2 : 0.3));
  const dashLen = enabled ? 12 : 8;
  ctx.setLineDash([dashLen, 6]);
  ctx.strokeStyle = col.ring;
  ctx.lineWidth = enabled ? 3 : 1.5;
  ctx.globalAlpha = alpha * (enabled ? 0.9 : 0.4);
  ctx.shadowColor = col.ring;
  ctx.shadowBlur = enabled ? 12 : 4;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 4, ry + 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Anel interno contra-rotativo
  if (enabled) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-t * 0.8);
    ctx.setLineDash([6, 10]);
    ctx.strokeStyle = col.inner;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.75, ry * 0.75, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  ctx.restore();

  // Label
  ctx.save();
  ctx.fillStyle = enabled ? col.ring : 'rgba(148,163,184,0.7)';
  ctx.font = `bold 11px Arial`;
  ctx.textAlign = 'center';
  ctx.shadowColor = enabled ? col.glow : 'transparent';
  ctx.shadowBlur = enabled ? 8 : 0;
  ctx.fillText(enabled ? '✦ Portal Ativo ✦' : 'Portal bloqueado', cx, p.y - 10);
  ctx.textAlign = 'left';
  ctx.restore();
}

// Monta caminho de retângulo arredondado.
function roundedRectPath(x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// Desenha painel estilizado da interface.
function drawFancyPanel(x, y, width, height, options = {}) {
  const {
    radius = 12,
    alpha = 0.9,
    stroke = "rgba(125, 211, 252, 0.45)",
    glow = "rgba(56, 189, 248, 0.22)",
    gradTop = "rgba(15, 23, 42, 0.86)",
    gradBottom = "rgba(2, 6, 23, 0.90)"
  } = options;

  ctx.save();
  const g = ctx.createLinearGradient(x, y, x, y + height);
  g.addColorStop(0, gradTop);
  g.addColorStop(1, gradBottom);

  ctx.globalAlpha = alpha;
  roundedRectPath(x, y, width, height, radius);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.shadowColor = glow;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;
  roundedRectPath(x + 0.8, y + 0.8, width - 1.6, height - 1.6, radius - 1.5);
  ctx.stroke();

  ctx.globalAlpha = Math.min(1, alpha + 0.06);
  roundedRectPath(x + 2, y + 2, width - 4, Math.max(6, height * 0.22), Math.max(4, radius - 4));
  ctx.fillStyle = "rgba(148, 163, 184, 0.10)";
  ctx.fill();
  ctx.restore();
}

// Escreve várias linhas de texto com espaçamento.
function drawTextLines(lines, x, startY, spacing) {
  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i], x, startY + i * spacing);
  }
}

// Desenha barra arredondada com preenchimento proporcional.
function drawRoundedBar(x, y, width, height, ratio, leftColor, rightColor) {
  roundedRectPath(x, y, width, height, 5);
  ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
  ctx.fill();

  const fillWidth = width * Math.max(0, Math.min(1, ratio));
  if (fillWidth <= 0) {
    return;
  }

  const gradient = ctx.createLinearGradient(x, y, x + width, y);
  gradient.addColorStop(0, leftColor);
  gradient.addColorStop(1, rightColor);
  roundedRectPath(x, y, fillWidth, height, 5);
  ctx.fillStyle = gradient;
  ctx.fill();
}

// HUD estilo souls — barras no canto sup esquerdo, cooldowns como ícones, boss bar na base.
function drawSoulsBar(x, y, w, h, ratio, color1, color2, label) {
  // Fundo escuro com borda
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  if (ratio > 0) {
    const g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, color1);
    g.addColorStop(1, color2);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w * Math.min(1, ratio), h);
    // Brilho no topo
    ctx.fillStyle = "rgba(255,255,255,0.15)";
    ctx.fillRect(x, y, w * Math.min(1, ratio), Math.ceil(h * 0.35));
  }
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  ctx.restore();
}

function drawCooldownSlot(x, y, size, ratio, key, color, label) {
  ctx.save();
  // Fundo
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(x, y, size, size);
  // Preenchimento de cooldown (escurece quando em CD)
  if (ratio < 1) {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(x, y + size * ratio, size, size * (1 - ratio));
  }
  ctx.strokeStyle = ratio >= 1 ? color : "rgba(100,100,100,0.6)";
  ctx.lineWidth = ratio >= 1 ? 2 : 1;
  ctx.shadowColor = ratio >= 1 ? color : "transparent";
  ctx.shadowBlur = ratio >= 1 ? 8 : 0;
  ctx.strokeRect(x, y, size, size);
  // Tecla
  ctx.fillStyle = ratio >= 1 ? "#fff" : "#666";
  ctx.font = "bold 11px Arial";
  ctx.textAlign = "center";
  ctx.fillText(key, x + size / 2, y + size / 2 + 4);
  ctx.restore();
}

// Desenha ícone de habilidade estilo gem
function drawHud(now) {
  const stats = crystalStats();
  const hpRatio   = Math.max(0, player.hp / player.maxHp);
  const manaRatio = Math.max(0, player.mana / player.maxMana);
  const xpRatio   = Math.max(0, GAME.xp / (GAME.level * 40));

  // ═══════════════════════════════════════════════
  // PAINEL SUPERIOR ESQUERDO — estilo Solo Leveling
  // ═══════════════════════════════════════════════
  const PX = 14, PY = 14;
  const BAR_W = 220, BAR_H = 12, BAR_GAP = 6;

  // Fundo semitransparente
  ctx.save();
  ctx.fillStyle = 'rgba(4,4,18,0.75)';
  ctx.beginPath();
  ctx.moveTo(PX, PY+10); ctx.lineTo(PX+10, PY);
  ctx.lineTo(PX+BAR_W+50, PY); ctx.lineTo(PX+BAR_W+50, PY+70);
  ctx.lineTo(PX, PY+70); ctx.closePath();
  ctx.fill();
  // Borda sutil
  ctx.strokeStyle = 'rgba(100,70,200,0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Badge de nível
  const LX = PX+8, LY = PY+8;
  ctx.save();
  ctx.fillStyle = 'rgba(80,40,160,0.9)';
  ctx.beginPath(); ctx.arc(LX+16, LY+16, 16, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Arial';
  ctx.textAlign = 'center';
  ctx.fillText(`${GAME.level}`, LX+16, LY+21);
  ctx.restore();

  // Barras
  const BX = PX+40;

  function drawBar(y, ratio, c1, c2, label, val) {
    // Fundo
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(BX, y, BAR_W, BAR_H);
    // Preenchimento
    if (ratio > 0) {
      const g = ctx.createLinearGradient(BX, y, BX+BAR_W, y);
      g.addColorStop(0, c1); g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.fillRect(BX, y, BAR_W * Math.min(1,ratio), BAR_H);
      // Brilho topo
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(BX, y, BAR_W * Math.min(1,ratio), BAR_H*0.35);
    }
    // Borda
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(BX, y, BAR_W, BAR_H);
    // Valor
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 9px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(val, BX+BAR_W, y+BAR_H-1);
    ctx.restore();
  }

  drawBar(PY+8,  hpRatio,   '#c0392b','#ff6b6b', 'HP', `${player.hp} / ${player.maxHp}`);
  drawBar(PY+26, manaRatio, '#1565c0','#5b9cf6', 'MP', `${Math.floor(player.mana)} / ${player.maxMana}`);
  drawBar(PY+44, xpRatio,   '#a16207','#fbbf24', 'XP', `${GAME.xp} / ${GAME.level*40}`);

  // Info
  ctx.save();
  ctx.fillStyle = 'rgba(160,160,180,0.7)';
  ctx.font = '9px Arial'; ctx.textAlign = 'left';
  ctx.fillText(`Fase ${GAME.phase}/${GAME.maxPhase}  ·  ${GAME.score}pts  ·  Itens ${stats.collected}/${stats.total}`, PX+4, PY+66);
  ctx.restore();

  // ═══════════════════════════════════════════════
  // BARRA DO BOSS — centro superior (fase 4)
  // ═══════════════════════════════════════════════
  const boss = GAME.enemies.find(e => e.type === 'boss');
  if (boss) {
    const bossRatio = boss.hp / boss.maxHp;
    const enraged = bossRatio <= 0.45;
    const BBW = 340, BBH = 16;
    const BBX = (canvas.width - BBW) / 2, BBY = 14;

    // Nome acima
    ctx.save();
    ctx.fillStyle = enraged ? '#fda4af' : '#e2c9ff';
    ctx.font = 'bold 11px Arial';
    ctx.textAlign = 'center';
    ctx.shadowColor = enraged ? '#f43f5e' : '#9d4edd';
    ctx.shadowBlur = 8;
    ctx.fillText('✦ BERU — REI FORMIGA ✦', canvas.width/2, BBY-2);
    ctx.restore();

    // Fundo da barra
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(BBX-1, BBY+4, BBW+2, BBH+2);

    // Preenchimento
    const bg = ctx.createLinearGradient(BBX, BBY+5, BBX+BBW, BBY+5);
    bg.addColorStop(0, enraged ? '#9f1239' : '#4c1d95');
    bg.addColorStop(0.5, enraged ? '#f43f5e' : '#7c3aed');
    bg.addColorStop(1, enraged ? '#fb7185' : '#a78bfa');
    ctx.fillStyle = bg;
    ctx.fillRect(BBX, BBY+5, BBW * Math.min(1,bossRatio), BBH);

    // Brilho
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(BBX, BBY+5, BBW * Math.min(1,bossRatio), BBH*0.35);

    // Borda
    ctx.strokeStyle = enraged ? '#f43f5e' : '#7c3aed';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = enraged ? '#f43f5e' : '#7c3aed';
    ctx.shadowBlur = 6;
    ctx.strokeRect(BBX, BBY+5, BBW, BBH);
    ctx.shadowBlur = 0;

    // Percentual
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.ceil(bossRatio*100)}%`, canvas.width/2, BBY+BBH-1);
    ctx.restore();
  }

  // ═══════════════════════════════════════════════
  // HABILIDADES — centro inferior estilo gem
  // ═══════════════════════════════════════════════
  const skills = [
    { key:'K', sprite: sprites.uiSkillK, cd: Math.min(1,(now-player.lastShotAt)/player.shootCooldown),    cdMs: player.shootCooldown,  color:'#f59e0b', glow:'#fbbf24' },
    { key:'X', sprite: sprites.uiSkillX, cd: Math.min(1,(now-player.lastShieldAt)/player.shieldCooldown), cdMs: player.shieldCooldown, color:'#06b6d4', glow:'#22d3ee' },
    { key:'C', sprite: sprites.uiSkillC, cd: Math.min(1,(now-player.lastDashAt)/player.dashCooldown),     cdMs: player.dashCooldown,   color:'#3b82f6', glow:'#60a5fa' },
    { key:'V', sprite: sprites.uiSkillV, cd: Math.min(1,(now-player.lastBurstAt)/player.burstCooldown),   cdMs: player.burstCooldown,  color:'#8b5cf6', glow:'#a78bfa' },
  ];

  const SZ = 44;
  const SGAP = 10;
  const totalW = skills.length * SZ + (skills.length-1) * SGAP;
  const SX0 = (canvas.width - totalW) / 2;
  const SY0 = canvas.height - SZ - 10;

  // Fundo da barra de skills
  ctx.save();
  ctx.fillStyle = 'rgba(2,2,14,0.7)';
  ctx.fillRect(SX0-14, SY0-8, totalW+28, SZ+16);
  ctx.strokeStyle = 'rgba(100,70,200,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(SX0-14, SY0-8, totalW+28, SZ+16);
  ctx.restore();

  skills.forEach((s, i) => {
    const sx = SX0 + i*(SZ+SGAP);
    const sy = SY0;
    const ready = s.cd >= 1;
    const cx2 = sx + SZ/2, cy2 = sy + SZ/2;

    // Sombra do ícone
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(cx2, sy+SZ+2, SZ*0.35, 4, 0, 0, Math.PI*2); ctx.fill();
    ctx.restore();

    // Ícone PNG
    if (s.sprite && s.sprite.complete && s.sprite.naturalWidth > 0) {
      ctx.save();
      ctx.globalAlpha = ready ? 1 : 0.45;
      ctx.drawImage(s.sprite, sx, sy, SZ, SZ);
      ctx.restore();
    } else {
      // Fallback octágono
      ctx.save();
      ctx.translate(cx2, cy2);
      const pts = Array.from({length:8},(_,j)=>{
        const a = Math.PI*2*j/8 - Math.PI/8;
        return [Math.cos(a)*SZ*0.46, Math.sin(a)*SZ*0.46];
      });
      ctx.beginPath(); pts.forEach(([x,y],j) => j?ctx.lineTo(x,y):ctx.moveTo(x,y)); ctx.closePath();
      ctx.fillStyle = ready ? `${s.color}33` : 'rgba(0,0,0,0.6)'; ctx.fill();
      ctx.strokeStyle = ready ? s.glow : '#444'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = ready ? '#fff' : '#666'; ctx.font = `bold ${SZ*0.28}px Arial`;
      ctx.textAlign = 'center'; ctx.fillText(s.key, 0, SZ*0.1);
      ctx.restore();
    }

    // Overlay de cooldown
    if (!ready) {
      const coverH = SZ * (1 - s.cd);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,10,0.65)';
      ctx.fillRect(sx, sy, SZ, coverH);
      const remaining = Math.ceil(s.cdMs * (1-s.cd) / 1000);
      ctx.fillStyle = '#fff'; ctx.font = `bold ${SZ*0.26}px Arial`;
      ctx.textAlign = 'center';
      ctx.shadowColor = s.color; ctx.shadowBlur = 4;
      ctx.fillText(`${remaining}s`, cx2, cy2+5);
      ctx.restore();
    } else {
      // Glow pulsante
      ctx.save();
      ctx.globalAlpha = 0.3 + Math.sin(now/350)*0.15;
      ctx.shadowColor = s.glow; ctx.shadowBlur = 14;
      ctx.strokeStyle = s.glow; ctx.lineWidth = 2;
      ctx.strokeRect(sx-1, sy-1, SZ+2, SZ+2);
      ctx.restore();
    }

    // Tecla label
    ctx.save();
    ctx.fillStyle = ready ? 'rgba(255,255,255,0.7)' : 'rgba(150,150,150,0.5)';
    ctx.font = `bold 9px Arial`; ctx.textAlign = 'center';
    ctx.fillText(s.key, cx2, sy+SZ+10);
    ctx.restore();
  });
}



// Renderiza mensagem contextual inferior.
function drawMessage() {
  if (!GAME.message) return;
  drawFancyPanel(150, canvas.height - 44, 420, 30, {
    radius: 10,
    stroke: "rgba(147, 197, 253, 0.55)",
    glow: "rgba(125, 211, 252, 0.26)",
    gradTop: "rgba(30, 41, 59, 0.86)",
    gradBottom: "rgba(15, 23, 42, 0.92)"
  });
  ctx.fillStyle = CONFIG.colors.hint;
  ctx.font = "14px Arial";
  ctx.textAlign = "center";
  ctx.fillText(GAME.message, canvas.width / 2, canvas.height - 24);
  ctx.textAlign = "left";
}

// Renderiza introdução e resumo dos controles.
function drawStoryOverlay() {
  if (GAME.storySeen) return;
  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 24px Arial";
  ctx.fillText("Jin-Woo e o Sistema das Dungeons", canvas.width / 2, 70);
  ctx.font = "15px Arial";
  ctx.fillStyle = CONFIG.colors.light;
  drawTextLines(
    [
      "Portais surgiram no mundo, liberando monstros perigosos.",
      "Jin-Woo despertou o Sistema e evolui a cada batalha.",
      "Yoo Jin-Ho e Cha Hae-In ajudam nas dungeons avançadas.",
      "Chegue ao fim e derrote Beru, o Rei Formiga."
    ],
    canvas.width / 2,
    120,
    25
  );
  ctx.fillStyle = CONFIG.colors.hint;
  drawTextLines(
    [
      "Enter: iniciar | R: reiniciar",
      "Controles: A/D mover, Espaço pular, K ataque, X especial, C impulso, V supremo"
    ],
    canvas.width / 2,
    225,
    25
  );
  ctx.textAlign = "left";
}

// Renderiza tela de vitória ou derrota.
function drawEndOverlay() {
  if (!GAME.win && !GAME.lose) return;
  ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.font = "bold 40px Arial";
  ctx.fillStyle = GAME.win ? "#86efac" : "#fca5a5";
  ctx.fillText(GAME.win ? "VITÓRIA" : "DERROTA", canvas.width / 2, 175);
  ctx.font = "20px Arial";
  ctx.fillStyle = CONFIG.colors.text;
  drawTextLines([`Pontuação final: ${GAME.score}`, "Pressione R para reiniciar"], canvas.width / 2, 215, 33);
  ctx.textAlign = "left";
}


// Renderiza iluminação dinâmica: dungeon escura com luz ao redor do jogador.
function drawLighting(now) {
  if (GAME.phase < 2) return; // Fase 1 mais clara
  const cx = player.x + player.width / 2;
  const cy = player.y + player.height / 2;
  const radius = 160 + Math.sin(now / 600) * 12;

  // Overlay escuro
  ctx.save();
  const overlay = ctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, radius * 1.4);
  overlay.addColorStop(0, "rgba(0,0,0,0)");
  overlay.addColorStop(0.55, "rgba(0,0,0,0.15)");
  overlay.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Halo de luz colorido por fase
  const haloColors = { 2: "rgba(167,139,250,0.06)", 3: "rgba(56,189,248,0.07)", 4: "rgba(239,68,68,0.08)" };
  const haloColor = haloColors[GAME.phase] || "rgba(255,255,255,0.05)";
  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  halo.addColorStop(0, haloColor);
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

// Renderiza flash vermelho ao receber dano.
function drawDamageFlash() {
  if (GAME.damageFlash <= 0) return;
  const alpha = Math.min(0.35, GAME.damageFlash / 420);
  ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

// Renderiza onda visual da habilidade suprema.
function drawBurstWave(now) {
  if (GAME.burstWaveUntil <= now) {
    return;
  }

  const total = 520;
  const remain = GAME.burstWaveUntil - now;
  const progress = Math.min(1, Math.max(0, 1 - remain / total));
  const radius = 24 + GAME.burstWaveMaxRadius * progress;
  const alpha = (1 - progress) * 0.55;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#fda4af";
  ctx.lineWidth = 8 - progress * 5;
  ctx.shadowColor = "#fb7185";
  ctx.shadowBlur = 26;
  ctx.beginPath();
  ctx.arc(GAME.burstWaveX, GAME.burstWaveY, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Loop de renderização por frame.
function draw(now) {
  const shake = getScreenShakeOffset();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(shake.x, shake.y);
  drawBackground();
  drawHazards();
  drawCrystals(now);
  drawPortal(now);
  drawEnemies(now);
  drawProjectiles(now);
  drawTilemap();
  drawParticles();
  drawOrbs(now);
  drawPlayer(now);
  drawLighting(now);
  drawBurstWave(now);
  ctx.restore();
  drawHud(now);
  drawCombo(now);
  drawMessage();
  drawDamageFlash();
  drawStoryOverlay();
  drawEndOverlay();
}

// Restaura variáveis para reiniciar a partida.
function restartGame() {
  Object.assign(GAME, { running: false, win: false, lose: false, score: 0, xp: 0, level: 1, damageFlash: 0, particles: [] });
  Object.assign(player, {
    hp: player.maxHp,
    mana: player.maxMana,
    fireDamage: 20,
    lastShotAt: 0,
    lastShieldAt: -99999,
    lastDashAt: -99999,
    lastBurstAt: -99999,
    shieldActiveUntil: 0,
    dashActiveUntil: 0,
    invulnerableUntil: 0
  });

  setPhase(1);
  PLAYER_ANIM.current = 'idle'; PLAYER_ANIM.frame = 0; PLAYER_ANIM.locked = false; PLAYER_ANIM.lockUntil = 0;
  setMessage("Pressione Enter para iniciar a jornada.", 999999);
}

// Mapa de teclas de movimento para o estado interno.
const MOVE_KEY_MAP = { KeyA: "left", KeyD: "right", Space: "jump" };
// Mapa de teclas de ação para habilidades.
const ACTION_BY_KEY = { k: shoot, x: useShield, c: useDash, v: useMonarchBurst };

// Trata teclas pressionadas (movimento e ações).
function handleKeyDown(event) {
  if (MOVE_KEY_MAP[event.code]) {
    keys[MOVE_KEY_MAP[event.code]] = true;
    event.preventDefault();
    return;
  }

  const now = performance.now();
  const action = ACTION_BY_KEY[event.key.toLowerCase()];
  if (action) {
    action(now);
  }

  if (event.key === "Enter") {
    GAME.storySeen = true;
    GAME.running = true;
    setMessage("Fase iniciada!", 1200);
  }

  if (event.key.toLowerCase() === "r") {
    GAME.storySeen = false;
    restartGame();
  }
}

// Trata teclas soltas de movimento.
function handleKeyUp(event) {
  if (MOVE_KEY_MAP[event.code]) {
    keys[MOVE_KEY_MAP[event.code]] = false;
  }
}

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", handleKeyUp);

// Loop principal que atualiza e desenha continuamente.
function gameLoop(currentTime) {
  const deltaTime = currentTime - GAME.lastTime;
  GAME.lastTime = currentTime;

  update(deltaTime, currentTime);
  draw(currentTime);

  requestAnimationFrame(gameLoop);
}

restartGame();
requestAnimationFrame(gameLoop);