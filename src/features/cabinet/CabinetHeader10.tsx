"use client";

/**
 * 展柜头（V3.1 指南 10 概念图 1:1）——与公开主页共用同一张封面头。
 *
 * 概念图结构：封面 → 头像 + 昵称 + LEMO号 + 「关注」胶囊 → 简介 →
 * 作品 / 粉丝 / 关注 / 获赞 → 分区文字 tab（设计作品 / 实体收藏 / 虚拟收藏 / 收藏集）
 * → 全部作品 / 3D 体验 / 图文展示 筛选。
 *
 * 分区切换用**文字 tab + 下划线**（概念图是 tab，不是统计数字当开关）：
 * 统计行只负责展示，不再兼任开关——那样「作品 28」既是数字又是按钮，
 * 点一下会跳分区，读起来很别扭。
 */
import type { ReactNode } from "react";
import FollowButton from "@/features/profile/FollowButton";
import ProfileCoverHeader from "@/features/profile/ProfileCoverHeader";
import type { User } from "@/lib/types";

const SECTIONS = [
  { key: "works", label: "设计作品" },
  { key: "physical", label: "实体收藏" },
  { key: "virtual", label: "虚拟收藏" },
  { key: "sets", label: "收藏集" },
] as const;

export default function CabinetHeader10({
  owner,
  worksCount,
  totalBoxes,
  virtualCount,
  setsCount,
  likes,
  stats,
  actions,
  section,
  onSection,
}: {
  owner: User;
  /** undefined = 不展示「设计作品」分区（自己的展柜保持三格，见 CabinetView） */
  worksCount?: number;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  /** 获赞合计（由调用方从帖子聚合传入；没有就显示 0） */
  likes?: number;
  /** 动作区（自己的展柜：公开版 / 分享 / 展示-管理切换；公开展柜不传） */
  actions?: ReactNode;
  /** 覆盖统计四项（自己的展柜用之：实体/虚拟/收藏集/粉丝；公开展柜不传用默认四项） */
  stats?: { label: string; value: number | null }[];
  section: string;
  onSection: (key: string) => void;
}) {
  const sections = worksCount === undefined ? SECTIONS.filter((s) => s.key !== "works") : SECTIONS;
  const active = sections.some((s) => s.key === section) ? section : sections[0].key;

  return (
    <section className="lm-cab-head" aria-label="展柜资料">
      <ProfileCoverHeader
        user={owner}
        subtitle={owner.bio}
        stats={
          stats ?? [
            { label: "作品", value: worksCount ?? null },
            { label: "粉丝", value: owner.stats?.followers ?? 0 },
            { label: "关注", value: owner.stats?.following ?? 0 },
            { label: "获赞", value: likes ?? 0 },
          ]
        }
        nameAction={<FollowButton profileUserId={owner.id} compact />}
        actions={actions}
      />

      {/* 分区 tab（概念图：文字 + 下划线，四项等分） */}
      <div
        className="lm-cab-head__tabs"
        role="tablist"
        aria-label="展柜分区"
        /* 列数跟着分区数走：自己的展柜只有三个分区，写死 4 列会留一块空位 */
        style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}
      >
        {sections.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active === item.key}
            className={active === item.key ? "lm-cab-head__tab lm-cab-head__tab--on" : "lm-cab-head__tab"}
            onClick={() => onSection(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </section>
  );
}
