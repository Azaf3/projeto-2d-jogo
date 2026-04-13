# Jin-Woo e o Sistema das Dungeons

Jogo 2D em JavaScript focado em combate, progressão por fases e batalha final contra Beru.

## Visão geral

Você controla Jin-Woo em 4 fases:

- Fase 1: caverna
- Fase 2: ruínas
- Fase 3: abismo
- Fase 4: boss final (Beru)

Para avançar de fase:

- coletar todos os cristais da fase;
- derrotar todos os inimigos;
- entrar no portal desbloqueado.

## Como jogar

Abra o arquivo index.html no navegador e pressione Enter para iniciar.

## Controles

- A / D: mover
- Espaço: pular
- K: ataque básico (tiro)
- X: escudo
- C: impulso
- V: supremo (Ruptura Monarca)
- R: reiniciar

## Habilidades (resumo simples)

- K - Ataque básico:
Dispara projétil, consome pouca mana e tem recarga curta.

- X - Escudo:
Reduz dano recebido por um curto período.

- C - Impulso:
Movimento rápido para reposicionar e escapar.

- V - Ruptura Monarca:
Habilidade suprema para a luta final, causa dano alto no boss, limpa projéteis inimigos na fase final e dá invulnerabilidade curta.

## Progressão e dificuldade

- ao ganhar XP, Jin-Woo sobe de nível;
- subir de nível aumenta dano e recursos;
- Beru está com vida aumentada para equilibrar a skill suprema e manter a luta jogável.

## Recursos atuais em uso e por quê

### Personagens e inimigos

- sungj-nv1.png, sungj-nv2.png, sungj-nv3.png:
Sprites do protagonista por fase para dar evolução visual.

- globlin.png:
Sprite principal do inimigo melee.

- mago.png:
Sprite principal do inimigo à distância (sentinel).

- beru.png:
Sprite do chefe final.

### Cenários

- floresta-nv1.png:
Fundo da fase 1.

- mapa-nv2.png:
Fundo da fase 2.

- bg_day.svg, bg_night.svg:
Fundos base/apoio para fases sem mapa customizado e ciclo dia/noite.

- mapa-final.png:
Fundo da fase final.

### Portais

- portal1.png:
Portal da fase 1.

- portal-nv2.png:
Portal da fase 2.

- portal-nv3.png:
Portal das fases 3 e final.

### Itens e fallback

- crystal.svg e crystal_secret.svg:
Itens coletáveis comuns e raros.

- lucio.svg, enemy_creature.svg, enemy_sentinel.svg, enemy_boss.svg:
Fallbacks visuais para evitar quebra caso algum sprite principal falhe ao carregar.

## Sistema de IA dos inimigos

### Creature (Goblin)
Patrulha de um lado a outro da tela. Quando bate na borda, vira de direção e continua. Sem ataque à distância.

### Sentinel (Mago)
Similar ao Creature, mas para e atira a cada 1,6 segundos. Anda mais devagar mas é mais perigoso.

### Boss (Beru)
- Persegue o jogador: calcula a posição e se move em sua direção
- Modo enraivecido: ativa quando vida ≤ 45%, aumenta velocidade em 55%
- Evasão inteligente: quando perto do jogador (<120 px) tem 5% chance por frame de pular 18 pixels

### Mecânica global
- **Modo noite**: todos inimigos ficam 25% mais rápidos e causam mais dano
- **Multiplicadores de dano**: noite e fases aumentadas escalão a dificuldade

## Resumo das principais funções

### Inicialização e Renderização
- `loadSprite()`: carrega imagens com cache-buster
- `draw()`: renderiza todos os elementos da tela cada frame
- `drawSprite()`: desenha sprite na tela se imagem tiver carregado

### Lógica de Jogador
- `updatePlayer()`: aplica física, gravidade, colisão com plataformas
- `drawPlayer()`: desenha personagem e efeitos visuais (shield, dash trail)
- `playerShoot()`: cria projétil ao usar K
- `useShield()`: ativa escudo por 5s ao usar X
- `useDash()`: impulso rápido ao usar C
- `useMonarchBurst()`: supremo com dano massivo ao usar V

### Lógica de Inimigos
- `updateEnemies()`: atualiza posição e movimento de cada tipo (creature/sentinel/boss), aplica agressividade noturna
- `enemyShoot()`: inimigos sentinel/boss atiram projéteis com cooldown
- `drawEnemy()`: renderiza inimigo com cor e sprite
- `spawnEnemies()`: cria inimigos segundo PHASE_CONFIG

### Mecânicas de Combate
- `applyDamageToPlayer()`: recebe dano, piscada de tela, som
- `dealDamageToEnemy()`: inimigo recebe dano de projétil ou supremo
- `rectsOverlap()`: colisão AABB entre dois retângulos

### Sistema de Fases
- `setPhase()`: carrega configuração da fase, inimigos, cristais, hazards
- `checkPhaseCompletion()`: verifica se todos cristais foram coletados e inimigos derrotados
- `initializePhase()`: setup completo de nova fase após vitória

### Progressão
- `gainXp()`: adiciona XP ao jogador, sobe nível automaticamente em 150 XP
- `levelUp()`: aumenta vida e mana máximos ao subir nível

### Sistema de Partículas
- `addParticle()`: cria partícula com velocidade, cor, duração
- `updateParticles()`: move partículas e remove quando expiram
- `drawParticles()`: renderiza cada partícula como pequeno quadrado
- Disparadas por: habilidades (K/X/C/V), dano recebido, cristais coletados

### Utilidades
- `setMessage()`: exibe mensagem na HUD por tempo definido
- `addScreenShake()`: tremor de câmera em eventos importantes
- `crystalStats()`: retorna total de cristais e coletados
- `drawFancyPanel()`: desenha painel arredondado com gradiente e brilho (HUD)
- `drawTextLines()`: desenha múltiplas linhas com espaçamento

## Estrutura principal

- index.html: estrutura da página e canvas
- game.js: lógica completa do jogo
- assets/images: sprites e mapas

