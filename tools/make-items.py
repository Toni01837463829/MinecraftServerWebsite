#!/usr/bin/env python3
"""Makes the item list (site/items.js) and the item pictures (site/textures/items/) for the Farms page.

How to use:
  1. Get the Minecraft assets for the server version, for example with
     git clone --depth 1 --filter=blob:none -b 26.3 https://github.com/InventivetalentDev/minecraft-assets
     (only assets/minecraft/items, models, textures/item, textures/block, textures/entity and lang are needed).
  2. python3 tools/make-items.py <path to minecraft-assets>
Needs Python 3 with Pillow and numpy.
Items use their flat picture. Blocks are drawn as a small 3D picture, like in the inventory.
"""
import json, math, os, sys
import numpy as np
from PIL import Image

SRC = os.path.join(sys.argv[1], "assets", "minecraft")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "site", "textures", "items")
OUT_JS = os.path.join(ROOT, "site", "items.js")
SIZE = 32          # size of the 3D block pictures
SS = 4             # draw 4x bigger, then shrink (smooth edges)

def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)

def strip_ns(name):
    return name.split(":", 1)[1] if ":" in name else name

# ---------- textures

_tex = {}
def texture(name):
    """RGBA numpy array (float 0..1) of a texture like 'block/stone'. Animated textures: first frame."""
    name = strip_ns(name)
    if name not in _tex:
        path = os.path.join(SRC, "textures", name + ".png")
        if not os.path.exists(path):
            _tex[name] = None
        else:
            img = Image.open(path).convert("RGBA")
            w, h = img.size
            if h > w and os.path.exists(path + ".mcmeta"):
                img = img.crop((0, 0, w, w))
            _tex[name] = np.asarray(img, dtype=np.float32) / 255.0
    return _tex[name]

def argb(value):
    value &= 0xFFFFFFFF
    return np.array([(value >> 16) & 255, (value >> 8) & 255, value & 255], dtype=np.float32) / 255.0

GRASS = argb(0x79C05A)

def tint_color(tints, index):
    if index is None or index < 0 or not tints or index >= len(tints):
        return None
    t = tints[index]
    kind = strip_ns(t.get("type", ""))
    if kind == "constant":
        return argb(t["value"])
    if kind == "grass":
        return GRASS
    if "default" in t:
        return argb(t["default"])
    return None

# ---------- block / item models

_models = {}
def model(name):
    """Model with parents merged: textures (resolved), elements, gui display, generated flag."""
    name = strip_ns(name)
    if "/" not in name:
        name = "item/" + name
    if name in _models:
        return _models[name]
    chain, cur = [], name
    while cur:
        if cur.startswith("builtin/"):
            chain.append({"builtin": cur})
            break
        path = os.path.join(SRC, "models", cur + ".json")
        if not os.path.exists(path):
            break
        m = load_json(path)
        chain.append(m)
        cur = strip_ns(m["parent"]) if "parent" in m else None
    textures, elements, gui, generated = {}, None, None, False
    for m in reversed(chain):
        if m.get("builtin") == "builtin/generated":
            generated = True
        textures.update(m.get("textures", {}))
        if "elements" in m:
            elements = m["elements"]
            generated = False
        if "gui" in m.get("display", {}):
            gui = m["display"]["gui"]
    def resolve(v, depth=0):
        if isinstance(v, dict):
            v = v.get("sprite")
        while isinstance(v, str) and v.startswith("#") and depth < 10:
            v = textures.get(v[1:])
            if isinstance(v, dict):
                v = v.get("sprite")
            depth += 1
        return v if isinstance(v, str) and not v.startswith("#") else None
    res = {k: resolve(v) for k, v in textures.items()}
    _models[name] = {"textures": res, "elements": elements, "gui": gui, "generated": generated}
    return _models[name]

# ---------- drawing

