/** 微信小游戏 / 浏览器双端最小适配层。所有游戏代码只认这个接口。 */
export interface Surface {
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  onTouchStart(handler: (id: number, x: number, y: number) => void): void;
  onTouchMove(handler: (id: number, x: number, y: number) => void): void;
  onTouchEnd(handler: (id: number) => void): void;
  onKeyDown(handler: (key: string) => void): void;
  onKeyUp(handler: (key: string) => void): void;
  onPointerDown(handler: (x: number, y: number) => void): void;
  onVisibilityChange(handler: (hidden: boolean) => void): void;
  requestFrame(callback: (timeMs: number) => void): void;
}

/** 构造 Surface；wx 环境走全局 GameGlobal.canvas，浏览器走普通 DOM canvas。 */
export function createSurface(): Surface {
  const wx = (globalThis as unknown as { wx?: WechatMinigameGlobal }).wx;
  if (wx && typeof wx.createCanvas === 'function') {
    return createWechatSurface(wx);
  }
  return createBrowserSurface();
}

interface WechatMinigameGlobal {
  createCanvas(): HTMLCanvasElement;
  onTouchStart(cb: (e: { touches: Array<{ identifier: number; clientX: number; clientY: number }> }) => void): void;
  onTouchMove(cb: (e: { touches: Array<{ identifier: number; clientX: number; clientY: number }> }) => void): void;
  onTouchEnd(cb: (e: { changedTouches: Array<{ identifier: number }> }) => void): void;
  onTouchCancel(cb: (e: { changedTouches: Array<{ identifier: number }> }) => void): void;
  onShow(cb: () => void): void;
  onHide(cb: () => void): void;
  /** PC 端键盘事件（基础库 3.6.0+，仅 PC 平台提供；移动端无此接口）。 */
  onKeyDown?(cb: (e: { key: string; code?: string }) => void): void;
  onKeyUp?(cb: (e: { key: string; code?: string }) => void): void;
  /** PC 端窗口状态变化（基础库 3.8.8+，仅 PC 平台提供）。 */
  onWindowStateChange?(cb: (e: { state: string }) => void): void;
}

function createWechatSurface(wx: WechatMinigameGlobal): Surface {
  const canvas = wx.createCanvas();
  const startHandlers: Array<(id: number, x: number, y: number) => void> = [];
  const moveHandlers: Array<(id: number, x: number, y: number) => void> = [];
  const endHandlers: Array<(id: number) => void> = [];
  const keyDownHandlers: Array<(key: string) => void> = [];
  const keyUpHandlers: Array<(key: string) => void> = [];
  const visibilityHandlers: Array<(hidden: boolean) => void> = [];
  // 记录当前按下的键：wx.onKeyDown 无 repeat 字段，靠这个去重，防止长按连发 r/n 等一次性动作
  const pressedKeys = new Set<string>();
  const clearKeys = (): void => {
    if (pressedKeys.size === 0) return;
    const keys = Array.from(pressedKeys);
    pressedKeys.clear();
    for (const key of keys) for (const h of keyUpHandlers) h(key);
  };
  wx.onTouchStart((e) => {
    for (const t of e.touches) for (const h of startHandlers) h(t.identifier, t.clientX, t.clientY);
  });
  wx.onTouchMove((e) => {
    for (const t of e.touches) for (const h of moveHandlers) h(t.identifier, t.clientX, t.clientY);
  });
  const end = (e: { changedTouches: Array<{ identifier: number }> }) => {
    for (const t of e.changedTouches) for (const h of endHandlers) h(t.identifier);
  };
  wx.onTouchEnd(end);
  wx.onTouchCancel(end);
  wx.onShow(() => { for (const h of visibilityHandlers) h(false); });
  wx.onHide(() => { clearKeys(); for (const h of visibilityHandlers) h(true); });

  // PC 端键盘：仅基础库 3.6.0+ 的 PC 环境提供 onKeyDown/onKeyUp，移动端没有则跳过
  const registerKeyDown = wx.onKeyDown;
  const registerKeyUp = wx.onKeyUp;
  if (typeof registerKeyDown === 'function' && typeof registerKeyUp === 'function') {
    const toKey = (e: { key?: string }): string => String(e && e.key ? e.key : '').toLowerCase();
    registerKeyDown.call(wx, (e) => {
      const key = toKey(e);
      if (!key || pressedKeys.has(key)) return;
      pressedKeys.add(key);
      for (const h of keyDownHandlers) h(key);
    });
    registerKeyUp.call(wx, (e) => {
      const key = toKey(e);
      if (!key || !pressedKeys.has(key)) return;
      pressedKeys.delete(key);
      for (const h of keyUpHandlers) h(key);
    });
  }
  // PC 最小化/切走时可能收不到 keyup，清掉按下的键，防失焦卡键
  const registerWindowState = wx.onWindowStateChange;
  if (typeof registerWindowState === 'function') {
    registerWindowState.call(wx, (e) => {
      if (e && e.state === 'minimize') clearKeys();
    });
  }

  return {
    canvas,
    get width() { return canvas.width; },
    get height() { return canvas.height; },
    onTouchStart(h) { startHandlers.push(h); },
    onTouchMove(h) { moveHandlers.push(h); },
    onTouchEnd(h) { endHandlers.push(h); },
    onKeyDown(h) { keyDownHandlers.push(h); },
    onKeyUp(h) { keyUpHandlers.push(h); },
    onPointerDown() { /* 触屏走 onTouchStart；PC 鼠标左键由平台默认映射为 Touch 事件 */ },
    onVisibilityChange(h) { visibilityHandlers.push(h); },
    requestFrame(cb) { (globalThis as unknown as { requestAnimationFrame(f: (t: number) => void): void }).requestAnimationFrame(cb); },
  };
}

