"""Paquet-cadeau 3D du calendrier de l'Avent : modèle, clips d'animation et export glTF.

Ne se lance pas à la main : `npm run gift3d:model` (blender/build.mjs) l'exécute en headless
puis optimise le GLB. Seul, pour déboguer :

  blender --background --factory-startup --python blender/gift3d.py -- --out brut.glb [--blend x.blend]

Reproductible : tout est construit ici (aucun .blend, aucun hasard). Les papiers des 8 variantes
ne sont pas cuits : le runtime (src/gift3d/papers.js) peint leur motif et remplace les matériaux
par leur nom (Paper, Inside, Ribbon, Thread, Tag, Glow, Rays, Core, Sprig, Berry).

Repère Blender : Z en haut, face avant vers -Y (l'export passe en Y en haut, avant vers +Z).
Les nœuds animés sont des vides et les maillages des feuilles fixes : la quantification de
gltf-transform peut alors retoucher la transformation des maillages sans casser les clips.

  Gift              idle : flottement et léger roulis
  └ Shake           shake : impatience ; open : tension puis écrasement avant le saut
    ├ Body          runtime : scale.y = proportion de la variante
    │ ├ BaseBox, BaseRound, Core
    │ └ BandBase    open : le ruban remonte et disparaît sous le couvercle
    └ Top           runtime : position.y = hauteur de la boîte
      ├ Lid         open : tremble, laisse filer la lumière, puis saute en tournoyant
      │ ├ LidBox, LidRound
      │ └ BandLid   open : la croix du ruban se resserre dans le nœud
      ├ Bow         open : tiré vers le haut par le geste, puis s'envole
      │ ├ Knot, LoopL, LoopR, TailL, TailR   open : le nœud se défait
      │ ├ Tag       l'étiquette se balance (TagMesh, plaque du libellé)
      │ └ Thread, Sprig, Berries
      └ Glow        open : la colonne de lumière jaillit (GlowMesh, Rays)
"""

import argparse
import math
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

FPS = 30
# Boîte de 1 × 1 au sol, ouverte en haut ; le couvercle la chevauche et repose 2 cm au-dessus du bord.
W, H, WALL = 1.0, 0.78, 0.022
LID_W, LID_H, LID_GAP = 1.06, 0.22, 0.02
R_BASE, R_LID = W / 2, LID_W / 2
BEVEL = 0.035
BAND, BAND_T = 0.064, 0.006          # demi-largeur et épaisseur du ruban
LIFT = BAND_T / 2 + 0.002            # écart entre le ruban et le papier
BOW_Z = LID_GAP + 2 * LIFT           # origine du nœud, relative au bord de la boîte
UV_SCALE = 0.25                      # 1 unité = 0,25 en UV, centré sur 0,5 : UV dans [0, 1]
TAG = {'w': 0.32, 'h': 0.23, 'hole': 0.03}  # plaque de l'étiquette ; l'œillet (pivot) à 'hole' sous le haut

# Repères du clip open (s), relus par le runtime dans les extras de la scène.
PULL_END, LID_POP, OPEN_END = 0.40, 0.66, 1.90
IDLE_LEN, SHAKE_LEN = 4.0, 0.70


# --- Outils -----------------------------------------------------------------------------

def clamp01(x):
    return min(1.0, max(0.0, x))


def seg(t, a, b):
    return clamp01((t - a) / (b - a))


def ease_in(x, p=3.0):
    return clamp01(x) ** p


def ease_out(x, p=3.0):
    return 1 - (1 - clamp01(x)) ** p


def smooth(x):
    x = clamp01(x)
    return x * x * (3 - 2 * x)


def ease_back(x, s=1.7):
    x = clamp01(x) - 1
    return 1 + (s + 1) * x ** 3 + s * x ** 2


def mix(a, b, k):
    return a + (b - a) * k


