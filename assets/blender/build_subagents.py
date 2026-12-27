"""
Kakuin (角印) — Procedural 3D Voxel Chibi Sub-Agent Builder, Animator & Sprite Renderer
Builds all 14 sub-agents (8 core + 6 experimental) as articulated 7-part voxel rigs
with 24-frame seamless role-tailored looping animations in Blender 5.x, and exports
8-frame transparent WebP sprite sheets (1536x192 RGBA) for the Kakuin web UI.

Usage inside Blender / MCP:
    exec(open(r"<repo>/assets/blender/build_subagents.py", encoding="utf-8").read())
    build_scene(save_blend=True)
    render_all_sprite_sheets(r"<repo>/site/public/avatars")
"""

import math
import os
import shutil
import tempfile
import bpy  # type: ignore[import-not-found]
import bmesh  # type: ignore[import-not-found]
import numpy as np  # type: ignore[import-not-found]
from mathutils import Vector  # type: ignore[import-not-found]

# ---------------------------------------------------------------------------
# Paths & Constants
# ---------------------------------------------------------------------------
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")) if "__file__" in globals() else os.getcwd()
BLEND_OUT = os.path.join(REPO_ROOT, "assets", "blender", "kakuin-subagents.blend")
AVATAR_OUT = os.path.join(REPO_ROOT, "site", "public", "avatars")

VOXEL_SIZE = 0.08
BRICK_SIZE = 0.0786  # subtle micro-seam for crisp voxel edge highlights

ANIM_FRAME_START = 1
ANIM_FRAME_END = 24
ANIM_FPS = 24

USER_COLS = {
    "studio": "Studio",
    "core": "Core_Roles",
    "exp": "Experimental_Roles",
}

VETO_ROLES = {"reviewer", "security", "sre-release"}

# Part joint pivots in character-local coordinates (multiplied by VOXEL_SIZE)
PART_PIVOTS = {
    "pedestal": (0.0, 0.0, 0.0),
    "leg_R":    (-2.0, 0.0, 5.0),
    "leg_L":    ( 2.0, 0.0, 5.0),
    "body":     ( 0.0, 0.0, 5.5),
    "torso":    ( 0.0, 0.0, 5.5),
    "head":     ( 0.0, 0.0, 12.5),
    "arm_R":    (-5.0, 0.0, 10.5),
    "arm_L":    ( 5.0, 0.0, 10.5),
}

