"""
============================================================
 LEMO 预拼装 · Blender 分件导出管线
============================================================
用法（两种，产物一致）：

  A) 无头批处理（Blender 没开也行）
     blender --background --python export_parts.py -- <blend 文件> [输出目录]
     blender --background --python export_parts.py -- <blend 文件> [输出目录] --check
     blender --background --python export_parts.py -- <blend 文件> [输出目录] --budget=20000
        ^ --budget=N 放宽单件面数上限（默认 3000，超出走 Decimate）；N 给到比最肥的件还大 = 不降面

  B) 在已打开的 Blender 里跑（GUI 会话内，走 MCP 的 execute_blender_code）
     exec(open(r"E:\\LEMO\\scripts\\blender\\export_parts.py", encoding="utf-8").read())

----------------------------------------------------------------
 分件命名规范（你在 Blender 里手工拆件时必须遵守）
----------------------------------------------------------------
 1. 每个零件 = 一个 MESH 物体，名字形如  PART_<编号>_<零件名>
        PART_A1_头部组件      PART_B3_左腿      PART_C2_侦察盾
    · 编号 = 板件字母 + 序号，正则 ^[A-Z][0-9]+$，与 LEMO 的 Part.code 一一对应
    · 板件字母即 Runner（A 板件 / B 板件 / C 板件），零件名只作显示用
    · 一个编号一个物体；同一编号出现多个物体会被判为重名报错
 2. 水口 = EMPTY（平铺图标随意），名字形如  GATE_<编号>_<序号>
        GATE_A1_1     GATE_A2_1     GATE_A2_2
    · 序号从 1 起，决定水口在 UI 列表里的排列顺序
    · Empty 的原点即水口点，务必落在零件表面上（不是零件中心）
    · 不需要父级关系，管线按编号前缀配对
 3. 零件必须摆在「装配位」= 拼好之后的最终位置，不要摊成板件树
    · 管线按装配位反推 LEMO 的 position，爆炸/平铺视图由前端负责
    · 原点位置随意，管线会重设为几何中心
 4. 非 PART_ 前缀的网格一律忽略（参照物、底座辅助、导入残留等）
    · 导出前管线会自动隐藏并排除它们，但请尽量自己删干净

----------------------------------------------------------------
 产物（写入输出目录，默认 <blend 同级>/_export）
----------------------------------------------------------------
   parts.glb        单文件多节点：每个零件一个 node，节点名 = Blender 物体全名
                    （如 PART_A1_头部组件），准确值取 manifest.parts[].node。
                    节点几何以自身中心为原点、变换为单位阵——位置由前端驱动
   manifest.json    校验报告 + 每零件的装配坐标、世界尺寸、面数、水口坐标
   parts.gen.ts     可直接粘进 src/lib/mock/builds.ts 的 runners/parts 字面量

----------------------------------------------------------------
 坐标契约（与 src/features/build/PartMesh.tsx / partGeometry.ts 同源）
----------------------------------------------------------------
   Blender 右手系 Z-up  →  three.js 右手系 Y-up： t(bx,by,bz) = (bx, bz, -by)
   再整体缩放平移，使模型总高 = TARGET_H、包围盒中心落在 (0, CENTER_Y, 0)，
   以对齐现有相机（position [0,0.2,8.8] fov40 / target [0,0.15,0]）。
   最后反推成 LEMO 既有字段，前端零改公式：
        position.x = 50 + X/SCALE_X*50        （屏幕百分比，y 向下）
        position.y = 50 - Y/SCALE_Y*50
        position.z = Z                        （世界深度，正=朝镜头）
        size.w/h   = 世界截面尺寸 * SIZE_DIV  （partWorldSize 再除回去）
   改 SCALE_X/SCALE_Y/SIZE_DIV 必须同步改前端那两个文件，否则坐标全偏。
"""

import json
import math
import os
import re
import sys

import bpy
import mathutils

# ---------- 与前端同源的常量（改动须双向核对） ----------
SCALE_X = 3.1      # PartMesh.tsx
SCALE_Y = 3.3      # PartMesh.tsx
SIZE_DIV = 26.0    # partGeometry.ts
TARGET_H = 4.4     # 归一化后模型总高（世界单位）
CENTER_Y = 0.15    # 归一化后模型中心高度，对齐 OrbitControls target

FACE_BUDGET_PER_PART = 3000   # 单零件面数上限，超出走 Decimate
FACE_BUDGET_TOTAL = 120000    # 整包面数预算

