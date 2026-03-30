const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const keys = {
  left: false,
  right: false,
  jump: false
};

const sprites = {
  backgroundDay: loadSprite("assets/images/bg_day.svg"),
  backgroundNight: loadSprite("assets/images/bg_night.svg"),
  lucio: loadSprite("assets/images/lucio.svg"),
  creature: loadSprite("assets/images/enemy_creature.svg"),
  sentinel: loadSprite("assets/images/enemy_sentinel.svg"),
  boss: loadSprite("assets/images/enemy_boss.svg"),
  crystal: loadSprite("assets/images/crystal.svg"),
  crystalSecret: loadSprite("assets/images/crystal_secret.svg"),
  portal: loadSprite("assets/images/portal.svg")
};

function loadSprite(src) {
  const image = new Image();
  image.src = src;
  return image;
}

function drawSprite(image, x, y, width, height) {
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, x, y, width, height);
    return true;
  }

  return false;
}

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
  enemies: [],
  crystals: [],
  hazards: [],
  portal: { x: 640, y: 320, width: 54, height: 70, enabled: false },
  nightMode: false,
  nightTimer: 0,
  dayNightInterval: 8000,
  lastTime: performance.now(),
  damageFlash: 0,
  win: false,
  lose: false
};

const player = {
  x: 40,
  y: 330,
  width: 34,
  height: 42,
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
  invulnerableUntil: 0
};

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function setMessage(text, duration = 1800) {
  GAME.message = text;
  GAME.messageTimer = duration;
}

const ENEMY_TEMPLATES = {
  creature: {
    width: 34,
    height: 34,
    maxHp: 55,
    speed: 1.1,
    damage: 9,
    dir: () => (Math.random() > 0.5 ? 1 : -1),
    shotCooldown: 0,
    color: "#b91c1c"
  },
  sentinel: {
    width: 30,
    height: 44,
    maxHp: 75,
    speed: 0,
    damage: 11,
    dir: 0,
    shotCooldown: 2200,
    lastShotAt: 0,
    color: "#7c3aed"
  },
  boss: {
    width: 90,
    height: 90,
    maxHp: 340,
    speed: 1.35,
    damage: 16,
    dir: -1,
    shotCooldown: 1200,
    lastShotAt: 0,
    color: "#111827"
  }
};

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
    portal_on: "#a78bfa",
    portal_off: "#475569",
    portal_text: "#ddd6fe"
  }
};

const PHASE_CONFIG = {
  1: { crystals: [[250, 340], [420, 340], [560, 340, true]], enemies: [["creature", 520, 356]], message: "Fase 1: colete os cristais e entre no portal.", messageTimer: 2600 },
  2: { crystals: [[190, 340], [430, 300], [580, 340]], hazards: [[280, 390, 80, 15], [360, 390, 80, 15]], enemies: [["creature", 260, 356], ["creature", 580, 356]], message: "Fase 2: inimigos e espinhos surgiram.", messageTimer: 2600 },
  3: { crystals: [[150, 340], [355, 260], [620, 340, true]], hazards: [[300, 390, 120, 15]], enemies: [["creature", 180, 356], ["sentinel", 510, 346]], message: "Fase 3: sentinelas e ciclo dia/noite.", messageTimer: 3000 },
  4: { enemies: [["boss", 540, 300]], hazards: [[200, 390, 150, 15], [400, 390, 120, 15]], message: "Fase Final: derrote o Feiticeiro Sombrio.", messageTimer: 3200 }
};

function gainXp(value) {
  GAME.xp += value;
  const targetXp = GAME.level * 40;
  if (GAME.xp >= targetXp) {
    GAME.xp -= targetXp;
    GAME.level += 1;
    player.fireDamage += 4;
    player.maxMana += 5;
    player.mana = Math.min(player.maxMana, player.mana + 20);
    setMessage(`Nível ${GAME.level}! Magia fortalecida.`, 1700);
  }
}

function createEnemy(type, x, y) {
  const enemyType = ENEMY_TEMPLATES[type] ? type : "boss";
  const template = ENEMY_TEMPLATES[enemyType];
  const dir = typeof template.dir === "function" ? template.dir() : template.dir;

  return {
    type: enemyType,
    x,
    y,
    ...template,
    dir,
    hp: template.maxHp
  };
}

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

function createHazard(x, y, w, h) {
  return { x, y, width: w, height: h, damage: 12 };
}