def flat(layers):
    """Stack texture layers [(texture array, tint)] into one picture."""
    base = None
    for tex, tint in layers:
        if tex is None:
            continue
        t = tex.copy()
        if tint is not None:
            t[..., :3] *= tint
        if base is None:
            base = t
            continue
        if t.shape != base.shape:
            t = np.asarray(Image.fromarray((t * 255).astype(np.uint8)).resize(base.shape[1::-1], Image.NEAREST), dtype=np.float32) / 255
        a = t[..., 3:4]
        out_a = a + base[..., 3:4] * (1 - a)
        rgb = (t[..., :3] * a + base[..., :3] * base[..., 3:4] * (1 - a)) / np.maximum(out_a, 1e-6)
        base = np.concatenate([rgb, out_a], axis=2)
    return base

def rot_matrix(axis, deg):
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    if axis == "x":
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == "y":
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def face_corners(f, t, face):
    x1, y1, z1 = f
    x2, y2, z2 = t
    return {
        "north": [(x2, y2, z1), (x1, y2, z1), (x1, y1, z1), (x2, y1, z1)],
        "south": [(x1, y2, z2), (x2, y2, z2), (x2, y1, z2), (x1, y1, z2)],
        "west":  [(x1, y2, z1), (x1, y2, z2), (x1, y1, z2), (x1, y1, z1)],
        "east":  [(x2, y2, z2), (x2, y2, z1), (x2, y1, z1), (x2, y1, z2)],
        "up":    [(x1, y2, z1), (x2, y2, z1), (x2, y2, z2), (x1, y2, z2)],
        "down":  [(x1, y1, z2), (x2, y1, z2), (x2, y1, z1), (x1, y1, z1)],
    }[face]

def default_uv(f, t, face):
    x1, y1, z1 = f
    x2, y2, z2 = t
    return {
        "down": [x1, 16 - z2, x2, 16 - z1], "up": [x1, z1, x2, z2],
        "north": [16 - x2, 16 - y2, 16 - x1, 16 - y1], "south": [x1, 16 - y2, x2, 16 - y1],
        "west": [z1, 16 - y2, z2, 16 - y1], "east": [16 - z2, 16 - y2, 16 - z1, 16 - y1],
    }[face]

def euler(rot):
    rx, ry, rz = (rot or [0, 0, 0])
    return rot_matrix("x", rx) @ rot_matrix("y", ry) @ rot_matrix("z", rz)

BLOCK_GUI = {"rotation": [30, 225, 0], "translation": [0, 0, 0], "scale": [0.625, 0.625, 0.625]}