# ---------------------------------------------------------------------------
# Palette (sRGB hex -> converted to linear for Principled BSDF Base Color)
# kind: "matte" | "lacquer" | "metal" | "glass" | "glow"
# ---------------------------------------------------------------------------
PALETTE = {
    # Neutrals & Kakuin core
    "washi":        ("#f4f0e7", "matte",   0.0),
    "ivory":        ("#ece3d1", "matte",   0.0),
    "sand":         ("#d6c2a1", "matte",   0.0),
    "sumi":         ("#222024", "matte",   0.0),
    "sumi_dark":    ("#18171c", "matte",   0.0),
    "charcoal":     ("#32313a", "matte",   0.0),
    "obsidian":     ("#1b1f2c", "lacquer", 0.0),
    "slate_dark":   ("#2a3242", "matte",   0.0),
    "slate":        ("#45698c", "matte",   0.0),
    "slate_light":  ("#6d8fb0", "matte",   0.0),
    "silver":       ("#c4cbd4", "matte",   0.0),
    "white":        ("#ffffff", "matte",   0.0),

    # Signature Kakuin vermilion & woods
    "vermilion":    ("#d8412f", "lacquer", 0.0),
    "vermilion_dk": ("#9c291c", "lacquer", 0.0),
    "crimson":      ("#b8293d", "matte",   0.0),
    "hinoki":       ("#b58555", "lacquer", 0.0),
    "walnut":       ("#4d362d", "lacquer", 0.0),
    "bamboo":       ("#c9a25e", "matte",   0.0),
    "bamboo_dk":    ("#8f6d34", "matte",   0.0),

    # Role fabrics
    "ochre":        ("#c98b32", "matte",   0.0),
    "ochre_dk":     ("#8c5a18", "matte",   0.0),
    "aizome":       ("#284d78", "matte",   0.0),
    "aizome_dk":    ("#193352", "matte",   0.0),
    "cerulean":     ("#36789c", "matte",   0.0),
    "teal":         ("#2b6e65", "matte",   0.0),
    "teal_lt":      ("#489c8f", "matte",   0.0),
    "matcha":       ("#4a8544", "matte",   0.0),
    "matcha_dk":    ("#2f5c2b", "matte",   0.0),
    "olive":        ("#5c6b47", "matte",   0.0),
    "plum":         ("#563b69", "matte",   0.0),
    "plum_dk":      ("#3a244a", "matte",   0.0),
    "terracotta":   ("#b85b3b", "matte",   0.0),
    "storm_gold":   ("#d99c26", "matte",   0.0),

    # Skin & hair
    "skin":         ("#f4cfb2", "matte",   0.0),
    "skin_shade":   ("#dfa986", "matte",   0.0),
    "blush":        ("#ea9487", "matte",   0.0),
    "eye":          ("#17151a", "lacquer", 0.0),
    "hair_brown":   ("#402d24", "matte",   0.0),
    "hair_dark":    ("#1e1b22", "matte",   0.0),
    "hair_silver":  ("#aeb6c4", "matte",   0.0),
    "hair_gold":    ("#e6b94c", "matte",   0.0),

    # Metals & glass
    "brass":        ("#e0a93e", "metal",   0.0),
    "steel":        ("#8e9aa8", "metal",   0.0),
    "iron":         ("#49505c", "metal",   0.0),
    "glass_cyan":   ("#78d4e8", "glass",   0.0),
    "glass_dark":   ("#243044", "glass",   0.0),

    # Emissive accents
    "glow_gold":    ("#ffcf6e", "glow",    2.1),
    "glow_amber":   ("#ff9c38", "glow",    2.3),
    "glow_green":   ("#66e38f", "glow",    2.0),
    "glow_cyan":    ("#5cd6ff", "glow",    2.0),
    "glow_red":     ("#ff5247", "glow",    2.2),
    "glow_purple":  ("#c96eff", "glow",    2.1),
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def get_or_create_materials():
    mats = {}
    for key, (hex_col, kind, emit_strength) in PALETTE.items():
        name = f"kakuin_vox_{key}"
        mat = bpy.data.materials.get(name)
        if mat is None:
            mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            bsdf = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")

        lin = hex_to_linear_rgba(hex_col, 1.0)
        bsdf.inputs["Base Color"].default_value = lin
        mat.diffuse_color = lin

        if kind == "matte":
            bsdf.inputs["Roughness"].default_value = 0.62
            bsdf.inputs["Metallic"].default_value = 0.0
        elif kind == "lacquer":
            bsdf.inputs["Roughness"].default_value = 0.30
            bsdf.inputs["Metallic"].default_value = 0.0
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.35
        elif kind == "metal":
            bsdf.inputs["Roughness"].default_value = 0.28
            bsdf.inputs["Metallic"].default_value = 0.80
        elif kind == "glass":
            bsdf.inputs["Roughness"].default_value = 0.14
            bsdf.inputs["Metallic"].default_value = 0.15
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.8
        elif kind == "glow":
            bsdf.inputs["Roughness"].default_value = 0.25
            emit_in = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
            if emit_in is not None:
                emit_in.default_value = lin
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emit_strength

        mats[key] = mat
    return mats


# ---------------------------------------------------------------------------
# Part-Aware Voxel Grid Helpers (character faces -Y, centered X=0, ground Z=0)
# ---------------------------------------------------------------------------
class VoxGrid:
    """Stores voxels tagged with articulated rig part names."""
    def __init__(self):
        self.parts = {
            "pedestal": {},
            "leg_R": {},
            "leg_L": {},
            "torso": {},
            "head": {},
            "arm_R": {},
            "arm_L": {},
        }
        self._active = "torso"

    def use(self, part_name: str):
        self._active = part_name

    def total_voxels(self) -> int:
        return sum(len(d) for d in self.parts.values())

    def set(self, x: int, y: int, z: int, mat: str, part: str = None):
        self.parts[part or self._active][(x, y, z)] = mat

    def delete(self, x: int, y: int, z: int, part: str = None):
        if part is not None:
            self.parts[part].pop((x, y, z), None)
        else:
            for d in self.parts.values():
                d.pop((x, y, z), None)


def set_vox(grid: VoxGrid, x: int, y: int, z: int, mat: str):
    grid.set(x, y, z, mat)


def del_vox(grid: VoxGrid, x: int, y: int, z: int):
    grid.delete(x, y, z)


def fill_box(grid: VoxGrid, x0: int, x1: int, y0: int, y1: int, z0: int, z1: int, mat: str):
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            for z in range(min(z0, z1), max(z0, z1) + 1):
                grid.set(x, y, z, mat)


def del_box(grid: VoxGrid, x0: int, x1: int, y0: int, y1: int, z0: int, z1: int):
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            for z in range(min(z0, z1), max(z0, z1) + 1):
                grid.delete(x, y, z)


def build_pedestal(grid: VoxGrid, tier: str):
    """z = 0..1 base block distinguishing Core, Veto Guardians, and Experimental."""
    grid.use("pedestal")
    if tier == "veto":
        fill_box(grid, -5, 5, -4, 4, 0, 0, "obsidian")
        fill_box(grid, -5, 5, -4, 4, 1, 1, "sumi_dark")
        for x in range(-5, 6):
            set_vox(grid, x, -4, 1, "vermilion")
            set_vox(grid, x, 4, 1, "vermilion")
        for y in range(-4, 5):
            set_vox(grid, -5, y, 1, "vermilion")
            set_vox(grid, 5, y, 1, "vermilion")
        set_vox(grid, 0, -4, 0, "vermilion")
    elif tier == "exp":
        fill_box(grid, -5, 5, -4, 4, 0, 1, "slate_dark")
        for sx in (-5, 5):
            for sy in (-4, 4):
                set_vox(grid, sx, sy, 1, "brass")
        for x in range(-4, 5):
            set_vox(grid, x, -4, 0, "charcoal")
            set_vox(grid, x, 4, 0, "charcoal")
    else:
        fill_box(grid, -5, 5, -4, 4, 0, 0, "walnut")
        fill_box(grid, -5, 5, -4, 4, 1, 1, "hinoki")
        for sx in (-5, 5):
            for sy in (-4, 4):
                set_vox(grid, sx, sy, 1, "walnut")


def build_chibi_body(
    grid: VoxGrid,
    tier: str,
    outer_mat: str,
    inner_mat: str,
    obi_mat: str,
    pants_mat: str,
    shoe_mat: str,
    skin_mat: str = "skin",
    left_arm_pose: str = "down",
    right_arm_pose: str = "down",
    trim_mat: str = None,
    has_blush: bool = True,
    eye_mat: str = "eye",
    eye_glint: str = "white",
):
    build_pedestal(grid, tier)

    # Feet & chibi legs (z = 2..5)
    for sx in (-1, 1):
        part = "leg_L" if sx > 0 else "leg_R"
        grid.use(part)
        x0 = 1 if sx > 0 else -3
        x1 = 3 if sx > 0 else -1
        fill_box(grid, x0, x1, -2, 1, 2, 2, shoe_mat)
        fill_box(grid, x0, x1, -1, 1, 3, 4, pants_mat)
        fill_box(grid, x0, x1, -2, 2, 5, 5, outer_mat)

    # Torso kimono / haori (z = 6..12)
    grid.use("torso")
    fill_box(grid, -4, 4, -2, 2, 6, 11, outer_mat)
    fill_box(grid, -3, 3, -2, 2, 12, 12, outer_mat)
    fill_box(grid, -1, 1, -2, -2, 6, 11, inner_mat)
    set_vox(grid, -2, -2, 11, inner_mat)
    set_vox(grid, 2, -2, 11, inner_mat)
    set_vox(grid, -1, -2, 12, inner_mat)
    set_vox(grid, 1, -2, 12, inner_mat)
    fill_box(grid, -4, 4, -3, 2, 7, 8, obi_mat)
    fill_box(grid, -2, 2, 3, 3, 7, 8, obi_mat)
    if trim_mat:
        for z in range(6, 12):
            set_vox(grid, -2, -2, z, trim_mat)
            set_vox(grid, 2, -2, z, trim_mat)
    fill_box(grid, -1, 1, -1, 1, 12, 12, skin_mat)

    # Arms (character's RIGHT = -X, character's LEFT = +X when facing -Y)
    def build_arm(side: int, pose: str):
        grid.use("arm_R" if side < 0 else "arm_L")
        ax0, ax1 = (side * 5, side * 6)
        if pose == "down":
            fill_box(grid, ax0, ax1, -1, 1, 8, 11, outer_mat)
            fill_box(grid, ax0, ax1, -1, 0, 6, 7, skin_mat)
        elif pose == "forward":
            fill_box(grid, ax0, ax1, -1, 1, 9, 11, outer_mat)
            fill_box(grid, ax0, ax1, -3, -1, 8, 9, outer_mat)
            fill_box(grid, ax0, ax1, -4, -3, 8, 9, skin_mat)
        elif pose == "up":
            fill_box(grid, ax0, ax1, -1, 1, 10, 12, outer_mat)
            fill_box(grid, ax0, ax1, -2, 0, 13, 14, outer_mat)
            fill_box(grid, ax0, ax1, -2, -1, 15, 16, skin_mat)
        elif pose == "chest":
            fill_box(grid, ax0, ax1, -1, 1, 9, 11, outer_mat)
            fill_box(grid, side * 4, side * 5, -3, -2, 8, 9, outer_mat)
            fill_box(grid, side * 3, side * 4, -4, -3, 8, 9, skin_mat)

    build_arm(-1, right_arm_pose)
    build_arm(1, left_arm_pose)

    # Chibi Head (z = 13..20)
    grid.use("head")
    fill_box(grid, -5, 5, -4, 3, 13, 20, skin_mat)
    for sx in (-5, 5):
        del_vox(grid, sx, -4, 13)
        del_vox(grid, sx, -4, 20)
        del_vox(grid, sx, 3, 13)
        del_vox(grid, sx, 3, 20)
    for sx in (-6, 6):
        set_vox(grid, sx, -1, 16, skin_mat)
        set_vox(grid, sx, -1, 17, skin_mat)
    for ex_start in (-3, 2):
        fill_box(grid, ex_start, ex_start + 1, -4, -4, 15, 16, eye_mat)
        if eye_glint:
            gx = ex_start + 1 if ex_start < 0 else ex_start
            set_vox(grid, gx, -4, 16, eye_glint)
    if has_blush:
        set_vox(grid, -4, -4, 14, "blush")
        set_vox(grid, 4, -4, 14, "blush")


def add_hair_cap(grid: VoxGrid, mat: str, bang_style: str = "neat"):
    grid.use("head")
    fill_box(grid, -5, 5, -3, 4, 20, 21, mat)
    fill_box(grid, -4, 4, -4, 3, 21, 21, mat)
    fill_box(grid, -5, 5, 3, 4, 14, 20, mat)
    for sx in (-5, 5):
        fill_box(grid, sx, sx, -3, 3, 15, 20, mat)
        fill_box(grid, sx, sx, -2, 3, 14, 14, mat)
    if bang_style == "neat":
        fill_box(grid, -5, 5, -4, -4, 19, 20, mat)
        set_vox(grid, -4, -4, 18, mat)
        set_vox(grid, -1, -4, 18, mat)
        set_vox(grid, 0, -4, 18, mat)
        set_vox(grid, 4, -4, 18, mat)
    elif bang_style == "swept":
        fill_box(grid, -5, 5, -4, -4, 19, 20, mat)
        fill_box(grid, -5, -2, -4, -4, 18, 18, mat)
        set_vox(grid, -4, -4, 17, mat)
        set_vox(grid, 4, -4, 18, mat)
        set_vox(grid, 2, -5, 20, mat)
        set_vox(grid, 3, -5, 21, mat)
    elif bang_style == "spiky":
        fill_box(grid, -5, 5, -4, -4, 19, 20, mat)
        for sx in (-4, -1, 2, 4):
            set_vox(grid, sx, -4, 18, mat)
        for x, z in [(-4, 22), (-3, 23), (0, 22), (1, 23), (4, 22)]:
            fill_box(grid, x, x, -1, 2, 22, z, mat)
            set_vox(grid, x, 1, z, mat)


def add_headband(grid: VoxGrid, band_mat: str, badge_mat: str = None, tail_mat: str = None):
    grid.use("head")
    for x in range(-5, 6):
        set_vox(grid, x, -5, 19, band_mat)
        set_vox(grid, x, 4, 19, band_mat)
    for y in range(-4, 4):
        set_vox(grid, -6, y, 19, band_mat)
        set_vox(grid, 6, y, 19, band_mat)
    if badge_mat:
        fill_box(grid, -1, 1, -5, -5, 19, 20, badge_mat)
    if tail_mat:
        set_vox(grid, 1, 5, 18, tail_mat)
        set_vox(grid, 2, 5, 17, tail_mat)
        set_vox(grid, 2, 6, 16, tail_mat)
        set_vox(grid, -1, 5, 18, tail_mat)
        set_vox(grid, -2, 6, 17, tail_mat)


# ---------------------------------------------------------------------------
# 14 Individual Sub-Agent Designs
# ---------------------------------------------------------------------------
def build_requirements():
    g = VoxGrid()
    build_chibi_body(g, "core", "ochre", "washi", "walnut", "ochre_dk", "walnut",
                     left_arm_pose="forward", right_arm_pose="forward", trim_mat="ivory")
    add_hair_cap(g, "hair_brown", "neat")
    g.use("head")
    fill_box(g, -2, 2, 0, 3, 22, 23, "hair_brown")
    set_vox(g, 0, 1, 24, "hair_brown")
    fill_box(g, -1, 1, -1, -1, 22, 22, "vermilion")
    # Delicate dark tortoise-shell reading glasses
    for x in (-3, -2, 2, 3):
        set_vox(g, x, -5, 14, "walnut")
    for z in (15, 16):
        set_vox(g, -4, -5, z, "walnut")
        set_vox(g, 4, -5, z, "walnut")
    set_vox(g, -1, -5, 16, "brass")
    set_vox(g, 0, -5, 16, "brass")
    set_vox(g, 1, -5, 16, "brass")
    # Left hand (+X): unrolled washi SPEC scroll
    g.use("arm_L")
    fill_box(g, 4, 7, -5, -4, 7, 13, "washi")
    fill_box(g, 4, 7, -5, -4, 13, 13, "walnut")
    fill_box(g, 4, 7, -5, -4, 6, 6, "walnut")
    set_vox(g, 5, -5, 11, "sumi")
    set_vox(g, 6, -5, 11, "sumi")
    set_vox(g, 5, -5, 9, "vermilion")
    # Right hand (-X): sumi-e calligraphy brush
    g.use("arm_R")
    fill_box(g, -6, -6, -5, -4, 6, 13, "walnut")
    set_vox(g, -6, -5, 14, "brass")
    fill_box(g, -6, -6, -5, -5, 15, 16, "sumi")
    return g


def build_architect():
    g = VoxGrid()
    build_chibi_body(g, "core", "aizome", "washi", "brass", "aizome_dk", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="ivory")
    add_hair_cap(g, "hair_dark", "neat")
    add_headband(g, "washi", badge_mat="aizome", tail_mat="washi")
    g.use("arm_L")
    fill_box(g, 5, 6, -5, -3, 7, 13, "glow_cyan")
    fill_box(g, 5, 6, -5, -3, 7, 7, "brass")
    fill_box(g, 5, 6, -5, -3, 13, 13, "brass")
    g.use("arm_R")
    fill_box(g, -7, -6, -4, -3, 14, 21, "brass")
    fill_box(g, -10, -7, -4, -3, 20, 21, "brass")
    return g


def build_implementer():
    g = VoxGrid()
    build_chibi_body(g, "core", "teal", "ivory", "vermilion", "charcoal", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="teal_lt")
    add_hair_cap(g, "hair_dark", "spiky")
    add_headband(g, "vermilion", badge_mat="washi", tail_mat="vermilion")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -2, 14, 19, "walnut")
    fill_box(g, -8, -4, -4, -1, 19, 22, "hinoki")
    fill_box(g, -8, -8, -4, -1, 19, 22, "steel")
    fill_box(g, -4, -4, -4, -1, 19, 22, "steel")
    g.use("arm_L")
    fill_box(g, 4, 8, -5, -4, 7, 12, "obsidian")
    fill_box(g, 5, 7, -5, -5, 8, 11, "sumi_dark")
    set_vox(g, 5, -5, 10, "glow_green")
    set_vox(g, 6, -5, 10, "glow_green")
    set_vox(g, 5, -5, 8, "glow_green")
    set_vox(g, 7, -5, 9, "glow_cyan")
    return g


