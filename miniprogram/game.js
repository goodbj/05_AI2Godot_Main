/**
 * 颜色吸附（Color Snap）— Demo
 * 玩法：点屏幕发射彩球，撞到同色轨道球吸附；同色连成 3 个以上消除；
 *       能量条满过关。单指点击，老少皆宜。
 */

// ---- 画布初始化（小游戏入口）----
const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

// 触摸/鼠标事件给的是 CSS 逻辑像素，canvas 用的是物理像素，需要换算
let windowWidth, windowHeight;
try {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : null;
  if (info) { windowWidth = info.windowWidth; windowHeight = info.windowHeight; }
} catch (e) {}
if (!windowWidth) {
  const sys = wx.getSystemInfoSync();
  windowWidth = sys.windowWidth || sys.screenWidth;
  windowHeight = sys.windowHeight || sys.screenHeight;
}
const TOUCH_SCALE_X = W / windowWidth;
const TOUCH_SCALE_Y = H / windowHeight;
console.log('[init] canvas', W, H, 'window', windowWidth, windowHeight, 'scale', TOUCH_SCALE_X, TOUCH_SCALE_Y);

// ---- 音效（InnerAudioContext，短促不闹腾）----
function makeSound(src) {
  try {
    const a = wx.createInnerAudioContext();
    a.src = src;
    a.volume = 0.35;
    a.onError(e => console.warn('[audio] load failed', src, e));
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
// 两球之间最小弧距：略大于球直径，保证插入后不重叠
const GAP = (2 * BALL_R + 2) / TRACK_R;
const SNAP_DIST = BALL_R * 2.05;
const SHOT_SPEED = 1050;
const COLORS = ['#FF5C7A', '#4FC3F7', '#FFD54F'];

// 每关：轨道上已有的球数 + 目标分数
const LEVELS = [
  { balls: 8, goal: 3 },
  { balls: 12, goal: 4 },
  { balls: 16, goal: 5 },
  { balls: 20, goal: 6 },
];

// ---- 状态（一次性声明，避免重复 let）----
let guideTimer = 0;
let guideShowing = true;
let level = 0;
let score = 0;
let combo = 0;
let best = 0;
let balls = [];
let shots = [];
let particles = [];
let rotating = 0;
let angleOffset = 0;
let nextColor = 0;
let currentColor = 0;
let aimAngle = -Math.PI / 2;
let state = 'ready';          // ready | flying | levelup | guide
let progress = 0;
let flash = 0;
let lastTime = 0;
let animTime = 0;

// 本地最高分（只写不读会丢，开头先读回来）
try { best = wx.getStorageSync('colorSnapBest') || 0; } catch (e) {}

const GUIDE_SECONDS = 3;
let ballIdSeq = 0;
function nextId() { return ++ballIdSeq; }

// ---- 初始化关卡 ----
function initLevel() {
  const cfg = LEVELS[Math.min(level, LEVELS.length - 1)];
  balls = [];
  shots = [];
  particles = [];
  combo = 0;
  progress = 0;
  rotating = (Math.random() < 0.5 ? 1 : -1) * (0.20 + level * 0.04);
  angleOffset = 0;
  aimAngle = -Math.PI / 2;
  flash = 0;
  guideShowing = true;
  state = 'guide';
  guideTimer = GUIDE_SECONDS;

  const count = cfg.balls;
  for (let i = 0; i < count; i++) {
    // 前 6 个球固定每色 2 个，保证一上来就有可凑的目标；
    // 前两个同色时第三个强制换色，避免开局自带三连
    let c = i < COLORS.length * 2 ? (i % COLORS.length) : Math.floor(Math.random() * COLORS.length);
    if (i >= 2 && balls[i - 1].color === balls[i - 2].color && c === balls[i - 1].color) {
      const others = [0, 1, 2].filter(x => x !== c);
      c = others[Math.floor(Math.random() * others.length)];
    }
    const a = (i / count) * Math.PI * 2 + (Math.random() * 100) / 500;
    balls.push({ id: nextId(), angle: a, color: c });
  }
  currentColor = pickShooterColor();
  nextColor = pickShooterColor();
}

// 发射球只从轨道上已有的颜色里挑，绝不发"轨道上没有"的色
function pickShooterColor() {
  if (balls.length === 0) return Math.floor(Math.random() * COLORS.length);
  const available = [...new Set(balls.map(b => b.color))];
  return available[Math.floor(Math.random() * available.length)];
}

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function pos(angle) {
  return {
    x: CX + Math.cos(angle + angleOffset) * TRACK_R,
    y: CY + Math.sin(angle + angleOffset) * TRACK_R,
  };
}

// 向 targetAngle 处插入一颗球；与已有球冲突则往两侧逐级找空位，
// 找不到（轨道太挤）返回 false
function tryInsertBall(targetAngle, color) {
  let a = normAngle(targetAngle);
  const step = GAP / 2;
  let ok = false;
  for (let k = 0; k < 16; k++) {
    ok = balls.every(b => Math.abs(normAngle(b.angle - a)) > GAP);
    if (ok) break;
    a = normAngle(targetAngle + (k % 2 ? -1 : 1) * step * Math.ceil(k / 2));
  }
  if (!ok) return false;
  balls.push({ id: nextId(), angle: a, color });
  return true;
}

// 同色三连及以上消除（环形相邻，跨 ±π 接缝也能判）；带连锁，连锁全消完再判过关
function resolveMatches() {
  let removedAny = false;
  while (true) {
    if (balls.length < 3) break;
    const sorted = balls.slice().sort((a, b) => normAngle(a.angle) - normAngle(b.angle));
    const n = sorted.length;
    const ring = sorted.concat(sorted); // 长度 2n，环绕扫描不越界
    let toRemove = null;
    for (let i = 0; i < n; i++) {
      if (ring[i].color === ring[i + 1].color && ring[i].color === ring[i + 2].color) {
        toRemove = [ring[i], ring[i + 1], ring[i + 2]];
        let k = i + 3;
        while (k < i + n && ring[k].color === ring[i].color) {
          toRemove.push(ring[k]);
          k++;
        }
        break;
      }
    }
    if (!toRemove) break;

    // 粒子爆开
    toRemove.forEach(b => {
      const p = pos(b.angle);
      for (let k = 0; k < 8; k++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = 60 + Math.random() * 120;
        particles.push({
          x: p.x, y: p.y,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          life: 0.6 + Math.random() * 0.4,
          color: COLORS[b.color],
        });
      }
    });
    const ids = new Set(toRemove.map(b => b.id));
    balls = balls.filter(b => !ids.has(b.id));
    combo++;
    score += toRemove.length * 10 * Math.max(1, combo);
    progress += toRemove.length;
    flash = 0.18;
    playSound(soundMatch);
    removedAny = true;
  }
  if (score > best) {
    best = score;
    try { wx.setStorageSync('colorSnapBest', best); } catch (e) {}
  }
  // 连锁全消完再判过关，不是一消一组就过关
  if (progress >= LEVELS[Math.min(level, LEVELS.length - 1)].goal) {
    state = 'levelup';
    playSound(soundLevel);
  }
  return removedAny;
}

// 点屏发射：同一时间只允许一颗飞行球；
// 点击方向映射到「必打得到轨道」的角度上，贴边点击也不会飞出界
function shoot(x, y) {
  if (state !== 'ready') return;
  if (shots.length > 0) return;
  const dx = x - CX;
  const dy = y - SHOOTER_Y;
  let base = Math.atan2(dy, dx);
  const toCenter = -Math.PI / 2;
  // 发射点到轨道圆心的固定距离 D，角度窗口按真实几何算
  //（不能拿点击点到发射点的距离 d 代替，d 太小时窗口虚宽，球照样飞出界）
  const D = SHOOTER_Y - CY;
  const maxAngle = Math.asin(Math.min(1, TRACK_R / D));
  let lo = toCenter - maxAngle;
  let hi = toCenter + maxAngle;
  // 发射点在圆心正下方，toCenter = -PI/2，lo/hi 都在 (-PI, PI) 内，无环绕问题
  let angle = base;
  if (angle < lo) angle = lo;
  if (angle > hi) angle = hi;
  aimAngle = angle;
  shots.push({
    x: CX, y: SHOOTER_Y,
    vx: Math.cos(angle) * SHOT_SPEED,
    vy: Math.sin(angle) * SHOT_SPEED,
    color: currentColor,
    prevDist: Math.hypot(CX - CX, SHOOTER_Y - CY),
  });
  currentColor = nextColor;
  nextColor = pickShooterColor();
  state = 'flying';
}

function update(dt) {
  animTime += dt;

  // 过关画面冻结物理，只留闪光淡出
  if (state === 'levelup') {
    if (flash > 0) flash -= dt;
    return;
  }

  // 引导计时器
  if (state === 'guide') {
    guideTimer -= dt;
    if (guideTimer <= 0) {
      guideShowing = false;
      state = 'ready';
    }
  }

  angleOffset += rotating * dt;
  angleOffset = normAngle(angleOffset);
  if (flash > 0) flash -= dt;

  // 飞行球
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;

    if (s.x < -30 || s.x > W + 30 || s.y < -30 || s.y > H + 30) {
      shots.splice(i, 1);
      continue;
    }

    const dist = Math.hypot(s.x - CX, s.y - CY);
    // 只在球从轨道外侧碰到轨道环的那一帧判定吸附，不从背面粘
    const hitTrack = s.prevDist > TRACK_R + BALL_R && dist <= TRACK_R + BALL_R;
    s.prevDist = dist;

    if (hitTrack) {
      // 球碰到轨道环：插到碰撞点位置（祖玛机制，不管撞到什么色都插进去），
      // 成为轨道新球，随后查消除；插不进去（太挤）球直接消失
      const hitAngle = normAngle(Math.atan2(s.y - CY, s.x - CX) - angleOffset);
      const inserted = tryInsertBall(hitAngle, s.color);
      shots.splice(i, 1);
      if (inserted) resolveMatches();
      continue;
    }
  }

  // 飞行球全部飞完/消失 → 恢复可发射状态
  if (shots.length === 0 && state === 'flying') state = 'ready';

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
  if (state === 'ready') {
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
  const cfg = LEVELS[Math.min(level, LEVELS.length - 1)];
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`关卡 ${level + 1}`, 16, 28);
  ctx.fillText(`分数 ${score}`, 16, 50);
  ctx.textAlign = 'right';
  ctx.fillText(`最佳 ${best}`, W - 16, 28);
  ctx.fillText(`目标 ${progress}/${cfg.goal}`, W - 16, 50);

  // 能量条
  const barW = W * 0.5;
  const barX = CX - barW / 2;
  const barY = H - 30;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundedRect(barX, barY, barW, 10, 5);
  ctx.fill();
  const ratio = Math.min(1, progress / cfg.goal);
  ctx.fillStyle = '#7C4DFF';
  roundedRect(barX, barY, barW * ratio, 10, 5);
  ctx.fill();

  // 过关提示
  if (state === 'levelup') {
    // 成就验证
    const stateData = {
      killedFirstHunter: killedFirstHunter,
      score: score,
      maxCombo: combo,
      perfectDuel: perfectDuel,
      revives: revives,
      completedLevel4Evening: completedLevel4Evening,
      completedAllLevels: completedAllLevels,
    };
    const { results, passed, total } = verifyAchievements(stateData);

    // 显示成就解锁动画
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`第 ${level + 1} 关通过！`, CX, CY - 20);

    // 显示解锁的成就
    results.forEach(ach => {
      if (ach.achieved) {
        ctx.fillStyle = COLORS[ach.color];
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText(ach.name, CX + (Math.random() - 0.5) * 40, CY + (Math.random() - 0.5) * 40);
      }
    });

    ctx.font = '16px sans-serif';
    ctx.fillText('点击任意处继续', CX, CY + 24);

    // 成就已解锁，更新持久化存储
    const unlockedAchievements = results.filter(ach => ach.achieved).map(ach => ach.id);
    try {
      const currentUnlocked = wx.getStorageSync('achievementUnlocked') || [];
      const newUnlocked = [...new Set([...currentUnlocked, ...unlockedAchievements])];
      wx.setStorageSync('achievementUnlocked', newUnlocked);
    } catch (e) {
      // 存储失败不影响游戏，继续正常展示
    }
  }

  // 闪光
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.8})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawGuide() {
  if (!guideShowing || state !== 'guide') return;

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('颜色吸附 — 如何玩', CX, CY - 40);

  ctx.fillStyle = '#ffd700';
  ctx.font = '16px sans-serif';
  ctx.fillText('朝同色球点一下，球就贴上去', CX, CY - 10);
  ctx.fillStyle = '#90ee90';
  ctx.fillText('发射球只会是轨道上有的颜色', CX, CY + 12);
  ctx.fillText('同色挨着连成 3 个才消除', CX, CY + 24);
  ctx.fillText('能量条满就过关', CX, CY + 36);

  ctx.fillStyle = '#ffd700';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('点击跳过 →', CX, CY + 72);
}

function handleTouch(x, y) {
  console.log('[touch]', x, y, 'state=', state, 'W,H=', W, H);
  if (state === 'levelup') {
    level = Math.min(level + 1, LEVELS.length - 1);
    initLevel();
    return;
  }
  if (state === 'guide') {
    guideShowing = false;
    state = 'ready';
    return;
  }
  shoot(x, y);
}

wx.onTouchStart(e => {
  const t = e.touches[0];
  handleTouch(t.clientX * TOUCH_SCALE_X, t.clientY * TOUCH_SCALE_Y);
});

if (wx.onMouseDown) {
  wx.onMouseDown(e => handleTouch(e.clientX * TOUCH_SCALE_X, e.clientY * TOUCH_SCALE_Y));
}

// 切后台清空飞行球与粒子，避免残留
if (wx.onHide) {
  wx.onHide(() => {
    shots = [];
    particles = [];
  });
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