def quads_of(m, tints, offset=(0, 0, 0)):
    """Faces of a model as [(4 corners in model space, uv corners, texture, tint, shade)]."""
    out = []
    for el in m["elements"] or []:
        f = np.array(el["from"], dtype=float)
        t = np.array(el["to"], dtype=float)
        rot = el.get("rotation")
        mats = []
        if rot:
            origin = np.array(rot.get("origin", [8, 8, 8]), dtype=float)
            if "axis" in rot:
                mats.append(rot_matrix(rot["axis"], rot.get("angle", 0)))
            for ax in "xyz":
                if isinstance(rot.get(ax), (int, float)):
                    mats.append(rot_matrix(ax, rot[ax]))
        for face, fd in el.get("faces", {}).items():
            tex = texture(m["textures"].get(fd.get("texture", "").lstrip("#"), "") or "") if fd.get("texture") else None
            if tex is None:
                continue
            pts = np.array(face_corners(f, t, face), dtype=float)
            if mats:
                for M in mats:
                    pts = (pts - origin) @ M.T + origin
            pts = pts + np.array(offset, dtype=float)
            u1, v1, u2, v2 = fd.get("uv") or default_uv(f, t, face)
            uvs = [(u1, v1), (u2, v1), (u2, v2), (u1, v2)]
            r = (fd.get("rotation", 0) // 90) % 4
            uvs = uvs[r:] + uvs[:r]
            tint = tint_color(tints, fd.get("tintindex"))
            out.append((pts, uvs, tex, tint, el.get("shade", True), 16.0))
    return out

def render(quads, gui):
    gui = gui or BLOCK_GUI
    R = euler(gui.get("rotation"))
    S = np.array(gui.get("scale", [1, 1, 1]), dtype=float)
    T = np.array(gui.get("translation", [0, 0, 0]), dtype=float)
    N = SIZE * SS
    img = np.zeros((N, N, 4), dtype=np.float32)
    faces = []
    for pts, uvs, tex, tint, shade, uvsize in quads:
        p = ((pts - 8) * S) @ R.T + T                   # model units, centred
        scr = np.stack([(p[:, 0] + 8) / 16 * N, (8 - p[:, 1]) / 16 * N], axis=1)
        e1, e2 = scr[1] - scr[0], scr[3] - scr[0]
        cross = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(cross) < 1e-6:
            continue
        n = np.cross(p[1] - p[0], p[3] - p[0])
        nl = np.linalg.norm(n)
        if nl < 1e-9:
            continue
        n = -n / nl
        if n[2] < -1e-4:   # facing away
            continue
        if not shade:
            light = 1.0
        elif n[1] > 0.5:
            light = 1.0
        elif n[1] < -0.5:
            light = 0.5
        elif abs(n[2]) > 0.95:
            light = 1.0
        else:
            light = 0.8 if n[0] < 0 else 0.62
        faces.append((p[:, 2].mean(), scr, e1, e2, cross, uvs, tex, tint, light, uvsize))
    faces.sort(key=lambda x: x[0])
    ys, xs = np.mgrid[0:N, 0:N] + 0.5
    for _, scr, e1, e2, cross, uvs, tex, tint, light, uvsize in faces:
        dx, dy = xs - scr[0][0], ys - scr[0][1]
        s = (dx * e2[1] - dy * e2[0]) / cross
        tt = (e1[0] * dy - e1[1] * dx) / cross
        inside = (s >= 0) & (s <= 1) & (tt >= 0) & (tt <= 1)
        if not inside.any():
            continue
        (ua, va), (ub, vb), _, (ud, vd) = uvs
        u = ua + s * (ub - ua) + tt * (ud - ua)
        v = va + s * (vb - va) + tt * (vd - va)
        h, w = tex.shape[:2]
        ti = np.clip((u / uvsize * w).astype(int), 0, w - 1)
        tj = np.clip((v / uvsize * h).astype(int), 0, h - 1)
        col = tex[tj, ti].copy()
        if tint is not None:
            col[..., :3] *= tint
        col[..., :3] *= light
        a = col[..., 3] * inside
        a = np.where(a < 0.1, 0, a)
        a3 = a[..., None]
        out_a = a3 + img[..., 3:4] * (1 - a3)
        img[..., :3] = np.where(out_a > 0, (col[..., :3] * a3 + img[..., :3] * img[..., 3:4] * (1 - a3)) / np.maximum(out_a, 1e-6), img[..., :3])
        img[..., 3:4] = out_a
    if img[..., 3].max() == 0:
        return None
    pil = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8), "RGBA")
    # shrink with premultiplied alpha so the edges stay clean
    pre = np.asarray(pil, dtype=np.float32)
    pre[..., :3] *= pre[..., 3:4] / 255
    small = pre.reshape(SIZE, SS, SIZE, SS, 4).mean(axis=(1, 3))
    rgb = np.where(small[..., 3:4] > 0, small[..., :3] / np.maximum(small[..., 3:4], 1e-6) * 255, 0)
    out = np.concatenate([rgb, small[..., 3:4]], axis=2)
    return np.clip(out / 255, 0, 1)

def box(x1, y1, z1, x2, y2, z2, u, v, w, h, d, tex, size):
    """A box with Minecraft entity texture layout (like heads and chests), as quads.
    w/h/d = box size in texture pixels at (u, v)."""
    f, t = (x1, y1, z1), (x2, y2, z2)
    sx, sy = 16 / size[0], 16 / size[1]
    def r(a, b, c, e):  # texture rect in 0..16 units
        return [a * sx, b * sy, c * sx, e * sy]
    rects = {
        "up": r(u + d, v, u + d + w, v + d),
        "down": r(u + d + w, v + d, u + d + 2 * w, v),
        "west": r(u, v + d, u + d, v + d + h),
        "north": r(u + d, v + d, u + d + w, v + d + h),
        "east": r(u + d + w, v + d, u + 2 * d + w, v + d + h),
        "south": r(u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h),
    }
    out = []
    for face, (a, b, c, e) in rects.items():
        pts = np.array(face_corners(f, t, face), dtype=float)
        out.append((pts, [(a, b), (c, b), (c, e), (a, e)], tex, None, True, 16.0))
    return out