def build_test_engineer():
    g = VoxGrid()
    build_chibi_body(g, "core", "matcha", "washi", "walnut", "matcha_dk", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="ivory")
    add_hair_cap(g, "hair_brown", "neat")
    add_headband(g, "walnut")
    g.use("head")
    fill_box(g, -4, -1, -5, -5, 19, 21, "brass")
    fill_box(g, 1, 4, -5, -5, 19, 21, "brass")
    set_vox(g, 0, -5, 20, "brass")
    fill_box(g, -3, -2, -5, -5, 20, 20, "glow_cyan")
    fill_box(g, 2, 3, -5, -5, 20, 20, "glow_cyan")
    g.use("arm_R")
    fill_box(g, -7, -5, -4, -2, 15, 17, "glow_green")
    fill_box(g, -7, -5, -4, -2, 18, 18, "glass_cyan")
    set_vox(g, -6, -3, 19, "glass_cyan")
    set_vox(g, -6, -3, 20, "walnut")
    g.use("arm_L")
    fill_box(g, 4, 7, -5, -4, 7, 13, "hinoki")
    fill_box(g, 5, 7, -5, -5, 8, 12, "washi")
    set_vox(g, 5, -5, 11, "glow_green")
    set_vox(g, 5, -5, 9, "glow_green")
    set_vox(g, 6, -5, 11, "sumi")
    set_vox(g, 6, -5, 9, "sumi")
    return g


