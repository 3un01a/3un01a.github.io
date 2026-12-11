#!/usr/bin/env python3
"""
Pre-generate fast-loading thumbnails for the portfolio grid.

    python3 scripts/make-portfolio-thumbs.py            # new / changed files only
    python3 scripts/make-portfolio-thumbs.py --force    # redo everything
    python3 scripts/make-portfolio-thumbs.py --report   # also print frame scores

Reads   assets/portfolio/<section>/*      (what you drop in)
Writes  assets/portfolio-thumbs/<section>/<name>.jpg   (1280px wide, ~100-250 KB,
        metadata stripped). The grid shows these; the pop-up still opens the
        original photo / video.

Videos: samples up to 40 frames across the clip (skipping the first/last 5%,
where fades and black frames sit) and picks the most representative one by:
  - saliency   - spectral-residual saliency (Hou & Zhang, CVPR 2007): how much
                 of the frame's visual attention lands on a compact subject
  - sharpness  - variance of the Laplacian (rejects motion blur)
  - colour     - Hasler & Suesstrunk colourfulness
  - exposure   - mid-tone balance, few clipped pixels
Near-blank frames (fades, flat title cards) are rejected outright. Each score is
rank-normalised across the clip's candidates, then weighted 40/25/20/15.
Baked-in black bars (letterboxing) are trimmed from the chosen frame. If a
video already has a same-named image next to it (reel.mp4 + reel.jpg), that
image is used as the thumbnail instead.

Needs: ffmpeg/ffprobe on PATH, Python with numpy + Pillow.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "portfolio"
OUT = ROOT / "assets" / "portfolio-thumbs"
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"}
VID_EXT = {".mp4", ".webm", ".mov"}
THUMB_W = 1280
WEIGHTS = {"saliency": 0.40, "sharpness": 0.25, "colour": 0.20, "exposure": 0.15}


# --------------------------------------------------------------------------
# frame scoring
# --------------------------------------------------------------------------
def _box3(a):
    """3x3 mean filter (edge-padded)."""
    p = np.pad(a, 1, mode="edge")
    return sum(p[i:i + a.shape[0], j:j + a.shape[1]] for i in range(3) for j in range(3)) / 9.0


def saliency_focus(gray):
    """Spectral-residual saliency; returns the share of total saliency held by
    the top 5% of pixels (high = attention lands on a clear subject)."""
    small = np.asarray(Image.fromarray((gray * 255).astype(np.uint8)).resize((64, 64), Image.BILINEAR), dtype=np.float64) / 255.0
    f = np.fft.fft2(small)
    log_amp = np.log(np.abs(f) + 1e-9)
    phase = np.angle(f)
    residual = log_amp - _box3(log_amp)
    sal = np.abs(np.fft.ifft2(np.exp(residual + 1j * phase))) ** 2
    sal_img = Image.fromarray((sal / (sal.max() + 1e-12) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.5))
    s = np.asarray(sal_img, dtype=np.float64).ravel()
    total = s.sum()
    if total <= 0:
        return 0.0
    k = max(1, int(len(s) * 0.05))
    return float(np.sort(s)[-k:].sum() / total)


def sharpness(gray):
    lap = (-4 * gray[1:-1, 1:-1] + gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:])
    return float(lap.var())


def colourfulness(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rg, yb = r - g, 0.5 * (r + g) - b
    return float(np.hypot(rg.std(), yb.std()) + 0.3 * np.hypot(rg.mean(), yb.mean()))


def exposure(gray):
    m = gray.mean()
    clipped = ((gray < 0.02) | (gray > 0.98)).mean()
    return float(max(0.0, 1.0 - abs(m - 0.5) * 1.6 - clipped * 1.5))


def score_frame(img):
    im = img.convert("RGB")
    im.thumbnail((480, 480))
    rgb = np.asarray(im, dtype=np.float64) / 255.0
    gray = rgb @ np.array([0.2126, 0.7152, 0.0722])
    blank = gray.std() < 0.035 or gray.mean() < 0.03 or gray.mean() > 0.97
    return {
        "saliency": saliency_focus(gray),
        "sharpness": sharpness(gray),
        "colour": colourfulness(rgb),
        "exposure": exposure(gray),
        "blank": bool(blank),
    }


def rank_norm(values):
    order = np.argsort(np.argsort(values))
    return order / max(1, len(values) - 1)


# --------------------------------------------------------------------------
# video / image helpers
# --------------------------------------------------------------------------
def duration(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        capture_output=True, text=True, check=True).stdout
    return float(json.loads(out)["format"]["duration"])


def grab(path, t, dest, width):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", str(path), "-frames:v", "1",
         "-vf", f"scale={width}:-2", str(dest)],
        check=True)
    return Image.open(dest)


def best_frame(path, report=False):
    dur = duration(path)
    n = int(min(40, max(6, dur * 6)))
    lo, hi = dur * 0.05, dur * 0.95
    times = [lo + (hi - lo) * i / (n - 1) for i in range(n)] if dur > 0.3 else [dur / 2]
    cands = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, t in enumerate(times):
            try:
                img = grab(path, t, Path(tmp) / f"{i}.png", 480)
            except subprocess.CalledProcessError:
                continue
            s = score_frame(img)
            s["t"] = t
            cands.append(s)
    if not cands:
        return None, []
    usable = [c for c in cands if not c["blank"]] or cands
    total = np.zeros(len(usable))
    for k, w in WEIGHTS.items():
        total += w * rank_norm(np.array([c[k] for c in usable]))
    for c, s in zip(usable, total):
        c["score"] = float(s)
    best = max(usable, key=lambda c: c["score"])
    return best["t"], sorted(usable, key=lambda c: -c["score"])


def trim_letterbox(img):
    """Crop baked-in black bars (letterbox/pillarbox) from a video frame.
    Only rows/columns that are truly black are removed - near-zero mean AND no
    bright pixels - so dark scenes and starry skies are left alone."""
    g = np.asarray(img.convert("L"), dtype=np.float64) / 255.0
    h, w = g.shape

    def bar(lines, limit):
        n = 0
        for line in lines:
            if n >= limit or line.mean() > 0.03 or line.max() > 0.12:
                break
            n += 1
        return n

    def balanced(a, b):
        # real letterbox/pillarbox bars come in matching pairs; a one-sided
        # black region (dark foreground, night silhouettes) is picture, not bar
        return (a, b) if a and b and abs(a - b) <= max(4, 0.15 * max(a, b)) else (0, 0)

    top, bottom = balanced(bar(g, h // 4), bar(g[::-1], h // 4))
    left, right = balanced(bar(g.T, w // 4), bar(g.T[::-1], w // 4))
    if top + bottom + left + right == 0:
        return img
    return img.crop((left, top, w - right, h - bottom))


def save_thumb(img, dest):
    img = ImageOps.exif_transpose(img).convert("RGB")
    if img.width > THUMB_W:
        img = img.resize((THUMB_W, round(img.height * THUMB_W / img.width)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    img.save(dest, "JPEG", quality=82, optimize=True, progressive=True)  # no EXIF written


# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--force", action="store_true", help="regenerate even if up to date")
    ap.add_argument("--report", action="store_true", help="print the top candidate frames per video")
    args = ap.parse_args()

    made = skipped = 0
    for section in sorted(p for p in SRC.iterdir() if p.is_dir()):
        files = sorted(f for f in section.iterdir() if f.is_file() and not f.name.startswith("."))
        stems_with_video = {f.stem for f in files if f.suffix.lower() in VID_EXT}
        for f in files:
            ext = f.suffix.lower()
            if ext not in IMG_EXT | VID_EXT:
                continue
            if ext in IMG_EXT and f.stem in stems_with_video:
                continue  # it's a video's poster; handled with the video
            dest = OUT / section.name / f"{f.stem}.jpg"
            if not args.force and dest.exists() and dest.stat().st_mtime >= f.stat().st_mtime:
                skipped += 1
                continue

            label = f"{section.name}/{f.name}"
            if ext in IMG_EXT:
                save_thumb(Image.open(f), dest)
                print(f"image  {label}")
            else:
                poster = next((p for p in files if p.stem == f.stem and p.suffix.lower() in IMG_EXT), None)
                if poster:
                    save_thumb(Image.open(poster), dest)
                    print(f"video  {label}  (using {poster.name})")
                else:
                    t, ranked = best_frame(f, args.report)
                    if t is None:
                        print(f"video  {label}  !! could not read frames", file=sys.stderr)
                        continue
                    with tempfile.TemporaryDirectory() as tmp:
                        save_thumb(trim_letterbox(grab(f, t, Path(tmp) / "best.png", 1920)), dest)
                    print(f"video  {label}  best frame @ {t:.2f}s of {duration(f):.1f}s")
                    if args.report:
                        for c in ranked[:3]:
                            print(f"         {c['t']:7.2f}s  score {c['score']:.2f}  "
                                  f"sal {c['saliency']:.3f}  sharp {c['sharpness']:.4f}  "
                                  f"col {c['colour']:.3f}  exp {c['exposure']:.2f}")
            made += 1
    print(f"\n{made} thumbnail(s) written, {skipped} already up to date -> {OUT.relative_to(ROOT)}/")


if __name__ == "__main__":
    main()
