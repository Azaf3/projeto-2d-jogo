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
const TOP_PLATFORM = { x: 300, y: 274, width: 140, height: 12 };

// Estado do paralaxe: offset acumulado por camada.
const PARALLAX = {
  far:  0,
  mid:  0,
  near: 0,
  lastPlayerX: 40
};


// Sistema de animação — sheet: 1536x1024
// Row 0 (y=66-212):  WALK  — 10 frames, step=139
// Row 1 (y=276-395): RUN   — 8 frames, step=140 | ATTACK — 2 frames grandes
// Row 2 (y=465-589): DASH  — 6 frames, step=261
// Row 3 (y=654-850): SHIELD+BURST — frames grandes
// Row 4 (y=876-979): DEATH — 1 frame longo
const SHEET_W = 1536;
const SHEET_H = 1024;

// Cada animação define seus frames com posição exata (x,y,w,h)
const ANIM_DEFS = {
  walk:   { frames: buildFrames(66, 212, 76, 139, 10, 110),   fps: 12, loop: true  },
  run:    { frames: buildFrames(276,395, 79, 140,  8, 110),   fps: 16, loop: true  },
  attack: { frames: buildFrames(276,395, 973,162,  2, 160),   fps: 12, loop: false },
  dash:   { frames: buildFrames(465,589, 119,261,  6, 200),   fps: 16, loop: false },
  shield: { frames: [
    {x:53,  y:654, w:117, h:196},
    {x:174, y:654, w:116, h:196},
    {x:294, y:654, w:280, h:196},
    {x:767, y:654, w:280, h:196},
  ], fps: 10, loop: false },
  burst:  { frames: [
    {x:294, y:654, w:280, h:196},
    {x:767, y:654, w:300, h:196},
    {x:1132,y:654, w:200, h:196},
    {x:1132,y:654, w:370, h:196},
  ], fps: 10, loop: false },
  death:  { frames: [{x:94, y:876, w:764, h:103}], fps: 8, loop: false },
  idle:   { frames: buildFrames(66, 212, 76, 139, 4, 110),    fps: 6,  loop: true  },
};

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
  if (!player.grounded && player.vy < 0) { setAnim('jump', now); return; }
  if (!player.grounded && player.vy >= 0) { setAnim('fall', now); return; }
  if (isDashActive(now)) { setAnim('run', now); return; }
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
  protagonistPhase1: loadSprite("assets/images/sungj-nv1.png"),
  protagonistPhase2: loadSprite("assets/images/sungj-nv2.png"),
  protagonistPhase3: loadSprite("assets/images/sungj-nv3.png"),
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
  jinwooSheet: loadSprite("assets/images/jinwoo-sheet.png")
};