def linear(hex_color):
    c = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def material(name, color, metallic=0.0, roughness=0.5, emission=None):
    """Matériau de repli (le runtime le remplace par son nom)."""
    mat = bpy.data.materials.new(name)
    if not mat.node_tree:
        mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*linear(color), 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*linear(emission), 1)
        bsdf.inputs['Emission Strength'].default_value = 1.0
    return mat


def link(ob, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    ob.rotation_euler = Euler([math.radians(a) for a in rot])
    return ob


def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_size = 0.1
    return link(ob, parent, loc, rot)


def mesh(name, bm, parent, mats, loc=(0, 0, 0), rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    return link(bpy.data.objects.new(name, me), parent, loc, rot)


def set_uv(loop, layer, u, v):
    loop[layer].uv = (u * UV_SCALE + 0.5, v * UV_SCALE + 0.5)


def box_uv(bm):
    """Projection cubique : sur les côtés, u suit le tour et v la hauteur."""
    layer = bm.loops.layers.uv.verify()
    bm.normal_update()
    for f in bm.faces:
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            x, y, z = lp.vert.co
            if axis == 0:
                set_uv(lp, layer, y if n.x > 0 else -y, z)
            elif axis == 1:
                set_uv(lp, layer, -x if n.y > 0 else x, z)
            else:
                set_uv(lp, layer, x, y if n.z > 0 else -y)


def cylinder_uv(bm, r):
    """Projection cylindrique : u = longueur d'arc depuis l'avant, couture à l'arrière."""
    layer = bm.loops.layers.uv.verify()
    bm.normal_update()
    for f in bm.faces:
        if abs(f.normal.z) > 0.9:
            for lp in f.loops:
                set_uv(lp, layer, lp.vert.co.x, lp.vert.co.y)
            continue
        c = f.calc_center_median()
        ac = math.atan2(c.x, -c.y)
        for lp in f.loops:
            a = math.atan2(lp.vert.co.x, -lp.vert.co.y)
            a += 2 * math.pi * round((ac - a) / (2 * math.pi))
            set_uv(lp, layer, a * r, lp.vert.co.z)


def shell(name, parent, mats, z0, h, w=None, r=None, open_top=True, loc=(0, 0, 0)):
    """Boîte (w) ou cylindre (r) ouvert d'un côté, épaissi vers l'intérieur et arrondi.
    Matériau 0 dehors, 1 dedans et sur la tranche."""
    bm = bmesh.new()
    if r:
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=64, radius1=r, radius2=r, depth=h)
    else:
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(w, w, h), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, z0 + h / 2), verts=bm.verts)
    bm.normal_update()
    drop = [f for f in bm.faces if (f.normal.z > 0.9 if open_top else f.normal.z < -0.9)]
    bmesh.ops.delete(bm, geom=drop, context='FACES_ONLY')
    for f in bm.faces:
        f.smooth = True
    cylinder_uv(bm, r) if r else box_uv(bm)
    ob = mesh(name, bm, parent, mats, loc)
    sol = ob.modifiers.new('Solidify', 'SOLIDIFY')
    sol.thickness = WALL
    sol.offset = -1
    sol.use_even_offset = True
    sol.use_rim = True
    sol.material_offset = 1
    sol.material_offset_rim = 1
    bev = ob.modifiers.new('Bevel', 'BEVEL')
    bev.width = BEVEL
    bev.segments = 4
    bev.limit_method = 'ANGLE'
    bev.angle_limit = math.radians(40)
    bev.harden_normals = True
    return ob


