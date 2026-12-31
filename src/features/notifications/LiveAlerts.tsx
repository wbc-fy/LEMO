"use client";

import { notificationFilter } from "@/lib/api/notifications";
import { sharedAccount, toolsOnly } from "@/lib/api/core/site-routing";
import { watchSiteTopic } from "@/lib/api/core/site-refresh";
import { useEffect, useSyncExternalStore } from "react";
import { featureFlags, internationalEdition } from "@/lib/config";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { createIsolatedRealtime } from "@/lib/isolatedRealtime";
import { useToast } from "@/components/ui/Toast";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);

// 前台提醒只消费实时事件，不因首屏未读基线、已读变更或重连而重放。
export default function LiveAlerts() {
  const owner = useSyncExternalStore(subscribe, sessionUserId, () => null);
  const { show } = useToast();
  useEffect(() => {
    if (!owner) return;
    let active = true;
    let previous = 0;
    const alert = (text: string) => {
      if (!active || sessionUserId() !== owner || document.hidden ||
          /^\/(messages|notifications)(\/|$)/.test(location.pathname) || Date.now() - previous < 15000) return;
      previous = Date.now();
      show(text, "info");
    };
    let stopMail: (() => void) | undefined;
    if (internationalEdition && featureFlags.privateMessages) {
      void import("@/lib/edition/mail").then(({ watchInbox }) => {
        if (active && sessionUserId() === owner) {
          stopMail = watchInbox(owner, "alert", () => alert("收到新私信"));
        }
      }).catch(() => { if (active) show("私信提醒暂不可用", "info"); });
    }
    if (sharedAccount) {
      const notes = watchSiteTopic("notifications", owner, created => { if (created) alert("有新互动或通知"); });
      const mail = featureFlags.privateMessages && watchSiteTopic("private_messages", owner, created => {
        if (created) alert("收到新私信");
      });
      return () => { active = false; notes(); if (mail) mail(); };
    }
    const { client, stop } = createIsolatedRealtime();
    void Promise.all([
      !internationalEdition && featureFlags.privateMessages && client.collection("private_messages").subscribe("*", event => {
        if (event.action === "create" && event.record.recipientId === owner &&
            !event.record.read && !event.record.deletedForRecipient) alert("收到新私信");
      }, { filter: 'recipientId="' + owner + '"' }),
      client.collection("notifications").subscribe("*", event => {
        if (event.action !== "delete" && event.record.ownerId === owner)
          alert(toolsOnly ? "有新通知" : "有新互动或通知");
      }, { filter: notificationFilter(owner) }),
    ]).then(() => { if (!active) stop(); }).catch(() => {
      stop();
      if (active) show("实时提醒暂不可用", "info");
    });
    return () => { active = false; stopMail?.(); stop(); };
  }, [owner, show]);
  return null;
}