PART_RE = re.compile(r"^PART_([A-Z][0-9]+)_(.+)$")
GATE_RE = re.compile(r"^GATE_([A-Z][0-9]+)_([0-9]+)$")


def _argv():
    # Blender 的 sys.argv 形如 [blender, ..., script.py, --, arg1, arg2]
    argv = sys.argv
    rest = argv[argv.index("--") + 1:] if "--" in argv else []
    check_only = "--check" in rest
    budget = FACE_BUDGET_PER_PART
    for a in rest:
        if a.startswith("--budget="):
            budget = int(a.split("=", 1)[1])
    args = [a for a in rest if not a.startswith("--")]
    blend = args[0] if args else bpy.data.filepath
    out = args[1] if len(args) > 1 else os.path.join(os.path.dirname(blend or "."), "_export")
    return blend, out, check_only, budget


def _collect():
    """按命名规范收集零件与水口；返回 (parts, gates, problems)。"""
    parts, gates, problems = {}, {}, []

    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.name.startswith("PART_"):
            m = PART_RE.match(ob.name)
            if not m:
                problems.append(f"{ob.name}: PART_ 命名不合规，应为 PART_<编号>_<零件名>（编号 ^[A-Z][0-9]+$）")
                continue
            code, pname = m.group(1), m.group(2)
            if code in parts:
                problems.append(f"{ob.name}: 编号 {code} 重复，已占用者 {parts[code]['object'].name}")
                continue
            parts[code] = {"object": ob, "name": pname, "runner": code[0]}
        elif ob.type == "EMPTY" and ob.name.startswith("GATE_"):
            m = GATE_RE.match(ob.name)
            if not m:
                problems.append(f"{ob.name}: GATE_ 命名不合规，应为 GATE_<编号>_<序号>")
                continue
            gates.setdefault(m.group(1), []).append((int(m.group(2)), ob))

    for code, lst in gates.items():
        if code not in parts:
            problems.append(f"编号 {code} 有水口但没有对应 PART_{code}_* 零件")

    # 逐零件体检：这三类问题不会报错，只会静默产出错模型，故一律拦在导出前
    for code, info in parts.items():
        ob = info["object"]
        if ob.modifiers:
            names = ", ".join(m.name for m in ob.modifiers)
            problems.append(f"{ob.name}: 带未应用修改器（{names}）——"
                            f"坐标按原始网格算、GLB 却按应用后导出，两者会错位；请先 Apply")
        if ob.hide_viewport or ob.hide_get():
            problems.append(f"{ob.name}: 处于隐藏态，导出会漏件；请先取消隐藏")
        if _faces(ob) == 0:
            problems.append(f"{ob.name}: 网格为空（0 面）")

    if not parts:
        problems.append("场景里没有任何 PART_<编号>_<零件名> 物体，管线无事可做")

    return parts, gates, problems


