# -*- coding: utf-8 -*-
"""Issue #4 复出：1920 无码版推广视频抽帧 + QR 扫描验证脚本

输入：05_WeixinGame/.../推广视频/实际录屏_推广视频_横版_1920x1080_无码.mp4
      05_WeixinGame/.../推广视频/实际录屏_推广视频_竖版_1080x1920_无码.mp4
输出：同目录下 开头/中间/结尾/全片 1fps 拼图 + 关键帧全尺寸图 + 控制台统计
"""
import json
import os
import subprocess
import sys

import cv2
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
VID_DIR = os.environ.get(
    "PROMO_VID_DIR",
    r"E:/AI/orca_workspaces/05_AI2Godot/05_WeixinGame/miniprogram/03_multiplication-king/"
    r"03_乘法格斗王_物料/宣传物料/推广视频",
)
FONT = "C:/Windows/Fonts/msyhbd.ttc"

VIDEOS = {
    "h": os.path.join(VID_DIR, "实际录屏_推广视频_横版_1920x1080_无码.mp4"),
    "v": os.path.join(VID_DIR, "实际录屏_推广视频_竖版_1080x1920_无码.mp4"),
}

START_TS = [round(0.25 * i, 2) for i in range(11)]           # 0.00 ~ 2.50
MID_TS = [round(10.0 + 0.5 * i, 2) for i in range(10)]       # 10.0 ~ 14.5
END_TS = [round(21.0 + 0.25 * i, 2) for i in range(12)]      # 21.00 ~ 23.75
FULL_TS = [float(i) for i in range(24)]                      # 全片 1fps
KEYS = {"h": [0.50, 10.0, 23.50], "v": [0.50, 10.0, 23.50]}


def grab(cap, fps, t):
    idx = min(int(round(t * fps)), int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) - 1)
    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
    ok, frame = cap.read()
    if not ok:
        raise RuntimeError(f"grab failed t={t}")
    return cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)


def sheet(frames, ts, cols, thumb_w, thumb_h, out_path):
    rows = (len(frames) + cols - 1) // cols
    label_h = 26
    W = cols * thumb_w
    H = rows * (thumb_h + label_h)
    canvas = Image.new("RGB", (W, H), (18, 18, 22))
    d = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(FONT, 16)
    for i, (im, t) in enumerate(zip(frames, ts)):
        r, c = divmod(i, cols)
        x, y = c * thumb_w, r * (thumb_h + label_h)
        canvas.paste(Image.fromarray(im).resize((thumb_w, thumb_h), Image.LANCZOS), (x, y + label_h))
        d.text((x + 6, y + 4), f"t={t:.2f}s", font=font, fill=(255, 220, 120))
    canvas.save(out_path)
    print("sheet:", os.path.basename(out_path), canvas.size, "frames=", len(frames))


def scan_qr(path):
    cap = cv2.VideoCapture(path)
    det = cv2.QRCodeDetector()
    n = 0
    decoded = []
    empty_hits = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        payload, pts, _ = det.detectAndDecode(frame)
        if pts is not None:
            if payload:
                decoded.append((n, payload))
            else:
                empty_hits += 1
        n += 1
    cap.release()
    wechat_hits = 0
    wechat_checked = 0
    if hasattr(cv2, "wechat_qrcode_WeChatQRCode"):
        try:
            wdet = cv2.wechat_qrcode_WeChatQRCode()
            cap = cv2.VideoCapture(path)
            i = 0
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                if i % 25 == 0:
                    res, _ = wdet.detectAndDecode(frame)
                    wechat_checked += 1
                    wechat_hits += len(res)
                i += 1
            cap.release()
        except Exception as e:  # noqa: BLE001
            print("wechat detector skipped:", e)
    return {"frames": n, "decoded": decoded, "empty_detect_hits": empty_hits,
            "wechat_checked": wechat_checked, "wechat_hits": wechat_hits}


def main():
    stats = {}
    for tag, path in VIDEOS.items():
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        print(f"[{tag}] {os.path.basename(path)} {w}x{h} fps={fps} frames={total}")
        if tag == "h":
            cols, tw, th = 4, 480, 270
        else:
            cols, tw, th = 6, 180, 320
        for name, ts in [("start", START_TS), ("mid", MID_TS), ("end", END_TS), ("1fps_full", FULL_TS)]:
            frames = [grab(cap, fps, t) for t in ts]
            sheet(frames, ts, cols, tw, th, os.path.join(HERE, f"sheet_{tag}_{name}.png"))
        for t in KEYS[tag]:
            im = grab(cap, fps, t)
            label = "片头" if t < 2 else ("结尾" if t > 20 else "中部")
            p = os.path.join(HERE, f"key_{tag}_{label}_t{t:.2f}.png")
            Image.fromarray(im).save(p)
            print("key:", os.path.basename(p), im.shape[1], "x", im.shape[0])
        cap.release()
        stats[tag] = {"path": path, "w": w, "h": h, "fps": fps, "frames": total,
                      "qr": scan_qr(path)}
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
