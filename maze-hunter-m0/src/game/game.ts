import { DIRECTIONS, TUNING, type Dir, keyOf, speedForLength } from '../constants';
import type { Maze } from '../map/maps';

export type EntityKind = 'player' | 'hunter' | 'drifter' | 'ambusher';
export type AiBehavior = 'chase' | 'wander' | 'ambush';
export type GamePhase = 'playing' | 'dead' | 'victory';

export interface Cell { x: number; y: number }

export interface Creature {
  kind: EntityKind;
  behavior?: AiBehavior;
  cells: Cell[];                 // cells[0] 是头
  dir: Dir;
  desiredDir: Dir;
  moveProgress: number;          // 当前格间插值进度 0~1
  alive: boolean;
  invincible: number;            // 剩余无敌秒数
  label: string;
  color: string;
  accent: string;
}

export interface Bullet {
  id: number;
  x: number; y: number;          // 格坐标（浮点）
  dir: Dir;
  owner: 'player' | 'enemy';
  life: number;
}

export interface Fruit { x: number; y: number; kind: number; born: number }

export interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  life: number; maxLife: number;
  color: string;
}

export interface GameEvents {
  onShoot?: () => void;
  onHit?: (creature: Creature) => void;
  onKill?: (victim: Creature, killer: Creature) => void;
  onFruit?: () => void;
  onDeath?: (cause: string) => void;
  onVictory?: () => void;
  onTurn?: () => void;
}

export interface Snapshot {
  phase: GamePhase;
  elapsed: number;
  score: number;
  kills: number;
  playerLength: number;
  enemyLengths: number[];
  bulletCount: number;
  fruits: number;
  aliveEnemies: number;
  behaviorStates: Array<{ behavior: AiBehavior; state: string }>;
  speed: number;
}

const BEHAVIOR_META: Record<AiBehavior, { label: string; color: string; accent: string }> = {
  chase: { label: '追猎者', color: '#ff5d73', accent: '#ffd0d8' },
  wander: { label: '游荡者', color: '#ffcf5a', accent: '#fff3c4' },
  ambush: { label: '伏击者', color: '#9b7bff', accent: '#e2d8ff' },
};

/** 可注入随机源，保证自测可复现。 */
export class Rng {
  private seed: number;
  constructor(seed: number) { this.seed = seed >>> 0 || 1; }
  next(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }
  int(maxExclusive: number): number { return Math.floor(this.next() * maxExclusive); }
  pick<T>(items: readonly T[]): T { return items[this.int(items.length)]; }
}

export class Game {
  readonly maze: Maze;
  readonly player: Creature;
  readonly enemies: Creature[] = [];
  readonly bullets: Bullet[] = [];
  readonly fruits: Fruit[] = [];
  readonly particles: Particle[] = [];
  phase: GamePhase = 'playing';
  elapsed = 0;
  score = 0;
  kills = 0;
  cause = '';
  deathCause = '';
  private fireTimer = 0;
  private fruitTimer = 6;
  private bulletSeq = 0;
  private rng: Rng;
  private events: GameEvents;
  private aiStates: string[] = [];
  private aiStalls: Array<{ key: string; time: number }> = [];
  private lastSnapshots: Cell[] = []; // 撞杀判定用上一帧头部位置

  constructor(maze: Maze, spawns: { player: Cell; enemies: readonly Cell[] }, seed = Date.now(), events: GameEvents = {}) {
    this.maze = maze;
    this.rng = new Rng(seed);
    this.events = events;
    this.player = this.makeCreature('player', spawns.player, { x: 1, y: 0 }, 5);
    this.player.label = '星巢猎手';
    this.player.color = '#48e5c2';
    this.player.accent = '#d4fff4';
    const spawnBehaviors: AiBehavior[] = ['chase', 'wander', 'ambush'];
    spawns.enemies.slice(0, 3).forEach((cell, i) => {
      const behavior = spawnBehaviors[i];
      const meta = BEHAVIOR_META[behavior];
      const enemy = this.makeCreature(behavior === 'chase' ? 'hunter' : behavior === 'wander' ? 'drifter' : 'ambusher', cell, { x: -1, y: 0 }, TUNING.enemyInitialLength);
      enemy.behavior = behavior;
      enemy.label = meta.label;
      enemy.color = meta.color;
      enemy.accent = meta.accent;
      this.enemies.push(enemy);
      this.aiStates.push('patrol');
      this.aiStalls.push({ key: '', time: 0 });
    });
    this.spawnFruit();
  }