const groundY = () => canvas.height - 30;
const isShieldActive = (now) => now < player.shieldActiveUntil;
const isDashActive = (now) => now < player.dashActiveUntil;

function setPhase(phaseNumber) {
  GAME.phase = phaseNumber;
  GAME.playerProjectiles = [];
  GAME.enemyProjectiles = [];
  GAME.enemies = [];
  GAME.crystals = [];
  GAME.hazards = [];
  GAME.portal.enabled = false;
  GAME.nightMode = false;
  GAME.nightTimer = 0;

  player.x = 30;
  player.y = 330;
  player.vx = 0;
  player.vy = 0;

  const config = PHASE_CONFIG[phaseNumber] || PHASE_CONFIG[4];

  GAME.crystals = (config.crystals || []).map(([x, y, secret]) => createCrystal(x, y, secret));
  GAME.hazards = (config.hazards || []).map(([x, y, w, h]) => createHazard(x, y, w, h));
  GAME.enemies = (config.enemies || []).map(([type, x, y]) => createEnemy(type, x, y));
  GAME.message = config.message;
  GAME.messageTimer = config.messageTimer;
}

function totalCrystals() {
  return GAME.crystals.length;
}

function collectedCrystals() {
  return GAME.crystals.filter((crystal) => crystal.collected).length;
}

function crystalInventory() {
  return GAME.crystals.reduce(
    (inventory, crystal) => {
      const keyPrefix = crystal.secret ? "secret" : "normal";
      inventory[`${keyPrefix}Total`] += 1;
      if (crystal.collected) {
        inventory[`${keyPrefix}Collected`] += 1;
      }
      return inventory;
    },
    { normalTotal: 0, normalCollected: 0, secretTotal: 0, secretCollected: 0 }
  );
}

function allCrystalsCollected() {
  return totalCrystals() > 0 && collectedCrystals() === totalCrystals();
}

function unlockPortalIfReady() {
  if (GAME.phase === 4) {
    if (GAME.enemies.length === 0) {
      GAME.win = true;
      GAME.running = false;
      setMessage("Vitória! A maldição foi quebrada.", 999999);
    }
    return;
  }

  if (allCrystalsCollected() && GAME.enemies.length === 0) {
    GAME.portal.enabled = true;
  }
}

function applyDamageToPlayer(amount, now) {
  if (now < player.invulnerableUntil) {
    return;
  }

  const damage = isShieldActive(now) ? Math.ceil(amount * 0.3) : amount;
  player.hp -= damage;
  player.invulnerableUntil = now + 700;
  GAME.damageFlash = 160;

  if (player.hp <= 0) {
    player.hp = 0;
    GAME.lose = true;
    GAME.running = false;
    setMessage("Lúcio foi derrotado. Pressione R para tentar novamente.", 999999);
  }
}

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

function shoot(now) {
  if (!canUseAbility(now, player.lastShotAt, player.shootCooldown, player.shootCost, "Mana insuficiente para magia de fogo.")) {
    return;
  }

  player.lastShotAt = now;
  player.mana -= player.shootCost;

  GAME.playerProjectiles.push({
    x: player.facing > 0 ? player.x + player.width : player.x - 12,
    y: player.y + 12,
    width: 12,
    height: 8,
    speed: 5.8 * player.facing,
    damage: player.fireDamage
  });
}

function useShield(now) {
  if (!canUseAbility(now, player.lastShieldAt, player.shieldCooldown, player.shieldCost, "Mana insuficiente para escudo.")) {
    return;
  }

  player.lastShieldAt = now;
  player.mana -= player.shieldCost;
  player.shieldActiveUntil = now + 2000;
  setMessage("Escudo arcano ativo!", 1200);
}

function useDash(now) {
  if (!canUseAbility(now, player.lastDashAt, player.dashCooldown, player.dashCost, "Mana insuficiente para impulso etéreo.")) {
    return;
  }

  player.lastDashAt = now;
  player.mana -= player.dashCost;
  player.dashActiveUntil = now + 180;
}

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

  const topPlatform = { x: 300, y: 290, width: 140, height: 12 };
  if (
    player.vy >= 0 &&
    player.x + player.width > topPlatform.x &&
    player.x < topPlatform.x + topPlatform.width &&
    player.y + player.height <= topPlatform.y + 18 &&
    player.y + player.height >= topPlatform.y
  ) {
    player.y = topPlatform.y - player.height;
    player.vy = 0;
    player.grounded = true;
  }
}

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
        enemy.hp -= projectile.damage;
        hit = true;

        if (enemy.hp <= 0) {
          GAME.enemies.splice(j, 1);
          GAME.score += enemy.type === "boss" ? 500 : enemy.type === "sentinel" ? 140 : 90;
          gainXp(enemy.type === "boss" ? 60 : 22);
        }
        break;
      }
    }

    if (hit) {
      GAME.playerProjectiles.splice(i, 1);
    }
  }
}

