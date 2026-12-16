"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { useToast } from "@/components/ui/Toast";
import { bindDevice, deviceSubscription, supportsPush } from "@/lib/devicePush";
import { pb, sessionUserId } from "@/lib/pocketbase";

type Channels = { inbox: boolean; activity: boolean };
const off: Channels = { inbox: false, activity: false };
const path = "/api/lemo/push/device";

export default function PushSettings() {
  const { user, isLoggedIn, ready } = useAuth();
  if (!ready || !isLoggedIn || !user) return null;
  return <Device key={user.id} owner={user.id} />;
}

function Device({ owner }: { owner: string }) {
  const [channels, setChannels] = useState(off);
  const [key, setKey] = useState("");
  const [hint, setHint] = useState("正在检查设备…");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const toast = useToast();
  useEffect(() => {
    let active = true;
    async function check() {
      if (!supportsPush()) return setHint("此环境不支持浏览器推送，消息仍可在站内查看。");
      const subscription = await deviceSubscription();
      if (subscription) {
        const prefs = await pb().send<Channels>(path, { method: "POST", body: { endpoint: subscription.endpoint, status: true }, requestKey: null });
        if (active) setChannels(prefs);
      }
      const res = await fetch("/api/push/deliver", { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error();
      const config = await res.json();
      if (!active) return;
      setKey(config.publicKey || "");
      setHint(!config.publicKey ? "服务暂未启用推送，消息仍可在站内查看。" :
        Notification.permission === "denied" ? "浏览器已禁止通知，请在网站权限中允许后重试。" : "");
    }
    void check().catch(() => { if (active) setHint("暂时无法核对订阅，请重试。"); });
    return () => { active = false; };
  }, [attempt]);

  async function change(field: keyof Channels) {
    if (busy || sessionUserId() !== owner) return;
    const next = { ...channels, [field]: !channels[field] };
    const remove = !next.inbox && !next.activity;
    setBusy(true);
    let created: PushSubscription | null = null;
    try {
      if (!remove && await Notification.requestPermission() !== "granted") {
        setHint("尚未获得通知权限，请允许后重试。");
        return;
      }
      let sub = await deviceSubscription();
      if (!sub && !remove) {
        await navigator.serviceWorker.register("/lemo-push.js", { scope: "/" });
        const reg = await navigator.serviceWorker.ready;
        sub = created = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      if (sessionUserId() !== owner) throw new Error();
      if (sub) {
        await pb().send(path, { method: "POST", body: { ...next, endpoint: sub.endpoint, remove }, requestKey: null });
        if (remove) await sub.unsubscribe();
        else bindDevice(owner);
      }
      setChannels(next);
      toast.show(remove ? "已关闭本机推送" : "提醒设置已保存", "success");
    } catch {
      if (created) await created.unsubscribe().catch(() => false);
      toast.show("未能确认订阅结果，请检查权限和网络后重试", "error");
      setAttempt(n => n + 1);
    } finally { setBusy(false); }
  }

  return <section>
    <h2>浏览器推送</h2>
    <div className="lm-panel">
      {(["inbox", "activity"] as const).map(field =>
        <button key={field} className="lm-list-item" role="switch" aria-checked={channels[field]}
          disabled={busy || (!channels[field] && (!key || !!hint))}
          onClick={() => void change(field)}>
          <span className="lm-list-item__main">{field === "inbox" ? "新私信" : "互动与系统通知"}</span>
          <span className="lm-switch" aria-hidden />
        </button>)}
    </div>
    {hint && <div className="lm-flow-row"><span className="lm-meta" role="status">{hint}</span>
      {hint.includes("重试") && <button onClick={() => setAttempt(n => n + 1)}>重试</button>}</div>}
    <p className="lm-meta">开启后通过浏览器推送服务发送通用提醒，不展示正文。仅此设备生效，订阅有效期 90 天。</p>
  </section>;
}
