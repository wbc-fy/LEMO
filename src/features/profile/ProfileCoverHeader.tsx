"use client";

/**
 * 主页 / 展柜的封面头（V3.1 指南 09 & 10，1:1 复刻概念图）。
 *
 * 结构（两张概念图同构）：
 *   封面图（可选，圆角、约 2.3:1，满幅 cover 裁切）
 *   → 头像（圆形，压在封面下缘）+ 昵称 + LEMO 号 + 认证
 *   → 简介一行
 *   → 四项真实统计（作品 / 粉丝 / 关注 / 获赞）
 *   → 动作区（由调用方给：关注/私信/展柜，或公开展柜的「关注」）
 *
 * 为什么单独拆出来：公开主页与公开展柜**共用同一个头**，两处各写一遍必然漂移
 * （文案、间距、封面比例都会不一致）。
 *
 * 无封面时按指南 09 的异常边界「无封面则纯白头部」：不画灰块、不占位，
 * 头像直接落在白底上。
 */
import DesignerBadges from "@/features/modparts/DesignerBadges";
import Link from "next/link";
import type { ReactNode } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import { VerifyBadge } from "@/components/ui/Badges";
import { formatCount } from "@/lib/utils";
import type { User } from "@/lib/types";

export interface CoverHeaderStat {
  label: string;
  value: number | null;
}

export default function ProfileCoverHeader({
  user,
  ipRegion,
  stats,
  actions,
  subtitle,
  nameAction,
  statLinks = false,
}: {
  user: User;
  ipRegion?: string;
  /** 四项：作品 / 粉丝 / 关注 / 获赞；null = 未取到，显示「—」 */
  stats: CoverHeaderStat[];
  /** 动作按钮区（关注/私信/展柜，或只有关注） */
  actions?: ReactNode;
  /** 昵称下方一行（简介；空则不渲染） */
  subtitle?: string;
  /** 名字行右侧的小胶囊（概念图 10 的「关注」位置） */
  nameAction?: ReactNode;
  /** 统计是否可点（公开展柜把前四项当分区开关时传 true 由调用方自行包 Link） */
  statLinks?: boolean;
}) {
  const cover = user.coverUrl;
  return (
    <section className="lm-cover-head" aria-label="主页资料">
      {/* 封面：有图才渲染，无图 = 纯白头部（指南 09 异常边界） */}
      {cover ? (
        <div className="lm-cover-head__banner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt={`${user.name}的主页封面`} className="lm-cover-head__banner-img" />
        </div>
      ) : null}

      <div className={cover ? "lm-cover-head__body lm-cover-head__body--overlap" : "lm-cover-head__body"}>
        <div className="lm-cover-head__id">
          <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={64} artSize={28} />
          <div className="lm-cover-head__names">
            <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-cover-head__name">
              {user.name}
            </Link>
            <span className="lm-meta">LEMO 号：{user.handle}</span>
          </div>
          {user.platformSample && <span className="lm-meta">平台示例</span>}
          {user.official ? <VerifyBadge /> : null}
          {nameAction ? <span className="lm-cover-head__name-action">{nameAction}</span> : null}
        </div>

        <DesignerBadges owner={user.id} />
        {subtitle ? <p className="lm-cover-head__bio">{subtitle}</p> : null}
        {ipRegion && (
          <p className="lm-meta">
            IP 归属地 {ipRegion} ·{" "}
            <a href="https://db-ip.com/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
              IP Geolocation by DB-IP
            </a>
            {" · "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
              CC BY 4.0
            </a>
            （区域已简化）
          </p>
        )}

        {/* 统计：数字在上、标签在下；未取到显示「—」而不是 0 */}
        <div className="lm-cover-head__stats">
          {stats.map((item) => (
            <span key={item.label} className={statLinks ? "lm-cover-head__stat" : "lm-cover-head__stat lm-cover-head__stat--plain"}>
              <b>{item.value === null ? "—" : formatCount(item.value)}</b>
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        {actions ? <div className="lm-cover-head__actions">{actions}</div> : null}
      </div>
    </section>
  );
}
