"use client";

/**
 * ============================================================
 * 零件色块层（2D 回退方案）
 * ============================================================
 * 原首版空壳的定位色块渲染逻辑迁移至此，作为：
 *   1. WebGL 不可用设备（老旧机型/禁用硬件加速）的回退层；
 *   2. 3D 场景加载期间的兜底展示。
 * 交互状态（选中/水口开关/爆炸视图）改由 workbenchStore（zustand）
 * 提供，改色覆盖表由 partColors（zustand）提供，两者都与 3D 层完全同源
 * —— 两层可随时互换，行为一致（含用户染的颜色）。
 */
import type { Part } from "@/lib/types";
import { clamp, cn } from "@/lib/utils";
import { usePartColors } from "./partColors";
import { EXPLODE_FACTOR, useWorkbenchView } from "./workbenchStore";
import styles from "./workbench.module.css";

interface PartLayer2DProps {
  parts: Part[];
  installedIds: Set<string>;
  ghostIds: Set<string>;
}

export default function PartLayer2D({ parts, installedIds, ghostIds }: PartLayer2DProps) {
  const selectedPartId = useWorkbenchView((s) => s.selectedPartId);
  const showGates = useWorkbenchView((s) => s.showGates);
  const explode = useWorkbenchView((s) => s.explode);
  const toggleSelect = useWorkbenchView((s) => s.toggleSelect);
  const colorById = usePartColors((s) => s.colorById);

  return (
    <>
      {parts.map((p) => {
        const installed = installedIds.has(p.id);
        const ghost = ghostIds.has(p.id) && !installed;
        if (!installed && !ghost) return null;
        // 爆炸视图：以视窗中心外扩（保持统一方向参考）
        const x = explode ? 50 + (p.position.x - 50) * EXPLODE_FACTOR : p.position.x;
        const y = explode ? 50 + (p.position.y - 50) * EXPLODE_FACTOR : p.position.y;
        const selected = selectedPartId === p.id;
        return (
          <button
            key={p.id}
            type="button"
            className={cn(styles.part, ghost && styles.partGhost, selected && styles.partSelected)}
            style={{
              left: `${clamp(x, 4, 96)}%`,
              top: `${clamp(y, 4, 96)}%`,
              width: p.size?.w ?? 40,
              height: p.size?.h ?? 30,
              background: colorById[p.id] ?? p.color ?? "#93c5fd",
            }}
            aria-label={`零件 ${p.code} ${p.name}${installed ? "（已安装）" : "（待安装）"}`}
            onClick={() => toggleSelect(p.id)}
          >
            {p.code}
            {/* 水口标记：叠加在零件上（对齐零件而非固定屏幕坐标） */}
            {showGates && installed && (p.gates?.length ?? 0) > 0 ? (
              <span className={styles.gateDot} aria-label={`${p.gates.length} 个水口`}>
                {p.gates.length}
              </span>
            ) : null}
          </button>
        );
      })}
    </>
  );
}