def build_verifier():
    g = VoxGrid()
    build_chibi_body(g, "core", "slate", "washi", "sumi", "slate_dark", "sumi",
                     left_arm_pose="forward", right_arm_pose="forward", trim_mat="slate_light")
    add_hair_cap(g, "hair_dark", "neat")
    g.use("head")
    fill_box(g, -5, 5, -4, 4, 20, 22, "slate_dark")
    fill_box(g, -4, 4, -6, -4, 19, 19, "sumi")
    fill_box(g, -1, 1, -5, -5, 20, 21, "brass")
    fill_box(g, -5, 5, -4, 4, 20, 20, "brass")
    g.use("arm_R")
    fill_box(g, -6, -6, -4, -4, 8, 11, "walnut")
    fill_box(g, -8, -5, -5, -5, 12, 15, "brass")
    fill_box(g, -7, -6, -5, -5, 13, 14, "glass_cyan")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -3, 10, 14, "glow_gold")
    fill_box(g, 5, 7, -5, -3, 14, 14, "sumi")
    fill_box(g, 5, 7, -5, -3, 9, 9, "sumi")
    set_vox(g, 6, -4, 15, "brass")
    set_vox(g, 6, -4, 8, "vermilion")
    return g


def build_reviewer():
    g = VoxGrid()
    build_chibi_body(g, "veto", "sumi", "ivory", "vermilion", "sumi_dark", "sumi_dark",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="vermilion")
    add_hair_cap(g, "hair_silver", "swept")
    g.use("head")
    fill_box(g, 1, 4, -5, -5, 17, 17, "brass")
    fill_box(g, 1, 4, -5, -5, 14, 14, "brass")
    for z in (15, 16):
        set_vox(g, 1, -5, z, "brass")
        set_vox(g, 4, -5, z, "brass")
    set_vox(g, 4, -5, 13, "brass")
    set_vox(g, 4, -4, 12, "brass")
    g.use("arm_R")
    fill_box(g, -7, -5, -4, -2, 16, 17, "vermilion_dk")
    fill_box(g, -6, -6, -3, -3, 18, 22, "vermilion")
    fill_box(g, -7, -5, -4, -2, 22, 23, "obsidian")
    set_vox(g, -6, -3, 24, "brass")
    g.use("arm_L")
    fill_box(g, 4, 7, -5, -4, 7, 12, "vermilion_dk")
    fill_box(g, 5, 7, -5, -5, 8, 11, "washi")
    set_vox(g, 5, -5, 10, "vermilion")
    set_vox(g, 6, -5, 9, "matcha")
    return g


def build_security():
    g = VoxGrid()
    build_chibi_body(g, "veto", "obsidian", "vermilion_dk", "vermilion", "sumi_dark", "iron",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="iron",
                     has_blush=False, eye_mat="glow_amber", eye_glint="washi")
    add_hair_cap(g, "hair_dark", "neat")
    g.use("head")
    del_vox(g, -4, -4, 18)
    del_vox(g, 4, -4, 18)
    del_vox(g, -1, -4, 18)
    del_vox(g, 0, -4, 18)
    fill_box(g, -4, 4, -5, -4, 13, 14, "obsidian")
    fill_box(g, -1, 1, -5, -5, 14, 14, "sumi_dark")
    add_headband(g, "vermilion", badge_mat="steel", tail_mat="vermilion")
    # Samurai pauldrons stay on torso so raising arms never breaks shoulder line
    g.use("torso")
    fill_box(g, -7, -5, -2, 2, 11, 12, "vermilion")
    fill_box(g, 5, 7, -2, 2, 11, 12, "vermilion")
    g.use("arm_L")
    fill_box(g, 5, 9, -5, -4, 6, 13, "obsidian")
    for z in range(6, 14):
        set_vox(g, 5, -5, z, "steel")
        set_vox(g, 9, -5, z, "steel")
    for x in range(5, 10):
        set_vox(g, x, -5, 13, "steel")
        set_vox(g, x, -5, 6, "steel")
    fill_box(g, 6, 8, -5, -5, 8, 10, "brass")
    set_vox(g, 7, -5, 11, "brass")
    set_vox(g, 7, -5, 9, "obsidian")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -3, 15, 17, "vermilion")
    fill_box(g, -7, -5, -3, -3, 17, 17, "brass")
    fill_box(g, -6, -6, -3, -3, 18, 24, "silver")
    return g


def build_sre_release():
    g = VoxGrid()
    build_chibi_body(g, "veto", "vermilion", "washi", "obsidian", "slate_dark", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="ivory")
    add_hair_cap(g, "hair_dark", "neat")
    g.use("head")
    for z in (16, 17, 18):
        fill_box(g, -6, -6, -2, 0, z, z, "obsidian")
        fill_box(g, 6, 6, -2, 0, z, z, "obsidian")
    fill_box(g, -5, 5, -1, 0, 22, 22, "obsidian")
    set_vox(g, -6, -2, 17, "glow_green")
    set_vox(g, -6, -3, 15, "steel")
    set_vox(g, -5, -4, 14, "obsidian")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -3, 15, 21, "brass")
    fill_box(g, -7, -5, -3, -3, 21, 23, "brass")
    set_vox(g, -6, -3, 22, "vermilion")
    set_vox(g, -5, -3, 18, "brass")
    set_vox(g, -5, -3, 16, "brass")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -3, 7, 8, "obsidian")
    fill_box(g, 5, 7, -5, -3, 9, 12, "glow_amber")
    fill_box(g, 5, 7, -5, -3, 13, 13, "vermilion")
    set_vox(g, 6, -4, 14, "brass")
    return g


def build_red_team():
    g = VoxGrid()
    build_chibi_body(g, "exp", "charcoal", "crimson", "vermilion", "sumi_dark", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="crimson",
                     has_blush=False)
    add_hair_cap(g, "hair_dark", "swept")
    g.use("torso")
    fill_box(g, -4, 4, -4, 3, 12, 12, "crimson")
    set_vox(g, -3, -4, 11, "vermilion")
    set_vox(g, -3, -4, 10, "vermilion")
    set_vox(g, -4, -4, 9, "vermilion")
    g.use("head")
    fill_box(g, -3, 3, -5, -4, 19, 21, "washi")
    fill_box(g, -3, -2, -5, -4, 22, 23, "washi")
    fill_box(g, 2, 3, -5, -4, 22, 23, "washi")
    set_vox(g, -2, -5, 22, "vermilion")
    set_vox(g, 2, -5, 22, "vermilion")
    set_vox(g, -2, -5, 20, "sumi")
    set_vox(g, 2, -5, 20, "sumi")
    set_vox(g, 0, -5, 19, "vermilion")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -3, 15, 17, "sumi")
    fill_box(g, -6, -6, -3, -3, 18, 22, "glow_red")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -3, 8, 10, "obsidian")
    set_vox(g, 6, -5, 9, "glow_red")
    set_vox(g, 6, -4, 11, "glow_red")
    return g