def _faces(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def _world_matrix(ob):
    return ob.matrix_world.copy()


def _bbox_world(ob):
    """物体世界包围盒（8 角点变换后取极值，对已应用变换的网格足够准）。"""
    mw = _world_matrix(ob)
    pts = [mw @ mathutils.Vector(c) for c in ob.bound_box]
    mn = mathutils.Vector([min(p[i] for p in pts) for i in range(3)])
    mx = mathutils.Vector([max(p[i] for p in pts) for i in range(3)])
    return mn, mx


def _scene_bounds(codes):
    """全模型在 Blender 空间的包围盒（用于求归一化缩放与中心）。"""
    mn = mathutils.Vector([math.inf] * 3)
    mx = mathutils.Vector([-math.inf] * 3)
    for code in codes:
        lo, hi = _bbox_world(parts_cache[code]["object"])
        mn = mathutils.Vector([min(mn[i], lo[i]) for i in range(3)])
        mx = mathutils.Vector([max(mx[i], hi[i]) for i in range(3)])
    return mn, mx


def _decimate(ob, budget):
    """面数超预算时塌缩到 budget；返回是否处理。"""
    n = _faces(ob)
    if n <= budget:
        return False
    mod = ob.modifiers.new("LEMO_decimate", "DECIMATE")
    mod.ratio = budget / n
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return True


def _normalize_and_bake(mn, mx, codes):
    """把每个零件的网格烘焙到归一化空间、原点置于几何中心、物体变换清零。

    返回 {code: {"center": [x,y,z], "extent": [x,y,z]}}（three 世界单位）。

    ⚠ 轴序只能换一次：写进 v.co 的是**Blender 空间**（Z-up）的归一化坐标，
    换轴交给 export_scene.gltf 自己做（它按 (x,y,z)→(x,z,-y) 转）。
    早先的版本把 three 空间坐标直接写进 v.co，导出器又转一遍，结果几何
    留在 Z-up 而 manifest 的 position 是 Y-up —— 零件落在对的格子上、
    自身却横躺着，整机看起来是炸开的。
    """
    h_blender = mx.z - mn.z
    s = (TARGET_H / h_blender) if h_blender > 1e-9 else 1.0
    cx = (mn.x + mx.x) / 2.0
    cy = (mn.y + mx.y) / 2.0
    cz = (mn.z + mx.z) / 2.0

    def to_blender(p):
        """Blender 空间：缩放 + 包围盒居中，再把中心抬到 CENTER_Y（高度轴是 Z）。"""
        return mathutils.Vector((s * (p.x - cx), s * (p.y - cy), s * (p.z - cz) + CENTER_Y))

    def bl_to_three(p):
        """仅供 manifest 用：Blender Z-up → three Y-up。"""
        return mathutils.Vector((p.x, p.z, -p.y))

    out = {}
    for code in codes:
        ob = parts_cache[code]["object"]
        mw = _world_matrix(ob)
        nb = [to_blender(mw @ v.co) for v in ob.data.vertices]
        lo = [min(p[i] for p in nb) for i in range(3)]
        hi = [max(p[i] for p in nb) for i in range(3)]
        center_b = [(lo[i] + hi[i]) / 2.0 for i in range(3)]
        extent_b = [hi[i] - lo[i] for i in range(3)]

        # 网格改写成"以自身中心为原点"的局部坐标（Blender 轴序），物体变换清零
        for v, p in zip(ob.data.vertices, nb):
            v.co = mathutils.Vector((p.x - center_b[0], p.y - center_b[1], p.z - center_b[2]))
        ob.data.update()
        ob.matrix_world = mathutils.Matrix.Identity(4)

        c3 = bl_to_three(mathutils.Vector(center_b))
        out[code] = {
            "center": [c3.x, c3.y, c3.z],
            "extent": [extent_b[0], extent_b[2], extent_b[1]],  # three 的 y=blender 的 z、three 的 z=blender 的 y
        }
    return out


def _lemo_position(center, extent):
    """three 世界坐标/尺寸 → LEMO Part 的 position/size（前端公式反解）。"""
    return {
        "x": round(50.0 + center[0] / SCALE_X * 50.0, 2),
        "y": round(50.0 - center[1] / SCALE_Y * 50.0, 2),
        "z": round(center[2], 4),
    }, {"w": round(extent[0] * SIZE_DIV, 1), "h": round(extent[1] * SIZE_DIV, 1)}


def _gate_points(code, center):
    """水口 Empty 的世界位置 → 归一化 three 空间，再折算成零件局部偏移。"""
    s, cx, cy, cz = norm_cache["s"], norm_cache["cx"], norm_cache["cy"], norm_cache["cz"]
    pts = []
    for _, ob in sorted(gates_cache.get(code, [])):
        p = ob.matrix_world.translation
        three = mathutils.Vector((s * (p.x - cx), s * (p.z - cz) + CENTER_Y, s * (cy - p.y)))
        pts.append({
            "world": [round(v, 4) for v in three],
            "local": [round(three[i] - center[i], 4) for i in range(3)],
        })
    return pts


def main():
    global parts_cache, gates_cache, norm_cache
    blend, out_dir, check_only, budget = _argv()

    if blend and os.path.isfile(blend) and not bpy.data.filepath:
        bpy.ops.wm.open_mainfile(filepath=blend)

    # GUI 会话里可能正停在编辑模式，后续 decimate/导出用的 bpy.ops 需要物体模式
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    parts, gates, problems = _collect()
    parts_cache, gates_cache = parts, gates

    report = {
        "blend": blend,
        "out_dir": out_dir,
        "naming_problems": problems,
        "runners": {},
        "parts": [],
        "total_faces_before": 0,
        "total_faces_after": 0,
    }
    if problems or not parts:
        report["status"] = "rejected"
        print("LEMO_EXPORT_JSON " + json.dumps(report, ensure_ascii=False))
        print(f"[拒绝导出] 命名校验未通过，{len(problems)} 个问题")
        return report

    codes = sorted(parts, key=lambda c: (c[0], int(c[1:])))
    mn, mx = _scene_bounds(codes)
    h_blender = mx.z - mn.z
    s = (TARGET_H / h_blender) if h_blender > 1e-9 else 1.0
    norm_cache = {
        "s": s,
        "cx": (mn.x + mx.x) / 2.0,
        "cy": (mn.y + mx.y) / 2.0,
        "cz": (mn.z + mx.z) / 2.0,
    }

    report["total_faces_before"] = sum(_faces(parts[c]["object"]) for c in codes)

    if check_only:
        for code in codes:
            ob = parts[code]["object"]
            report["parts"].append({"code": code, "name": parts[code]["name"],
                                    "faces": _faces(ob), "gates": len(gates.get(code, []))})
        report["status"] = "checked"
        print("LEMO_EXPORT_JSON " + json.dumps(report, ensure_ascii=False))
        return report

    # --- 烘焙归一化坐标（含 decimate 先做，省得对高模算点） ---
    for code in codes:
        ob = parts[code]["object"]
        _decimate(ob, budget)
    baked = _normalize_and_bake(mn, mx, codes)
    report["total_faces_after"] = sum(_faces(parts[c]["object"]) for c in codes)
    report["normalization"] = {"scale": round(s, 6), "blender_height": round(h_blender, 4),
                               "target_height": TARGET_H}

    for code in codes:
        ob = parts[code]["object"]
        center, extent = baked[code]["center"], baked[code]["extent"]
        pos, size = _lemo_position(center, extent)
        report["parts"].append({
            "code": code,
            "id": "p" + code,
            "name": parts[code]["name"],
            "runnerId": "r" + code[0],
            "node": ob.name,
            "position": pos,
            "size": size,
            "faces": _faces(ob),
            "world_center": [round(v, 4) for v in center],
            "world_extent": [round(v, 4) for v in extent],
            "gates": _gate_points(code, center),
        })
        report["runners"].setdefault("r" + code[0], {"code": code[0], "partIds": []})["partIds"].append("p" + code)

    # --- 只留 PART_ 网格进 GLB ---
    for ob in bpy.context.scene.objects:
        ob.select_set(ob in {parts[c]["object"] for c in codes})
    os.makedirs(out_dir, exist_ok=True)
    glb = os.path.join(out_dir, "parts.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb, export_format="GLB", use_selection=True,
        export_yup=True, export_apply=True, export_animations=False,
        export_skins=False, export_extras=True,
    )
    report["glb"] = glb
    report["status"] = "ok"

    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    with open(os.path.join(out_dir, "parts.gen.ts"), "w", encoding="utf-8") as f:
        f.write(_emit_ts(report))

    print("LEMO_EXPORT_JSON " + json.dumps(
        {k: report[k] for k in ("status", "glb", "total_faces_before", "total_faces_after")},
        ensure_ascii=False))
    print(f"[导出完成] {len(codes)} 件 / {len(report['runners'])} 板件 · "
          f"{report['total_faces_after']} 面 → {out_dir}")
    return report


def _emit_ts(report):
    """生成可直接粘进 src/lib/mock/builds.ts 的 runners/parts 字面量。

    水口文案前端仍用人工描述（Gate.position 是给人读的话），这里只输出坐标，
    故 parts 里 gates 留空数组 + 注释指向 manifest.json。
    """
    lines = ["/* 由 scripts/blender/export_parts.py 自动生成，勿手改；水口文案仍需人工填 */",
             "runners: ["]
    for rid, r in report["runners"].items():
        lines.append(f'  {{ id: "{rid}", code: "{r["code"]}", name: "{r["code"]} 板件", '
                     f'partIds: {json.dumps(r["partIds"])} }},')
    lines += ["],", "parts: ["]
    for p in report["parts"]:
        lines.append(
            f'  {{ id: "{p["id"]}", code: "{p["code"]}", name: "{p["name"]}", runnerId: "{p["runnerId"]}",'
            f' gates: [], /* {len(p["gates"])} 个水口点见 manifest.json */'
            f' position: {{ x: {p["position"]["x"]}, y: {p["position"]["y"]}, z: {p["position"]["z"]} }},'
            f' size: {{ w: {p["size"]["w"]}, h: {p["size"]["h"]} }}, color: "#93c5fd" }},'
        )
    lines += ["],", ""]
    return "\n".join(lines)


main()
