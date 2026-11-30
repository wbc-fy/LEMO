"use client";

/**
 * 展柜资料区（规范 §05.3：头像/昵称/简介/统计/分享）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 统计行遵守"实体与虚拟分开计数，不合并"规则（规划 §04.1）：
 *   实体按盒数累计（totalBoxes 由 useCabinetData 派生），虚拟/收藏集按条目数。
 * 2026-10-22：统计行前三项兼作分区开关 —— 原「实体收藏/虚拟收藏/收藏集」标签行整行删掉，
 *   少一行 chrome；选中态走黑色指示条 + 标签加深（不加粗，数字不加粗是本卡口径）。
 * 2026-10-23：动作组加「私信」（复用 /u/[handle] 的 DMButton）——本卡被自己的展柜
 *   （/cabinet，mode=own）与他人的公开展柜（/u/<handle>/cabinet，mode=public）共用，
 *   靠 DMButton 自身的 isSelf 门控在本人页自动不渲染，不需要在这里分支 mode。
 *
 * 2026-11-30（用户令「展柜排版按小红书风格改造」，**仅移动端**）：
 *   - 移动 <960：资料区白底通栏（去卡片框）、补 LEMO号 与两行简介；统计行退化成
 *     纯展示数字流（数字在上标签在下），分区切换交给下方三格 tab（加粗 + 指示条）；
 *   - 桌面 ≥960：**保持原样**——统计行仍兼作分区开关、.lm-cab-tabs 由 CSS 隐藏。
 *   两套语言同一 DOM，切点复用 960（styles/components/cabinet.css）。
 */
import Button from "@/components/ui/Button";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconShare } from "@/components/ui/Icons";
import DMButton from "@/features/profile/DMButton";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

interface CabinetHeaderProps {
  owner: User;
  /** 实体藏品盒数累计（同型号多盒按 boxes 求和） */
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  onShare: () => void;
  /** 当前分区（physical / virtual / sets） */
  section: string;
  onSection: (key: string) => void;
}

/** 三个分区（移动端 tab 与桌面统计开关共用同一份文案顺序） */
const SECTIONS = [
  { key: "physical", label: "实体收藏" },
  { key: "virtual", label: "虚拟收藏" },
  { key: "sets", label: "收藏集" },
] as const;

/** 统计单元：传 onSelect 即可点（分区开关），不传则纯展示（关注者） */
function Stat({
  label,
  value,
  tabKey,
  active = false,
  onSelect,
}: {
  label: string;
  value: number;
  tabKey?: string;
  active?: boolean;
  onSelect?: (key: string) => void;
}) {
  const inner = (
    <>
      <span className="lm-meta">{label}</span>
      <b>{value}</b>
    </>
  );
  if (!tabKey || !onSelect) return <span className="lm-stat">{inner}</span>;
  return (
    <button
      type="button"
      className={cn("lm-stat", active && "lm-stat--active")}
      aria-pressed={active}
      onClick={() => onSelect(tabKey)}
    >
      {inner}
    </button>
  );
}

export default function CabinetHeader({
  owner,
  totalBoxes,
  virtualCount,
  setsCount,
  onShare,
  section,
  onSection,
}: CabinetHeaderProps) {
  return (
    <div className="lm-card lm-card--pad lm-cab-head">
      <div className="lm-row" style={{ gap: 12 }}>
        {/* 点头像进 TA 的公开主页：own 模式下就是自己的主页（与 /me 菜单项「我的公开
            主页」同一落点），所以不必按 mode 分支；无 handle 的老账号由 AvatarLink
            自己退回不可点占位 */}
        <AvatarLink handle={owner.handle} name={owner.name} cover={owner.avatar} size={56} artSize={26} />
        <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <div className="lm-row" style={{ gap: 6 }}>
            <span className="lm-cab-head__name lm-ellipsis-1">{owner.name}</span>
            {/* 官方认证徽章读 official（批次6①与邮箱验证 verified 解耦） */}
            {owner.official ? <span className="lm-badge lm-badge--verify">✓ 认证</span> : null}
          </div>
          {/* 小红书式身份行：LEMO号 常显（handle 是稳定身份，比简介先被看见）。
              桌面保持原样 → 该行只在移动端出现（.lm-only-mobile 在 ≥960 隐藏） */}
          {owner.handle ? (
            <div className="lm-cab-head__handle lm-ellipsis-1 lm-only-mobile">LEMO号：{owner.handle}</div>
          ) : null}
          {owner.bio ? <div className="lm-cab-head__bio">{owner.bio}</div> : null}
        </div>
        {/* 动作组：私信 + 分享。DMButton 自带三态门控——本人展柜（mode="own"）与
            featureFlags.privateMessages=false 时返回 null，故自己展柜仍只有「分享」，
            不必在这里再判一次 mode。flex:none 保证按钮不被名字列挤扁，名字列自己省略号截断。
            gap 走 Token（6px 不在阶格 4/8/12/16/24/32/40 上，守则明写不许新增） */}
        <div className="lm-row" style={{ gap: "var(--lemo-space-2)", flex: "none" }}>
          <DMButton profileUserId={owner.id} />
          <Button variant="secondary" size="sm" onClick={onShare}><IconShare size={15} /> 分享</Button>
        </div>
      </div>
      {/* 统计行：桌面 = 分区开关（三项）+ 一项纯展示；移动端 = 纯数字流（CSS 置灰交互） */}
      <div className="lm-row lm-cab-stats">
        <Stat label="实体藏品" value={totalBoxes} tabKey="physical" active={section === "physical"} onSelect={onSection} />
        <Stat label="虚拟收藏" value={virtualCount} tabKey="virtual" active={section === "virtual"} onSelect={onSection} />
        <Stat label="收藏集" value={setsCount} tabKey="sets" active={section === "sets"} onSelect={onSection} />
        <Stat label="关注者" value={owner.stats?.followers ?? 0} />
      </div>
      {/* 移动端分区 tab（桌面由 CSS 隐藏）：三格等分，选中加粗 + 黑色指示条 */}
      <div className="lm-cab-tabs" role="tablist" aria-label="展柜分区">
        {SECTIONS.map((s) => {
          const active = section === s.key;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn("lm-cab-tab", active && "lm-cab-tab--active")}
              onClick={() => onSection(s.key)}
            >
              {s.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