def build_privacy_audit():
    g = VoxGrid()
    build_chibi_body(g, "exp", "plum", "washi", "ivory", "plum_dk", "sumi",
                     left_arm_pose="forward", right_arm_pose="forward", trim_mat="brass")
    add_hair_cap(g, "hair_dark", "neat")
    g.use("head")
    fill_box(g, -5, 5, -5, -5, 16, 16, "obsidian")
    fill_box(g, -4, -1, -5, -5, 15, 16, "glass_dark")
    fill_box(g, 1, 4, -5, -5, 15, 16, "glass_dark")
    set_vox(g, -3, -5, 16, "glow_purple")
    set_vox(g, 2, -5, 16, "glow_purple")
    g.use("arm_L")
    fill_box(g, 4, 7, -5, -4, 7, 13, "washi")
    fill_box(g, 5, 7, -5, -5, 11, 11, "sumi")
    fill_box(g, 5, 6, -5, -5, 9, 9, "sumi")
    set_vox(g, 7, -5, 8, "plum")
    g.use("arm_R")
    fill_box(g, -6, -6, -5, -4, 8, 13, "brass")
    fill_box(g, -7, -5, -5, -4, 13, 14, "brass")
    set_vox(g, -6, -5, 13, "vermilion")
    return g


def build_perf_chaos():
    g = VoxGrid()
    build_chibi_body(g, "exp", "storm_gold", "sumi", "slate_dark", "slate_dark", "sumi",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="obsidian")
    add_hair_cap(g, "hair_gold", "spiky")
    add_headband(g, "slate_dark", badge_mat="glow_amber", tail_mat="glow_amber")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -3, 14, 19, "iron")
    fill_box(g, -8, -4, -4, -2, 19, 22, "obsidian")
    fill_box(g, -7, -5, -5, -1, 20, 21, "glow_amber")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -4, 8, 11, "brass")
    set_vox(g, 6, -5, 9, "washi")
    set_vox(g, 6, -5, 10, "vermilion")
    set_vox(g, 6, -4, 12, "brass")
    return g


def build_infrasec():
    g = VoxGrid()
    build_chibi_body(g, "exp", "olive", "slate_dark", "iron", "slate_dark", "iron",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="brass")
    add_hair_cap(g, "hair_brown", "neat")
    g.use("head")
    fill_box(g, -5, 5, -4, 4, 20, 22, "steel")
    fill_box(g, -6, 6, -5, 4, 20, 20, "iron")
    fill_box(g, -2, 2, -5, -5, 21, 22, "brass")
    set_vox(g, -3, -5, 23, "brass")
    set_vox(g, 3, -5, 23, "brass")
    g.use("arm_L")
    fill_box(g, 4, 8, -5, -2, 7, 11, "aizome")
    fill_box(g, 5, 7, -5, -5, 10, 10, "glow_cyan")
    fill_box(g, 5, 7, -5, -5, 8, 8, "glow_green")
    g.use("arm_R")
    fill_box(g, -6, -6, -3, -3, 14, 20, "steel")
    fill_box(g, -8, -5, -3, -3, 20, 22, "brass")
    set_vox(g, -7, -3, 21, "iron")
    return g


def build_client_sdk():
    g = VoxGrid()
    build_chibi_body(g, "exp", "cerulean", "washi", "terracotta", "aizome_dk", "sumi",
                     left_arm_pose="forward", right_arm_pose="forward", trim_mat="brass")
    add_hair_cap(g, "hair_dark", "swept")
    g.use("head")
    fill_box(g, -5, -4, -3, -2, 21, 22, "brass")
    set_vox(g, -4, -3, 22, "glow_cyan")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -3, 8, 11, "teal_lt")
    set_vox(g, 6, -6, 9, "brass")
    set_vox(g, 6, -6, 10, "brass")
    g.use("arm_R")
    fill_box(g, -7, -5, -5, -3, 8, 11, "brass")
    set_vox(g, -6, -6, 9, "glow_cyan")
    set_vox(g, -6, -6, 10, "glow_cyan")
    return g


def build_posix_qa():
    g = VoxGrid()
    build_chibi_body(g, "exp", "terracotta", "ivory", "walnut", "slate_dark", "bamboo_dk",
                     left_arm_pose="forward", right_arm_pose="up", trim_mat="sand")
    add_hair_cap(g, "hair_brown", "neat")
    g.use("head")
    fill_box(g, -7, 7, -6, 6, 20, 20, "bamboo")
    fill_box(g, -5, 5, -4, 4, 21, 21, "bamboo")
    fill_box(g, -3, 3, -3, 3, 22, 22, "bamboo_dk")
    fill_box(g, -1, 1, -1, 1, 23, 23, "vermilion")
    for x in range(-7, 8):
        set_vox(g, x, -6, 20, "bamboo_dk")
        set_vox(g, x, 6, 20, "bamboo_dk")
    g.use("arm_R")
    fill_box(g, -7, -7, -3, -3, 2, 22, "walnut")
    fill_box(g, -11, -8, -3, -3, 16, 19, "obsidian")
    set_vox(g, -10, -3, 18, "glow_green")
    set_vox(g, -9, -3, 17, "glow_green")
    g.use("arm_L")
    fill_box(g, 5, 7, -5, -4, 8, 11, "washi")
    set_vox(g, 5, -5, 10, "aizome")
    set_vox(g, 7, -5, 10, "terracotta")
    set_vox(g, 6, -5, 9, "brass")
    return g


# Roster: (role_id, group_key, world_x, world_y, anim_style, builder_fn)
ROSTER = [
    # Row 1 — Core Build
    ("requirements",  "core", -3.0, 0.0, "write",   build_requirements),
    ("architect",     "core", -1.0, 0.0, "inspect", build_architect),
    ("implementer",   "core",  1.0, 0.0, "hammer",  build_implementer),
    ("test-engineer", "core",  3.0, 0.0, "inspect", build_test_engineer),
    # Row 2 — Core Verify & Veto Guardians
    ("verifier",      "core", -3.0, 2.5, "inspect", build_verifier),
    ("reviewer",      "core", -1.0, 2.5, "stamp",   build_reviewer),
    ("security",      "core",  1.0, 2.5, "guard",   build_security),
    ("sre-release",   "core",  3.0, 2.5, "stamp",   build_sre_release),
    # Row 3 — Experimental Specialists
    ("red-team",      "exp",  -5.0, 5.0, "guard",   build_red_team),
    ("privacy-audit", "exp",  -3.0, 5.0, "write",   build_privacy_audit),
    ("perf-chaos",    "exp",  -1.0, 5.0, "hammer",  build_perf_chaos),
    ("infrasec",      "exp",   1.0, 5.0, "hammer",  build_infrasec),
    ("client-sdk",    "exp",   3.0, 5.0, "connect", build_client_sdk),
    ("posix-qa",      "exp",   5.0, 5.0, "connect", build_posix_qa),
]