function updateEnemyProjectiles(now) {
  for (let i = GAME.enemyProjectiles.length - 1; i >= 0; i -= 1) {
    const projectile = GAME.enemyProjectiles[i];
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
      applyDamageToPlayer(projectile.damage, now);
      GAME.enemyProjectiles.splice(i, 1);
    }
  }
}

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

  const speed = enemy.type === "boss" ? 3.2 : 2.6;
  GAME.enemyProjectiles.push({
    x: enemy.x + enemy.width / 2,
    y: enemy.y + enemy.height / 2,
    width: 10,
    height: 10,
    vx: (dx / len) * speed,
    vy: (dy / len) * speed,
    damage: enemy.damage,
    color: enemy.type === "boss" ? "#111827" : "#8b5cf6"
  });
}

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

    if (enemy.type === "boss") {
      const targetX = player.x + player.width / 2;
      if (targetX < enemy.x) {
        enemy.x -= enemy.speed * aggressionMultiplier;
      } else {
        enemy.x += enemy.speed * aggressionMultiplier;
      }

      enemy.x = Math.max(80, Math.min(canvas.width - enemy.width - 40, enemy.x));
    }

    enemyShoot(enemy, now);

    if (rectsOverlap(enemy, player)) {
      applyDamageToPlayer(Math.ceil(enemy.damage * aggressionMultiplier), now);
    }
  }
}

function updateCrystals() {
  for (const crystal of GAME.crystals) {
    if (!crystal.collected && rectsOverlap(player, crystal)) {
      crystal.collected = true;
      GAME.score += crystal.secret ? 180 : 100;
      gainXp(crystal.secret ? 18 : 10);
      setMessage(crystal.secret ? "Cristal secreto encontrado!" : "Cristal coletado!", 1200);
    }
  }
}

function updateHazards(now) {
  for (const hazard of GAME.hazards) {
    if (rectsOverlap(player, hazard)) {
      applyDamageToPlayer(hazard.damage, now);
    }
  }
}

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

function updateTimer(val, dt) {
  return Math.max(0, val - dt);
}

function update(deltaTime, now) {
  GAME.messageTimer = updateTimer(GAME.messageTimer, deltaTime);
  GAME.damageFlash = updateTimer(GAME.damageFlash, deltaTime);
  if (!GAME.messageTimer) GAME.message = "";

  if (!GAME.running) return;

  updatePlayer(now);
  updatePlayerProjectiles();
  updateEnemyProjectiles(now);
  updateEnemies(now);
  updateCrystals();
  updateHazards(now);
  updateDayNight(deltaTime);
  unlockPortalIfReady();
  updatePortal();
  player.mana = Math.min(player.maxMana, player.mana + 0.035 * deltaTime);
}

