import { createSurface } from './platform.js';
import { TUNING, speedForLength } from './constants.js';
import { MAP_TEMPLATES, VIEW_H, VIEW_W, createGame, render } from './render.js';
const DIRS = {
    arrowup: { x: 0, y: -1 }, w: { x: 0, y: -1 },
    arrowdown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
    arrowleft: { x: -1, y: 0 }, a: { x: -1, y: 0 },
    arrowright: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};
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
    const control = { fire: false, restart: false };
    const app = { game: game, hud, control, surface, restart: () => { }, nextMap: () => { } };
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
    // 键盘
    surface.onKeyDown((key) => {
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
    surface.onPointerDown((x, y) => {
        if (y > VIEW_H - 64 && x > VIEW_W - 100) {
            app.game.shoot();
            control.fire = true;
            setTimeout(() => { control.fire = false; }, 100);
            return;
        }
        if (app.game.phase !== 'playing') {
            restart();
            return;
        }
    });
    // 触屏：左半屏滑动定四向；右下开火；结算页点击重开
    let touchId = -1;
    let touchOrigin = { x: 0, y: 0 };
    surface.onTouchStart((id, x, y) => {
        if (x > VIEW_W - 100 && y > VIEW_H - 64) {
            app.game.shoot();
            control.fire = true;
            return;
        }
        if (app.game.phase !== 'playing') {
            restart();
            return;
        }
        if (x < VIEW_W * 0.6 && touchId < 0) {
            touchId = id;
            touchOrigin = { x, y };
        }
    });
    surface.onTouchMove((id, x, y) => {
        if (id !== touchId)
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
    surface.onVisibilityChange(() => { last = performance.now(); });
    // 主循环
    let last = performance.now();
    const loop = (now) => {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        app.game.update(dt);
        hud.time = app.game.elapsed;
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
    globalThis.__mazeHunter = app;
    return app;
}
if (typeof document !== 'undefined')
    boot();