# ---------------------------------------------------------------------------
# Articulated Mesh Rig Compiler (each part mesh origin sits at its joint pivot)
# ---------------------------------------------------------------------------
def compile_part_mesh(obj_name: str, part_voxels: dict, pivot_vox: tuple, mats: dict, collection):
    mesh = bpy.data.meshes.new(f"mesh_{obj_name}")
    bm = bmesh.new()

    used_keys = sorted(set(part_voxels.values()))
    key_to_idx = {k: i for i, k in enumerate(used_keys)}
    for k in used_keys:
        mesh.materials.append(mats[k])

    px, py, pz = pivot_vox
    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]

    for (vx, vy, vz), mkey in part_voxels.items():
        # Only cull voxels completely enclosed INSIDE the same part (seals joints solid)
        if all((vx + dx, vy + dy, vz + dz) in part_voxels for dx, dy, dz in dirs):
            continue
        cx = (vx - px) * VOXEL_SIZE
        cy = (vy - py) * VOXEL_SIZE
        cz = (vz + 0.5 - pz) * VOXEL_SIZE
        ret = bmesh.ops.create_cube(bm, size=BRICK_SIZE)
        verts = ret["verts"]
        for v in verts:
            v.co.x += cx
            v.co.y += cy
            v.co.z += cz
        mat_idx = key_to_idx[mkey]
        new_faces = {f for v in verts for f in v.link_faces}
        for f in new_faces:
            f.material_index = mat_idx

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(obj_name, mesh)
    collection.objects.link(obj)
    return obj


def build_character_rig(role_id: str, grid: VoxGrid, mats: dict, collection, world_pos: Vector):
    """Builds 7-part articulated hierarchy under Empty root `subagent_<role_id>`."""
    root = bpy.data.objects.new(f"subagent_{role_id}", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.2
    root.location = world_pos
    collection.objects.link(root)

    # Pedestal & legs attach directly to root
    ped = compile_part_mesh(f"subagent_{role_id}_pedestal", grid.parts["pedestal"], PART_PIVOTS["pedestal"], mats, collection)
    ped.parent = root
    ped.location = Vector(PART_PIVOTS["pedestal"]) * VOXEL_SIZE

    parts_out = {"root": root, "pedestal": ped}

    for lname in ("leg_R", "leg_L"):
        lobj = compile_part_mesh(f"subagent_{role_id}_{lname}", grid.parts[lname], PART_PIVOTS[lname], mats, collection)
        lobj.parent = root
        lobj.location = Vector(PART_PIVOTS[lname]) * VOXEL_SIZE
        parts_out[lname] = lobj

    # Body Empty drives breathing bounce & torso sway
    body = bpy.data.objects.new(f"subagent_{role_id}_body", None)
    body.empty_display_type = "ARROWS"
    body.empty_display_size = 0.15
    body.parent = root
    body_pivot = Vector(PART_PIVOTS["body"]) * VOXEL_SIZE
    body.location = body_pivot
    collection.objects.link(body)
    parts_out["body"] = body

    # Torso, head, arms attach to body with relative pivot offsets
    for pname in ("torso", "head", "arm_R", "arm_L"):
        pobj = compile_part_mesh(f"subagent_{role_id}_{pname}", grid.parts[pname], PART_PIVOTS[pname], mats, collection)
        pobj.parent = body
        pobj.location = Vector(PART_PIVOTS[pname]) * VOXEL_SIZE - body_pivot
        parts_out[pname] = pobj

    return parts_out


# ---------------------------------------------------------------------------
# 24-Frame Seamless Looping Role Animations
# Character faces -Y:
#   +rot_x tilts an UP arm (+Z) forward toward -Y (strike/stamp down!)
#   -rot_x tilts a DOWN leg (-Z) forward toward -Y (step forward!)
#   +rot_z yaws toward +X (character's left); -rot_z toward -X (right)
#   +rot_y tilts top (+Z) toward -X (right tilt)
# ---------------------------------------------------------------------------
def _key_rot(obj, frame: int, rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0):
    obj.rotation_euler = (math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg))
    obj.keyframe_insert(data_path="rotation_euler", frame=frame)


def _key_loc_z(obj, frame: int, base_z: float, dz: float):
    obj.location.z = base_z + dz
    obj.keyframe_insert(data_path="location", index=2, frame=frame)


def apply_role_animation(parts: dict, style: str):
    body = parts["body"]
    head = parts["head"]
    arm_r = parts["arm_R"]
    arm_l = parts["arm_L"]
    leg_r = parts["leg_R"]
    leg_l = parts["leg_L"]
    base_z = body.location.z
    # Frames [1, 7, 13, 19, 25] where 25 == 1 for seamless 24-frame loop (1..24)
    if style == "write":
        # Gentle scroll scanning & crisp brush writing strokes
        seq = [
            (1,  0.000,  0,  2,  0,  -2,  4,  10,  -4,   0,  0),
            (7,  0.022,  3, -2,  4,  -4,  0,  -4,   4,   0,  0),
            (13, 0.004,  0,  2,  0,  -1, -4,  14,  -2,   0,  0),
            (19, 0.020, -3, -2, -3,   2,  2,  -4,   6,   0,  0),
            (25, 0.000,  0,  2,  0,  -2,  4,  10,  -4,   0,  0),
        ]
    elif style == "hammer":
        # Energetic craft/chaos strike swing (kept forward so prop reads clearly every frame)
        seq = [
            (1,  0.000,  0, -2,  0,  -2,  0,  -4,   4,   0,  0),
            (7,  0.036,  2, -5,  2,  -5,  2, -10,  12,   0,  0),
            (13, 0.000, -2,  5, -2,   6, -2,  36,  -4,   0,  0),
            (19, 0.022,  0,  0,  0,  -1,  0,  14,   4,   0,  0),
            (25, 0.000,  0, -2,  0,  -2,  0,  -4,   4,   0,  0),
        ]
    elif style == "stamp":
        # Authoritative VETO hanko stamp / launch key press (visible wind-up + decisive slam)
        seq = [
            (1,  0.000,  0,  0,  0,  -1,  0,  -2,   4,   0,  0),
            (7,  0.032,  0, -3,  0,  -4,  0,  -8,  12,   0,  0),
            (13, 0.000, -2,  5,  0,   6,  0,  36,  -6,   0,  0),
            (19, 0.012,  0,  2,  0,   2,  0,  18,  -2,   0,  0),
            (25, 0.000,  0,  0,  0,  -1,  0,  -2,   4,   0,  0),
        ]
    elif style == "guard":
        # Alert martial breathing, head scan & shield/blade readiness
        seq = [
            (1,  0.000,  0,  0,  0,   0,  6,   4,  -6,   0,  0),
            (7,  0.026, -3,  2,  0,   0, -8,  -6,   8,   0,  0),
            (13, 0.002,  0,  0,  0,   2, -4,  20,   4,   0,  0),
            (19, 0.026,  3,  2,  0,  -1,  8,   2,  -4,   0,  0),
            (25, 0.000,  0,  0,  0,   0,  6,   4,  -6,   0,  0),
        ]
    elif style == "inspect":
        # Curious head tilt, swirling flask / waving loupe & lantern sway
        seq = [
            (1,  0.000,  0,  0, -4,  -1, -4,   2,   8,   0,  0),
            (7,  0.028,  2, -3,  5,  -3,  5,  -8,  -6,   0,  0),
            (13, 0.004,  0,  2,  4,   3,  3,  16,  10,   0,  0),
            (19, 0.024, -2, -2, -5,   0, -4,   0,  -4,   0,  0),
            (25, 0.000,  0,  0, -4,  -1, -4,   2,   8,   0,  0),
        ]
    else:  # "connect" — cheerful marching step & prop sway
        seq = [
            (1,  0.000,  0,  0,  0,   0,  0,  -4,  10, -12,  12),
            (7,  0.032,  3,  2,  3,  -2,  4,  16, -10,   0,   0),
            (13, 0.000,  0,  0,  0,   0,  0,  12,  -6,  12, -12),
            (19, 0.032, -3,  2, -3,  -2, -4,  -4,  12,   0,   0),
            (25, 0.000,  0,  0,  0,   0,  0,  -4,  10, -12,  12),
        ]

    for (f, dz, body_rz, head_rx, head_ry, body_rx, head_rz, ar_rx, al_rx, lr_rx, ll_rx) in seq:
        _key_loc_z(body, f, base_z, dz)
        _key_rot(body, f, body_rx, 0.0, body_rz)
        _key_rot(head, f, head_rx, head_ry, head_rz)
        _key_rot(arm_r, f, ar_rx, 0.0, 0.0)
        _key_rot(arm_l, f, al_rx, 0.0, 0.0)
        _key_rot(leg_r, f, lr_rx, 0.0, 0.0)
        _key_rot(leg_l, f, ll_rx, 0.0, 0.0)