function drawBackground() {
  const bgSprite = GAME.nightMode ? sprites.backgroundNight : sprites.backgroundDay;
  if (!drawSprite(bgSprite, 0, 0, canvas.width, canvas.height)) {
    const [skyTop, skyBot] = GAME.nightMode ? ["#0f172a", "#1e1b4b"] : ["#1d4ed8", "#22d3ee"];
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, skyTop);
    g.addColorStop(1, skyBot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const gY = groundY();
  ctx.fillStyle = GAME.nightMode ? "#0b1120" : "#14532d";
  ctx.fillRect(0, gY, canvas.width, canvas.height - gY);
  ctx.fillStyle = GAME.nightMode ? "#1f2937" : "#166534";
  ctx.fillRect(300, 290, 140, 12);
}

function drawPlayer(now) {
  if (!drawSprite(sprites.lucio, player.x, player.y, player.width, player.height)) {
    ctx.fillStyle = isShieldActive(now) ? CONFIG.colors.shield_glow : CONFIG.colors.player;
    ctx.fillRect(player.x, player.y, player.width, player.height);
  }
  ctx.fillStyle = CONFIG.colors.light;
  ctx.font = "12px Arial";
  ctx.fillText("Lúcio", player.x - 1, player.y - 6);
  if (isShieldActive(now)) {
    ctx.strokeStyle = CONFIG.colors.shield;
    ctx.lineWidth = 2;
    ctx.strokeRect(player.x - 3, player.y - 3, player.width + 6, player.height + 6);
  }
}

function drawEnemies() {
  const spriteMap = { creature: sprites.creature, sentinel: sprites.sentinel, boss: sprites.boss };
  for (const enemy of GAME.enemies) {
    if (!drawSprite(spriteMap[enemy.type], enemy.x, enemy.y, enemy.width, enemy.height)) {
      ctx.fillStyle = enemy.color;
      ctx.fillRect(enemy.x, enemy.y, enemy.width, enemy.height);
    }
    const lifeRatio = Math.max(0, enemy.hp / enemy.maxHp);
    ctx.fillStyle = CONFIG.colors.enemy_bar;
    ctx.fillRect(enemy.x, enemy.y - 10, enemy.width, 6);
    ctx.fillStyle = CONFIG.colors.hp;
    ctx.fillRect(enemy.x, enemy.y - 10, enemy.width * lifeRatio, 6);
  }
}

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

function drawHazards() {
  for (const h of GAME.hazards) {
    ctx.fillStyle = CONFIG.colors.hazard;
    ctx.fillRect(h.x, h.y, h.width, h.height);
    ctx.fillStyle = CONFIG.colors.hazard_spikes;
    for (let x = h.x; x < h.x + h.width; x += 12)
      ctx.fillRect(x, h.y - 8, 6, 8);
  }
}

function drawProjectiles() {
  ctx.fillStyle = CONFIG.colors.projectile;
  for (const p of GAME.playerProjectiles) ctx.fillRect(p.x, p.y, p.width, p.height);
  for (const p of GAME.enemyProjectiles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.width, p.height);
  }
}

