"use client";

/**
 * 消息中心（/messages）：私信 + 通知合并在同一页，用「私信 / 通知」两个分类切换。
 * 2026-12-01 用户令：顶栏只留一枚 ✉，内部再分类。
 *
 * 结构：Tabs（Radix，带 panels）→ 两个面板常驻挂载（forceMount），切走不丢各自的
 * 滚动位置与已加载状态；键盘 ←/→ 与 aria 关联由 Radix 接线（同展柜分区写法）。
 *
 * 私信受 featureFlags.privateMessages 门控（批次12 教义：一键回退）。
 * 关闭时给诚实空态，而不是渲染一个拉不到数据的列表。
 *
 * 深链：`/messages?tab=notif` 直接落到通知分类（旧 /notifications 路由仍保留可用）。
 */
import { useEffect, useState } from "react";
import { IconMail } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import MessagesLoader from "@/features/messages/MessagesLoader";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";
import { featureFlags } from "@/lib/config";

const TAB_MESSAGES = "messages";
const TAB_NOTIF = "notif";

export default function MessagesHub() {
  const [tab, setTab] = useState<string>(TAB_MESSAGES);

  /* 首帧后读 ?tab=（避免 SSR/CSR 不一致的水合抖动） */
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === TAB_NOTIF) setTab(TAB_NOTIF);
  }, []);

  return (
    <Tabs
      tabs={[
        { key: TAB_MESSAGES, label: "私信" },
        { key: TAB_NOTIF, label: "通知" },
      ]}
      activeKey={tab}
      onChange={setTab}
      className="lm-msghub__tabs"
      panels={{
        [TAB_MESSAGES]: featureFlags.privateMessages ? (
          <MessagesLoader />
        ) : (
          <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="私信功能暂未开放" />
        ),
        [TAB_NOTIF]: <NotificationsLoader />,
      }}
    />
  );
}