# ---------------------------------------------------------------------------
# Scene Cleanup & Studio Setup
# ---------------------------------------------------------------------------
def ensure_collection(name: str):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def clear_previous():
    to_remove = [
        obj for obj in list(bpy.data.objects)
        if obj.name in ("Cube", "Light", "Camera") or obj.name.startswith(("subagent_", "Studio_"))
    ]
    for obj in to_remove:
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for act in list(bpy.data.actions):
        if act.users == 0:
            bpy.data.actions.remove(act)
    for col_name in USER_COLS.values():
        col = bpy.data.collections.get(col_name)
        if col and len(col.objects) == 0:
            bpy.data.collections.remove(col)


def point_object_at(obj, target: Vector):
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_world_and_cm():
    scene = bpy.context.scene
    scene.frame_start = ANIM_FRAME_START
    scene.frame_end = ANIM_FRAME_END
    scene.render.fps = ANIM_FPS
    scene.frame_set(ANIM_FRAME_START)

    valid_vt = [i.identifier for i in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items]
    if "Standard" in valid_vt:
        scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.0

    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("Kakuin_World")
        scene.world = world
    world.use_nodes = True
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg is not None:
        bg.inputs["Color"].default_value = hex_to_linear_rgba("#ebe4d6", 1.0)
        bg.inputs["Strength"].default_value = 0.45


def create_studio(studio_col):
    bpy.ops.mesh.primitive_plane_add(size=24.0, location=(0.0, 2.3, -0.005))
    floor = bpy.context.active_object
    floor.name = "Studio_Backdrop"
    for c in list(floor.users_collection):
        c.objects.unlink(floor)
    studio_col.objects.link(floor)
    floor_mat = bpy.data.materials.get("kakuin_studio_floor") or bpy.data.materials.new("kakuin_studio_floor")
    floor_mat.use_nodes = True
    bsdf = next(n for n in floor_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    col = hex_to_linear_rgba("#e8e0d2", 1.0)
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Roughness"].default_value = 0.88
    floor_mat.diffuse_color = col
    floor.data.materials.append(floor_mat)

    def add_area(name, loc, target, power, size, hex_col):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = power
        ldata.size = size
        ldata.color = hex_to_linear_rgba(hex_col)[:3]
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = Vector(loc)
        point_object_at(lobj, Vector(target))
        studio_col.objects.link(lobj)
        return lobj

    add_area("Studio_Key",  (-5.5, -6.5, 8.5), (0.0, 2.3, 1.0), 1100.0, 8.0, "#fff4e4")
    add_area("Studio_Fill", ( 7.5, -4.5, 5.5), (0.0, 2.3, 1.0),  520.0, 9.0, "#dce8ff")
    add_area("Studio_Rim",  ( 0.0, 10.5, 6.5), (0.0, 2.3, 1.2),  680.0, 9.0, "#ffe4c4")

    cam_data = bpy.data.cameras.new("Studio_LineupCam")
    cam_data.lens = 36.0
    cam_obj = bpy.data.objects.new("Studio_LineupCam", cam_data)
    cam_obj.location = Vector((0.0, -9.8, 7.6))
    point_object_at(cam_obj, Vector((0.0, 2.3, 0.85)))
    studio_col.objects.link(cam_obj)

    pcam_data = bpy.data.cameras.new("Studio_PortraitCam")
    pcam_data.type = "ORTHO"
    pcam_data.ortho_scale = 2.4
    pcam_obj = bpy.data.objects.new("Studio_PortraitCam", pcam_data)
    studio_col.objects.link(pcam_obj)

    bpy.context.scene.camera = cam_obj
    return cam_obj, pcam_obj


def build_scene(save_blend: bool = True):
    clear_previous()
    setup_world_and_cm()
    studio_col = ensure_collection(USER_COLS["studio"])
    core_col = ensure_collection(USER_COLS["core"])
    exp_col = ensure_collection(USER_COLS["exp"])
    mats = get_or_create_materials()
    create_studio(studio_col)

    summary = []
    for role_id, grp, wx, wy, anim_style, fn in ROSTER:
        grid = fn()
        col = core_col if grp == "core" else exp_col
        parts = build_character_rig(role_id, grid, mats, col, Vector((wx, wy, 0.0)))
        apply_role_animation(parts, anim_style)
        summary.append((role_id, anim_style, grid.total_voxels(), len(parts)))

    bpy.context.scene.frame_set(ANIM_FRAME_START)
    if save_blend:
        os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)

    print(f"Built {len(summary)} animated Kakuin voxel rigs (frames {ANIM_FRAME_START}-{ANIM_FRAME_END} @ {ANIM_FPS}fps):")
    for role_id, anim_style, nvox, nparts in summary:
        print(f"  {role_id:14s} | anim={anim_style:7s} | voxels={nvox:4d} | rig_nodes={nparts}")
    if save_blend:
        print(f"Saved blend: {BLEND_OUT}")
    return summary


# ---------------------------------------------------------------------------
# 8-Frame Transparent WebP Sprite Sheet Renderer (1536x192 RGBA per character)
# ---------------------------------------------------------------------------
def _character_meshes(root_obj):
    return [o for o in root_obj.children_recursive if o.type == "MESH"]


def _character_all_objs(root_obj):
    return [root_obj] + list(root_obj.children_recursive)


