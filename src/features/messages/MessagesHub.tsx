"use client";

/**
 * 消息中心（/messages）：私信 + 通知。工具站只展示系统通知。
 * 2026-12-01 用户令：顶栏只留一枚 ✉，内部再分类。
 *
 * 结构：Tabs（Radix，带 panels）→ 已访问的面板常驻挂载，切走不丢各自的
 * 滚动位置与已加载状态；键盘 ←/→ 与 aria 关联由 Radix 接线（同展柜分区写法）。
 *
 * 深链：`/messages?tab=notif` 直接落到通知分类（旧 /notifications 路由仍保留可用）。
 */
import { capabilities } from "@/lib/edition/capabilities";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { featureFlags } from "@/lib/config";
import Tabs from "@/components/ui/Tabs";
import { showUnsupported } from "@/features/mascot/unsupported";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";

const TAB_MESSAGES = "messages";
const TAB_NOTIF = "notif";
const TAB_ARCHIVE = "archive";
const basicTabs = [{ key: TAB_MESSAGES, label: "私信" }, { key: TAB_NOTIF, label: "通知" }];
const MessagesLoader = dynamic(() => import("@/features/messages/MessagesLoader"));

export default function MessagesHub() {
  const [tab, setTab] = useState<string>(!capabilities.privateMessages ? TAB_NOTIF : TAB_MESSAGES);

  /* 首帧后读 ?tab=（避免 SSR/CSR 不一致的水合抖动） */
  useEffect(() => {
    const url = new URL(window.location.href);
    const t = url.searchParams.get("tab");
    if (!capabilities.privateMessages && (t === TAB_MESSAGES || t === TAB_ARCHIVE)) {
      // 从私信深链返回通知。消费一次参数，刷新或后退不再重复提示。
      url.searchParams.delete("tab");
      window.history.replaceState(window.history.state, "", url);
      showUnsupported();
      return;
    }
    if (t === TAB_NOTIF) setTab(TAB_NOTIF);
  }, []);

  // 轻量标签只在确认点击或键盘激活后触发，不让焦点移动选中私信，也不挂载私信面板。
  if (!capabilities.privateMessages) return (
    <>
      <Tabs className="lm-msghub__tabs" tabs={basicTabs} activeKey={TAB_NOTIF}
        onChange={key => { if (key === TAB_MESSAGES) showUnsupported(); }} />
      <div id="lm-panel-messages" role="tabpanel" aria-labelledby="lm-tab-messages" hidden />
      <div id="lm-panel-notif" role="tabpanel" aria-labelledby="lm-tab-notif">
        <NotificationsLoader active />
      </div>
    </>
  );
  if (!featureFlags.privateMessages) return <NotificationsLoader active />;

  return (
    <Tabs
      tabs={basicTabs}
      activeKey={tab}
      onChange={key => {
        setTab(key);
        const url = new URL(window.location.href);
        if (key === TAB_NOTIF) url.searchParams.set("tab", key);
        else url.searchParams.delete("tab");
        window.history.replaceState(window.history.state, "", url);
      }}
      className="lm-msghub__tabs"
      panels={{
        [TAB_MESSAGES]: <MessagesLoader />,
        [TAB_NOTIF]: <NotificationsLoader active={tab === TAB_NOTIF} />,
      }}
    />
  );
}
