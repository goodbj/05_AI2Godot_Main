/**
 * 颜色吸附（Color Snap）— Demo 说明 + 操作引导
 * 玩法：点下方色块发射彩球，撞到同色轨道球就吸附并连成一串；
 *       同色连成 3 个及以上即整串消除，蓄满能量条过关。
 * 操作：单指点击/触摸，老少皆宜。
 */

// ---- 画布初始化（小游戏入口）----
const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
// 触摸事件给的是 CSS 逻辑像素，canvas 用的是物理像素，需要换算
const sysInfo = wx.getSystemInfoSync();
const TOUCH_SCALE_X = W / sysInfo.windowWidth;
const TOUCH_SCALE_Y = H / sysInfo.windowHeight;
console.log('[init] canvas', W, H, 'window', sysInfo.windowWidth, sysInfo.windowHeight, 'scale', TOUCH_SCALE_X, TOUCH_SCALE_Y);

// ---- 音效（InnerAudioContext，短促不闹腾）----
function makeSound(src) {
  try {
    const a = wx.createInnerAudioContext();
    a.src = src;
    a.volume = 0.35;
    return a;
  } catch (e) {
    return null;
  }
}
const soundMatch = makeSound('assets/match.wav');
const soundLevel = makeSound('assets/levelup.wav');
function playSound(audio) {
  if (audio) {
    try { audio.stop(); audio.play(); } catch (e) {}
  }
}

// ---- 常量 ----
const CX = W / 2;
const CY = H * 0.40;
const TRACK_R = Math.min(W, H) * 0.27;
const SHOOTER_Y = H * 0.87;
const BALL_R = Math.min(W, H) * 0.031;
const GAP = 0.12;
const SNAP_DIST = BALL_R * 2.4;
const SHOT_SPEED = 1050;
const COLORS = ['#FF5C7A', '#4FC3F7', '#FFD54F'];

// 每关：轨道上已有的球数 + 目标分数
const LEVELS = [
  { balls: 8, goal: 3 },
  { balls: 12, goal: 4 },
  { balls: 16, goal: 5 },
  { balls: 20, goal: 6 },
];

// ---- 状态（一次性声明，避免重复 let）——
let guideTimer = 0;
let guideShowing = true;           // 是否正在显示引导
let level = 0;                     // 关卡编号
let score = 0;                     // 当前分数
let combo = 0;                     // 连击计数
let best = 0;                      // 最高分
let balls = [];                    // 轨道上的球 [{angle, color}]
let shots = [];                    // 飞行中的球 [{x, y, vx, vy, color}]
let particles = [];                // 粒子特效 [{x, y, vx, vy, life, color}]
let rotating = 0;                  // 轨道角速度（弧度/秒）
let angleOffset = 0;               // 当前轨道旋转量
let nextColor = 0;                 // 下一个待发射球颜色索引
let currentColor = 0;              // 发射器中球颜色索引
let aimAngle = -Math.PI / 2;       // 当前瞄准角度
let state = 'ready';               // ready | aiming | flying | clearing | levelup | guide | gameover
let progress = 0;                  // 目标进度
let flash = 0;                     // 闪光持续计时
let lastTime = 0;                  // 上一帧时间戳（ms）
let animTime = 0;

// ---- 引导相关常量 ----
const GUIDE_SECONDS = 3;           // 首次自动演示时长

// ---- 初始化关卡 ----
function initLevel() {
  const cfg = LEVELS[Math.min(level, LEVELS.length - 1)];
  balls = [];
  shots = [];
  particles = [];
  combo = 0;
  progress = 0;
  rotating = (rand(2) ? 1 : -1) * (0.20 + level * 0.04);
  angleOffset = 0;
  state = 'guide';          // 先进入引导态
  guideTimer = GUIDE_SECONDS;

  // 在轨道上均匀撒球：每种颜色至少 2 个，保证一上来就有可凑的目标
  const count = cfg.balls;
  const colorList = [];
  for (let c = 0; c < COLORS.length; c++) {
    colorList.push(c, c); // 每种颜色至少 2 个
  }
  while (colorList.length < count) colorList.push(rand(COLORS.length));
  // 洗牌（Fisher-Yates）
  for (let i = colorList.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    const tmp = colorList[i]; colorList[i] = colorList[j]; colorList[j] = tmp;
  }
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand(100) / 500;
    balls.push({ angle: a, color: colorList[i] });
  }
  currentColor = pickShooterColor();
  nextColor = pickShooterColor();
}

// 发射球只从轨道上已有的颜色里挑，绝不发"轨道上没有"的色
function pickShooterColor() {
  if (balls.length === 0) return rand(COLORS.length);
  const available = [...new Set(balls.map(b => b.color))];
  return available[rand(available.length)];
}