function drawPortal(now) {
  const p = GAME.portal;
  if (!drawSprite(sprites.portal, p.x, p.y, p.width, p.height)) {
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

function drawHud(now) {
  ctx.fillStyle = CONFIG.colors.bg;
  ctx.fillRect(10, 10, 330, 130);
  ctx.fillStyle = CONFIG.colors.text;
  ctx.font = "14px Arial";
  ctx.fillText(`Fase: ${GAME.phase}/${GAME.maxPhase}`, 20, 30);
  ctx.fillText(`Nível: ${GAME.level}  XP: ${GAME.xp}/${GAME.level * 40}`, 20, 50);
  ctx.fillText(`Pontos: ${GAME.score}`, 20, 70);
  ctx.fillText(`Cristais: ${collectedCrystals()}/${totalCrystals()}`, 20, 90);
  const hpRatio = Math.max(0, player.hp / player.maxHp);
  const manaRatio = Math.max(0, player.mana / player.maxMana);
  ctx.fillStyle = CONFIG.colors.enemy_bar;
  ctx.fillRect(20, 100, 130, 12);
  ctx.fillRect(20, 118, 130, 12);
  ctx.fillStyle = CONFIG.colors.hp;
  ctx.fillRect(20, 100, 130 * hpRatio, 12);
  ctx.fillStyle = CONFIG.colors.mana;
  ctx.fillRect(20, 118, 130 * manaRatio, 12);
  const shieldCd = Math.max(0, Math.ceil((player.shieldCooldown - (now - player.lastShieldAt)) / 1000));
  const dashCd = Math.max(0, Math.ceil((player.dashCooldown - (now - player.lastDashAt)) / 1000));
  ctx.fillStyle = CONFIG.colors.subtext;
  ctx.fillText(`Escudo(X): ${shieldCd === 0 ? "pronto" : `${shieldCd}s`}`, 170, 108);
  ctx.fillText(`Impulso(C): ${dashCd === 0 ? "pronto" : `${dashCd}s`}`, 170, 126);
  const inv = crystalInventory();
  const px = canvas.width - 198, py = 10;
  ctx.fillStyle = CONFIG.colors.bg;
  ctx.fillRect(px, py, 188, 130);
  ctx.fillStyle = CONFIG.colors.text;
  ctx.font = "14px Arial";
  ctx.fillText("Inventário", px + 12, py + 22);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(px + 12, py + 34, 28, 28);
  ctx.fillRect(px + 12, py + 74, 28, 28);
  if (!drawSprite(sprites.crystal, px + 16, py + 38, 20, 20)) {
    ctx.fillStyle = CONFIG.colors.player;
    ctx.fillRect(px + 19, py + 41, 14, 14);
  }
  if (!drawSprite(sprites.crystalSecret, px + 16, py + 78, 20, 20)) {
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(px + 19, py + 81, 14, 14);
  }
  ctx.fillStyle = CONFIG.colors.subtext;
  ctx.fillText(`Cristal: ${inv.normalCollected}/${inv.normalTotal}`, px + 48, py + 53);
  ctx.fillText(`Secreto: ${inv.secretCollected}/${inv.secretTotal}`, px + 48, py + 93);
}

function drawMessage() {
  if (!GAME.message) return;
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.fillRect(120, canvas.height - 48, 480, 34);
  ctx.fillStyle = CONFIG.colors.hint;
  ctx.font = "16px Arial";
  ctx.textAlign = "center";
  ctx.fillText(GAME.message, canvas.width / 2, canvas.height - 25);
  ctx.textAlign = "left";
}

function drawStoryOverlay() {
  if (GAME.storySeen) return;
  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 24px Arial";
  ctx.fillText("Lúcio e os Cristais da Floresta Arcana", canvas.width / 2, 70);
  ctx.font = "15px Arial";
  ctx.fillStyle = CONFIG.colors.light;
  ctx.fillText("A aldeia de Aurora foi amaldiçoada.", canvas.width / 2, 120);
  ctx.fillText("Colete os cristais místicos e enfrente o Feiticeiro Sombrio.", canvas.width / 2, 145);
  ctx.fillText("Use magia, escudo e impulso para sobreviver.", canvas.width / 2, 170);
  ctx.fillStyle = CONFIG.colors.hint;
  ctx.fillText("Enter: iniciar | R: reiniciar", canvas.width / 2, 225);
  ctx.fillText("Controles: A/D mover, Espaço pular, K ataque, X escudo, C impulso", canvas.width / 2, 250);
  ctx.textAlign = "left";
}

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
  ctx.fillText(`Pontuação final: ${GAME.score}`, canvas.width / 2, 215);
  ctx.fillText("Pressione R para reiniciar", canvas.width / 2, 248);
  ctx.textAlign = "left";
}

function drawDamageFlash() {
  if (GAME.damageFlash <= 0) return;
  const alpha = Math.min(0.35, GAME.damageFlash / 420);
  ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function draw(now) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground();
  drawHazards();
  drawCrystals(now);
  drawPortal(now);
  drawEnemies();
  drawProjectiles();
  drawPlayer(now);
  drawHud(now);
  drawMessage();
  drawDamageFlash();
  drawStoryOverlay();
  drawEndOverlay();
}

function restartGame() {
  GAME.running = false;
  GAME.win = false;
  GAME.lose = false;
  GAME.score = 0;
  GAME.xp = 0;
  GAME.level = 1;
  GAME.damageFlash = 0;

  player.hp = player.maxHp;
  player.mana = player.maxMana;
  player.fireDamage = 20;
  player.lastShotAt = 0;
  player.lastShieldAt = -99999;
  player.lastDashAt = -99999;
  player.shieldActiveUntil = 0;
  player.dashActiveUntil = 0;
  player.invulnerableUntil = 0;

  setPhase(1);
  setMessage("Pressione Enter para iniciar a jornada.", 999999);
}

function handleKeyDown(event) {
  const moveKeyMap = {
    KeyA: "left",
    KeyD: "right",
    Space: "jump"
  };

  if (moveKeyMap[event.code]) {
    keys[moveKeyMap[event.code]] = true;
    event.preventDefault();
    return;
  }

  const now = performance.now();

  const actionByKey = {
    k: shoot,
    x: useShield,
    c: useDash
  };

  const action = actionByKey[event.key.toLowerCase()];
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

function handleKeyUp(event) {
  const moveKeyMap = {
    KeyA: "left",
    KeyD: "right",
    Space: "jump"
  };

  if (moveKeyMap[event.code]) {
    keys[moveKeyMap[event.code]] = false;
  }
}

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", handleKeyUp);

function gameLoop(currentTime) {
  const deltaTime = currentTime - GAME.lastTime;
  GAME.lastTime = currentTime;

  update(deltaTime, currentTime);
  draw(currentTime);

  requestAnimationFrame(gameLoop);
}

restartGame();
requestAnimationFrame(gameLoop);