function createBrowserSurface(): Surface {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('缺少 #game canvas');
  const startHandlers: Array<(id: number, x: number, y: number) => void> = [];
  const moveHandlers: Array<(id: number, x: number, y: number) => void> = [];
  const endHandlers: Array<(id: number) => void> = [];
  const downHandlers: Array<(x: number, y: number) => void> = [];
  const keyDownHandlers: Array<(key: string) => void> = [];
  const keyUpHandlers: Array<(key: string) => void> = [];
  const visibilityHandlers: Array<(hidden: boolean) => void> = [];
  const scale = (client: number, origin: number, css: number, size: number): number =>
    Math.round((client - origin) * size / css);

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      for (const h of startHandlers) h(t.identifier, scale(t.clientX, rect.left, rect.width, canvas.width), scale(t.clientY, rect.top, rect.height, canvas.height));
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      for (const h of moveHandlers) h(t.identifier, scale(t.clientX, rect.left, rect.width, canvas.width), scale(t.clientY, rect.top, rect.height, canvas.height));
    }
  }, { passive: false });
  const touchEnd = (e: TouchEvent) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) for (const h of endHandlers) h(t.identifier);
  };
  canvas.addEventListener('touchend', touchEnd, { passive: false });
  canvas.addEventListener('touchcancel', touchEnd, { passive: false });
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    for (const h of downHandlers) h(scale(e.clientX, rect.left, rect.width, canvas.width), scale(e.clientY, rect.top, rect.height, canvas.height));
  });
  window.addEventListener('keydown', (e) => {
    if (!e.repeat) for (const h of keyDownHandlers) h(e.key.toLowerCase());
  });
  window.addEventListener('keyup', (e) => {
    for (const h of keyUpHandlers) h(e.key.toLowerCase());
  });
  document.addEventListener('visibilitychange', () => {
    for (const h of visibilityHandlers) h(document.hidden);
  });

  return {
    canvas,
    get width() { return canvas.width; },
    get height() { return canvas.height; },
    onTouchStart(h) { startHandlers.push(h); },
    onTouchMove(h) { moveHandlers.push(h); },
    onTouchEnd(h) { endHandlers.push(h); },
    onKeyDown(h) { keyDownHandlers.push(h); },
    onKeyUp(h) { keyUpHandlers.push(h); },
    onPointerDown(h) { downHandlers.push(h); },
    onVisibilityChange(h) { visibilityHandlers.push(h); },
    requestFrame(cb) { requestAnimationFrame(cb); },
  };
}