// Carrega imagem com cache-buster para evitar sprite antigo.
function loadSprite(src) {
  const image = new Image();
  const queryJoin = src.includes("?") ? "&" : "?";
  image.src = `${src}${queryJoin}v=${ASSET_CACHE_BUSTER}`;
  return image;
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
  portal: { x: 610, y: 280, width: 86, height: 110, enabled: false },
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
  speed: 3.4,
  jumpForce: 10.8,
  gravity: 0.48,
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
  creature: { width: 84, height: 84, maxHp: 65, speed: 1.4, damage: 10, dir: () => (Math.random() > 0.5 ? 1 : -1), shotCooldown: 0, color: "#b91c1c" },
  sentinel: { width: 62, height: 96, maxHp: 95, speed: 0.75, damage: 13, dir: () => (Math.random() > 0.5 ? 1 : -1), shotCooldown: 1600, lastShotAt: 0, color: "#7c3aed" },
  boss: { width: 130, height: 130, maxHp: 780, speed: 1.6, damage: 20, dir: -1, shotCooldown: 900, lastShotAt: 0, color: "#111827" }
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
  1: { crystals: [[180, 340], [350, 340], [560, 340, true]], enemies: [["creature", 220, 356], ["creature", 560, 356]], message: "Dungeon 1 - Caverna: derrote os gobilins e avance.", messageTimer: 2600 },
  2: { crystals: [[160, 340], [430, 300], [620, 340]], hazards: [[250, 390, 80, 15], [360, 390, 80, 15], [500, 390, 70, 15]], enemies: [["creature", 170, 356], ["sentinel", 500, 346]], message: "Dungeon 2 - Ruinas: elites guardam os portais.", messageTimer: 2600 },
  3: { crystals: [[120, 340], [355, 260], [620, 340, true]], hazards: [[220, 390, 100, 15], [420, 390, 120, 15]], enemies: [["creature", 140, 356], ["sentinel", 390, 346], ["sentinel", 590, 346]], message: "Dungeon 3 - Abismo: sobrevivencia total.", messageTimer: 3000 },
  4: { enemies: [["boss", 540, 300], ["creature", 240, 356]], hazards: [[170, 390, 160, 15], [400, 390, 140, 15]], message: "Dungeon Final: Beru apareceu no ninho.", messageTimer: 3200 }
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

// Altura do chão jogável.
const groundY = () => canvas.height - 30;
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
  Object.assign(player, { x: 30, y: groundY() - player.height, vx: 0, vy: 0 });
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
  player.hitFlashUntil = now + 200;
  setAnimLocked('hit', now);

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
  player.abilityFlash = { color: 'rgba(253,230,138,0.55)', until: now + 120 };
  setAnimLocked('attack', now);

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
  player.abilityFlash = { color: 'rgba(165,243,252,0.6)', until: now + 200 };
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
  player.abilityFlash = { color: 'rgba(147,197,253,0.55)', until: now + 180 };
  setAnimLocked('dash', now);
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
  player.abilityFlash = { color: 'rgba(253,164,175,0.7)', until: now + 300 };
  setAnimLocked('burst', now);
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
    speed = player.speed * 2.7;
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

  if (
    player.vy >= 0 &&
    player.x + player.width > TOP_PLATFORM.x &&
    player.x < TOP_PLATFORM.x + TOP_PLATFORM.width &&
    player.y + player.height <= TOP_PLATFORM.y + 18 &&
    player.y + player.height >= TOP_PLATFORM.y
  ) {
    player.y = TOP_PLATFORM.y - player.height;
    player.vy = 0;
    player.grounded = true;
  }
}

