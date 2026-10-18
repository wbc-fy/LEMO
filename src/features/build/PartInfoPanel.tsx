"use client";

/**
 * 选中零件信息浮层（规范 §06.4）：编号 / 名称 / 水口列表 / 所属板件。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 纯展示组件：所属板件名由父层查好传入（runnerName），保持本组件无数据依赖。
 */
import { IconClose } from "@/components/ui/Icons";
import type { Part } from "@/lib/types";
import styles from "./workbench.module.css";

interface PartInfoPanelProps {
  part: Part;
  /** 所属板件名；查不到时父层传 "—" */
  runnerName?: string;
  /** 该零件是否已安装（installedIds 命中） */
  installed: boolean;
  /** 数据精度为 beta：水口位置标注「估算，未经实物验证」 */
  isBeta: boolean;
  onClose: () => void;
}

export default function PartInfoPanel({ part, runnerName, installed, isBeta, onClose }: PartInfoPanelProps) {
  return (
    <div className={styles.infoPanel} role="status">
      <div className="lm-row--between">
        <b>
          {part.code} · {part.name}
        </b>
        <button type="button" className="lm-icon-btn" style={{ width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center" }} aria-label="关闭零件信息" onClick={onClose}>
          <IconClose size={15} strokeWidth={2} />
        </button>
      </div>
      <p className="lm-meta" style={{ marginTop: 4 }}>
        所属板件：{runnerName} ·{" "}
        {installed ? "已安装" : "待安装"}
      </p>
      {/* ---- 水口列表：beta 数据追加「估算」免责后缀 ---- */}
      {part.gates?.length ? (
        <ul className="lm-col" style={{ gap: 2, marginTop: 6 }}>
          {part.gates.map((g) => (
            <li key={g.id} className="lm-meta">
              <span style={{ color: "var(--lemo-warning)" }}>●</span> 水口：{g.position}
              {isBeta ? "（估算，未经实物验证）" : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="lm-meta" style={{ marginTop: 6 }}>该零件无外露水口</p>
      )}
    </div>
  );
}