def sweep(bm, pts, sides, half, thick, closed=False, notch=0.0):
    """Ruban plat balayé le long de pts : largeur 2*half (nombre ou liste), épaisseur thick,
    largeur orientée par sides (vecteur ou liste). Arêtes vives, normales vers l'extérieur.
    notch : encoche en V au bout (pans du nœud)."""
    n = len(pts)
    sides = sides if isinstance(sides, list) else [sides] * n
    halves = half if isinstance(half, list) else [half] * n
    layer = bm.loops.layers.uv.verify()
    rings, dist = [], 0.0
    for i in range(n):
        prev = pts[i - 1] if (closed or i) else pts[i]
        nxt = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        t = (nxt - prev).normalized()
        w = (sides[i] - t * sides[i].dot(t)).normalized()
        nrm = t.cross(w)
        if i:
            dist += (pts[i] - pts[i - 1]).length
        c, hw = pts[i], halves[i]
        mid = c - t * notch if (notch and i == n - 1) else c
        up, dn = nrm * (thick / 2), nrm * (-thick / 2)
        # dessus (0-2), dessous (3-5), chants (6-9) : sommets distincts pour des arêtes nettes.
        co = [c + w * hw + up, mid + up, c - w * hw + up, c - w * hw + dn, mid + dn, c + w * hw + dn,
              c + w * hw + up, c + w * hw + dn, c - w * hw + dn, c - w * hw + up]
        rings.append(dict(v=[bm.verts.new(p) for p in co], u=dist * UV_SCALE, t=t, w=w, n=nrm))

    def face(verts, uvs, outward):
        f = bm.faces.new(verts)
        f.smooth = True
        f.normal_update()
        if f.normal.dot(outward) < 0:
            f.normal_flip()
        at = dict(zip(verts, uvs))
        for lp in f.loops:
            lp[layer].uv = at[lp.vert]
        return f

    across = {0: 0.0, 1: 0.5, 2: 1.0, 3: 1.0, 4: 0.5, 5: 0.0, 6: 0.0, 7: 0.0, 8: 1.0, 9: 1.0}
    pairs = [((0, 1), 'n'), ((1, 2), 'n'), ((3, 4), '-n'), ((4, 5), '-n'), ((6, 7), 'w'), ((8, 9), '-w')]
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        ub = b['u'] if (i + 1 < n) else a['u'] + (pts[0] - pts[-1]).length * UV_SCALE
        for (j, k), side in pairs:
            d = (a['n'] + b['n']) if 'n' in side else (a['w'] + b['w'])
            d = -d if side.startswith('-') else d
            face((a['v'][j], a['v'][k], b['v'][k], b['v'][j]),
                 [(a['u'], across[j]), (a['u'], across[k]), (ub, across[k]), (ub, across[j])], d)
    if not closed:
        for ring, out in ((rings[0], -rings[0]['t']), (rings[-1], rings[-1]['t'])):
            v = ring['v']
            for quad in ((0, 1, 4, 5), (1, 2, 3, 4)):
                face([v[q] for q in quad], [(ring['u'], across[q]) for q in quad], out)


def rounded(corners, r, steps=6):
    """Polyligne aux coins arrondis (Bézier quadratique de rayon ~r)."""
    out = [corners[0]]
    for i in range(1, len(corners) - 1):
        p = corners[i]
        a = (p - corners[i - 1]).normalized()
        b = (corners[i + 1] - p).normalized()
        p0, p1 = p - a * r, p + b * r
        for k in range(steps + 1):
            s = k / steps
            out.append(p0 * (1 - s) ** 2 + p * (2 * (1 - s) * s) + p1 * (s * s))
    out.append(corners[-1])
    return out


def spline(ctrl, per=8):
    """Catmull-Rom passant par les points de contrôle."""
    P = [ctrl[0]] + ctrl + [ctrl[-1]]
    pts = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(per):
            t = k / per
            pts.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    pts.append(ctrl[-1])
    return pts


V = Vector
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))


# --- Modèle -----------------------------------------------------------------------------