def mirror_x(quads):
    """Turn entity-style boxes around so the face looks at the viewer like in the inventory."""
    return [(np.stack([16 - p[:, 0], p[:, 1], 16 - p[:, 2]], axis=1), uv, tex, tint, sh, us) for p, uv, tex, tint, sh, us in quads]

HEAD_GUI = {"rotation": [30, 225, 0], "translation": [0, 3, 0], "scale": [1, 1, 1]}
CHEST_GUI = {"rotation": [30, 225, 0], "translation": [0, 0, 0], "scale": [0.625, 0.625, 0.625]}

def head_picture(path, u=0, v=0, w=8, h=8, d=8, scale=1.0):
    """Head as a cube, face to the front left like in the inventory."""
    tex = texture(path)
    if tex is None:
        return None
    th, tw = tex.shape[:2]
    x1, z1 = 8 - w / 2, 8 - d / 2
    gui = dict(HEAD_GUI, scale=[scale] * 3)
    return render(box(x1, 0, z1, x1 + w, h, z1 + d, u, v, w, h, d, tex, (tw, th)), gui)

def chest_picture(path):
    tex = texture(path)
    if tex is None:
        return None
    h, w = tex.shape[:2]
    q = box(1, 0, 1, 15, 10, 15, 0, 19, 14, 10, 14, tex, (w, h))
    q += box(1, 9, 1, 15, 14, 15, 0, 0, 14, 5, 14, tex, (w, h))
    q += box(7, 7, 0, 9, 11, 1, 0, 0, 2, 4, 1, tex, (w, h))
    return render(q, CHEST_GUI)

def cube_picture(side, top=None):
    side_t, top_t = texture(side), texture(top or side)
    if side_t is None:
        return None
    q = []
    for face in ("north", "south", "east", "west", "up", "down"):
        tex = top_t if face in ("up", "down") else side_t
        pts = np.array(face_corners((0, 0, 0), (16, 16, 16), face), dtype=float)
        q.append((pts, [(0, 0), (16, 0), (16, 16), (0, 16)], tex, None, True, 16.0))
    return render(q, BLOCK_GUI)

COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray",
          "cyan", "purple", "blue", "brown", "green", "red", "black"]
DYE = {"white": 0xF9FFFE, "orange": 0xF9801D, "magenta": 0xC74EBD, "light_blue": 0x3AB3DA, "yellow": 0xFED83D,
       "lime": 0x80C71F, "pink": 0xF38BAA, "gray": 0x474F52, "light_gray": 0x9D9D97, "cyan": 0x169C9C,
       "purple": 0x8932B8, "blue": 0x3C44AA, "brown": 0x835432, "green": 0x5E7C16, "red": 0xB02E26, "black": 0x1D1D21}

def banner_picture(color):
    """Flat banner: cloth from the banner texture in the dye colour, with a pole."""
    tex = texture("entity/banner/banner_base")
    if tex is None:
        tex = texture("entity/banner_base")
    img = np.zeros((16, 16, 4), dtype=np.float32)
    c = argb(DYE[color])
    if tex is not None:
        h, w = tex.shape[:2]
        k = w / 64
        cloth = tex[int(1 * k):int(41 * k), int(1 * k):int(21 * k)]
        cloth = np.asarray(Image.fromarray((cloth * 255).astype(np.uint8)).resize((10, 14), Image.BOX), dtype=np.float32) / 255
        cloth[..., :3] = cloth[..., :3] * c
        cloth[..., 3] = 1
        img[1:15, 4:14] = cloth
    else:
        img[1:15, 4:14, :3] = c
        img[1:15, 4:14, 3] = 1
    wood = argb(0x8F6A3E)
    img[0, 2:16, :3] = wood; img[0, 2:16, 3] = 1      # top bar
    img[0:16, 2, :3] = wood * 0.8; img[0:16, 2, 3] = 1  # pole
    return img

