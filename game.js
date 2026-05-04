/* Battle City - HTML5 Canvas implementation
 * Single-file IIFE. No external deps.
 * Hooks into existing DOM: #game, #overlay, #overlayTitle, #overlayText, #startBtn
 */
(() => {
  'use strict';

  // ===== Constants =====
  const TILE = 40;
  const COLS = 18;
  const ROWS = 13;
  const SUB = TILE / 2;            // 20 px sub-cell for partial brick destruction
  const W = COLS * TILE;           // 720
  const H = ROWS * TILE;           // 520

  const T_EMPTY = 0, T_BRICK = 1, T_STEEL = 2, T_WATER = 3, T_BUSH = 4, T_ICE = 5, T_BASE = 6;

  const DIRS = {
    up:    { dx:  0, dy: -1, ang: -Math.PI / 2 },
    down:  { dx:  0, dy:  1, ang:  Math.PI / 2 },
    left:  { dx: -1, dy:  0, ang:  Math.PI },
    right: { dx:  1, dy:  0, ang:  0 },
  };

  const PLAYER_SPEED = 130;   // px/s
  const ENEMY_SPEED  = 80;
  const BULLET_SPEED = 360;
  const BULLET_SIZE  = 8;
  const SHOOT_COOLDOWN = 0.45;
  const SPAWN_INVULN  = 1.6;  // seconds of spawn animation + invuln

  // ===== Levels =====
  // 18 cols x 13 rows. Legend: . empty, B brick, S steel, W water, T bush, # base
  const LEVELS = [
    [
      '..................',
      '..................',
      '..BB..........BB..',
      '..BB..........BB..',
      '......BB..BB......',
      '......BB..BB......',
      '..BB..........BB..',
      '..BB..........BB..',
      '......BB..BB......',
      '......BB..BB......',
      '..................',
      '........BBB.......',
      '........B#B.......',
    ],
    [
      '..................',
      '..BBBB....BBBB....',
      '..BBBB....BBBB....',
      '..................',
      '.....SSSSSSSS.....',
      '.....W......W.....',
      '.....W......W.....',
      '.....SSSSSSSS.....',
      '..................',
      '....BBBB..BBBB....',
      '....BBBB..BBBB....',
      '........BBB.......',
      '........B#B.......',
    ],
    [
      '..................',
      '.SS............SS.',
      '.SS.BBBBBBBBBB.SS.',
      '....B........B....',
      '....B.BB..BB.B....',
      '....B.BB..BB.B....',
      '....B........B....',
      '....B.WWWWWW.B....',
      '....B........B....',
      '....BBBBBBBBBB....',
      '...TTT......TTT...',
      '........BBB.......',
      '........B#B.......',
    ],
  ];

  // Where enemies are allowed to spawn (top row, snapped to tile)
  const ENEMY_SPAWNS = [
    { col: 0,  row: 0 },
    { col: 8,  row: 0 },
    { col: 17, row: 0 },
  ];

  // ===== DOM =====
  const canvas        = document.getElementById('game');
  const ctx           = canvas.getContext('2d');
  const overlay       = document.getElementById('overlay');
  const overlayTitle  = document.getElementById('overlayTitle');
  const overlayText   = document.getElementById('overlayText');
  const startBtn      = document.getElementById('startBtn');

  ctx.imageSmoothingEnabled = false;

  // ===== Audio (lazy WebAudio - synthesised, no assets) =====
  const SFX = {
    _ctx: null,
    _ensure() {
      if (this._ctx) {
        if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
        return this._ctx;
      }
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        this._ctx = new Ctx();
      } catch (e) { return null; }
      return this._ctx;
    },
    tone(freq, dur, type = 'square', vol = 0.06, freq2) {
      const c = this._ensure(); if (!c) return;
      const t0 = c.currentTime;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (freq2 != null) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq2), t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    },
    noise(dur, vol = 0.18, lp = 1200) {
      const c = this._ensure(); if (!c) return;
      const len = Math.floor(c.sampleRate * dur);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
      }
      const src = c.createBufferSource(); src.buffer = buf;
      const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = lp;
      const g = c.createGain(); g.gain.value = vol;
      src.connect(filter); filter.connect(g); g.connect(c.destination);
      src.start(); src.stop(c.currentTime + dur + 0.02);
    },
    play(name) {
      try {
        switch (name) {
          case 'shoot':   this.tone(900, 0.07, 'square',   0.05, 220); break;
          case 'hit':     this.tone(180, 0.06, 'triangle', 0.07, 90);  break;
          case 'explode': this.noise(0.35, 0.22, 900);                 break;
          case 'pickup':  this.tone(660, 0.1, 'square', 0.06, 990);
                          setTimeout(() => this.tone(990, 0.12, 'square', 0.05, 1320), 90); break;
          case 'spawn':   this.tone(440, 0.08, 'sawtooth', 0.04, 880); break;
          case 'win':     this.tone(523, 0.12, 'square', 0.06);
                          setTimeout(() => this.tone(659, 0.12, 'square', 0.06), 130);
                          setTimeout(() => this.tone(784, 0.18, 'square', 0.07), 260);
                          setTimeout(() => this.tone(1047, 0.32, 'square', 0.07), 420); break;
          case 'lose':    this.tone(440, 0.16, 'sawtooth', 0.07, 220);
                          setTimeout(() => this.tone(220, 0.16, 'sawtooth', 0.07, 110), 170);
                          setTimeout(() => this.noise(0.5, 0.18, 600), 320); break;
        }
      } catch (e) { /* ignore */ }
    },
  };

  // ===== Helpers =====
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const rectInter = (a, b) =>
    a.x < b.x + b.w && a.x + a.w > b.x &&
    a.y < b.y + b.h && a.y + a.h > b.y;
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // ===== Game state =====
  const game = {
    state: 'menu', // menu | playing | paused | gameover | win
    level: 0,
    lives: 3,
    score: 0,
    time: 0,
    player: null,
    enemies: [],
    bullets: [],
    powerups: [],
    explosions: [],
    floats: [],
    terrain: null,    // [r][c] -> tile type
    bricks: null,     // [sr][sc] -> bool (alive)
    base: { x: 0, y: 0, alive: true },
    pendingEnemies: 0,
    enemiesSpawned: 0,
    enemiesKilled: 0,
    spawnTimer: 0,
    nextSpawnIdx: 0,
    frozenUntil: 0,
    shovelUntil: 0,
    powerupTimer: 0,
    keys: {},
    space: { pressed: false, fired: false },  // edge-trigger
  };

  // ===== Map =====
  function loadLevel(idx) {
    const lvl = LEVELS[idx % LEVELS.length];
    game.terrain = Array.from({ length: ROWS }, () => new Array(COLS).fill(T_EMPTY));
    game.bricks  = Array.from({ length: ROWS * 2 }, () => new Array(COLS * 2).fill(false));
    game.base.alive = true;

    for (let r = 0; r < ROWS; r++) {
      const line = lvl[r] || '';
      for (let c = 0; c < COLS; c++) {
        const ch = line[c] || '.';
        switch (ch) {
          case 'B':
            game.terrain[r][c] = T_BRICK;
            game.bricks[r * 2][c * 2]         = true;
            game.bricks[r * 2][c * 2 + 1]     = true;
            game.bricks[r * 2 + 1][c * 2]     = true;
            game.bricks[r * 2 + 1][c * 2 + 1] = true;
            break;
          case 'S': game.terrain[r][c] = T_STEEL; break;
          case 'W': game.terrain[r][c] = T_WATER; break;
          case 'T': game.terrain[r][c] = T_BUSH;  break;
          case 'I': game.terrain[r][c] = T_ICE;   break;
          case '#':
            game.terrain[r][c] = T_BASE;
            game.base.x = c * TILE;
            game.base.y = r * TILE;
            break;
        }
      }
    }
  }

  function tileAt(px, py) {
    const r = Math.floor(py / TILE), c = Math.floor(px / TILE);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return T_STEEL; // out of bounds blocks
    return game.terrain[r][c];
  }

  function brickAtSub(sr, sc) {
    if (sr < 0 || sr >= ROWS * 2 || sc < 0 || sc >= COLS * 2) return false;
    return game.bricks[sr][sc];
  }

  function destroyBrickSub(sr, sc) {
    if (sr < 0 || sr >= ROWS * 2 || sc < 0 || sc >= COLS * 2) return;
    if (!game.bricks[sr][sc]) return;
    game.bricks[sr][sc] = false;
    // If all 4 sub-cells gone, clear the parent terrain entry
    const r = Math.floor(sr / 2), c = Math.floor(sc / 2);
    if (
      !game.bricks[r * 2][c * 2] &&
      !game.bricks[r * 2][c * 2 + 1] &&
      !game.bricks[r * 2 + 1][c * 2] &&
      !game.bricks[r * 2 + 1][c * 2 + 1] &&
      game.terrain[r][c] === T_BRICK
    ) {
      game.terrain[r][c] = T_EMPTY;
    }
  }

  // Activate base shovel: surround base with steel for `dur` seconds
  function applyShovel(dur) {
    const r = Math.floor(game.base.y / TILE);
    const c = Math.floor(game.base.x / TILE);
    const ring = [
      [r - 1, c - 1], [r - 1, c], [r - 1, c + 1],
      [r,     c - 1],             [r,     c + 1],
      [r + 1, c - 1], [r + 1, c], [r + 1, c + 1],
    ];
    for (const [rr, cc] of ring) {
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      if (game.terrain[rr][cc] === T_BASE) continue;
      // Replace any tile with steel
      game.terrain[rr][cc] = T_STEEL;
      // Also clear any leftover brick subcells
      game.bricks[rr * 2][cc * 2] = false;
      game.bricks[rr * 2][cc * 2 + 1] = false;
      game.bricks[rr * 2 + 1][cc * 2] = false;
      game.bricks[rr * 2 + 1][cc * 2 + 1] = false;
    }
    game.shovelUntil = game.time + dur;
  }

  function revertShovel() {
    const r = Math.floor(game.base.y / TILE);
    const c = Math.floor(game.base.x / TILE);
    const ring = [
      [r - 1, c - 1], [r - 1, c], [r - 1, c + 1],
      [r,     c - 1],             [r,     c + 1],
      [r + 1, c - 1], [r + 1, c], [r + 1, c + 1],
    ];
    for (const [rr, cc] of ring) {
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      if (game.terrain[rr][cc] !== T_STEEL) continue;
      // Restore brick (per original level)
      const ch = (LEVELS[game.level % LEVELS.length][rr] || '')[cc] || '.';
      if (ch === 'B') {
        game.terrain[rr][cc] = T_BRICK;
        game.bricks[rr * 2][cc * 2]         = true;
        game.bricks[rr * 2][cc * 2 + 1]     = true;
        game.bricks[rr * 2 + 1][cc * 2]     = true;
        game.bricks[rr * 2 + 1][cc * 2 + 1] = true;
      } else if (ch === 'S') {
        // already steel
      } else {
        game.terrain[rr][cc] = T_EMPTY;
      }
    }
  }

  // ===== Tank =====
  class Tank {
    constructor(x, y, opts) {
      this.x = x; this.y = y;
      this.dir = opts.dir || 'up';
      this.speed = opts.speed || ENEMY_SPEED;
      this.color = opts.color || '#fff';
      this.isPlayer = !!opts.isPlayer;
      this.kind = opts.kind || 'basic'; // basic | armor | fast | power
      this.hp = opts.hp != null ? opts.hp : (this.kind === 'armor' ? 3 : 1);
      this.maxHp = this.hp;
      this.firepower = opts.firepower || 1; // 1 normal, 2 = faster bullets, 3 = +piercing
      this.maxBullets = 1;
      this.bulletPower = 1;       // 1 normal, 2 destroys steel
      this.bulletSpeedMul = 1;
      this.cooldown = 0;
      this.shieldUntil = 0;
      this.spawnAnim = SPAWN_INVULN;
      this.alive = true;
      this.aiTurnTimer = 0.6 + Math.random();
      this.aiShootTimer = 0.4 + Math.random() * 1.5;
      this.dropFlag = !!opts.dropFlag; // enemy that drops a powerup when killed
    }

    rect() { return { x: this.x, y: this.y, w: TILE, h: TILE }; }

    setFirepower(level) {
      this.firepower = clamp(level, 1, 3);
      if (this.firepower >= 1) { this.maxBullets = 1; this.bulletPower = 1; this.bulletSpeedMul = 1; }
      if (this.firepower >= 2) { this.bulletSpeedMul = 1.4; }
      if (this.firepower >= 3) { this.maxBullets = 2; this.bulletPower = 2; }
    }

    isShielded(now) { return this.shieldUntil > now || this.spawnAnim > 0; }

    canMoveTo(nx, ny) {
      // bounds
      if (nx < 0 || ny < 0 || nx + TILE > W || ny + TILE > H) return false;

      // Tile collisions (steel / water / base) — base only blocks if alive
      const r0 = Math.floor(ny / TILE),       r1 = Math.floor((ny + TILE - 1) / TILE);
      const c0 = Math.floor(nx / TILE),       c1 = Math.floor((nx + TILE - 1) / TILE);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const t = game.terrain[r][c];
          if (t === T_STEEL || t === T_WATER || t === T_BASE) return false;
        }
      }

      // Brick subcells
      const sr0 = Math.floor(ny / SUB), sr1 = Math.floor((ny + TILE - 1) / SUB);
      const sc0 = Math.floor(nx / SUB), sc1 = Math.floor((nx + TILE - 1) / SUB);
      for (let sr = sr0; sr <= sr1; sr++) {
        for (let sc = sc0; sc <= sc1; sc++) {
          if (brickAtSub(sr, sc)) return false;
        }
      }

      // Other tanks
      const me = { x: nx, y: ny, w: TILE, h: TILE };
      const others = this.isPlayer ? game.enemies : [game.player, ...game.enemies.filter(t => t !== this)];
      for (const t of others) {
        if (!t || !t.alive) continue;
        if (t.spawnAnim > 0 && !this.isPlayer && t.isPlayer) continue;
        if (rectInter(me, t.rect())) return false;
      }
      return true;
    }

    tryMove(dx, dy) {
      // Move axis-locked, allowing slight perpendicular nudge so tanks don't get stuck on edges
      if (dx !== 0) {
        if (this.canMoveTo(this.x + dx, this.y)) { this.x += dx; return true; }
        // Try aligning to nearest grid Y
        const aligned = Math.round(this.y / TILE) * TILE;
        if (aligned !== this.y) {
          const slide = Math.sign(aligned - this.y) * Math.min(Math.abs(aligned - this.y), Math.abs(dx));
          if (this.canMoveTo(this.x + dx, this.y + slide)) { this.x += dx; this.y += slide; return true; }
        }
        return false;
      } else if (dy !== 0) {
        if (this.canMoveTo(this.x, this.y + dy)) { this.y += dy; return true; }
        const aligned = Math.round(this.x / TILE) * TILE;
        if (aligned !== this.x) {
          const slide = Math.sign(aligned - this.x) * Math.min(Math.abs(aligned - this.x), Math.abs(dy));
          if (this.canMoveTo(this.x + slide, this.y + dy)) { this.x += slide; this.y += dy; return true; }
        }
        return false;
      }
      return false;
    }

    setDirection(d) {
      if (this.dir === d) return;
      this.dir = d;
      // Soft snap: only round the perpendicular axis a tiny bit so motion feels grid-aligned
      if (d === 'up' || d === 'down') {
        const aligned = Math.round(this.x / TILE) * TILE;
        if (Math.abs(aligned - this.x) <= 8) this.x = aligned;
      } else {
        const aligned = Math.round(this.y / TILE) * TILE;
        if (Math.abs(aligned - this.y) <= 8) this.y = aligned;
      }
    }

    countMyBullets() {
      let n = 0;
      for (const b of game.bullets) if (b.owner === this) n++;
      return n;
    }

    shoot() {
      if (this.cooldown > 0) return;
      if (this.spawnAnim > 0) return;
      if (this.countMyBullets() >= this.maxBullets) return;
      const cx = this.x + TILE / 2, cy = this.y + TILE / 2;
      const v = DIRS[this.dir];
      const bx = cx - BULLET_SIZE / 2 + v.dx * (TILE / 2 - 2);
      const by = cy - BULLET_SIZE / 2 + v.dy * (TILE / 2 - 2);
      game.bullets.push({
        x: bx, y: by, w: BULLET_SIZE, h: BULLET_SIZE,
        dir: this.dir,
        speed: BULLET_SPEED * (this.bulletSpeedMul || 1),
        owner: this,
        power: this.bulletPower,
        fromPlayer: this.isPlayer,
        alive: true,
      });
      this.cooldown = SHOOT_COOLDOWN;
      if (this.isPlayer) SFX.play('shoot');
    }

    update(dt) {
      if (!this.alive) return;
      if (this.spawnAnim > 0) { this.spawnAnim -= dt; return; }
      this.cooldown = Math.max(0, this.cooldown - dt);

      if (!this.isPlayer) this.aiUpdate(dt);
      // player movement handled by input system
    }

    aiUpdate(dt) {
      if (game.frozenUntil > game.time) return;
      this.aiTurnTimer -= dt;
      this.aiShootTimer -= dt;
      const step = this.speed * dt;
      const v = DIRS[this.dir];

      let moved = this.tryMove(v.dx * step, v.dy * step);
      // Random / forced direction change
      if (!moved || this.aiTurnTimer <= 0) {
        // 30% chance to head toward player or base (greedy)
        const chase = Math.random() < 0.3 && game.player && game.player.alive;
        let candidates;
        if (chase) {
          const tx = (Math.random() < 0.5 ? game.player.x : game.base.x);
          const ty = (Math.random() < 0.5 ? game.player.y : game.base.y);
          const dx = tx - this.x, dy = ty - this.y;
          candidates = [];
          if (Math.abs(dx) > Math.abs(dy)) {
            candidates.push(dx > 0 ? 'right' : 'left', dy > 0 ? 'down' : 'up');
          } else {
            candidates.push(dy > 0 ? 'down' : 'up', dx > 0 ? 'right' : 'left');
          }
          candidates.push(choice(['up', 'down', 'left', 'right']));
        } else {
          candidates = ['up', 'down', 'left', 'right'].sort(() => Math.random() - 0.5);
        }
        for (const d of candidates) {
          if (d === this.dir && moved) continue;
          const nv = DIRS[d];
          if (this.canMoveTo(this.x + nv.dx * 4, this.y + nv.dy * 4)) {
            this.setDirection(d);
            break;
          }
        }
        this.aiTurnTimer = 0.6 + Math.random() * 1.4;
      }

      if (this.aiShootTimer <= 0) {
        if (Math.random() < 0.7) this.shoot();
        this.aiShootTimer = 0.6 + Math.random() * 1.4;
      }
    }
  }

  // ===== Bullets =====
  function updateBullets(dt) {
    const remaining = [];
    for (const b of game.bullets) {
      if (!b.alive) continue;
      const v = DIRS[b.dir];
      const move = b.speed * dt;
      const steps = Math.max(1, Math.ceil(move / 4)); // sub-step to avoid tunneling
      const stepLen = move / steps;
      for (let s = 0; s < steps && b.alive; s++) {
        b.x += v.dx * stepLen; b.y += v.dy * stepLen;

        // Out of bounds
        if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) {
          b.alive = false; SFX.play('hit'); break;
        }

        // Brick subgrid
        let hitBrick = false;
        const sr0 = Math.floor(b.y / SUB), sr1 = Math.floor((b.y + b.h - 1) / SUB);
        const sc0 = Math.floor(b.x / SUB), sc1 = Math.floor((b.x + b.w - 1) / SUB);
        for (let sr = sr0; sr <= sr1 && !hitBrick; sr++) {
          for (let sc = sc0; sc <= sc1 && !hitBrick; sc++) {
            if (brickAtSub(sr, sc)) {
              destroyBrickSub(sr, sc);
              // Punch perpendicular neighbor for nicer hole
              if (b.dir === 'up' || b.dir === 'down') {
                if (brickAtSub(sr, sc + 1)) destroyBrickSub(sr, sc + 1);
                else if (brickAtSub(sr, sc - 1)) destroyBrickSub(sr, sc - 1);
              } else {
                if (brickAtSub(sr + 1, sc)) destroyBrickSub(sr + 1, sc);
                else if (brickAtSub(sr - 1, sc)) destroyBrickSub(sr - 1, sc);
              }
              hitBrick = true;
            }
          }
        }
        if (hitBrick) { b.alive = false; SFX.play('hit'); break; }

        // Steel / base / water-pass
        const r0 = Math.floor(b.y / TILE), r1 = Math.floor((b.y + b.h - 1) / TILE);
        const c0 = Math.floor(b.x / TILE), c1 = Math.floor((b.x + b.w - 1) / TILE);
        let hitTile = false;
        for (let r = r0; r <= r1 && !hitTile; r++) {
          for (let c = c0; c <= c1 && !hitTile; c++) {
            const t = game.terrain[r][c];
            if (t === T_STEEL) {
              if (b.power >= 2) game.terrain[r][c] = T_EMPTY;
              hitTile = true;
              SFX.play('hit');
            } else if (t === T_BASE) {
              destroyBase();
              hitTile = true;
            }
          }
        }
        if (hitTile) { b.alive = false; break; }

        // Bullet-vs-bullet
        for (const ob of game.bullets) {
          if (ob === b || !ob.alive) continue;
          if (ob.fromPlayer === b.fromPlayer) continue;
          if (rectInter(b, ob)) {
            b.alive = false; ob.alive = false;
            spawnExplosion(b.x + b.w / 2, b.y + b.h / 2, 0.6, 'hit');
            break;
          }
        }
        if (!b.alive) break;

        // Bullet-vs-tank
        const tanks = b.fromPlayer ? game.enemies : [game.player];
        for (const t of tanks) {
          if (!t || !t.alive) continue;
          if (t.spawnAnim > 0 || (t.shieldUntil > game.time)) continue;
          if (rectInter(b, t.rect())) {
            damageTank(t);
            b.alive = false;
            break;
          }
        }
        if (!b.alive) break;
      }
      if (b.alive) remaining.push(b);
    }
    game.bullets = remaining;
  }

  function damageTank(t) {
    t.hp -= 1;
    if (t.hp <= 0) {
      t.alive = false;
      spawnExplosion(t.x + TILE / 2, t.y + TILE / 2, 1.0, 'big');
      SFX.play('explode');
      if (t.isPlayer) {
        game.lives -= 1;
        if (game.lives <= 0) { gameOver(); }
        else { schedulePlayerRespawn(); }
      } else {
        game.enemiesKilled += 1;
        const pts = t.kind === 'armor' ? 400 : t.kind === 'fast' ? 200 : 100;
        game.score += pts;
        addFloat(t.x + TILE / 2, t.y, '+' + pts, '#ffe066');
        if (t.dropFlag) trySpawnPowerup();
      }
    } else {
      SFX.play('hit');
    }
  }

  function destroyBase() {
    if (!game.base.alive) return;
    game.base.alive = false;
    const r = Math.floor(game.base.y / TILE);
    const c = Math.floor(game.base.x / TILE);
    game.terrain[r][c] = T_EMPTY;
    spawnExplosion(game.base.x + TILE / 2, game.base.y + TILE / 2, 1.6, 'big');
    SFX.play('explode');
    gameOver();
  }

  // ===== Explosions / floats =====
  function spawnExplosion(x, y, scale, kind) {
    game.explosions.push({ x, y, scale, age: 0, life: kind === 'big' ? 0.55 : 0.25, kind });
  }
  function updateExplosions(dt) {
    for (const e of game.explosions) e.age += dt;
    game.explosions = game.explosions.filter(e => e.age < e.life);
  }
  function addFloat(x, y, text, color) {
    game.floats.push({ x, y, text, color, age: 0, life: 1.0 });
  }
  function updateFloats(dt) {
    for (const f of game.floats) { f.age += dt; f.y -= 18 * dt; }
    game.floats = game.floats.filter(f => f.age < f.life);
  }

  // ===== Power-ups =====
  const POWERUPS = ['star', 'shield', 'clock', 'shovel', 'grenade', 'tank'];

  function trySpawnPowerup() {
    // Random open tile (not too close to base or player)
    for (let tries = 0; tries < 30; tries++) {
      const c = randInt(0, COLS - 1), r = randInt(0, ROWS - 2);
      const t = game.terrain[r][c];
      if (t !== T_EMPTY && t !== T_BUSH) continue;
      const x = c * TILE, y = r * TILE;
      // Avoid overlapping base
      if (Math.abs(x - game.base.x) < TILE * 2 && Math.abs(y - game.base.y) < TILE * 2) continue;
      const kind = choice(POWERUPS);
      game.powerups.push({ x, y, kind, age: 0, life: 18, blink: 0 });
      return;
    }
  }

  function applyPowerup(p) {
    SFX.play('pickup');
    addFloat(p.x + TILE / 2, p.y, p.kind.toUpperCase(), '#ffd166');
    game.score += 500;
    switch (p.kind) {
      case 'star':
        if (game.player) game.player.setFirepower(game.player.firepower + 1);
        break;
      case 'shield':
        if (game.player) game.player.shieldUntil = game.time + 8;
        break;
      case 'clock':
        game.frozenUntil = game.time + 6;
        break;
      case 'shovel':
        applyShovel(12);
        break;
      case 'grenade':
        for (const e of game.enemies) {
          if (e.alive) {
            spawnExplosion(e.x + TILE / 2, e.y + TILE / 2, 1.0, 'big');
            damageTank(e);
            // grenade ignores armor; ensure dead
            if (e.alive) { e.hp = 0; damageTank(e); }
          }
        }
        SFX.play('explode');
        break;
      case 'tank':
        game.lives += 1;
        break;
    }
  }

  function updatePowerups(dt) {
    for (const p of game.powerups) {
      p.age += dt; p.blink += dt;
    }
    // Pickup
    if (game.player && game.player.alive) {
      const pr = game.player.rect();
      game.powerups = game.powerups.filter(p => {
        if (p.age > p.life) return false;
        if (rectInter(pr, { x: p.x + 4, y: p.y + 4, w: TILE - 8, h: TILE - 8 })) {
          applyPowerup(p);
          return false;
        }
        return true;
      });
    } else {
      game.powerups = game.powerups.filter(p => p.age < p.life);
    }
  }

  // ===== Spawning =====
  function levelEnemyCount(level) { return 6 + level * 2; }
  function maxOnScreen() { return 4; }

  function spawnEnemyIfNeeded(dt) {
    if (game.enemiesSpawned >= levelEnemyCount(game.level)) return;
    if (game.enemies.filter(e => e.alive).length >= maxOnScreen()) return;
    game.spawnTimer -= dt;
    if (game.spawnTimer > 0) return;

    const sp = ENEMY_SPAWNS[game.nextSpawnIdx % ENEMY_SPAWNS.length];
    game.nextSpawnIdx++;
    // Make sure spawn point is not blocked
    const x = sp.col * TILE, y = sp.row * TILE;
    for (const t of [game.player, ...game.enemies]) {
      if (!t || !t.alive) continue;
      if (rectInter({ x, y, w: TILE, h: TILE }, t.rect())) {
        game.spawnTimer = 0.5;
        return;
      }
    }

    const idx = game.enemiesSpawned;
    const total = levelEnemyCount(game.level);
    let kind = 'basic', color = '#90cdf4', speed = ENEMY_SPEED;
    const roll = Math.random() + game.level * 0.05;
    if (roll > 0.85) { kind = 'armor'; color = '#fc8181'; speed = ENEMY_SPEED * 0.85; }
    else if (roll > 0.65) { kind = 'fast'; color = '#a78bfa'; speed = ENEMY_SPEED * 1.4; }

    // Drop powerup roughly every 4th enemy or random armor
    const dropFlag = (idx + 1) % 4 === 0 || (kind === 'armor' && Math.random() < 0.6);

    const enemy = new Tank(x, y, {
      dir: 'down', speed, color, kind,
      hp: kind === 'armor' ? 3 : 1, dropFlag,
    });
    game.enemies.push(enemy);
    game.enemiesSpawned += 1;
    game.spawnTimer = 1.4 + Math.random() * 0.6;
    SFX.play('spawn');
  }

  function schedulePlayerRespawn() {
    game.respawnTimer = 0.8;
  }

  function doPlayerRespawn() {
    if (game.state !== 'playing') return;
    const px = 4 * TILE, py = (ROWS - 1) * TILE;
    const player = new Tank(px, py, {
      dir: 'up', speed: PLAYER_SPEED, color: '#ffd166', isPlayer: true, hp: 1,
    });
    player.shieldUntil = game.time + 2;
    game.player = player;
  }

  // ===== Drawing =====
  function drawTile(r, c) {
    const t = game.terrain[r][c];
    const x = c * TILE, y = r * TILE;
    if (t === T_STEEL) {
      ctx.fillStyle = '#c5cce0';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = '#7e87a8';
      ctx.fillRect(x, y, TILE, 4);
      ctx.fillRect(x, y + TILE - 4, TILE, 4);
      ctx.fillRect(x, y, 4, TILE);
      ctx.fillRect(x + TILE - 4, y, 4, TILE);
      ctx.strokeStyle = '#5b658d';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + TILE / 2, y, 0.5, TILE);
      ctx.strokeRect(x, y + TILE / 2, TILE, 0.5);
    } else if (t === T_WATER) {
      ctx.fillStyle = '#3454d3';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = '#7ab0ff';
      const offset = (Math.sin(game.time * 2 + (r + c)) * 4) | 0;
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(x + 4 + offset, y + 8 + i * 12, TILE - 8, 2);
      }
    } else if (t === T_BASE) {
      // Base: yellow eagle/star symbol
      ctx.fillStyle = '#1a1f2e';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = '#ffe066';
      // Body
      ctx.beginPath();
      ctx.moveTo(x + TILE / 2, y + 6);
      ctx.lineTo(x + TILE - 6, y + TILE / 2);
      ctx.lineTo(x + TILE - 10, y + TILE - 6);
      ctx.lineTo(x + 10, y + TILE - 6);
      ctx.lineTo(x + 6, y + TILE / 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#a07000';
      ctx.fillRect(x + TILE / 2 - 2, y + 14, 4, 18);
    }
    // bricks drawn separately on subgrid
  }

  function drawBricks() {
    for (let sr = 0; sr < ROWS * 2; sr++) {
      for (let sc = 0; sc < COLS * 2; sc++) {
        if (!game.bricks[sr][sc]) continue;
        const x = sc * SUB, y = sr * SUB;
        ctx.fillStyle = '#a04020';
        ctx.fillRect(x, y, SUB, SUB);
        // Mortar lines
        ctx.fillStyle = '#702010';
        ctx.fillRect(x, y + SUB / 2 - 1, SUB, 2);
        ctx.fillRect(x + (sr % 2 === 0 ? SUB / 2 - 1 : 0), y, 2, SUB / 2);
        ctx.fillRect(x + (sr % 2 === 0 ? 0 : SUB / 2 - 1), y + SUB / 2, 2, SUB / 2);
        // highlight
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, SUB, 2);
      }
    }
  }

  function drawBush(r, c) {
    if (game.terrain[r][c] !== T_BUSH) return;
    const x = c * TILE, y = r * TILE;
    ctx.fillStyle = '#1a8a30';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = '#2db84a';
    for (let i = 0; i < 6; i++) {
      const px = x + ((i * 137) % TILE);
      const py = y + ((i * 79) % TILE);
      ctx.fillRect(px, py, 8, 8);
    }
  }

  function drawTank(t) {
    const x = t.x, y = t.y;
    const cx = x + TILE / 2, cy = y + TILE / 2;
    const c = t.color;
    // Darker version of color for outline
    const outline = '#1a1f2e';

    // Treads
    ctx.fillStyle = '#2a2f3e';
    if (t.dir === 'up' || t.dir === 'down') {
      ctx.fillRect(x + 2, y + 4, 8, TILE - 8);
      ctx.fillRect(x + TILE - 10, y + 4, 8, TILE - 8);
      ctx.fillStyle = '#444a5c';
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(x + 3, y + 5 + i * 7, 6, 2);
        ctx.fillRect(x + TILE - 9, y + 5 + i * 7, 6, 2);
      }
    } else {
      ctx.fillRect(x + 4, y + 2, TILE - 8, 8);
      ctx.fillRect(x + 4, y + TILE - 10, TILE - 8, 8);
      ctx.fillStyle = '#444a5c';
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(x + 5 + i * 7, y + 3, 2, 6);
        ctx.fillRect(x + 5 + i * 7, y + TILE - 9, 2, 6);
      }
    }

    // Body
    ctx.fillStyle = c;
    if (t.dir === 'up' || t.dir === 'down') {
      ctx.fillRect(x + 10, y + 6, TILE - 20, TILE - 12);
    } else {
      ctx.fillRect(x + 6, y + 10, TILE - 12, TILE - 20);
    }
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1;

    // Turret
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    // Cannon
    ctx.fillStyle = c;
    const cw = 5;
    switch (t.dir) {
      case 'up':    ctx.fillRect(cx - cw / 2, y + 2, cw, TILE / 2 - 2); break;
      case 'down':  ctx.fillRect(cx - cw / 2, cy, cw, TILE / 2 - 2); break;
      case 'left':  ctx.fillRect(x + 2, cy - cw / 2, TILE / 2 - 2, cw); break;
      case 'right': ctx.fillRect(cx, cy - cw / 2, TILE / 2 - 2, cw); break;
    }

    // Armor stars (for high firepower / armored enemy)
    if (t.isPlayer && t.firepower > 1) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('★'.repeat(Math.min(t.firepower - 1, 2)), cx, y + TILE - 4);
    }
    if (!t.isPlayer && t.kind === 'armor') {
      const shade = ['#fc8181', '#f6ad55', '#9ae6b4'][Math.max(0, t.hp - 1)] || c;
      ctx.fillStyle = shade;
      ctx.fillRect(x + TILE / 2 - 3, y + 2, 6, 4);
    }
    if (!t.isPlayer && t.dropFlag) {
      const blink = Math.floor(game.time * 6) % 2 === 0;
      if (blink) {
        ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE - 6);
      }
    }

    // Spawn animation: rotating sparkle
    if (t.spawnAnim > 0) {
      const k = (SPAWN_INVULN - t.spawnAnim) / SPAWN_INVULN;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      const ang = game.time * 8;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = ang + (i * Math.PI) / 2;
        ctx.moveTo(cx + Math.cos(a) * (4 + k * 6), cy + Math.sin(a) * (4 + k * 6));
        ctx.lineTo(cx + Math.cos(a) * (TILE / 2 - 2), cy + Math.sin(a) * (TILE / 2 - 2));
      }
      ctx.stroke();
    }

    // Shield
    if (t.shieldUntil > game.time) {
      const phase = Math.floor(game.time * 8) % 2;
      ctx.strokeStyle = phase ? '#a0f0ff' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, TILE / 2 - 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawBullet(b) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = '#aaa';
    const v = DIRS[b.dir];
    ctx.fillRect(b.x - v.dx * 2, b.y - v.dy * 2, b.w, b.h);
  }

  function drawPowerup(p) {
    const x = p.x, y = p.y;
    const blink = Math.floor(p.blink * 6) % 2 === 0;
    if (!blink && p.life - p.age < 4) return; // blink near end
    // Frame
    ctx.fillStyle = '#0f1525';
    ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE - 6);

    const cx = x + TILE / 2, cy = y + TILE / 2;
    ctx.lineWidth = 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    switch (p.kind) {
      case 'star': {
        ctx.fillStyle = '#ffd166';
        const r1 = 11, r2 = 5;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? r1 : r2;
          const a = -Math.PI / 2 + i * Math.PI / 5;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
        break;
      }
      case 'shield': {
        ctx.fillStyle = '#63b3ed';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 11);
        ctx.lineTo(cx + 10, cy - 6);
        ctx.lineTo(cx + 10, cy + 4);
        ctx.lineTo(cx, cy + 12);
        ctx.lineTo(cx - 10, cy + 4);
        ctx.lineTo(cx - 10, cy - 6);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0b2a4a';
        ctx.font = 'bold 11px monospace';
        ctx.fillText('S', cx, cy + 1);
        break;
      }
      case 'clock': {
        ctx.fillStyle = '#fc8181';
        ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5a0e0e'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 6, cy + 2); ctx.stroke();
        break;
      }
      case 'shovel': {
        ctx.fillStyle = '#d6a26b';
        ctx.fillRect(cx - 2, cy - 12, 4, 14);
        ctx.beginPath();
        ctx.moveTo(cx - 9, cy + 2);
        ctx.lineTo(cx + 9, cy + 2);
        ctx.lineTo(cx + 6, cy + 10);
        ctx.lineTo(cx - 6, cy + 10);
        ctx.closePath(); ctx.fill();
        break;
      }
      case 'grenade': {
        ctx.fillStyle = '#4a5568';
        ctx.beginPath(); ctx.arc(cx, cy + 1, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#a0aec0';
        ctx.fillRect(cx - 3, cy - 11, 6, 4);
        ctx.fillStyle = '#fc8181';
        ctx.fillRect(cx - 1, cy - 14, 2, 4);
        break;
      }
      case 'tank': {
        ctx.fillStyle = '#9ae6b4';
        ctx.fillRect(cx - 9, cy - 4, 18, 10);
        ctx.fillStyle = '#2f855a';
        ctx.fillRect(cx - 6, cy - 8, 12, 6);
        ctx.fillStyle = '#9ae6b4';
        ctx.fillRect(cx - 1, cy - 12, 2, 6);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 9px monospace';
        ctx.fillText('+1', cx, cy + 12);
        break;
      }
    }
  }

  function drawExplosion(e) {
    const t = e.age / e.life;
    const r = (e.kind === 'big' ? 28 : 14) * e.scale * (t < 0.5 ? t * 2 : 1);
    ctx.fillStyle = `rgba(255,${(220 - 200 * t) | 0},${(80 - 80 * t) | 0},${1 - t})`;
    ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${1 - t})`;
    ctx.beginPath(); ctx.arc(e.x, e.y, r * 0.4, 0, Math.PI * 2); ctx.fill();
  }

  function drawFloats() {
    for (const f of game.floats) {
      const a = 1 - f.age / f.life;
      ctx.fillStyle = f.color;
      ctx.globalAlpha = a;
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    }
  }

  function drawHUD() {
    ctx.fillStyle = 'rgba(7, 9, 18, 0.7)';
    ctx.fillRect(0, 0, W, 22);
    ctx.fillStyle = '#e6e9f2';
    ctx.font = 'bold 13px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const total = levelEnemyCount(game.level);
    const remaining = Math.max(0, total - game.enemiesKilled);
    ctx.fillText(
      `STAGE ${game.level + 1}    LIVES x${game.lives}    SCORE ${game.score}    ENEMY ${remaining}`,
      8, 11
    );
    if (game.frozenUntil > game.time) {
      ctx.fillStyle = '#fc8181';
      ctx.textAlign = 'right';
      ctx.fillText(`FREEZE ${(game.frozenUntil - game.time).toFixed(1)}s`, W - 8, 11);
    } else if (game.shovelUntil > game.time) {
      ctx.fillStyle = '#d6a26b';
      ctx.textAlign = 'right';
      ctx.fillText(`SHOVEL ${(game.shovelUntil - game.time).toFixed(1)}s`, W - 8, 11);
    } else if (game.player && game.player.shieldUntil > game.time) {
      ctx.fillStyle = '#63b3ed';
      ctx.textAlign = 'right';
      ctx.fillText(`SHIELD ${(game.player.shieldUntil - game.time).toFixed(1)}s`, W - 8, 11);
    }
  }

  function draw() {
    // Background
    ctx.fillStyle = '#0b0f1a';
    ctx.fillRect(0, 0, W, H);

    // Tiles (non-bush, non-brick — bush drawn last)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (game.terrain[r][c] !== T_BUSH) drawTile(r, c);
      }
    }
    drawBricks();

    // Power-ups (under tanks visually)
    for (const p of game.powerups) drawPowerup(p);

    // Tanks
    if (game.player && game.player.alive) drawTank(game.player);
    for (const e of game.enemies) if (e.alive) drawTank(e);

    // Bullets
    for (const b of game.bullets) drawBullet(b);

    // Explosions
    for (const e of game.explosions) drawExplosion(e);

    // Bush on top
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (game.terrain[r][c] === T_BUSH) drawBush(r, c);
      }
    }

    // Floats (score popups)
    drawFloats();

    // HUD
    drawHUD();
  }

  // ===== Input =====
  function handlePlayerInput() {
    const p = game.player;
    if (!p || !p.alive || p.spawnAnim > 0) return;

    let intended = null;
    if (game.keys.up) intended = 'up';
    else if (game.keys.down) intended = 'down';
    else if (game.keys.left) intended = 'left';
    else if (game.keys.right) intended = 'right';

    if (intended) {
      if (intended !== p.dir) p.setDirection(intended);
      const v = DIRS[intended];
      const step = p.speed * game._dt;
      p.tryMove(v.dx * step, v.dy * step);
    }

    if (game.space.pressed && !game.space.fired) {
      p.shoot();
      game.space.fired = true;
    }
    if (!game.space.pressed) game.space.fired = false;
  }

  // ===== State / overlay =====
  function setOverlay(title, html, btnText, show) {
    overlayTitle.textContent = title;
    overlayText.innerHTML = html;
    startBtn.textContent = btnText;
    if (show) overlay.classList.remove('hidden');
    else overlay.classList.add('hidden');
  }

  function startGame() {
    game.state = 'playing';
    game.level = 0;
    game.lives = 3;
    game.score = 0;
    game.time = 0;
    enterLevel();
    setOverlay('', '', '', false);
  }

  function enterLevel() {
    loadLevel(game.level);
    game.enemies = [];
    game.bullets = [];
    game.powerups = [];
    game.explosions = [];
    game.floats = [];
    game.enemiesSpawned = 0;
    game.enemiesKilled = 0;
    game.spawnTimer = 1.0;
    game.nextSpawnIdx = 0;
    game.frozenUntil = 0;
    game.shovelUntil = 0;
    game.powerupTimer = 8 + Math.random() * 6;
    game.winDelay = 0;
    game.respawnTimer = 0;

    const px = 4 * TILE, py = (ROWS - 1) * TILE;
    const player = new Tank(px, py, {
      dir: 'up', speed: PLAYER_SPEED, color: '#ffd166', isPlayer: true, hp: 1,
    });
    player.shieldUntil = game.time + 2;
    game.player = player;
  }

  function winLevel() {
    game.state = 'win';
    SFX.play('win');
    const hasNext = (game.level + 1) < LEVELS.length;
    if (hasNext) {
      setOverlay(
        '过关 Stage Clear!',
        `已通过 Stage ${game.level + 1}，得分 <b>${game.score}</b>。<br />进入下一关？`,
        '下一关 Next Stage', true
      );
    } else {
      game.state = 'allclear';
      setOverlay(
        '通关！All Clear',
        `你击败了所有敌人！得分 <b>${game.score}</b>。`,
        '再玩一次 Play Again', true
      );
    }
  }

  function gameOver() {
    if (game.state === 'gameover') return;
    game.state = 'gameover';
    SFX.play('lose');
    setOverlay(
      'GAME OVER',
      `基地被摧毁或生命用尽。最终得分 <b>${game.score}</b>。<br />按 <kbd>R</kbd> 重新开始。`,
      '重新开始 Restart', true
    );
  }

  function pauseToggle() {
    if (game.state === 'playing') {
      game.state = 'paused';
      setOverlay('暂停 Paused', '按 <kbd>P</kbd> 或点击下面的按钮继续游戏。', '继续 Resume', true);
    } else if (game.state === 'paused') {
      game.state = 'playing';
      setOverlay('', '', '', false);
    }
  }

  function onStartBtn() {
    SFX._ensure(); // unlock audio with first user gesture
    if (game.state === 'menu') startGame();
    else if (game.state === 'paused') pauseToggle();
    else if (game.state === 'win') { game.level += 1; game.state = 'playing'; enterLevel(); setOverlay('','','',false); }
    else if (game.state === 'gameover' || game.state === 'allclear') startGame();
  }

  // ===== Step =====
  function step(dt) {
    game.time += dt;
    game._dt = dt;

    handlePlayerInput();

    if (game.player) game.player.update(dt);
    for (const e of game.enemies) e.update(dt);
    updateBullets(dt);

    spawnEnemyIfNeeded(dt);

    // Player respawn
    if (game.respawnTimer > 0) {
      game.respawnTimer -= dt;
      if (game.respawnTimer <= 0) doPlayerRespawn();
    }

    // Power-up timer (one drop per level scheduled at random; trySpawn also fires from drops)
    if (game.powerupTimer > 0) {
      game.powerupTimer -= dt;
      if (game.powerupTimer <= 0) {
        trySpawnPowerup();
        game.powerupTimer = 12 + Math.random() * 8;
      }
    }

    // Shovel expiry
    if (game.shovelUntil > 0 && game.shovelUntil <= game.time) {
      game.shovelUntil = 0;
      revertShovel();
    }

    updatePowerups(dt);
    updateExplosions(dt);
    updateFloats(dt);

    // Cull dead enemies
    game.enemies = game.enemies.filter(e => e.alive);

    // Win check (with small delay for explosion to play out)
    if (game.state === 'playing' &&
        game.enemiesKilled >= levelEnemyCount(game.level) &&
        game.enemies.length === 0 &&
        game.respawnTimer <= 0) {
      game.winDelay = (game.winDelay || 0) + dt;
      if (game.winDelay >= 0.6) winLevel();
    }
  }

  // ===== Main loop =====
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    if (game.state === 'playing') step(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // ===== Wire input =====
  function keyToAction(code) {
    switch (code) {
      case 'ArrowUp': case 'KeyW':    return 'up';
      case 'ArrowDown': case 'KeyS':  return 'down';
      case 'ArrowLeft': case 'KeyA':  return 'left';
      case 'ArrowRight': case 'KeyD': return 'right';
      default: return null;
    }
  }

  window.addEventListener('keydown', (e) => {
    if ([
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyP', 'KeyR'
    ].includes(e.code)) e.preventDefault();
    const a = keyToAction(e.code);
    if (a) game.keys[a] = true;
    if (e.code === 'Space') game.space.pressed = true;
    if (e.code === 'KeyP') {
      if (game.state === 'playing' || game.state === 'paused') pauseToggle();
    }
    if (e.code === 'KeyR') {
      if (game.state === 'gameover' || game.state === 'win' || game.state === 'allclear') startGame();
    }
  }, { passive: false });

  window.addEventListener('keyup', (e) => {
    const a = keyToAction(e.code);
    if (a) game.keys[a] = false;
    if (e.code === 'Space') game.space.pressed = false;
  });

  startBtn.addEventListener('click', onStartBtn);

  // ===== Initial paint =====
  setOverlay(
    '坦克大战 Battle City',
    '方向键 / <kbd>WASD</kbd> 移动 &nbsp;·&nbsp; <kbd>Space</kbd> 射击 &nbsp;·&nbsp; <kbd>P</kbd> 暂停 &nbsp;·&nbsp; <kbd>R</kbd> 重开',
    '开始游戏 Start',
    true
  );
  // Empty draw before first start so canvas isn't blank
  game.terrain = Array.from({ length: ROWS }, () => new Array(COLS).fill(T_EMPTY));
  game.bricks  = Array.from({ length: ROWS * 2 }, () => new Array(COLS * 2).fill(false));
  draw();

  requestAnimationFrame(loop);
})();