// Move projéteis do jogador e aplica dano.
function updatePlayerProjectiles() {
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
        hit = true;

        if (enemy.hp <= 0) {
          GAME.enemies.splice(j, 1);
          rewardEnemyDefeat(enemy);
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
    damage: beruEnraged ? Math.ceil(enemy.damage * 1.3) : enemy.damage,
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
      const beruSpeed = enemy.speed * (beruEnraged ? 1.55 : 1) * aggressionMultiplier;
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
  updatePlayerProjectiles();
  updateEnemyProjectiles(now);
  updateEnemies(now);
  updateCrystals();
  updateHazards(now);
  updateParticles(deltaTime);
  updateDayNight(deltaTime);
  unlockPortalIfReady();
  updatePortal();
  player.mana = Math.min(player.maxMana, player.mana + 0.035 * deltaTime);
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
  const customBgSpriteByPhase = {
    1: sprites.backgroundPhase1,
    2: sprites.backgroundPhase2,
    3: sprites.backgroundPhase3,
    [GAME.maxPhase]: sprites.backgroundFinal
  };
  const customBgSprite = customBgSpriteByPhase[GAME.phase] || null;
  const drewCustomBackground = customBgSprite ? drawSprite(customBgSprite, 0, 0, canvas.width, canvas.height) : false;
  const bgSprite = GAME.phase >= 3 || GAME.nightMode ? sprites.backgroundNight : sprites.backgroundDay;
  const theme = PHASE_THEME[GAME.phase] || PHASE_THEME[1];
  if (!drewCustomBackground && !drawSprite(bgSprite, 0, 0, canvas.width, canvas.height)) {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, theme.skyTop);
    g.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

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

  // Plataforma com face lateral (efeito 3D).
  const SIDE_H = 8;
  const platformGradient = ctx.createLinearGradient(
    TOP_PLATFORM.x, TOP_PLATFORM.y,
    TOP_PLATFORM.x + TOP_PLATFORM.width, TOP_PLATFORM.y + TOP_PLATFORM.height
  );
  platformGradient.addColorStop(0, theme.platform);
  platformGradient.addColorStop(1, "#94a3b8");
  ctx.fillStyle = platformGradient;
  ctx.fillRect(TOP_PLATFORM.x, TOP_PLATFORM.y, TOP_PLATFORM.width, TOP_PLATFORM.height);

  // Face lateral inferior (profundidade 3D)
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.moveTo(TOP_PLATFORM.x, TOP_PLATFORM.y + TOP_PLATFORM.height);
  ctx.lineTo(TOP_PLATFORM.x + TOP_PLATFORM.width, TOP_PLATFORM.y + TOP_PLATFORM.height);
  ctx.lineTo(TOP_PLATFORM.x + TOP_PLATFORM.width + 4, TOP_PLATFORM.y + TOP_PLATFORM.height + SIDE_H);
  ctx.lineTo(TOP_PLATFORM.x + 4, TOP_PLATFORM.y + TOP_PLATFORM.height + SIDE_H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = theme.platformAccent;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.45 + pulse * 0.4;
  ctx.shadowColor = theme.platformAccent;
  ctx.shadowBlur = 12 + pulse * 10;
  ctx.strokeRect(TOP_PLATFORM.x - 1, TOP_PLATFORM.y - 1, TOP_PLATFORM.width + 2, TOP_PLATFORM.height + 2);
  ctx.restore();

  ctx.fillStyle = `rgba(255, 255, 255, ${0.16 + pulse * 0.2})`;
  ctx.fillRect(TOP_PLATFORM.x + 2, TOP_PLATFORM.y + 1, TOP_PLATFORM.width - 4, 2);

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
  }
  if (flashColor) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = flashColor;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalCompositeOperation = 'source-over';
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
  let flashColor = null;
  if (now < player.hitFlashUntil) flashColor = 'rgba(255,80,80,0.65)';
  else if (player.abilityFlash && now < player.abilityFlash.until) flashColor = player.abilityFlash.color;

  const flipX = player.facing < 0;

  const cx = player.x + player.width / 2 + hitShakeX;
  const cy = player.y + bobY;

  const usedSheet = drawJinwooFrame(cx, cy, scaleX, scaleY, flipX, flashColor);

  if (!usedSheet) {
    // Fallback: sprite antigo centralizado
    const isPhase1 = GAME.phase === 1;
    const isPhase2 = GAME.phase === 2;
    const spr = isPhase1 ? sprites.protagonistPhase1 : isPhase2 ? sprites.protagonistPhase2 : sprites.protagonistPhase3;
    drawSpriteAnimated(spr, cx, cy, 108, 122, flipX, scaleX, scaleY, flashColor, now);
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
    drawSpriteAnimated(enemySprite, cx, cy, renderW, renderH, facingLeft, bossScale, bossScale, hitFlash, now);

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

// Renderiza cristais com brilho pulsante.
function drawCrystals(now) {
  for (const crystal of GAME.crystals) {
    if (crystal.collected) {
      continue;
    }

    const pulse = 0.5 + Math.sin(now / 220) * 0.5;
    ctx.globalAlpha = 0.65 + pulse * 0.35;
    const crystalSprite = crystal.secret ? sprites.crystalSecret : sprites.crystal;
    const drewSprite = drawSprite(crystalSprite, crystal.x, crystal.y, crystal.width, crystal.height);

    if (!drewSprite) {
      ctx.fillStyle = crystal.color;
      ctx.fillRect(crystal.x, crystal.y, crystal.width, crystal.height);
    }
    ctx.globalAlpha = 1;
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

// Renderiza portal bloqueado/ativo.
function drawPortal(now) {
  const p = GAME.portal;
  const portalSprite = GAME.phase === 2 ? sprites.portalPhase2 : GAME.phase >= 3 ? sprites.portalPhase3 : sprites.portal;
  if (!drawSprite(portalSprite, p.x, p.y, p.width, p.height)) {
    ctx.fillStyle = p.enabled ? CONFIG.colors.portal_on : CONFIG.colors.portal_off;
    ctx.fillRect(p.x, p.y, p.width, p.height);
  } else if (!p.enabled) {
    ctx.fillStyle = "rgba(71, 85, 105, 0.45)";
    ctx.fillRect(p.x, p.y, p.width, p.height);
  }
  if (p.enabled) {
    const alpha = Math.sin(now / 190) * 0.4 + 0.6;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = CONFIG.colors.portal_text;
    ctx.lineWidth = 3;
    ctx.strokeRect(p.x - 4, p.y - 4, p.width + 8, p.height + 8);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = CONFIG.colors.text;
  ctx.font = "12px Arial";
  ctx.fillText(p.enabled ? "Portal ativo" : "Portal bloqueado", p.x - 16, p.y - 8);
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

// Renderiza HUD de status, cooldown e inventário.
function drawHud(now) {
  const stats = crystalStats();
  drawFancyPanel(10, 10, 290, 128, {
    radius: 13,
    stroke: "rgba(125, 211, 252, 0.50)",
    glow: "rgba(56, 189, 248, 0.24)"
  });
  ctx.fillStyle = CONFIG.colors.text;
  ctx.font = "13px Arial";
  drawTextLines(
    [
      `Fase: ${GAME.phase}/${GAME.maxPhase}`,
      `Nível: ${GAME.level}  XP: ${GAME.xp}/${GAME.level * 40}`,
      `Pontos: ${GAME.score}`,
      `Itens: ${stats.collected}/${stats.total}`
    ],
    18,
    28,
    18
  );

  const hpRatio = Math.max(0, player.hp / player.maxHp);
  const manaRatio = Math.max(0, player.mana / player.maxMana);
  drawRoundedBar(18, 92, 116, 10, hpRatio, "#ef4444", "#f97316");
  drawRoundedBar(18, 108, 116, 10, manaRatio, "#38bdf8", "#2563eb");

  const shieldCd = Math.max(0, Math.ceil((player.shieldCooldown - (now - player.lastShieldAt)) / 1000));
  const dashCd = Math.max(0, Math.ceil((player.dashCooldown - (now - player.lastDashAt)) / 1000));
  const burstCd = Math.max(0, Math.ceil((player.burstCooldown - (now - player.lastBurstAt)) / 1000));
  ctx.fillStyle = CONFIG.colors.subtext;
  ctx.font = "12px Arial";
  drawTextLines(
    [
      `Escudo(X): ${shieldCd === 0 ? "pronto" : `${shieldCd}s`}`,
      `Impulso(C): ${dashCd === 0 ? "pronto" : `${dashCd}s`}`,
      `Supremo(V): ${burstCd === 0 ? "pronto" : `${burstCd}s`}`
    ],
    150,
    98,
    16
  );

  const px = canvas.width - 176, py = 10;
  drawFancyPanel(px, py, 166, 112, {
    radius: 13,
    stroke: "rgba(196, 181, 253, 0.55)",
    glow: "rgba(167, 139, 250, 0.26)",
    gradTop: "rgba(30, 27, 75, 0.82)",
    gradBottom: "rgba(15, 23, 42, 0.90)"
  });
  ctx.fillStyle = CONFIG.colors.text;
  ctx.font = "13px Arial";
  ctx.fillText("Itens", px + 10, py + 20);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(px + 10, py + 28, 24, 24);
  ctx.fillRect(px + 10, py + 64, 24, 24);
  if (!drawSprite(sprites.crystal, px + 13, py + 31, 18, 18)) {
    ctx.fillStyle = CONFIG.colors.player;
    ctx.fillRect(px + 16, py + 34, 12, 12);
  }
  if (!drawSprite(sprites.crystalSecret, px + 13, py + 67, 18, 18)) {
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(px + 16, py + 70, 12, 12);
  }
  ctx.fillStyle = CONFIG.colors.subtext;
  ctx.font = "12px Arial";
  drawTextLines(
    [
      `Comum: ${stats.normalCollected}/${stats.normalTotal}`,
      `Raro: ${stats.secretCollected}/${stats.secretTotal}`
    ],
    px + 42,
    py + 46,
    36
  );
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
  drawParticles();
  drawPlayer(now);
  drawBurstWave(now);
  ctx.restore();
  drawHud(now);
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