// ---- 引导绘制 ----
function drawGuide() {
  if (!guideShowing || state !== 'guide') return;

  // 半透明遮罩
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(0, 0, W, H);

  // 标题
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `bold 24px sans-serif`;
  ctx.fillText('颜色吸附 — 如何玩', CX, CY - 40);

  // 第 1 条
  ctx.fillStyle = '#ffd700';
  ctx.font = `16px sans-serif`;
  ctx.fillText('朝同色球点一下，球就贴上去', CX, CY - 10);
  // 第 2 条
  ctx.fillStyle = '#90ee90';
  ctx.fillText('发射球只会是轨道上有的颜色', CX, CY + 12);
  // 第 3 条
  ctx.fillStyle = '#90ee90';
  ctx.fillText('同色挨着连成 3 个才消除', CX, CY + 24);
  // 第 4 条
  ctx.fillStyle = '#90ee90';
  ctx.fillText('4. 能量条满就过关', CX, CY + 36);
  // 继续提示
  ctx.fillStyle = '#ffd700';
  ctx.font = `bold 18px sans-serif`;
  ctx.fillText('点击继续 →', CX, CY + 70);
}

// ---- 常用工具函数 ----
function rand(n) { return Math.floor(Math.random() * n); }

function pos(angle) {
  return {
    x: CX + Math.cos(angle + angleOffset) * TRACK_R,
    y: CY + Math.sin(angle + angleOffset) * TRACK_R,
  };
}

function findSnapTarget(shot) {
  let bestI = -1;
  let bestD = SNAP_DIST;
  for (let i = 0; i < balls.length; i++) {
    if (balls[i].color !== shot.color) continue;
    const p = pos(balls[i].angle);
    const d = Math.hypot(p.x - shot.x, p.y - shot.y);
    if (d < bestD) { bestD = d; bestI = i; }
  }
  return bestI;
}

function insertBall(targetAngle, color) {
  let a = targetAngle;
  const step = 0.09;
  for (let k = 0; k < 12; k++) {
    const ok = balls.every(b => Math.abs(normAngle(b.angle - a)) > GAP);
    if (ok) break;
    a = targetAngle + (k % 2 ? -1 : 1) * step * Math.ceil(k / 2);
    a = normAngle(a);
  }
  balls.push({ angle: a, color });
}

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function resolveMatches() {
  if (balls.length < 3) return false;
  const sorted = balls.slice().sort((a, b) => normAngle(a.angle) - normAngle(b.angle));
  const n = sorted.length;
  let toRemove = null;
  for (let i = 0; i < n; i++) {
    const color = sorted[i].color;
    let j = i;
    while (j < n && sorted[j].color === color) j++;
    if (j - i >= 3) { toRemove = sorted.slice(i, j); break; }
  }
  if (!toRemove) return false;

  // 粒子爆开
  toRemove.forEach(b => {
    const p = pos(b.angle);
    for (let k = 0; k < 8; k++) {
      const a = rand(360) * Math.PI / 180;
      const sp = 60 + rand(120);
      particles.push({
        x: p.x, y: p.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.6 + Math.random() * 0.4,
        color: COLORS[b.color],
      });
    }
  });
  balls = balls.filter(b => !toRemove.includes(b));
  combo++;
  score += toRemove.length * 10 * Math.max(1, combo);
  progress += toRemove.length;
  flash = 0.18;
  playSound(soundMatch);   // 消除"叮"
  if (score > best) {
    best = score;
    try { wx.setStorageSync('colorSnapBest', best); } catch (e) {}
  }
  if (progress >= LEVELS[Math.min(level, LEVELS.length - 1)].goal) {
    state = 'levelup';
    playSound(soundLevel);   // 过关"小铃铛"
  }
  return true;
}

function shoot(x, y) {
  if (state !== 'ready' && state !== 'aiming' && state !== 'guide') return;
  // 在引导态，直接进入 ready 并发射
  if (state === 'guide') {
    state = 'ready';
  }
  const dx = x - CX;
  const dy = y - SHOOTER_Y;
  // 限制角度必须朝上（-175° ~ -5°），防止朝下飞
  let angle = Math.atan2(dy, dx);
  if (angle > -0.08) angle = -0.08;          // 右下角被点 → 朝右上
  if (angle < -Math.PI + 0.08) angle = -Math.PI + 0.08; // 左下角被点 → 朝左上
  aimAngle = angle;
  shots.push({
    x: CX, y: SHOOTER_Y,
    vx: Math.cos(aimAngle) * SHOT_SPEED,
    vy: Math.sin(aimAngle) * SHOT_SPEED,
    color: currentColor,
  });
  currentColor = nextColor;
  nextColor = pickShooterColor();
  state = 'flying';
}