  private makeCreature(kind: EntityKind, head: Cell, dir: Dir, length: number): Creature {
    const cells: Cell[] = [];
    for (let i = 0; i < length; i++) {
      let x = head.x - dir.x * i;
      let y = head.y - dir.y * i;
      if (this.maze.isWall(x, y)) { x = head.x; y = head.y; }
      cells.push({ x, y });
    }
    return { kind, cells, dir, desiredDir: dir, moveProgress: 0, alive: true, invincible: 0, label: kind, color: '#fff', accent: '#fff' };
  }

  snapshot(): Snapshot {
    return {
      phase: this.phase,
      elapsed: this.elapsed,
      score: this.score,
      kills: this.kills,
      playerLength: this.player.cells.length,
      enemyLengths: this.enemies.map((e) => e.cells.length),
      bulletCount: this.bullets.length,
      fruits: this.fruits.length,
      aliveEnemies: this.enemies.filter((e) => e.alive).length,
      behaviorStates: this.enemies.map((e, i) => ({ behavior: e.behavior!, state: this.aiStates[i] })),
      speed: speedForLength(this.player.cells.length),
    };
  }

  setDirection(dir: Dir): void {
    const current = this.player.dir;
    if (dir.x === -current.x && dir.y === -current.y) return; // 禁止掉头自撞
    this.player.desiredDir = dir;
    this.events.onTurn?.();
  }

  shoot(): void {
    if (this.phase !== 'playing' || this.fireTimer > 0) return;
    this.fireTimer = TUNING.fireCooldown;
    const head = this.player.cells[0];
    const dir = this.player.dir;
    this.bullets.push({
      id: ++this.bulletSeq,
      x: head.x + dir.x * 0.6, y: head.y + dir.y * 0.6,
      dir, owner: 'player', life: 1.6,
    });
    this.events.onShoot?.();
  }

  update(dt: number): void {
    if (this.phase !== 'playing') return;
    dt = Math.min(dt, 0.05); // 后台切回时不让一帧跳过整局
    this.elapsed += dt;
    this.fireTimer = Math.max(0, this.fireTimer - dt);
    this.player.invincible = Math.max(0, this.player.invincible - dt);
    for (const e of this.enemies) e.invincible = Math.max(0, e.invincible - dt);

    this.lastSnapshots = [this.player.cells[0], ...this.enemies.map((e) => e.cells[0])].map((c) => ({ x: c.x, y: c.y }));

    this.updateCreature(this.player, dt);
    this.enemies.forEach((e, i) => { if (e.alive) this.updateAi(e, i, dt); });
    this.updateBullets(dt);
    this.updateFruits(dt);
    this.updateParticles(dt);
    this.resolveHeadCollisions();

    if (this.phase === 'playing' && this.elapsed >= TUNING.matchSeconds) {
      this.phase = 'victory';
      this.score += 100;
      this.events.onVictory?.();
    }
    if (this.phase === 'playing' && this.enemies.every((e) => !e.alive)) {
      this.phase = 'victory';
      this.score += 200;
      this.events.onVictory?.();
    }
  }

  private advance(c: Creature, dt: number, speed: number): void {
    c.moveProgress += dt * speed;
    while (c.moveProgress >= 1) {
      c.moveProgress -= 1;
      const head = c.cells[0];
      const dir = c.desiredDir;
      const nx = head.x + dir.x;
      const ny = head.y + dir.y;
      if (this.maze.isWall(nx, ny)) {
        c.moveProgress = 0;
        // 撞墙即重新决策（AI 会选新方向，玩家需转向）
        if (c.kind !== 'player') this.pickAiDirection(c, this.enemies.indexOf(c));
        break;
      }
      c.dir = dir;
      c.cells.unshift({ x: nx, y: ny });
      if (c.cells.length > 1) c.cells.pop();
    }
  }

  private updateCreature(c: Creature, dt: number): void {
    this.advance(c, dt, speedForLength(c.cells.length));
  }

  private isJunction(x: number, y: number): boolean {
    let open = 0;
    for (const d of DIRECTIONS) if (!this.maze.isWall(x + d.x, y + d.y)) open++;
    return open >= 3;
  }