def special_picture(item, spec, base):
    kind = strip_ns(spec.get("type", ""))
    if kind == "head":
        k = spec.get("kind")
        paths = {"skeleton": "entity/skeleton/skeleton", "wither_skeleton": "entity/skeleton/wither_skeleton",
                 "zombie": "entity/zombie/zombie", "creeper": "entity/creeper/creeper",
                 "piglin": "entity/piglin/piglin", "player": "entity/player/wide/steve"}
        if k == "dragon":
            return head_picture("entity/enderdragon/dragon", 112, 30, 16, 16, 16, 0.55)
        if k == "piglin":
            return head_picture("entity/piglin/piglin", 0, 0, 10, 8, 8)
        p = paths.get(k)
        return head_picture(p) if p else None
    if kind == "player_head":
        return head_picture("entity/player/wide/steve")
    if kind == "chest":
        t = strip_ns(spec.get("texture", "normal"))
        return chest_picture("entity/chest/" + t)
    if kind == "banner":
        return banner_picture(spec.get("color", "white"))
    if kind == "shulker_box":
        color = item.replace("_shulker_box", "") if item != "shulker_box" else None
        side = "block/" + item if texture("block/" + item) is not None else "block/shulker_box"
        return cube_picture(side)
    if kind == "decorated_pot":
        return cube_picture("entity/decorated_pot/decorated_pot_side", "entity/decorated_pot/decorated_pot_base")
    return None

def pick_model(node):
    """From an item definition, the plain model to draw (fallback / first case)."""
    t = strip_ns(node.get("type", ""))
    if t == "model":
        return node
    if t == "special":
        return node
    if t == "select":
        return pick_model(node.get("fallback") or node["cases"][0]["model"])
    if t == "condition":
        return pick_model(node["on_false"])
    if t == "range_dispatch":
        return pick_model(node.get("fallback") or node["entries"][0]["model"])
    if t == "composite":
        return node
    return None

def picture(item):
    node = pick_model(load_json(os.path.join(SRC, "items", item + ".json"))["model"])
    if node is None:
        return None
    t = strip_ns(node["type"])
    if t == "special":
        pic = special_picture(item, node["model"], node.get("base"))
        if pic is not None:
            return pic
        m = model(node["base"])
        if m["elements"]:
            return render(quads_of(m, None), m["gui"])
        p = m["textures"].get("particle")
        return flat([(texture(p), None)]) if p else None
    if t == "composite":
        quads, gui = [], None
        for sub in node["models"]:
            sub = pick_model(sub)
            if not sub or strip_ns(sub["type"]) != "model":
                continue
            m = model(sub["model"])
            tr = (sub.get("transformation") or {}).get("translation", [0, 0, 0])
            quads += quads_of(m, sub.get("tints"), [v * 16 for v in tr])
            gui = gui or m["gui"]
        return render(quads, gui) if quads else None
    m = model(node["model"])
    tints = node.get("tints")
    if m["generated"] or not m["elements"]:
        layers, i = [], 0
        while "layer%d" % i in m["textures"]:
            layers.append((texture(m["textures"]["layer%d" % i]), tint_color(tints, i)))
            i += 1
        if layers:
            return flat(layers)
        p = m["textures"].get("particle")
        return flat([(texture(p), None)]) if p else None
    return render(quads_of(m, tints), m["gui"])

# ---------- names

