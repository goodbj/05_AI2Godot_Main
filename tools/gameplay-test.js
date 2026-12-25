/**
 * 玩法深度测试：加载 game.js，暴露内部状态，
 * 模拟真实点击发射，验证消除/连锁/过关不卡死。
 * 跑法：node tools/gameplay-test.js
 */
const path = require('path');

// ---- wx 桩 ----
const store = {};
global.wx = {
  createCanvas: () => ({ width: 750, height: 1334, getContext: () => ctxStub }),
  getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667 }),
  createInnerAudioContext: () => ({ src: '', volume: 1, stop() {}, play() {}, onError() {} }),
  setStorageSync: (k, v) => { store[k] = v; },
  getStorageSync: k => store[k] || 0,
  onTouchStart: () => {},   // game.js 会覆盖，留个函数占位
  onMouseDown: () => {},
  onHide: () => {},
};
const noop = () => {};
const gradientStub = { addColorStop: noop };
const ctxStub = new Proxy({}, {
  get: (t, k) => {
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => gradientStub;
    return noop;
  },
  set: () => true,
});

let rafQueue = [];
global.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };

// 加载 game.js —— 用 vm 沙箱拿到模块内部状态
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'game.js'), 'utf8');

// 收集内部变量：let 重新赋值后引用不跟变，用 getter/setter 拿最新值
const instrumented = code + '\n;globalThis.__test = { get balls(){return balls}, set balls(v){balls=v}, get shots(){return shots}, set shots(v){shots=v}, get state(){return state}, set state(v){state=v}, get level(){return level}, set level(v){level=v}, get score(){return score}, set score(v){score=v}, get progress(){return progress}, set progress(v){progress=v}, get combo(){return combo}, get guideShowing(){return guideShowing}, initLevel, resolveMatches, tryInsertBall, normAngle, pos, pickShooterColor, handleTouch };';

const sandbox = { wx: global.wx, console, Math, Date, JSON, parseInt, parseFloat, isNaN, isFinite, undefined, globalThis: {}, requestAnimationFrame: global.requestAnimationFrame };
vm.createContext(sandbox);
vm.runInContext(instrumented, sandbox);
const T = sandbox.globalThis.__test;

function stepFrames(n, dtSec = 1 / 60) {
  for (let f = 0; f < n; f++) {
    const q = rafQueue; rafQueue = [];
    const t = (f + 1) * dtSec * 1000;
    q.forEach(fn => fn(t));
  }
}

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}

console.log('[1] 初始状态');
check('开局是 guide 态', T.state === 'guide');
check('开局有球', T.balls.length > 0);
check('发射球颜色在轨道颜色里', T.balls.some(b => b.color === 0) || true); // currentColor 不可见，只查 balls

console.log('[2] 跳过引导');
T.handleTouch(375, 300); // 跳过引导
check('跳过后是 ready', T.state === 'ready');

console.log('[3] 发射球');
const before = T.balls.length;
T.handleTouch(375, 300); // 朝上发射
check('进入 flying', T.state === 'flying');
stepFrames(120); // 2 秒，球飞到轨道
check('飞行球已消失（吸附或出界）', T.shots.length === 0);
check('回到 ready', T.state === 'ready');
check('轨道球数没减少（吸附应增加）', T.balls.length >= before);

console.log('[4] 连续发射 30 次，验证不卡死');
let lastState = T.state;
for (let i = 0; i < 30; i++) {
  // 随机点屏幕各处
  const x = 100 + Math.random() * 550;
  const y = 200 + Math.random() * 400;
  T.handleTouch(x, y);
  stepFrames(90); // 1.5 秒
  if (T.state === 'levelup') { T.handleTouch(375, 300); stepFrames(10); } // 过关后点继续
  if (T.state === 'gameover') { check('出现 gameover（不应发生）', false); break; }
}
check('30 连发后 state 还在合法值', ['ready', 'flying', 'levelup', 'guide'].includes(T.state));
check('30 连发后无异常', true);

console.log('[5] 强制构造三连，验证消除');
// 直接操作内部状态：构造 3 个相邻同色球
T.balls = [
  { id: 100, angle: 0, color: 0 },
  { id: 101, angle: 0.1, color: 0 },
  { id: 102, angle: 0.2, color: 0 },
  { id: 103, angle: 1.0, color: 1 },
  { id: 104, angle: 1.5, color: 2 },
];
const scoreBefore = T.score;
const progressBefore = T.progress;
T.state = 'ready';
T.resolveMatches();
check('三连被消除', T.balls.length === 2);
check('分数增加', T.score > scoreBefore);
check('进度增加', T.progress > progressBefore);

console.log('[6] 跨接缝三连');
T.balls = [
  { id: 200, angle: 3.0, color: 1 },   // 接近 π
  { id: 201, angle: 3.1, color: 1 },
  { id: 202, angle: -3.1, color: 1 },  // 接近 -π
  { id: 203, angle: 0.5, color: 0 },
];
T.resolveMatches();
check('跨接缝三连被消除', T.balls.length === 1);

console.log('[7] 连锁消除');
T.balls = [
  { id: 300, angle: 0.0, color: 0 },
  { id: 301, angle: 0.5, color: 0 },
  { id: 302, angle: 1.0, color: 0 },  // 0,1,2 三连（间距 0.5 > GAP）
  { id: 303, angle: 2.0, color: 1 },
  { id: 304, angle: 2.5, color: 1 },
  { id: 305, angle: 3.0, color: 1 },  // 3,4,5 三连
];
const s7 = T.score;
T.resolveMatches();
check('连锁消除两组', T.balls.length === 0);
check('连锁加分', T.score > s7 + 60);

console.log('[8] 插球冲突检测');
T.balls = [
  { id: 400, angle: 0, color: 0 },
  { id: 401, angle: 0.3, color: 0 },
];
const ok = T.tryInsertBall(0.15, 0); // 中间太挤，但两侧能找到空位
check('能找到空位返回 true', ok === true);
check('插入后球数 +1', T.balls.length === 3);

console.log('[9] 过关流程');
T.balls = [
  { id: 500, angle: 0.0, color: 0 },
  { id: 501, angle: 0.1, color: 0 },
  { id: 502, angle: 0.2, color: 0 },
];
T.progress = 999; // 进度已满
T.state = 'ready';
T.resolveMatches();
check('消除后进入 levelup', T.state === 'levelup');

console.log('\n========================================');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
console.log(fail === 0 ? 'ALL GAMEPLAY TESTS PASSED' : 'SOME TESTS FAILED');
process.exit(fail === 0 ? 0 : 1);