  private updateAi(e: Creature, index: number, dt: number): void {
    const head = e.cells[0];
    const player = this.player.cells[0];
    const dist = Math.abs(head.x - player.x) + Math.abs(head.y - player.y);
    // 卡墙兜底：同格滞留超过 1.2s 就强制换方向，防止 AI 顶墙原地打转。
    const stallKey = keyOf(head.x, head.y);
    const stall = this.aiStalls[index];
    if (stall.key === stallKey) stall.time += dt;
    else { stall.key = stallKey; stall.time = 0; }
    const stuck = stall.time > 1.2;
    if (stuck) { this.pickAiDirection(e, index); stall.time = 0; }
    switch (e.behavior) {
      case 'chase': {
        // 追猎型：15 格内持续逼近，岔路口重算方向。
        this.aiStates[index] = dist <= 15 ? '追猎中' : '搜索中';
        if (dist <= 15 && (this.isJunction(head.x, head.y) || !this.canContinue(e))) {
          this.pickToward(e, player);
        }
        break;
      }
      case 'wander': {
        // 游荡型：沿路巡逻，5 格视距内短暂追击，脱离后继续巡逻。
        if (dist <= 5) {
          this.aiStates[index] = '发现目标';
          if (this.isJunction(head.x, head.y) || !this.canContinue(e) || stuck) this.pickToward(e, player);
        } else {
          this.aiStates[index] = '巡逻中';
          if (!this.canContinue(e) || stuck || this.rng.next() < dt * 0.6) this.pickAiDirection(e, index);
        }
        break;
      }
      case 'ambush': {
        // 伏击型：岔路口停顿，玩家 6 格内突袭，否则缓慢换防守位。
        const atJunction = this.isJunction(head.x, head.y);
        if (dist <= 6) {
          this.aiStates[index] = '突袭!';
          if (this.isJunction(head.x, head.y) || !this.canContinue(e)) this.pickToward(e, player);
          this.advance(e, dt, speedForLength(e.cells.length) * 1.35);
          return;
        }
        if (atJunction && this.rng.next() < dt * 2) {
          this.aiStates[index] = '蹲守';
          if (!this.canContinue(e) || stuck) this.pickAiDirection(e, index);
          return; // 停顿不推进
        }
        this.aiStates[index] = '游走';
        if (!this.canContinue(e) || stuck || this.rng.next() < dt * 0.4) this.pickAiDirection(e, index);
        break;
      }
    }
    this.updateCreature(e, dt);
  }

  private canContinue(e: Creature): boolean {
    const h = e.cells[0];
    return this.maze.canStep(h.x, h.y, e.dir.x, e.dir.y);
  }

  private pickAiDirection(e: Creature, index: number): void {
    const h = e.cells[0];
    const options = DIRECTIONS.filter((d) =>
      this.maze.canStep(h.x, h.y, d.x, d.y) && !(d.x === -e.dir.x && d.y === -e.dir.y));
    if (!options.length) return;
    if (e.behavior === 'wander') {
      e.desiredDir = this.rng.pick(options);
      return;
    }
    // 追猎/伏击优先选择缩短距离的方向，其余随机（避免卡死）
    const player = this.player.cells[0];
    const scored = options.map((d) => ({ d, dist: Math.abs(h.x + d.x - player.x) + Math.abs(h.y + d.y - player.y) }));
    const best = Math.min(...scored.map((s) => s.dist));
    e.desiredDir = this.rng.pick(scored.filter((s) => s.dist === best).map((s) => s.d));
    void index;
  }

  private pickToward(e: Creature, target: Cell): void {
    this.pickAiDirection(e, this.enemies.indexOf(e));
    const h = e.cells[0];
    const options = DIRECTIONS.filter((d) =>
      this.maze.canStep(h.x, h.y, d.x, d.y) && !(d.x === -e.dir.x && d.y === -e.dir.y));
    if (!options.length) return;
    const scored = options.map((d) => ({ d, dist: Math.abs(h.x + d.x - target.x) + Math.abs(h.y + d.y - target.y) }));
    const best = Math.min(...scored.map((s) => s.dist));
    e.desiredDir = this.rng.pick(scored.filter((s) => s.dist === best).map((s) => s.d));
  }

