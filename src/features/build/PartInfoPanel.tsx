"use client";

/**
 * 选中零件信息浮层（规范 §06.4）：编号 / 名称 / 水口列表 / 所属板件 / 改色。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 数据依赖：其余信息纯展示（所属板件名由父层查好传入，保持无数据依赖）；
 *   改色块直接订阅 partColors store——与 WorkbenchDrawer 同一先例。
 *   为什么不改成 props 下传：那要父层（Workbench）订阅颜色，浮层每点一个
 *   色块就会连带重渲染整个抽屉的 234 行零件清单；本组件用「只订阅选中
 *   这一件的颜色」的窄选择器，把重渲染面积收到最小。
 */
import { IconClose } from "@/components/ui/Icons";
import type { Part } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PART_COLOR_PALETTE, usePartColors } from "./partColors";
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
  /* 窄订阅：selector 返回字符串/null，只有"这一件"的颜色变化才重渲染浮层 */
  const color = usePartColors((s) => s.colorById[part.id] ?? null);
  const setColor = usePartColors((s) => s.setColor);
  const clearColor = usePartColors((s) => s.clearColor);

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

      {/* ---- 改色：整件重涂（该零件全部子材质一起换），点一次即写本机档 ---- */}
      <div className={styles.colorBlock}>
        <div className="lm-field__label">改色</div>
        <div className={styles.swatchRow} role="group" aria-label={`零件 ${part.code} 改色`}>
          {PART_COLOR_PALETTE.map((c) => (
            <button
              key={c.hex}
              type="button"
              /* 色块的内容就是这个颜色本身（数据），非界面装饰色，故走内联 */
              style={{ background: c.hex }}
              className={cn(styles.swatch, color === c.hex && styles.swatchActive)}
              aria-label={`改为${c.name}`}
              aria-pressed={color === c.hex}
              title={c.name}
              onClick={() => setColor(part.id, c.hex)}
            />
          ))}
          {/* 原生取色器：input 透明铺满彩虹圆片，点整张 label（含外扩热区）都唤起系统调色盘 */}
          <label className={styles.swatchCustom} title="自定义颜色">
            <input
              type="color"
              className={styles.swatchPicker}
              aria-label="自定义颜色"
              value={color ?? "#ffffff"}
              onChange={(e) => setColor(part.id, e.target.value)}
            />
          </label>
        </div>
        <div className={styles.swatchFoot}>
          <span className="lm-meta">
            整件重涂 · {color ? `当前 ${color.toUpperCase()}` : "保持原色"}
          </span>
          {color ? (
            <button type="button" className={styles.ctlChip} aria-label="恢复原色" onClick={() => clearColor(part.id)}>
              恢复原色
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