def main():
    de = load_json(os.path.join(SRC, "lang", "de_de.json"))
    en = load_json(os.path.join(SRC, "lang", "en_us.json"))
    extra = load_json(os.path.join(ROOT, "tools", "item-extras.json"))
    os.makedirs(OUT_DIR, exist_ok=True)
    for f in os.listdir(OUT_DIR):
        if f.endswith(".png"):
            os.remove(os.path.join(OUT_DIR, f))
    ids = sorted(f[:-5] for f in os.listdir(os.path.join(SRC, "items")) if f.endswith(".json") and not f.startswith("_"))
    items, missing = [], []
    for item in ids:
        if item == "air":
            continue
        key = next((k for k in ("item.minecraft." + item, "block.minecraft." + item) if k in de), None)
        if key is None:
            key = next((k for k in de if k.startswith("item.minecraft." + item + ".") and k.endswith("empty")), None)
        name_de = de.get(key) if key else None
        name_en = en.get(key) if key else None
        name_de = extra.get("names", {}).get(item, name_de)
        if not name_de:
            missing.append(item)
            name_de = item.replace("_", " ").title()
            name_en = name_de
        try:
            pic = picture(item)
        except Exception as e:  # keep going, show the item without a picture
            print("picture failed:", item, e)
            pic = None
        if pic is not None:
            img = Image.fromarray((np.clip(pic, 0, 1) * 255).astype(np.uint8), "RGBA")
            if img.width > 16:   # 3D pictures: fewer colours, much smaller files
                img = img.quantize(colors=64, method=Image.Quantize.FASTOCTREE)
            img.save(os.path.join(OUT_DIR, item + ".png"), optimize=True)
        else:
            missing.append(item + " (picture)")
        items.append((item, name_de, name_en or "", pic is not None, key or ""))
    # Same German name twice: add the English name so people can tell them apart.
    seen = {}
    for it in items:
        seen.setdefault(it[1].lower(), []).append(it)
    rows = []   # (id, German name, picture, words)
    aliases = extra.get("aliases", {})
    names = {}
    for item, name_de, name_en, has_pic, key in items:
        if len(seen[name_de.lower()]) > 1:
            # Same German name twice (music discs, banner patterns, block + item ...): add what makes it different.
            desc = de.get(key + ".desc")
            if item.startswith("music_disc_"):
                desc = desc or de.get("jukebox_song.minecraft." + item[len("music_disc_"):])
            elif item.endswith("_armor_trim_smithing_template"):
                desc = de.get("trim_pattern.minecraft." + item[:-len("_armor_trim_smithing_template")])
            elif item.endswith("_smithing_template"):
                desc = de.get("upgrade.minecraft." + item[:-len("_smithing_template")])
            if desc:
                name_de = "%s (%s)" % (name_de, desc)
            elif key.startswith("block."):
                name_de = "%s (Block)" % name_de
        if name_de.lower() in names:
            name_de = "%s (%s)" % (name_de, name_en or item)
        names[name_de.lower()] = item
        words = []
        for w in [name_en, item.replace("_", " ")] + aliases.get(item, []):
            w = w.strip().lower()
            if w and w != name_de.lower() and w not in words:
                words.append(w)
        rows.append((item, name_de, item if has_pic else "", words))
    for p in extra.get("pseudo", []):
        rows.append((p["id"], p["name"], p["file"], p["words"]))
    # Common farm items first (shown when the field is empty), then all others A-Z.
    order = {k: i for i, k in enumerate(extra.get("popular", []))}
    def sort_key(r):
        if r[0] in order:
            return (0, order[r[0]], "")
        name = r[1].lower()
        for a, b in (("ä", "a"), ("ö", "o"), ("ü", "u"), ("ß", "ss")):
            name = name.replace(a, b)
        return (1, 0, name)
    rows.sort(key=sort_key)
    rows = [[r[1], r[2], "|".join(r[3])] for r in rows]
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// Made by tools/make-items.py from the Minecraft %s assets. Do not edit by hand.\n" % extra.get("version", ""))
        f.write("// Every item: [German name, picture in textures/items/ (empty = none), other words to find it, split by |]\n")
        f.write("window.MC_ITEMS = [\n")
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + ",\n")
        f.write("];\n")
    print(len(rows), "items,", sum(1 for r in rows if r[1]), "with pictures")
    if missing:
        print("check these:", ", ".join(missing))

if __name__ == "__main__":
    main()