  private updateBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.dir.x * TUNING.bulletSpeed * dt;
      b.y += b.dir.y * TUNING.bulletSpeed * dt;
      b.life -= dt;
      const gx = Math.round(b.x);
      const gy = Math.round(b.y);
      if (b.life <= 0 || this.maze.isWall(gx, gy)) {
        this.burst(b.x, b.y, '#9de8ff', 4);
        this.bullets.splice(i, 1);
        continue;
      }
      if (b.owner === 'player') {
        const victim = this.enemies.find((e) => e.alive && e.cells.some((c) => c.x === gx && c.y === gy));
        if (victim) {
          this.shrink(victim, TUNING.hitShrink);
          this.burst(b.x, b.y, victim.color, 8);
          this.events.onHit?.(victim);
          this.bullets.splice(i, 1);
        }
      }
    }
  }

  /** 射击命中减一节；减到 0 节即消灭，玩家得分 +10。 */
  private shrink(c: Creature, amount: number): void {
    if (c.cells.length - amount <= 0) {
      c.alive = false;
      c.cells = [];
      if (c.kind !== 'player') {
        this.kills++;
        this.score += 10;
        this.events.onKill?.(c, this.player);
      }
      return;
    }
    c.cells.length -= amount;
  }

  private updateFruits(dt: number): void {
    this.fruitTimer -= dt;
    if (this.fruitTimer <= 0) {
      this.fruitTimer = TUNING.fruitIntervalMin + this.rng.next() * (TUNING.fruitIntervalMax - TUNING.fruitIntervalMin);
      this.spawnFruit();
    }
    const head = this.player.cells[0];
    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const f = this.fruits[i];
      if (f.x === head.x && f.y === head.y) {
        this.grow(this.player, TUNING.fruitBonus);
        this.burst(f.x, f.y, '#ffdf66', 10);
        this.fruits.splice(i, 1);
        this.score += 5;
        this.events.onFruit?.();
      }
    }
  }

  private spawnFruit(): void {
    for (let tries = 0; tries < 60; tries++) {
      const x = 1 + this.rng.int(this.maze.cols - 2);
      const y = 1 + this.rng.int(this.maze.rows - 2);
      if (this.maze.isWall(x, y)) continue;
      const occupied = [this.player, ...this.enemies].some((c) => c.alive && c.cells.some((p) => p.x === x && p.y === y));
      if (occupied || this.fruits.some((f) => f.x === x && f.y === y)) continue;
      this.fruits.push({ x, y, kind: this.rng.int(3), born: this.elapsed });
      return;
    }
  }

  private grow(c: Creature, amount: number): void {
    const tail = c.cells[c.cells.length - 1] ?? c.cells[0];
    for (let i = 0; i < amount && c.cells.length < TUNING.maxLength; i++) {
      c.cells.push({ x: tail.x, y: tail.y });
    }
  }

  /** 长吃短、短撞长死；头部交错或玩家头撞进敌身即判定。 */
  private resolveHeadCollisions(): void {
    const playerHead = this.player.cells[0];
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.invincible > 0 || this.player.invincible > 0) continue;
      const enemyHead = e.cells[0];
      const headTouch = playerHead.x === enemyHead.x && playerHead.y === enemyHead.y;
      const bodyTouch = e.cells.some((c) => c.x === playerHead.x && c.y === playerHead.y);
      const cross = this.lastSnapshots.length > i + 1
        && this.lastSnapshots[0].x === enemyHead.x && this.lastSnapshots[0].y === enemyHead.y
        && this.lastSnapshots[i + 1].x === playerHead.x && this.lastSnapshots[i + 1].y === playerHead.y;
      if (!headTouch && !bodyTouch && !cross) continue;
      const youLonger = this.player.cells.length > e.cells.length;
      if (youLonger) {
        e.alive = false;
        e.cells = [];
        this.grow(this.player, TUNING.killBonus);
        this.kills++;
        this.score += 25;
        this.burst(playerHead.x, playerHead.y, e.color, 16);
        this.events.onKill?.(e, this.player);
      } else if (!youLonger && this.player.cells.length < e.cells.length) {
        this.phase = 'dead';
        this.cause = `${e.label} 比你长（${e.cells.length} : ${this.player.cells.length}），撞头即被吞。`;
        this.deathCause = e.label;
        this.burst(playerHead.x, playerHead.y, this.player.color, 20);
        this.events.onDeath?.(this.cause);
        return;
      } else {
        // 等长互不吃：双方弹开半格并短暂无敌，避免连续扣血。
        this.player.invincible = 0.4;
        e.invincible = 0.4;
      }
    }
  }

  /** 自测/调试钩子：直接把玩家送到某格，用来逐项验证规则。 */
  debugTeleportPlayer(x: number, y: number, keepLength = false): void {
    if (this.maze.isWall(x, y)) throw new Error(`目标格是墙: ${x},${y}`);
    const length = keepLength ? this.player.cells.length : TUNING.initialLength;
    this.player.cells = [{ x, y }];
    for (let i = 1; i < length; i++) this.player.cells.push({ x, y });
    this.player.moveProgress = 0;
  }

  debugSetLength(c: Creature, length: number): void {
    const head = c.cells[0];
    c.cells = Array.from({ length: Math.max(1, length) }, () => ({ x: head.x, y: head.y }));
  }

  debugSpawnFruitAt(x: number, y: number): void {
    this.fruits.push({ x, y, kind: 0, born: this.elapsed });
  }

  private burst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = this.rng.next() * Math.PI * 2;
      const s = 0.4 + this.rng.next() * 1.8;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.4 + this.rng.next() * 0.3, maxLife: 0.7, color });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    if (this.particles.length > 160) this.particles.splice(0, this.particles.length - 160);
  }

  get occupiedKeys(): Set<string> {
    const set = new Set<string>();
    for (const c of [this.player, ...this.enemies]) {
      if (!c.alive) continue;
      for (const cell of c.cells) set.add(keyOf(cell.x, cell.y));
    }
    return set;
  }
}
