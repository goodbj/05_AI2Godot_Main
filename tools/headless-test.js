/**
 * 无头测试：桩掉 wx API，加载 game.js，模拟游戏循环，
 * 验证「消除三连」等场景不会抛错、不会卡死。
 * 跑法：node tools/headless-test.js
 */
const path = require('path');
const fs = require('fs');

// ---- wx 桩 ----
const store = {};
global.wx = {
  createCanvas: () => ({ width: 750, height: 1334, getContext: () => ctxStub }),
  getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667 }),
  createInnerAudioContext: () => ({ src: '', volume: 1, stop() {}, play() {}, onError() {} }),
  setStorageSync: (k, v) => { store[k] = v; },
  getStorageSync: k => store[k] || 0,
  onTouchStart: () => {},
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

// requestAnimationFrame 桩：手动步进
let rafQueue = [];
global.requestAnimationFrame = fn => { rafQueue.push(fn); return rafQueue.length; };

// 加载 game.js（顶层自执行，没导出状态，所以通过观察行为验证）
require(path.join(__dirname, '..', 'miniprogram', 'game.js'));

// ---- 手动步进游戏帧 ----
function stepFrames(n, dtSec = 1 / 60) {
  for (let f = 0; f < n; f++) {
    const q = rafQueue; rafQueue = [];
    const t = (f + 1) * dtSec * 1000;
    q.forEach(fn => fn(t));
  }
}

// ---- 注入一次点击：模拟 onTouchStart 事件 ----
function tap(x, y) {
  // game.js 内部 TOUCH_SCALE_X = 750/375 = 2，直接传 canvas 坐标
  const e = { touches: [{ clientX: x / 2, clientY: y / 2 }] };
  // 重新绑定过 wx.onTouchStart 之后才能拿到；game.js 注册时 wx.onTouchStart 是 noop，
  // 所以这里直接重跑注册逻辑拿 handler
}

// 由于 wx.onTouchStart 被桩成 noop，改为直接抓 handler：
let touchHandler = null;
global.wx.onTouchStart = fn => { touchHandler = fn; };
// game.js 只在加载时注册一次，无法重新加载；改用另一种方式：
// 直接读取 game.js 的源码里 handleTouch 不可达，所以这里用一个
// 「二次加载」技巧：在干净模块缓存里再加载一次拿 handler。
delete require.cache[require.resolve(path.join(__dirname, '..', 'miniprogram', 'game.js'))];
require(path.join(__dirname, '..', 'miniprogram', 'game.js'));
// 注：第二次加载会再建一套状态（balls 等是模块私有），
// 实际操作的是第二套状态——没关系，验证的是「逻辑不抛错」。

function tapCanvas(x, y) {
  if (!touchHandler) throw new Error('touchHandler not captured');
  touchHandler({ touches: [{ clientX: x / 2, clientY: y / 2 }] });
}

// ---- 测试 1：跑 600 帧（10 秒），任何异常都会让脚本崩 ----
console.log('[T1] 跑 600 帧无异常...');
stepFrames(600);
console.log('[T1] OK');

// ---- 测试 2：连续点击 200 次（快速连点），不抛错 ----
console.log('[T2] 连点 200 次...');
for (let i = 0; i < 200; i++) {
  // 随机点屏幕各处（含贴边）
  const x = Math.random() * 750;
  const y = Math.random() * 1334;
  tapCanvas(x, y);
  stepFrames(60); // 每点之后跑 1 秒
}
console.log('[T2] OK');

// ---- 测试 3：大量消除场景（球很多时），不抛错 ----
console.log('[T3] 球密场景...');
// 第二套模块状态无法直接访问 balls，只能通过行为验证：
// 疯狂点 300 次 + 每步 30 帧，覆盖各种密度
for (let i = 0; i < 300; i++) {
  tapCanvas(375 + (Math.random() - 0.5) * 600, 500 + Math.random() * 300);
  stepFrames(30);
}
console.log('[T3] OK');

console.log('\nALL TESTS PASSED — 无异常、无卡死');
