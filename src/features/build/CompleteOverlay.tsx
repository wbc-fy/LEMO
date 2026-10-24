"use client";

/**
 * 完成庆祝浮层（规范 §06.5）：成就徽章 + 虚拟展柜记录（不伪装实体库存）。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 纯展示组件：写入收藏/跳转展柜/重置进度均由父级回调传入。
 */
import type { FC } from "react";
import Button from "@/components/ui/Button";
import {
  IconBolt,
  IconParty,
  IconPuzzle,
  IconSearch,
  IconTools,
  IconTrophy,
  type IconProps,
} from "@/components/ui/Icons";
import type { EarnedAchievement } from "./useBuildSession";
import styles from "./workbench.module.css";

/**
 * 成就徽章图形：数据里的 emoji（useBuildSession 与 mock/cabinet 两处）继续当**语义键**用，
 * 渲染层查表出自绘线描 —— 同 coverArt.tsx 的教义，零迁移、零契约改动。
 * 未登记的键回落 IconTrophy（成就语义下的通用形），不留空洞。
 */
const ACH_ART: Record<string, FC<IconProps>> = {
  "🥇": IconTrophy,
  "⚡": IconBolt,
  "🛠️": IconTools,
  "🧩": IconPuzzle,
  "🔍": IconSearch,
};

interface CompleteOverlayProps {
  modelName: string;
  mode: "quick" | "free";
  speed: number;
  achievements: EarnedAchievement[];
  /** 是否已写入虚拟收藏（幂等：已收入则按钮切 secondary 态） */
  granted: boolean;
  onGrant: () => void;
  onGoCabinet: () => void;
  onResetProgress: () => void;
}

export default function CompleteOverlay({
  modelName,
  mode,
  speed,
  achievements,
  granted,
  onGrant,
  onGoCabinet,
  onResetProgress,
}: CompleteOverlayProps) {
  return (
    <div className={styles.completeOverlay}>
      <div className={styles.completeCard} role="dialog" aria-label="拼装完成">
        <IconParty size={44} strokeWidth={1.6} style={{ color: "var(--lemo-primary)" }} />
        <h2 style={{ fontSize: 19, fontWeight: 800 }}>预拼装完成！</h2>
        <p className="lm-muted" style={{ fontSize: 13 }}>
          {modelName} · {mode === "quick" ? "快速体验" : "自由模式"} · {speed}× 速度
        </p>
        {/* ---- 基础成就徽章（Demo：初次拼装 / 4× 速度 / 自由模式） ---- */}
        <div className="lm-row" style={{ justifyContent: "center", flexWrap: "wrap", gap: 6 }}>
          {achievements.map((a) => {
            const AchIcon = ACH_ART[a.icon] ?? IconTrophy;
            return (
              <span key={a.id} className="lm-badge lm-badge--success">
                <AchIcon size={12} strokeWidth={2} /> {a.name}
              </span>
            );
          })}
        </div>
        <Button block onClick={onGrant} variant={granted ? "secondary" : "primary"}>
          {granted ? "✓ 已收入展柜虚拟分区" : "✦ 加入数字展柜 · 虚拟分区"}
        </Button>
        {/* ---- 后续动作：看展柜 / 再体验一次（重置需确认，逻辑在父级） ---- */}
        <div className="lm-row" style={{ gap: 8 }}>
          <Button size="sm" variant="soft" style={{ flex: 1 }} onClick={onGoCabinet}>
            查看我的展柜
          </Button>
          <Button size="sm" variant="secondary" style={{ flex: 1 }} onClick={onResetProgress}>
            再体验一次
          </Button>
        </div>
        <p className="lm-meta">虚拟成果独立统计，不冒充实体拥有</p>
      </div>
    </div>
  );
}