def render_all_sprite_sheets(
    output_dir: str = AVATAR_OUT,
    frame_size: int = 192,
    frame_nums=(1, 4, 7, 10, 13, 16, 19, 22),
    samples: int = 16,
    webp_quality: int = 88,
):
    os.makedirs(output_dir, exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="kakuin_sprites_")
    scene = bpy.context.scene

    lineup_cam = bpy.data.objects["Studio_LineupCam"]
    portrait_cam = bpy.data.objects["Studio_PortraitCam"]
    floor = bpy.data.objects.get("Studio_Backdrop")

    light_defs = [
        ("Studio_Key",  Vector((-2.6, -2.8, 3.2)), 190.0, 2.8),
        ("Studio_Fill", Vector(( 2.9, -2.0, 2.0)),  95.0, 3.2),
        ("Studio_Rim",  Vector(( 0.8,  3.2, 2.6)), 135.0, 2.6),
    ]
    saved_lights = {}
    for lname, _, _, _ in light_defs:
        lobj = bpy.data.objects.get(lname)
        if lobj:
            saved_lights[lname] = (lobj.location.copy(), lobj.rotation_euler.copy(), lobj.data.energy, lobj.data.size)

    # Save render state
    prev_cam = scene.camera
    prev_frame = scene.frame_current
    prev_rx, prev_ry, prev_pct = scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage
    prev_transparent = scene.render.film_transparent
    prev_fmt = scene.render.image_settings.file_format
    prev_color_mode = scene.render.image_settings.color_mode
    prev_depth = scene.render.image_settings.color_depth
    prev_quality = scene.render.image_settings.quality
    prev_path = scene.render.filepath
    prev_floor_hide = floor.hide_render if floor else False

    roots = {rid: bpy.data.objects[f"subagent_{rid}"] for rid, *_ in ROSTER}
    all_descendants = {rid: _character_all_objs(r) for rid, r in roots.items()}
    prev_hide = {o.name: o.hide_render for lst in all_descendants.values() for o in lst}

    yaw = math.radians(20.0)
    pitch = math.radians(17.0)
    view_dir = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch))).normalized()

    valid_fmts = [i.identifier for i in bpy.types.ImageFormatSettings.bl_rna.properties["file_format"].enum_items]
    frame_fmt = "PNG" if "PNG" in valid_fmts else prev_fmt
    sheet_fmt = "WEBP" if "WEBP" in valid_fmts else "PNG"

    scene.camera = portrait_cam
    scene.render.resolution_x = frame_size
    scene.render.resolution_y = frame_size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = samples
    if floor:
        floor.hide_render = True

    n_frames = len(frame_nums)
    results = []

    try:
        for role_id, *_ in ROSTER:
            # Hide all other character hierarchies
            for rid, objs in all_descendants.items():
                hide = (rid != role_id)
                for o in objs:
                    o.hide_render = hide

            meshes = _character_meshes(roots[role_id])

            # Union world bounding box across ALL animation frames (zero jitter, zero clipping)
            all_corners = []
            for f in frame_nums:
                scene.frame_set(f)
                bpy.context.view_layer.update()
                for m in meshes:
                    mw = m.matrix_world
                    all_corners.extend(mw @ Vector(c) for c in m.bound_box)

            center = sum(all_corners, Vector((0, 0, 0))) / len(all_corners)

            for lname, rel_loc, power, lsize in light_defs:
                lobj = bpy.data.objects.get(lname)
                if lobj:
                    lobj.location = Vector((center.x, center.y, 0.0)) + rel_loc
                    point_object_at(lobj, center)
                    lobj.data.energy = power
                    lobj.data.size = lsize

            portrait_cam.location = center + view_dir * 6.0
            point_object_at(portrait_cam, center)
            bpy.context.view_layer.update()

            cam_right = portrait_cam.matrix_world.to_3x3() @ Vector((1, 0, 0))
            cam_up = portrait_cam.matrix_world.to_3x3() @ Vector((0, 1, 0))
            xs = [(c - center).dot(cam_right) for c in all_corners]
            ys = [(c - center).dot(cam_up) for c in all_corners]
            mid_x = (min(xs) + max(xs)) * 0.5
            mid_y = (min(ys) + max(ys)) * 0.5
            true_center = center + cam_right * mid_x + cam_up * mid_y
            span = max(max(xs) - min(xs), max(ys) - min(ys))

            portrait_cam.location = true_center + view_dir * 6.0
            point_object_at(portrait_cam, true_center)
            portrait_cam.data.ortho_scale = span * 1.12

            # Render individual PNG frames to temp dir
            scene.render.image_settings.file_format = frame_fmt
            scene.render.image_settings.color_mode = "RGBA"
            scene.render.image_settings.color_depth = "8"

            sheet_arr = np.zeros((frame_size, frame_size * n_frames, 4), dtype=np.float32)
            for idx, f in enumerate(frame_nums):
                scene.frame_set(f)
                tmp_png = os.path.join(tmp_dir, f"{role_id}_{idx:02d}.png")
                scene.render.filepath = tmp_png
                bpy.ops.render.render(write_still=True)

                img = bpy.data.images.load(tmp_png, check_existing=False)
                px = np.array(img.pixels[:], dtype=np.float32).reshape((frame_size, frame_size, 4))
                sheet_arr[:, idx * frame_size:(idx + 1) * frame_size, :] = px
                bpy.data.images.remove(img)

            # Save stitched horizontal strip as transparent WebP without double-gamma
            ext = "webp" if sheet_fmt == "WEBP" else "png"
            out_path = os.path.join(output_dir, f"{role_id}.{ext}")
            sheet_img = bpy.data.images.new(f"tmp_sheet_{role_id}", width=frame_size * n_frames, height=frame_size, alpha=True)
            sheet_img.colorspace_settings.name = "sRGB"
            sheet_img.pixels.foreach_set(sheet_arr.ravel())

            # Use Raw display view transform momentarily so save_render preserves exact sRGB pixels
            prev_vt = scene.view_settings.view_transform
            prev_exp = scene.view_settings.exposure
            valid_vt = [i.identifier for i in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items]
            if "Raw" in valid_vt:
                scene.view_settings.view_transform = "Raw"
                scene.view_settings.exposure = 0.0

            scene.render.image_settings.file_format = sheet_fmt
            scene.render.image_settings.color_mode = "RGBA"
            if sheet_fmt == "WEBP":
                scene.render.image_settings.quality = webp_quality
            sheet_img.save_render(filepath=out_path, scene=scene)
            scene.view_settings.view_transform = prev_vt
            scene.view_settings.exposure = prev_exp
            bpy.data.images.remove(sheet_img)

            results.append((role_id, out_path, os.path.getsize(out_path)))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        for lst in all_descendants.values():
            for o in lst:
                o.hide_render = prev_hide.get(o.name, False)
        if floor:
            floor.hide_render = prev_floor_hide
        for lname, (loc, rot, power, lsize) in saved_lights.items():
            lobj = bpy.data.objects.get(lname)
            if lobj:
                lobj.location = loc
                lobj.rotation_euler = rot
                lobj.data.energy = power
                lobj.data.size = lsize
        scene.camera = prev_cam if prev_cam else lineup_cam
        scene.frame_set(prev_frame)
        scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = prev_rx, prev_ry, prev_pct
        scene.render.film_transparent = prev_transparent
        scene.render.image_settings.file_format = prev_fmt
        scene.render.image_settings.color_mode = prev_color_mode
        scene.render.image_settings.color_depth = prev_depth
        scene.render.image_settings.quality = prev_quality
        scene.render.filepath = prev_path

    total_kb = sum(sz for _, _, sz in results) / 1024.0
    print(f"Rendered {len(results)} animated sprite sheets ({frame_size * n_frames}x{frame_size}, {n_frames} frames) to {output_dir} (total {total_kb:.1f} KB):")
    for rid, path, sz in results:
        print(f"  {os.path.basename(path):18s} | {sz / 1024.0:5.1f} KB")
    return results