function update(dt) {
  animTime += dt;

  // 引导计时器
  if (state === 'guide') {
    guideTimer -= dt;
    if (guideTimer <= 0) {
      guideShowing = false; // 隐藏引导
      state = 'ready';      // 变为正常游戏状态
    }
  }

  angleOffset += rotating * dt;
  if (flash > 0) flash -= dt;

  // 飞行球
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;

    if (s.x < -30 || s.x > W + 30 || s.y < -30 || s.y > H + 30) {
      shots.splice(i, 1);
      if (shots.length === 0) state = 'ready';
      continue;
    }

    const dist = Math.hypot(s.x - CX, s.y - CY);
    // 只有球飞到轨道环附近（距圆心接近 TRACK_R）才判定吸附；
    // 不能再写 dist > 阈值——球一出生就在外面，会当场被误判撞轨道而删除。
    if (Math.abs(dist - TRACK_R) <= BALL_R * 2) {
      const target = findSnapTarget(s);
      if (target >= 0) {
        const b = balls[target];
        const a = normAngle(Math.atan2(s.y - CY, s.x - CX) - angleOffset);
        insertBall(a, s.color);
        shots.splice(i, 1);
        state = 'clearing';
        resolveMatches();
        // 消除后不管成没成，只要没过关就恢复可发射状态（治 state 卡 clearing）
        if (state !== 'levelup') state = 'ready';
      }
      // 没撞到同色球：让球继续飞，不删除（出界后由上面的边界判断清掉）
    }
  }

  // 粒子
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function roundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function draw() {
  // 背景
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#101424');
  g.addColorStop(1, '#1d2440');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 引导绘制（首次进入必显）
  drawGuide();

  // 轨道
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = BALL_R * 2.6;
  ctx.beginPath();
  ctx.arc(CX, CY, TRACK_R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(CX, CY, TRACK_R, 0, Math.PI * 2);
  ctx.stroke();

  // 中心装饰
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.beginPath();
  ctx.arc(CX, CY, TRACK_R * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = `bold ${Math.round(BALL_R * 1.1)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('颜色吸附', CX, CY - BALL_R * 0.4);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.font = `${Math.round(BALL_R * 0.75)}px sans-serif`;
  ctx.fillText('同色三个就消', CX, CY + BALL_R * 0.8);

  // 轨道球
  balls.forEach(b => {
    const p = pos(b.angle);
    ctx.fillStyle = COLORS[b.color];
    ctx.beginPath();
    ctx.arc(p.x, p.y, BALL_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(p.x - BALL_R * 0.3, p.y - BALL_R * 0.3, BALL_R * 0.3, 0, Math.PI * 2);
    ctx.fill();
  });

  // 飞行球
  shots.forEach(s => {
    ctx.fillStyle = COLORS[s.color];
    ctx.beginPath();
    ctx.arc(s.x, s.y, BALL_R, 0, Math.PI * 2);
    ctx.fill();
  });

  // 粒子
  particles.forEach(p => {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, BALL_R * 0.35, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // 发射器底座
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath();
  ctx.arc(CX, SHOOTER_Y, BALL_R * 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS[currentColor];
  ctx.beginPath();
  ctx.arc(CX, SHOOTER_Y, BALL_R * 1.1, 0, Math.PI * 2);
  ctx.fill();

  // 瞄准虚线
  if (state === 'aiming' || state === 'ready') {
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(CX, SHOOTER_Y - BALL_R * 1.5);
    ctx.lineTo(CX + Math.cos(aimAngle) * 120, SHOOTER_Y + Math.sin(aimAngle) * 120);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 顶部状态栏
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`关卡 ${level + 1}`, 16, 28);
  ctx.fillText(`分数 ${score}`, 16, 50);
  ctx.textAlign = 'right';
  ctx.fillText(`最佳 ${best}`, W - 16, 28);
  ctx.fillText(`目标 ${progress}/${LEVELS[Math.min(level, LEVELS.length - 1)].goal}`, W - 16, 50);

  // 能量条
  const barW = W * 0.5;
  const barX = CX - barW / 2;
  const barY = H - 30;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundedRect(barX, barY, barW, 10, 5);
  ctx.fill();
  const ratio = Math.min(1, progress / LEVELS[Math.min(level, LEVELS.length - 1)].goal);
  ctx.fillStyle = '#7C4DFF';
  roundedRect(barX, barY, barW * ratio, 10, 5);
  ctx.fill();

  // 过关提示
  if (state === 'levelup') {
    ctx.fillStyle = flash > 0 ? 'rgba(124,77,255,0.35)' : 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`第 ${level + 1} 关通过！`, CX, CY - 20);
    ctx.font = '16px sans-serif';
    ctx.fillText('点击任意处继续', CX, CY + 24);
  }

  // 闪光
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.8})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function handleTouch(x, y) {
  console.log('[touch]', x, y, 'state=', state, 'W,H=', W, H);
  if (state === 'levelup') {
    level++;
    if (level >= LEVELS.length) level = 0;
    initLevel();
    return;
  }
  shoot(x, y);
}

wx.onTouchStart(e => {
  const t = e.touches[0];
  handleTouch(t.clientX * TOUCH_SCALE_X, t.clientY * TOUCH_SCALE_Y);
});

if (wx.onMouseDown) {
  wx.onMouseDown(e => handleTouch(e.clientX, e.clientY));
}

function loop(t) {
  const dt = Math.min(0.033, (t - lastTime) / 1000 || 0);
  lastTime = t;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

// 初始化并启动
initLevel();
requestAnimationFrame(loop);