def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS

    m = {
        'paper': material('Paper', '#c0392b', roughness=0.45),
        'inside': material('Inside', '#f3e3c3', roughness=0.8),
        'ribbon': material('Ribbon', '#e0b64f', metallic=1.0, roughness=0.28),
        'thread': material('Thread', '#c99a2e', metallic=1.0, roughness=0.35),
        'tag': material('Tag', '#fffdf8', roughness=0.7),
        'glow': material('Glow', '#ffd27a', emission='#ffd27a'),
        'rays': material('Rays', '#fff0c0', emission='#fff0c0'),
        'core': material('Core', '#fff4d6', emission='#ffe9a8'),
        'sprig': material('Sprig', '#2c6a50', roughness=0.6),
        'berry': material('Berry', '#c0392b', roughness=0.25),
    }

    gift = empty('Gift')
    shake = empty('Shake', gift)
    body = empty('Body', shake)
    top = empty('Top', shake, (0, 0, H))

    # Boîte : carrée ou ronde (boîte à chapeau, papillote) ; le runtime n'en montre qu'une.
    shell('BaseBox', body, [m['paper'], m['inside']], 0, H, w=W)
    shell('BaseRound', body, [m['paper'], m['inside']], 0, H, r=R_BASE)

    # Fond lumineux, juste au-dessus du fond intérieur.
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=32, radius=0.44)
    layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            lp[layer].uv = (lp.vert.co.x / 0.88 + 0.5, lp.vert.co.y / 0.88 + 0.5)
    mesh('Core', bm, body, [m['core']], (0, 0, WALL + 0.006))

    # Ruban de la boîte : deux bandes qui passent dessous ; origine au bord, pour remonter.
    band_base = empty('BandBase', body, (0, 0, H))
    for name, side, off in (('BandBaseA', X, 0.0), ('BandBaseB', Y, 0.0015)):
        e = LIFT + off
        along = Y if side is X else X
        c = [along * (-W / 2 - e), along * (-W / 2 - e) - Z * (H + e), along * (W / 2 + e) - Z * (H + e), along * (W / 2 + e)]
        bm = bmesh.new()
        sweep(bm, rounded(c, BEVEL * 1.2), side, BAND, BAND_T)
        mesh(name, bm, band_base, [m['ribbon']])

    # Couvercle : son centre est l'origine de Lid, pour qu'il tournoie sur lui-même.
    lid = empty('Lid', top, (0, 0, LID_GAP - LID_H / 2))
    shell('LidBox', lid, [m['paper'], m['inside']], -LID_H / 2, LID_H, w=LID_W, open_top=False)
    shell('LidRound', lid, [m['paper'], m['inside']], -LID_H / 2, LID_H, r=R_LID, open_top=False)
    band_lid = empty('BandLid', lid, (0, 0, LID_H / 2))
    for name, side, off in (('BandLidA', X, 0.0), ('BandLidB', Y, 0.0015)):
        e = LIFT + off
        along = Y if side is X else X
        c = [along * (-LID_W / 2 - e) - Z * LID_H, along * (-LID_W / 2 - e) + Z * e,
             along * (LID_W / 2 + e) + Z * e, along * (LID_W / 2 + e) - Z * LID_H]
        bm = bmesh.new()
        sweep(bm, rounded(c, BEVEL * 1.2), side, BAND, BAND_T)
        mesh(name, bm, band_lid, [m['ribbon']])

    # Nœud : un anneau, deux boucles, deux pans.
    bow = empty('Bow', top, (0, 0, BOW_Z))
    knot = empty('Knot', bow, (0, 0, 0.045))
    bm = bmesh.new()
    ring = [V((0.062 * math.cos(a), 0, 0.05 * math.sin(a))) for a in (2 * math.pi * k / 28 for k in range(28))]
    sweep(bm, ring, Y, BAND * 0.92, BAND_T * 1.2, closed=True)
    mesh('KnotMesh', bm, knot, [m['ribbon']])

    for name, sx in (('LoopR', 1), ('LoopL', -1)):
        elev = math.radians(24)
        axis = V((sx * math.cos(elev), 0, math.sin(elev)))
        perp = V((-sx * math.sin(elev), 0, math.cos(elev)))
        # Boucle roulée sur son axe : le brin du haut part en arrière, celui du bas vient devant,
        # et la face large du ruban regarde la caméra (sinon on ne voit que sa tranche).
        roll = Matrix.Rotation(math.radians(-sx * 58), 3, axis)
        pts, halves = [], []
        for k in range(64):
            phi = 2 * math.pi * k / 64
            a = (1 - math.cos(phi)) / 2
            t = 0.17 * math.sin(phi) * (0.4 + 0.6 * a) * (1.1 if math.sin(phi) > 0 else 0.92)
            pts.append(roll @ (axis * (0.44 * a) + perp * t))
            halves.append(BAND * (0.5 + 0.5 * min(1.0, a * 3.5)))
        sides = [roll @ Y] * 64
        loop = empty(name, bow, (sx * 0.035, 0, 0.045), (0, 0, sx * 12))
        bm = bmesh.new()
        sweep(bm, pts, sides, halves, BAND_T * 1.2, closed=True)
        mesh(name + 'Mesh', bm, loop, [m['ribbon']])

    front = -(LID_W / 2 + 0.006)
    for name, sx in (('TailR', 1), ('TailL', -1)):
        ctrl = [V((sx * x, y, z)) for x, y, z in (
            (0.0, 0.0, 0.03), (0.08, -0.06, 0.006), (0.19, -0.19, 0.0), (0.27, -0.34, 0.008),
            (0.32, -0.47, -0.002), (0.338, front + 0.006, -0.026), (0.346, front, -0.08), (0.352, front, -0.16))]
        pts = spline(ctrl, 7)
        sides = []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            k = smooth((-p.y - 0.47) / 0.07)
            surface = (Z * (1 - k) - Y * k).normalized()
            sides.append(surface.cross(t))
        tail = empty(name, bow)
        bm = bmesh.new()
        sweep(bm, pts, sides, BAND * 0.9, BAND_T, notch=0.05)
        mesh(name + 'Mesh', bm, tail, [m['ribbon']])

    # Étiquette accrochée par son œillet (pivot de Tag), devant le couvercle ; le libellé
    # est peint au runtime sur toute la plaque (UV 0-1).
    tag = empty('Tag', bow, (0, front - 0.022, -0.05), (0, 5, 0))
    tw, th_, hole = TAG['w'] / 2, TAG['h'], TAG['hole']
    outline = [(-tw, -hole), (-tw + 0.06, hole), (tw - 0.06, hole), (tw, -hole), (tw, hole - th_), (-tw, hole - th_)]
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    th = 0.004
    fr = [bm.verts.new((x, -th / 2, z)) for x, z in outline]
    bk = [bm.verts.new((x, th / 2, z)) for x, z in outline]
    faces = [bm.faces.new(fr), bm.faces.new(list(reversed(bk)))]
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        faces.append(bm.faces.new((fr[i], bk[i], bk[j], fr[j])))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        for lp in f.loops:
            lp[layer].uv = ((lp.vert.co.x + tw) / (2 * tw), (lp.vert.co.z - hole + th_) / th_)
    mesh('TagMesh', bm, tag, [m['tag']])

    ctrl = [V(p) for p in ((0, -0.04, 0.01), (0, -0.3, 0.003), (0, -0.5, 0.002), (0, front + 0.004, -0.014),
                           (0, front - 0.018, -0.036), (0, front - 0.022, -0.05))]
    bm = bmesh.new()
    sweep(bm, spline(ctrl, 5), X, 0.005, 0.003)
    mesh('Thread', bm, bow, [m['thread']])

    # Brin de sapin et baies (variante kraft).
    bm = bmesh.new()
    for sx in (1, -1):
        base = V((0, 0, 0.07))
        stem = V((sx * math.cos(math.radians(32)), -0.25, 0.35)).normalized()
        sweep(bm, [base, base + stem * 0.24], Y, 0.006, 0.006)
        for k in range(1, 11):
            p = base + stem * (0.024 * k)
            for side in (1, -1):
                d = (stem * 0.55 + (stem.cross(Z).normalized() * side) * 0.8 + Z * 0.15).normalized()
                ln = 0.05 * (1 - k / 14)
                sweep(bm, [p, p + d * ln], Z, 0.0045, 0.003)
    mesh('Sprig', bm, bow, [m['sprig']])
    bm = bmesh.new()
    for p in ((-0.034, -0.02, 0.1), (0.036, -0.012, 0.1), (0.0, -0.05, 0.128)):
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.034, matrix=Matrix.Translation(p))
    for f in bm.faces:
        f.smooth = True
    mesh('Berries', bm, bow, [m['berry']])

    # Lumière : un tronc de cône évasé et des rayons, posés sur le bord de la boîte.
    glow = empty('Glow', top, (0, 0, 0))
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    segs, rings_n = 40, 6
    grid = []
    for k in range(rings_n + 1):
        z = 2.2 * k / rings_n
        r = 0.36 + 0.6 * (k / rings_n) ** 1.3
        grid.append([bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
    for k in range(rings_n):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((grid[k][i], grid[k][j], grid[k + 1][j], grid[k + 1][i]))
            f.smooth = True
            for lp, (u, v) in zip(f.loops, ((i / segs, k / rings_n), ((i + 1) / segs, k / rings_n),
                                             ((i + 1) / segs, (k + 1) / rings_n), (i / segs, (k + 1) / rings_n))):
                lp[layer].uv = (u, v)
    mesh('GlowMesh', bm, glow, [m['glow']])
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    for i in range(9):
        a = math.radians(i * 40 + (17 * i) % 23)
        tilt = math.radians(10 + (i * 7) % 18)
        out = V((math.cos(a), math.sin(a), 0))
        tang = V((-math.sin(a), math.cos(a), 0))
        up = (Z * math.cos(tilt) + out * math.sin(tilt)).normalized()
        base = out * 0.2
        length = 2.3 + 0.3 * ((i * 5) % 3)
        w0, w1 = 0.05, 0.2 + 0.04 * (i % 3)
        quad = [base - tang * w0, base + tang * w0, base + up * length + tang * w1, base + up * length - tang * w1]
        f = bm.faces.new([bm.verts.new(p) for p in quad])
        for lp, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lp[layer].uv = uv
    mesh('Rays', bm, glow, [m['rays']])

    return dict(gift=gift, shake=shake, band_base=band_base, lid=lid, band_lid=band_lid, bow=bow, knot=knot,
                loop_r=bpy.data.objects['LoopR'], loop_l=bpy.data.objects['LoopL'],
                tail_r=bpy.data.objects['TailR'], tail_l=bpy.data.objects['TailL'], tag=tag, glow=glow)


# --- Animation --------------------------------------------------------------------------
# Chaque clip est une action à emplacements (une par objet), posée en piste NLA : l'export
# en fait une animation glTF du même nom. Les clés sont calculées image par image.

ACTIONS = {}


def animate(ob, clip, length, fn):
    """fn(t) -> dict(loc=(dx, dy, dz), rot=(degrés x, y, z), scl=(sx, sy, sz)) relatifs au repos.
    Seules les propriétés qui bougent sont clées : un clip ne fige pas ce qu'il n'anime pas."""
    act = ACTIONS.get(clip) or ACTIONS.setdefault(clip, bpy.data.actions.new(clip))
    ad = ob.animation_data or ob.animation_data_create()
    slot = act.slots.new(id_type='OBJECT', name=ob.name)
    ad.action = act
    ad.action_slot = slot
    loc0, rot0, scl0 = ob.location.copy(), ob.rotation_euler.copy(), ob.scale.copy()
    frames = []
    for f in range(round(length * FPS) + 1):
        k = fn(f / FPS)
        dl, dr, ds = k.get('loc', (0, 0, 0)), k.get('rot', (0, 0, 0)), k.get('scl', (1, 1, 1))
        frames.append(dict(
            location=loc0 + V(dl),
            rotation_euler=Euler([rot0[i] + math.radians(dr[i]) for i in range(3)]),
            scale=V([scl0[i] * ds[i] for i in range(3)])))
    moving = [p for p in ('location', 'rotation_euler', 'scale')
              if any((V(fr[p]) - V(frames[0][p])).length > 1e-6 for fr in frames)]
    for f, fr in enumerate(frames):
        for p in moving:
            setattr(ob, p, fr[p])
            ob.keyframe_insert(p, frame=f)
    ob.location, ob.rotation_euler, ob.scale = loc0, rot0, scl0
    ad.action = None
    track = ad.nla_tracks.new()
    track.name = clip
    strip = track.strips.new(clip, 0, act)
    strip.action_slot = slot


def uniform(s):
    return (s, s, s)


def pull(t):
    """Avancement du geste (0 à 1) sur [0, PULL_END] : le runtime le pilote au doigt."""
    return ease_out(t / PULL_END, 2)


def animations(o):
    w = 2 * math.pi / IDLE_LEN
    animate(o['gift'], 'idle', IDLE_LEN, lambda t: dict(
        loc=(0, 0, 0.045 * math.sin(w * t)),
        rot=(1.6 * math.sin(2 * w * t), 2.2 * math.sin(w * t + math.pi), 7 * math.sin(w * t))))

    def shake(t):
        env = (1 - t / SHAKE_LEN) ** 2
        hop = 0.07 * math.sin(math.pi * t / 0.28) if t < 0.28 else 0
        land = math.sin(math.pi * seg(t, 0.26, 0.42))
        return dict(loc=(0, 0, hop), rot=(0, 11 * math.sin(2 * math.pi * 5.5 * t) * env, 5 * math.sin(2 * math.pi * 4 * t) * env),
                    scl=(1 + 0.03 * land, 1 + 0.03 * land, 1 - 0.06 * land))
    animate(o['shake'], 'shake', SHAKE_LEN, shake)

    # open : tension (geste), le nœud se défait, le ruban glisse, le couvercle saute, la lumière jaillit.
    def shake_open(t):
        u = pull(t)
        sz = 1 + 0.035 * u * (1 - smooth(seg(t, 0.40, 0.50)))
        sz -= 0.09 * smooth(seg(t, 0.50, 0.64)) * (1 - smooth(seg(t, 0.64, 0.70)))
        sz += 0.06 * math.sin(math.pi * seg(t, 0.64, 0.80)) * (1 - seg(t, 0.80, 1.0))
        sxy = 1 + (1 - sz) * 0.5
        return dict(scl=(sxy, sxy, sz))
    animate(o['shake'], 'open', OPEN_END, shake_open)

    def bow(t):
        u, fly = pull(t), seg(t, 0.48, 1.10)
        s = mix(1, 0.55, smooth(fly))
        return dict(loc=(0.25 * ease_in(fly, 2), 0.2 * ease_in(fly, 2), 0.11 * u + 2.9 * ease_in(fly, 2.2)),
                    rot=(25 * fly, 0, 540 * ease_in(fly, 1.6)),
                    scl=(s * (1 - 0.04 * u), s * (1 - 0.04 * u), s * (1 + 0.12 * u)))
    animate(o['bow'], 'open', OPEN_END, bow)

    def knot(t):
        u, k = pull(t), ease_in(seg(t, 0.40, 0.55), 2)
        return dict(scl=((1 - 0.15 * u) * mix(1, 0.6, k), 1, (1 + 0.08 * u) * mix(1, 0.6, k)))
    animate(o['knot'], 'open', OPEN_END, knot)

    for key, sx in (('loop_r', 1), ('loop_l', -1)):
        def loop(t, sx=sx):
            u, k = pull(t), ease_in(seg(t, 0.40, 0.58), 2)
            s = (1 + 0.1 * u) * mix(1, 0.12, k)
            return dict(rot=(0, -sx * (14 * u + 70 * k), sx * 40 * k), scl=(s, s * (1 - 0.1 * u), s))
        animate(o[key], 'open', OPEN_END, loop)

    for key in ('tail_r', 'tail_l'):
        def tail(t):
            u, k = pull(t), ease_in(seg(t, 0.40, 0.56), 2)
            return dict(rot=(6 * u, 0, 0), scl=uniform((1 - 0.3 * u) * mix(1, 0.05, k)))
        animate(o[key], 'open', OPEN_END, tail)

    def tag(t):
        u, r = pull(t), max(0.0, t - PULL_END)
        swing = math.sin(2 * math.pi * 2.2 * r) * math.exp(-2 * r) if r else 0
        return dict(rot=(10 * u + 25 * swing, 8 * swing, 0))
    animate(o['tag'], 'open', OPEN_END, tag)

    animate(o['band_lid'], 'open', OPEN_END, lambda t: dict(
        scl=(mix(1 - 0.03 * pull(t), 0.02, smooth(seg(t, 0.40, 0.60))),) * 2 + (1,)))
    # Le ruban de la boîte remonte (z), puis se ramasse au centre, encore caché par le couvercle.
    animate(o['band_base'], 'open', OPEN_END, lambda t: dict(
        scl=(mix(1, 0.001, smooth(seg(t, 0.58, 0.64))),) * 2 + (mix(1 - 0.07 * pull(t), 0.03, ease_in(seg(t, 0.42, 0.60), 2)),)))

    def lid(t):
        tremble = seg(t, 0.50, 0.64) * (1 - seg(t, 0.64, 0.66))
        buzz = math.sin(2 * math.pi * 18 * (t - 0.5))
        z = 0.012 * abs(buzz) * tremble + 0.03 * smooth(seg(t, 0.56, 0.66))
        rot = [1.5 * buzz * tremble, -1.2 * buzz * tremble, 0]
        x = y = 0.0
        tau = t - LID_POP
        if tau > 0:
            k = tau / (OPEN_END - LID_POP)
            z += 4.4 * tau - 1.2 * tau * tau
            x, y = -0.8 * tau, 2.2 * tau
            rot = [-150 * ease_out(k, 1.5), 35 * math.sin(math.pi * k), 400 * ease_out(k, 2)]
        return dict(loc=(x, y, z), rot=rot)
    animate(o['lid'], 'open', OPEN_END, lid)

    def glow(t):
        if t < 0.58:
            return dict(scl=uniform(0.001))
        leak = ease_out(seg(t, 0.58, LID_POP))
        burst = seg(t, LID_POP, 1.06)
        xy = mix(0.001, 0.55, leak) if t < LID_POP else mix(0.55, 1.0, ease_back(burst)) * mix(1, 1.08, smooth(seg(t, 1.06, OPEN_END)))
        z = mix(0.001, 0.12, leak) if t < LID_POP else mix(0.12, 1.0, ease_out(burst)) * mix(1, 1.18, smooth(seg(t, 1.06, OPEN_END)))
        return dict(scl=(xy, xy, z))
    animate(o['glow'], 'open', OPEN_END, glow)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    parser.add_argument('--blend')
    opts = parser.parse_args(argv)

    objects = build()
    animations(objects)
    scene = bpy.context.scene
    scene.frame_set(0)
    scene['gift3d'] = {
        'version': 1, 'fps': FPS, 'uvScale': UV_SCALE, 'height': H, 'lidGap': LID_GAP,
        'pullEnd': PULL_END, 'lidPop': LID_POP, 'end': OPEN_END, 'tag': TAG,
    }
    if opts.blend:
        bpy.ops.wm.save_as_mainfile(filepath=opts.blend)
    bpy.ops.export_scene.gltf(
        filepath=opts.out, export_format='GLB', export_apply=True, export_extras=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='NONE',
        export_cameras=False, export_lights=False, export_animations=True, export_animation_mode='ACTIONS',
        export_merge_animation='ACTION', export_force_sampling=True, export_frame_step=1,
        export_optimize_animation_size=True, export_anim_slide_to_zero=True, export_nla_strips=True)


main()
