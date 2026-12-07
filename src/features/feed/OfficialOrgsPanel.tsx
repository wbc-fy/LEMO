"use client";

/**
 * 官方频道面板（2026-12-07 首屏性能批：从首页 RSC 的 Promise.all 里拆出来）。
 *
 * 为什么改成客户端按需：官方列表不是首屏内容——首页默认停在「发现」，官方面板
 * 在用户第一次点标签前一直 display:none。此前它和广场/论坛一起在 RSC 里取数，
 * 既拉长首屏 HTML/RSC payload，又把 5 张组织卡 + 对应 chunk 带进首屏。
 * 现在沿用「关注」频道的首次访问才挂载语义：HomeTabs 首次切到官方才渲染本组件，
 * 挂载后自行取数并保持挂载（切走不卸载，搜索词与列表状态不丢）。
 *
 * 语义与旧 HomeTabs 内联实现逐条对齐：认证组织排前、关键词匹配名称/简介、
 * 空态文案与底部「认证仅代表身份核验」；getOrgs 自身带离线/mock 容错，永不抛错。
 */
import { useEffect, useMemo, useState } from "react";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconMegaphone } from "@/components/ui/Icons";
import OfficialOrgCard from "@/features/feed/OfficialOrgCard";
import { getOrgs } from "@/lib/api/orgs";
import type { Organization } from "@/lib/types";

export default function OfficialOrgsPanel({ keyword }: { keyword: string }) {
  const [orgs, setOrgs] = useState<Organization[] | null>(null);

  useEffect(() => {
    let active = true;
    void getOrgs().then((list) => {
      if (active) setOrgs(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const items = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return [...(orgs ?? [])]
      .filter((o) => !kw || o.name.toLowerCase().includes(kw) || o.intro.toLowerCase().includes(kw))
      .sort((a, b) => Number(b.verified) - Number(a.verified));
  }, [orgs, keyword]);

  if (orgs === null) return <SkeletonRows count={3} />;

  return (
    <>
      {items.length === 0 ? (
        <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="没有找到相关官方账号" />
      ) : (
        <div className="lm-col" style={{ gap: 12 }}>
          {items.map((org) => (
            <OfficialOrgCard key={org.id} org={org} />
          ))}
        </div>
      )}
      <p className="lm-meta" style={{ marginTop: 16, textAlign: "center" }}>
        认证仅代表身份核验
      </p>
    </>
  );
}
