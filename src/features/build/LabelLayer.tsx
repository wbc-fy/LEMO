"use client";

/**
 * 标注层（Canvas 外的普通 DOM）：选中标注（编号 · 名称）+ 水口数量徽标。
 * 2026-10 模块化重构自 Viewport3D.tsx 拆出，语句逐字迁移。
 * 为什么是普通 DOM 而非 drei Html：见 Viewport3D.tsx 头注「自研 3D 标注层」
 *   （drei Html 每标注一棵独立 React 树，React 19 StrictMode 下同步卸载竞态）。
 * 位置与显隐由 Canvas 内 PartMesh 的 useFrame 经 bridge 直写，零 React 参与。
 */
import { Fragment } from "react";
import type { Part } from "@/lib/types";
import { type LabelBridge, type LabelEntry } from "./labelBridge";
import styles from "./workbench.module.css";

/* 每个零件两个锚点 div：选中标注（编号 · 名称）+ 水口数量徽标。
   只在 parts 变化时重渲染（型号数据静态，实际仅挂载一次）；
   位置与显隐由 Canvas 内 PartMesh 的 useFrame 经 bridge 直写，
   高频交互零 React 渲染、零独立 root（替代 drei Html 的原因见 Viewport3D 头注）。
   初始 visibility:hidden——对读屏即隐藏语义，显示时徽标 aria-label 可被读出。 */
export default function LabelLayer({ parts, bridge }: { parts: Part[]; bridge: LabelBridge }) {
  /** ref 回调：把锚点 DOM 注册进桥（卸载时置空） */
  const register = (id: string, kind: keyof LabelEntry) => (el: HTMLDivElement | null) => {
    const entry = bridge.current.get(id) ?? {};
    entry[kind] = el;
    bridge.current.set(id, entry);
  };
  return (
    <div className={styles.labelLayer}>
      {parts.map((p) => {
        const gateCount = p.gates?.length ?? 0;
        return (
          <Fragment key={p.id}>
            <div ref={register(p.id, "label")} className={styles.labelAnchor} style={{ visibility: "hidden" }}>
              <span className={styles.partLabel3d}>{p.code} · {p.name}</span>
            </div>
            {gateCount > 0 ? (
              <div ref={register(p.id, "badge")} className={styles.labelAnchor} style={{ visibility: "hidden" }}>
                <span className={styles.gateDot3d} aria-label={`${gateCount} 个水口`}>
                  {gateCount}
                </span>
              </div>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
