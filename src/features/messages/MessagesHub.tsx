"use client";

/**
 * 消息中心（/messages）：私信 + 通知。国际版另有手动打开的国内历史私信。
 * 2026-12-01 用户令：顶栏只留一枚 ✉，内部再分类。
 *
 * 结构：Tabs（Radix，带 panels）→ 已访问的面板常驻挂载，切走不丢各自的
 * 滚动位置与已加载状态；键盘 ←/→ 与 aria 关联由 Radix 接线（同展柜分区写法）。
 *
 * 深链：`/messages?tab=notif` 直接落到通知分类（旧 /notifications 路由仍保留可用）。
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { domesticEdition, featureFlags, internationalEdition } from "@/lib/config";
import { sessionUserId } from "@/lib/pocketbase";
import Tabs from "@/components/ui/Tabs";
import { showUnsupported } from "@/features/mascot/unsupported";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";

const TAB_MESSAGES = "messages";
const TAB_NOTIF = "notif";
const TAB_ARCHIVE = "archive";
const basicTabs = [{ key: TAB_MESSAGES, label: "私信" }, { key: TAB_NOTIF, label: "通知" }];
const MessagesLoader = dynamic(() => import("@/features/messages/MessagesLoader"));
const Archive = dynamic(() => import("./Archive"), {
  ssr: false,
  loading: () => <p className="lm-meta" role="status">正在加载历史私信…</p>,
});

export default function MessagesHub() {
  const [tab, setTab] = useState<string>(domesticEdition ? TAB_NOTIF : TAB_MESSAGES);
  const [archiveOwner, setArchiveOwner] = useState<string | null>();

  /* 首帧后读 ?tab=（避免 SSR/CSR 不一致的水合抖动） */
  useEffect(() => {
    const url = new URL(window.location.href);
    const t = url.searchParams.get("tab");
    if (domesticEdition && (t === TAB_MESSAGES || t === TAB_ARCHIVE)) {
      // 从私信深链返回通知。消费一次参数，刷新或后退不再重复提示。
      url.searchParams.delete("tab");
      window.history.replaceState(window.history.state, "", url);
      showUnsupported();
      return;
    }
    if (t === TAB_NOTIF) setTab(TAB_NOTIF);
  }, []);

  // 轻量标签只在确认点击或键盘激活后触发，不让焦点移动选中私信，也不挂载私信面板。
  if (domesticEdition) return (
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
      tabs={[
        ...basicTabs,
        ...(internationalEdition ? [{ key: TAB_ARCHIVE, label: "历史私信" }] : []),
      ]}
      activeKey={tab}
      onChange={key => {
        setTab(key);
        // 不接受 URL 自动打开历史页。只有本人选择标签后，才装入该账号的只读记录。
        if (internationalEdition && key === TAB_ARCHIVE) setArchiveOwner(sessionUserId());
        const url = new URL(window.location.href);
        if (key === TAB_NOTIF) url.searchParams.set("tab", key);
        else url.searchParams.delete("tab");
        window.history.replaceState(window.history.state, "", url);
      }}
      className="lm-msghub__tabs"
      panels={{
        [TAB_MESSAGES]: <MessagesLoader />,
        [TAB_NOTIF]: <NotificationsLoader active={tab === TAB_NOTIF} />,
        [TAB_ARCHIVE]: internationalEdition && archiveOwner !== undefined &&
          <Archive key={archiveOwner} owner={archiveOwner} active={tab === TAB_ARCHIVE} />,
      }}
    />
  );
}
