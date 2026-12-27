import { createSurface } from './platform';
import { TUNING, speedForLength } from './constants';
import { MAP_TEMPLATES, VIEW_H, VIEW_W, createGame, render, getLayout, hitRect, UI_HITS, } from './render';
const DIRS = {
    arrowup: { x: 0, y: -1 }, w: { x: 0, y: -1 },
    arrowdown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
    arrowleft: { x: -1, y: 0 }, a: { x: -1, y: 0 },
    arrowright: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};
/** 读取「左手玩家」设置：微信端 wx.setStorageSync / 浏览器端 localStorage。 */
function loadLeftHanded() {
    try {
        const wx = globalThis.wx;
        if (wx && typeof wx.getStorageSync === 'function') {
            const v = wx.getStorageSync('maze_left_hand');
            return v === 1 || v === '1' || v === true;
        }
        if (typeof localStorage !== 'undefined') {
            return localStorage.getItem('maze_left_hand') === '1';
        }
    }
    catch { /* 存储不可用时默认右撇子 */ }
    return false;
}
function saveLeftHanded(v) {
    try {
        const wx = globalThis.wx;
        if (wx && typeof wx.setStorageSync === 'function') {
            wx.setStorageSync('maze_left_hand', v ? 1 : 0);
            return;
        }
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('maze_left_hand', v ? '1' : '0');
        }
    }
    catch { /* 存储失败不影响本次会话 */ }
}
export function boot() {
    const surface = createSurface();
    const canvas = surface.canvas;
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    canvas.style.width = `${VIEW_W}px`;
    canvas.style.height = `${VIEW_H}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Canvas 2D 上下文不可用');
    let mapIndex = 0;
    const game = createGame(MAP_TEMPLATES[0], Date.now());
    const hud = {
        time: 0, score: 0, kills: 0, length: TUNING.initialLength,
        speed: speedForLength(TUNING.initialLength), mapName: MAP_TEMPLATES[0].name,
        banner: '长吃短 · 短躲长 · 打尾减节 · 吃果变长', bannerTimer: 4,
    };
    const settings = { leftHanded: loadLeftHanded(), panelOpen: false };
    const control = { fire: false, restart: false };
    const app = { game: game, hud, control, settings, surface, restart: () => { }, nextMap: () => { } };
    const restart = () => {
        const template = MAP_TEMPLATES[mapIndex];
        const fresh = createGame(template, Date.now(), {
            onKill: (victim, killer) => {
                if (killer.kind === 'player')
                    setBanner(`击败 ${victim.label}！长度 +${TUNING.killBonus}`);
            },
            onFruit: () => setBanner('吃到星果，长度 +1'),
            onHit: (victim) => setBanner(`命中 ${victim.label}，敌长度 -1`),
            onDeath: (cause) => setBanner(cause),
            onVictory: () => setBanner('突围成功！'),
        });
        app.game = fresh;
        hud.time = 0;
        setBanner(`第 ${mapIndex + 1} 张地图：${template.name}`);
    };
    const setBanner = (msg) => {
        hud.banner = msg;
        hud.bannerTimer = 3;
    };
    app.restart = restart;
    app.nextMap = () => { mapIndex = (mapIndex + 1) % MAP_TEMPLATES.length; restart(); };
    // 键盘（设置面板打开时屏蔽玩法键，Esc/Enter 关闭面板）
    surface.onKeyDown((key) => {
        if (settings.panelOpen) {
            if (key === 'escape' || key === 'enter' || key === ' ')
                settings.panelOpen = false;
            if (key === 'h') {
                settings.leftHanded = !settings.leftHanded;
                saveLeftHanded(settings.leftHanded);
            }
            return;
        }
        if (key === 'r') {
            restart();
            return;
        }
        if (key === 'n') {
            app.nextMap();
            return;
        }
        if (key === ' ' || key === 'j') {
            control.fire = true;
            app.game.shoot();
            return;
        }
        const dir = DIRS[key];
        if (dir)
            app.game.setDirection(dir);
    });
    surface.onKeyUp((key) => {
        if (key === ' ' || key === 'j')
            control.fire = false;
    });
    /** 统一处理屏幕点击；返回 true 表示已被 UI 消费。 */
    const handleTap = (x, y) => {
        if (settings.panelOpen) {
            if (hitRect(x, y, UI_HITS.toggleRow)) {
                settings.leftHanded = !settings.leftHanded;
                saveLeftHanded(settings.leftHanded);
                return true;
            }
            if (hitRect(x, y, UI_HITS.doneBtn)) {
                settings.panelOpen = false;
                return true;
            }
            return true; // 面板打开期间点击面板外也不穿透到玩法
        }
        if (hitRect(x, y, UI_HITS.settingBtn)) {
            settings.panelOpen = true;
            return true;
        }
        if (app.game.phase !== 'playing' && hitRect(x, y, UI_HITS.againBtn)) {
            restart();
            return true;
        }
        const L = getLayout(settings.leftHanded);
        if (L.fireHit(x, y)) {
            app.game.shoot();
            control.fire = true;
            return true;
        }
        if (app.game.phase !== 'playing') {
            restart();
            return true;
        }
        return false;
    };
    surface.onPointerDown((x, y) => { handleTap(x, y); });
    // 触屏：按当前左右手布局决定摇杆/开火热区；结算页点击重开
    let touchId = -1;
    let touchOrigin = { x: 0, y: 0 };
    surface.onTouchStart((id, x, y) => {
        if (handleTap(x, y))
            return;
        const L = getLayout(settings.leftHanded);
        if (L.joyStart(x, y) && touchId < 0) {
            touchId = id;
            touchOrigin = { x, y };
        }
    });
    surface.onTouchMove((id, x, y) => {
        if (settings.panelOpen || id !== touchId)
            return;
        const dx = x - touchOrigin.x;
        const dy = y - touchOrigin.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 14)
            return;
        if (Math.abs(dx) > Math.abs(dy))
            app.game.setDirection({ x: dx > 0 ? 1 : -1, y: 0 });
        else
            app.game.setDirection({ x: 0, y: dy > 0 ? 1 : -1 });
        touchOrigin = { x, y };
    });
    surface.onTouchEnd((id) => {
        if (id === touchId)
            touchId = -1;
        if (control.fire)
            control.fire = false;
    });
    surface.onVisibilityChange(() => {
        last = performance.now();
        control.fire = false;
        touchId = -1;
    });
    // 主循环
    let last = performance.now();
    const loop = (now) => {
        const dt = Math.max(0, Math.min((now - last) / 1000, 0.05));
        last = now;
        // 设置面板打开时暂停对局与倒计时，关掉接着打
        if (!settings.panelOpen) {
            app.game.update(dt);
            hud.time = app.game.elapsed;
            hud.bannerTimer = Math.max(0, hud.bannerTimer - dt);
        }
        hud.score = app.game.score;
        hud.kills = app.game.kills;
        hud.length = app.game.player.cells.length;
        hud.speed = speedForLength(hud.length);
        hud.bannerTimer = Math.max(0, hud.bannerTimer - dt);
        render(ctx, app);
        surface.requestFrame(loop);
    };
    surface.requestFrame(loop);
    // 暴露调试句柄，供浏览器自测脚本读取状态（不影响正式玩法）
    // 加 typeof 守卫，避免旧 iOS JSCore 因缺乏 globalThis 而白屏
    if (typeof globalThis !== 'undefined') {
        globalThis.__mazeHunter = app;
    }
    return app;
}
if (typeof document !== 'undefined')
    boot();
