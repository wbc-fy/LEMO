"use client";

/**
 * 多分件检视（2026-11-15 王睿令）：爆炸视图 + 零件可见性（可暂时隐藏零件）。
 *   三消费面（条目页预览 / 体验浮层 / 摆位编辑器）共用；**纯客户端临时态**：关页即复位、不写库。
 *   仅当加载场景顶层"含几何的子节点" ≥2 才出控件（单件不打扰，保持画面干净）。
 *   零件 = gltf.scene 顶层含几何子节点；爆炸沿「零件中心 − 整体中心」方向在 root 局部空间平移，
 *   幅度按整体包围盒尺度归一，避免大小件爆炸距离失真。隐藏 = node.visible，临时不入库。
 */
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

export interface PartRef {
  id: string;
  name: string;
  node: THREE.Object3D;
  base: THREE.Vector3;
  dir: THREE.Vector3;
}

export function collectParts(root: THREE.Object3D | null): PartRef[] {
  if (!root) return [];
  root.updateWorldMatrix(true, true);
  const overall = new THREE.Box3().setFromObject(root);
  if (overall.isEmpty()) return [];
  const localCenter = root.worldToLocal(overall.getCenter(new THREE.Vector3()));
  const parts: PartRef[] = [];
  for (const child of root.children) {
    const box = new THREE.Box3().setFromObject(child);
    if (box.isEmpty()) continue;
    const c = root.worldToLocal(box.getCenter(new THREE.Vector3()));
    const dir = c.clone().sub(localCenter);
    if (dir.length() < 1e-6) dir.set(0, 1, 0);
    else dir.normalize();
    parts.push({
      id: child.uuid,
      name: child.name || `零件 ${parts.length + 1}`,
      node: child,
      base: child.position.clone(),
      dir,
    });
  }
  return parts;
}

export function PartInspectPanel({ object }: { object: THREE.Object3D | null }) {
  const parts = useMemo(() => collectParts(object), [object]);
  const spread = useMemo(() => {
    if (!object) return 0;
    const b = new THREE.Box3().setFromObject(object);
    return b.isEmpty() ? 0 : b.getSize(new THREE.Vector3()).length() * 0.35;
  }, [object]);
  const [explode, setExplode] = useState(0);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setExplode(0);
    setHidden({});
  }, [object]);

  useEffect(() => {
    for (const p of parts) {
      p.node.position.copy(p.base).addScaledVector(p.dir, explode * spread);
      p.node.visible = !hidden[p.id];
    }
  }, [parts, explode, hidden, spread]);

  if (parts.length < 2) return null;
  return (
    <div className="lm-panel" style={{ marginTop: 8 }}>
      <div className="lm-form-group lm-col">
        <label className="lm-row" style={{ gap: 8 }}>
          <span className="lm-meta">爆炸视图</span>
          <input
            className="lm-slider"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={explode}
            aria-label="爆炸视图"
            onChange={(e) => setExplode(Number(e.target.value))}
          />
          <span className="lm-meta">{Math.round(explode * 100)}%</span>
        </label>
        <div className="lm-panel__divider" />
        <span className="lm-meta">零件可见性（临时，不保存）· {parts.length} 件</span>
        <div className="lm-col" style={{ gap: 4, maxHeight: 220, overflowY: "auto" }}>
          {parts.map((p) => (
            <div key={p.id} className="lm-row lm-row--between" style={{ gap: 8 }}>
              <span className="lm-ellipsis-1">{p.name}</span>
              <button
                type="button"
                className="lm-chip"
                aria-pressed={!hidden[p.id]}
                onClick={() => setHidden((h) => ({ ...h, [p.id]: !h[p.id] }))}
              >
                {hidden[p.id] ? "显示" : "隐藏"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}