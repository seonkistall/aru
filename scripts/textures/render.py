"""Render ARU's cosmetic-texture images: eight skin types and one swatch per catalogue product.

Every pixel is computed here (height field -> normals -> softbox lighting) from fixed seeds.
There is no photograph, no model output and no third-party input, so the images carry no
one else's rights. Needs numpy and Pillow, and only to regenerate; the app ships the files.
Browsers keep them for a day (next.config.ts), so an image that changes gets a new file name.

  python3 scripts/textures/render.py            # writes public/textures/*.webp
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "public" / "textures"

def noise(h, w, cell, seed):
    r = np.random.default_rng(seed)
    gh, gw = int(h / cell) + 3, int(w / cell) + 3
    g = r.random((gh, gw))
    y = np.arange(h) / cell; x = np.arange(w) / cell
    yi = y.astype(int); xi = x.astype(int)
    fy = (y - yi); fx = (x - xi)
    fy = (fy**3 * (fy * (fy * 6 - 15) + 10))[:, None]; fx = (fx**3 * (fx * (fx * 6 - 15) + 10))[None, :]
    a = g[yi][:, xi]; b = g[yi][:, xi + 1]; c = g[yi + 1][:, xi]; d = g[yi + 1][:, xi + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(h, w, cell, seed, octv=4, gain=.5):
    out = np.zeros((h, w)); amp = 1; tot = 0
    for i in range(octv):
        out += amp * noise(h, w, max(2, cell / 2**i), seed + i * 17); tot += amp; amp *= gain
    return out / tot

def blur(a, r):
    if r < 1: return a
    k = np.exp(-.5 * (np.arange(-3 * int(r), 3 * int(r) + 1) / r)**2); k /= k.sum(); p = len(k) // 2
    f = lambda m: np.apply_along_axis(lambda v: np.convolve(np.pad(v, p, mode="edge"), k, "valid"), 0, m)
    return f(f(a).T).T

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def hexc(s): s = s.lstrip("#"); return np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)]) / 255.

def shade(H, mask, base, deep, gloss=60, spec=.9, trans=.0, bg=None, relief=1.0, soft=1.0):
    gy, gx = np.gradient(H * relief)
    n = np.dstack([-gx, -gy, np.ones_like(H)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    L = np.array([-.5, -.65, .62]); L /= np.linalg.norm(L)
    L2 = np.array([.7, .3, .5]); L2 /= np.linalg.norm(L2)
    d = np.clip((n @ L) * .5 + .5, 0, 1)**1.35; d2 = np.clip(n @ L2, 0, 1)
    V = np.array([0, 0, 1.]); h1 = (L + V) / np.linalg.norm(L + V); h2 = (L2 + V) / np.linalg.norm(L2 + V)
    s = np.clip(n @ h1, 0, 1)**gloss * spec + np.clip(n @ h2, 0, 1)**(gloss * .7) * spec * .32
    # window softbox: a crisp rectangular highlight on glossy material
    rx = 2 * n[..., 2] * n[..., 0]; ry = 2 * n[..., 2] * n[..., 1]
    box = smooth(-.78, -.70, rx) * (1 - smooth(-.40, -.33, rx)) * smooth(-.86, -.78, ry) * (1 - smooth(-.42, -.34, ry))
    s = s + box * spec * .55 * soft
    fres = (1 - n[..., 2])**2.2
    thick = np.clip(H / (H.max() + 1e-6), 0, 1)
    base, deep = hexc(base), hexc(deep)
    m = d[..., None]
    col = deep * (1 - m) + base * m
    col = col * (.93 + .1 * d2[..., None])
    if trans > 0:
        under = hexc(bg) if bg else np.ones(3)
        k = (trans * (1 - smooth(.0, .9, thick)))[..., None]
        col = col * (1 - k) + under * (col * .35 + .65) * k
    col = col - fres[..., None] * .10 * (1 - base)
    col = col + s[..., None] * (1 - col * .25)
    return np.clip(col, 0, 1)

def compose(col, mask, bg, H, shadow=.22, off=(16, 20), rad=16):
    B = np.ones_like(col) * hexc(bg)
    sh = blur(np.roll(np.roll(mask, off[1], 0), off[0], 1), rad)[..., None] * shadow
    contact = blur(mask, 4)[..., None] * shadow * .5
    B = B * (1 - np.clip(sh + contact, 0, .6) * (1 - hexc(bg) * .35))
    a = mask[..., None]
    return np.clip(B * (1 - a) + col * a, 0, 1)

def grid(S): y, x = np.mgrid[0:S, 0:S].astype(float); return x / S, y / S


def swirl(S, seed, thick=78, R=.34):
    x, y = grid(S); dx, dy = x - .5, y - .52; r = np.hypot(dx, dy); a = np.arctan2(dy, dx)
    rr = r / (R * (1 + (fbm(S, S, S * .3, seed) - .5) * .16))
    inside = smooth(1.0, .965, rr)
    spiral = np.sin(a * 1 + rr * 15.5 + (fbm(S, S, S * .25, seed + 2) - .5) * 1.6)
    body = np.sqrt(np.clip(1 - rr**2.4, 0, 1))
    peak = np.exp(-(rr / .17)**2) * .55
    H = (body * .62 + (spiral * .5 + .5)**1.35 * .26 * smooth(1.0, .55, rr) * smooth(.04, .2, rr) + peak) * thick
    H = blur(H * inside, 2.4 * S / 900); return H * (S / 900), inside

def drops(S, seed, n=26, big=.15, thick=52, whole=False):
    """whole keeps every drop inside the frame, for an image that sits on a flat block."""
    r = np.random.default_rng(seed); x, y = grid(S); H = np.zeros((S, S)); M = np.zeros((S, S)); placed = []
    sizes = [big, big * .78, big * .6] + list(np.sort(r.uniform(.012, .062, n))[::-1])
    for sz in sizes:
        for _ in range(200):
            lo = sz * 1.3 + .02 if whole else .1
            cx, cy = r.uniform(lo, 1 - lo), r.uniform(lo, 1 - lo)
            if all(np.hypot(cx - a, cy - b) > (sz + c) * 1.12 for a, b, c in placed): break
        else: continue
        placed.append((cx, cy, sz)); e = r.uniform(.88, 1.14); th = r.uniform(0, 3.14)
        ux = (x - cx) * np.cos(th) + (y - cy) * np.sin(th); uy = -(x - cx) * np.sin(th) + (y - cy) * np.cos(th)
        q = np.hypot(ux * e, uy / e) / (sz * (1 + .05 * np.sin(3 * np.arctan2(uy, ux) + th * 5)))
        H = np.maximum(H, np.sqrt(np.clip(1 - q**2, 0, 1))**.8 * sz / big * thick); M = np.maximum(M, smooth(1.0, 1 - .006 / sz * 1.2, q))
    return blur(H, 1.2) * (S / 900), M

def foam(S, seed, thick=62, R=.36):
    r = np.random.default_rng(seed); x, y = grid(S); H = np.zeros((S, S)); dx, dy = x - .5, y - .5
    env = np.hypot(dx, dy) / (R * (1 + (fbm(S, S, S * .18, seed) - .5) * .5)); body = np.sqrt(np.clip(1 - env**2.2, 0, 1)); inside = smooth(1.0, .95, env)
    bub = np.zeros((S, S)); k = 0
    for _ in range(620):
        cx, cy = r.normal(.5, .19, 2); sz = r.choice([.012, .017, .024, .036, .055], p=[.34, .3, .2, .11, .05])
        x0, x1 = max(0, int((cx - sz) * S)), min(S, int((cx + sz) * S) + 1); y0, y1 = max(0, int((cy - sz) * S)), min(S, int((cy + sz) * S) + 1)
        if x1 <= x0 or y1 <= y0: continue
        q = np.hypot(x[y0:y1, x0:x1] - cx, y[y0:y1, x0:x1] - cy) / sz
        bub[y0:y1, x0:x1] = np.maximum(bub[y0:y1, x0:x1], np.sqrt(np.clip(1 - q**2, 0, 1)) * sz / .055)
    H = (body * .62 + bub * .42 * smooth(1, .8, env)) * thick
    return blur(H * inside, .9) * (S / 900), inside



def stroke(S, seed, width=.19, ridges=11, thick=58, tilt=-.6, curve=.22, length=.43, rag=1.0):
    """A spatula stroke: round loaded head, finger ridges, dry ragged tail."""
    x, y = grid(S); c, s = np.cos(tilt), np.sin(tilt)
    u = (x - .5) * c + (y - .5) * s; v = -(x - .5) * s + (y - .5) * c
    v = v + curve * (u / .5)**2 - curve * .3 + (fbm(S, S, S * .35, seed) - .5) * .05
    t = (u + length) / (2 * length)
    head = np.sqrt(np.clip(1 - np.clip((.24 - t) / .24, 0, 1)**2, 0, 1))
    w = width * head * (1 - .42 * smooth(.45, 1.05, t)) + (fbm(S, S, S * .07, seed + 5, 3) - .5) * .022 * rag * smooth(.05, .4, t)
    r = np.abs(v) / np.clip(w, .004, None)
    comb = fbm(S, S, S * .5, seed + 9) * .06 + (np.sin(v / width * ridges * 2.1 + seed) * .5 + .5) * .16 * rag
    inside = smooth(1.0, .93, r) * smooth(0, .006, t) * (1 - smooth(.985, 1.0, t + comb))
    prof = np.sqrt(np.clip(1 - np.clip(r, 0, 1)**3, 0, 1)); lip = np.exp(-((r - .84) / .11)**2) * .26
    dol = np.exp(-(((t - .17) / .17)**2 + (v / width / .72)**2)) * .85
    ph = v / width * ridges * .5 + (fbm(S, S, S * .3, seed + 3) - .5) * 2.0
    rid = (np.sin(ph * np.pi) * .5 + .5)**1.4
    H = (prof * (.46 + .40 * rid * smooth(.12, .42, t)) + lip * smooth(.02, .2, t) + dol) * thick * (1 - .4 * smooth(.4, 1, t))
    return blur(H * inside, 2.6 * S / 900) * (S / 900), inside


def blob(S, seed, R=.33, thick=95, lobes=.22):
    x, y = grid(S); dx, dy = x - .5, y - .5; a = np.arctan2(dy, dx); r = np.hypot(dx, dy)
    k = R * (1 + lobes * (.5 * np.sin(2 * a + seed) + .3 * np.sin(3 * a + seed * 2.1) + .2 * np.sin(5 * a + seed)))
    q = r / k; M = smooth(1.0, .985, q); H = np.clip(1 - q**2, 0, 1)**.55 * thick
    H = H * (1 + (fbm(S, S, S * .3, seed) - .5) * .35)
    rg = np.random.default_rng(seed)
    for _ in range(9):  # trapped air
        bx, by, bs = .5 + rg.normal(0, .11), .5 + rg.normal(0, .11), rg.uniform(.006, .02)
        q2 = np.hypot(x - bx, y - by) / bs; H = H - np.sqrt(np.clip(1 - q2**2, 0, 1)) * bs * 420
    return blur(H, 2.2 * S / 900) * (S / 900), M


def fabric(S, seed, thick=42):
    x, y = grid(S); w = fbm(S, S, S * .55, seed, 2)
    p = x * 5.2 + y * 1.7 + w * 3.2
    H = ((np.sin(p * np.pi) * .5 + .5)**1.7 * .85 + fbm(S, S, S * .22, seed + 4, 3) * .5) * thick
    return blur(H, 5 * S / 900) * (S / 900) + (fbm(S, S, 3, seed + 8, 2) - .5) * 1.1, np.ones((S, S))


def pad(S, seed, thick=54, R=.36):
    """A cotton pad: a soft disc with a pressed rim and loose fibres."""
    x, y = grid(S); dx, dy = x - .5, y - .5; r = np.hypot(dx, dy); a = np.arctan2(dy, dx)
    rr = r / (R * (1 + (fbm(S, S, S * .16, seed) - .5) * .07 + .006 * np.sin(a * 46))); inside = smooth(1.0, .972, rr)
    body = np.sqrt(np.clip(1 - rr**5, 0, 1)); rim = np.exp(-((rr - .84) / .035)**2)
    quilt = (np.sin((dx + dy) * 62) * np.sin((dx - dy) * 62)) * smooth(.80, .70, rr)
    H = (body * .72 - rim * .20 + quilt * .055 + (fbm(S, S, S * .2, seed + 4, 3) - .5) * .34) * thick
    fibre = (fbm(S, S, 5, seed + 8, 3) - .5) * 5.2 + (fbm(S, S, 14, seed + 5, 2) - .5) * 7
    return blur((H + fibre) * inside, 1.5 * S / 900) * (S / 900), inside

def stick(S, seed, thick=60):
    """Two passes of a solid stick: flat, matte, chalky at the end."""
    H1, M1 = stroke(S, seed, .115, 3, thick * .55, -.32, .02, .40, .6); H2, M2 = stroke(S, seed + 6, .115, 3, thick * .55, -.32, .02, .36, .6)
    k = int(S * .13)
    a, b, c, d = np.roll(H1, -k, 0), np.roll(M1, -k, 0), np.roll(H2, k, 0), np.roll(M2, k, 0)
    return np.maximum(a, c), np.maximum(b, d)


# bg, light, deep, builder, gloss, specular, translucency, relief, softbox
TYPES = {
    "watergel": ("#c5def0", "#a9d3ee", "#2f7fb5", lambda S: stroke(S, 11, .20, 9, 64), 95, 1.0, .45, 1.15, 1),
    "jelly": ("#d5ead0", "#b8e0ac", "#4d9d62", lambda S: blob(S, 3, .32, 100, .26), 130, 1.0, .5, 1.2, 1),
    "dew": ("#f5e27a", "#fbe98c", "#c9930f", lambda S: drops(S, 21, 24, .17, 62, True), 140, 1.0, .75, 1.4, 1),
    "foam": ("#b9c3e6", "#ffffff", "#8f9ccb", lambda S: foam(S, 4, 70, .37), 40, .5, 0, 1.0, .3),
    "cream": ("#f4b9ae", "#fff6f1", "#d99a8d", lambda S: swirl(S, 9, 84, .35), 28, .42, 0, 1.0, .25),
    "balm": ("#e8693f", "#ffc09a", "#c2431a", lambda S: stroke(S, 34, .21, 5, 74, .5, -.2, .40, .5), 60, .8, .2, 1.0, .7),
    "milk": ("#cdbfe4", "#ffffff", "#b3a1d3", lambda S: blob(S, 7, .35, 58, .34), 34, .5, 0, 1.0, .35),
    "cotton": ("#d0e3da", "#ffffff", "#a5c3b7", lambda S: pad(S, 3), 14, .12, 0, 1.0, .04),
}

# Tint = the listed lead ingredient; builder = the listed texture (lib/skus.ts).
GEL, WATER, FOAM, SERUM, CREAM, GELCREAM, LOTION, STICK, SHEET = range(9)
def make(kind, seed, bg, light, deep):
    return {
        GEL: (bg, light, deep, lambda S: blob(S, seed, .33, 92, .24), 120, 1.0, .5, 1.2, 1),
        WATER: (bg, light, deep, lambda S: drops(S, seed, 14, .19, 60), 140, 1.0, .8, 1.4, 1),
        FOAM: (bg, "#ffffff", deep, lambda S: foam(S, seed, 70, .37), 40, .5, 0, 1.0, .3),
        SERUM: (bg, light, deep, lambda S: stroke(S, seed, .17, 4, 66, -.5, .16, .42, .55), 120, 1.0, .5, 1.1, 1),
        CREAM: (bg, light, deep, lambda S: swirl(S, seed, 84, .35), 28, .42, 0, 1.0, .25),
        GELCREAM: (bg, light, deep, lambda S: stroke(S, seed, .21, 8, 70, -.55, .2, .42, .8), 60, .7, .2, 1.05, .6),
        LOTION: (bg, light, deep, lambda S: stroke(S, seed, .16, 6, 46, .45, -.16, .42, .7), 44, .55, 0, 1.0, .4),
        STICK: (bg, light, deep, lambda S: stick(S, seed), 22, .25, 0, 1.0, .15),
        SHEET: (bg, light, deep, lambda S: fabric(S, seed), 16, .16, 0, 1.0, .05),
    }[kind]

SKUS = {
    "cl1": make(GEL, 12, "#e6ebe0", "#dfe9d6", "#8fa783"), "cl2": make(GEL, 17, "#e3dcee", "#d9d0ea", "#8d7bb5"), "cl3": make(FOAM, 9, "#f0c4c0", "#ffffff", "#d59b96"),
    "tn1": make(WATER, 31, "#cfe3bd", "#c9e2ad", "#64914a"), "tn2": make(WATER, 42, "#bfd9ec", "#b6d6ee", "#3f7fae"), "tn3": make(WATER, 53, "#bfe0d2", "#b0dcca", "#3f8f74"),
    "es1": make(SERUM, 14, "#f3dda6", "#f7dd99", "#bd8a26"), "es2": make(SERUM, 27, "#f3c6cf", "#f6c2cd", "#c06a80"),
    "sr1": make(SERUM, 36, "#cfe6c4", "#c0e0ae", "#5c9a55"), "sr2": make(SERUM, 41, "#c3dcf2", "#b3d5f3", "#3a7dbd"), "sr3": make(SERUM, 58, "#fae39a", "#fbe085", "#cf9512"), "sr4": make(SERUM, 63, "#f2bfcb", "#f4b8c6", "#c45a77"),
    "cr1": make(CREAM, 5, "#c9d8ea", "#ffffff", "#9fb2c9"), "cr2": make(CREAM, 13, "#efdcc3", "#fffaf2", "#cfb18a"), "cr3": make(GELCREAM, 22, "#f1b8b0", "#fff0ec", "#d08d83"),
    "su1": make(LOTION, 15, "#dfe8cf", "#ffffff", "#b4c49c"), "su2": make(LOTION, 24, "#cfe3da", "#f3fbf7", "#94b8a9"), "su3": make(STICK, 33, "#b9d0a8", "#f1f5e6", "#93ab80"),
    "mk1": make(SHEET, 6, "#b9dcc7", "#f2f9f5", "#86b89c"), "mk2": make(SHEET, 19, "#cfe0b8", "#f6faef", "#9db880"),
    "ey1": make(CREAM, 25, "#d8cbe6", "#ffffff", "#b09dca"), "ey2": make(CREAM, 38, "#f6e08c", "#fffdf0", "#d9b54a"),
}

def job(args):
    name, spec, size, quality = args; bg, light, deep, build, gloss, sp, tr, relief, soft = spec
    H, M = build(size)
    im = compose(shade(H, M, light, deep, gloss, sp, tr, bg, relief, soft), M, bg, H, .24)
    path = OUT / f"{name}.webp"; picture = Image.fromarray((im * 255).round().astype("uint8")); picture.save(path, quality=quality, method=6)
    # The eight types also appear as swatches, tiles and week cells (<TextureImage small>).
    if name in TYPES: picture.resize((320, 320), Image.LANCZOS).save(OUT / "s" / f"{name}.webp", quality=82, method=6)
    return name, path.stat().st_size

if __name__ == "__main__":
    (OUT / "s").mkdir(parents=True, exist_ok=True)
    # Lambdas do not pickle, so workers fork with the tables already in memory.
    import multiprocessing as mp
    TASKS = [(k, v, 1080, 84) for k, v in TYPES.items()] + [(k, v, 440, 82) for k, v in SKUS.items()]
    def run(i): return job(TASKS[i])
    with mp.get_context("fork").Pool(4) as pool: done = pool.map(run, range(len(TASKS)))
    for name, size in done: print(f"{name:9s} {size / 1024:6.1f} KB")
    print(f"total {sum(s for _, s in done) / 1024:.0f} KB")
