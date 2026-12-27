"use client";

import { AppEntry } from "@/features/pwa/WebApp";

import Link from "next/link";
import { useEffect, useState } from "react";
import { communityEntry, domesticEdition, domesticOrigin, featureFlags, internationalEdition } from "@/lib/config";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { useFeedback } from "@/features/feed/useFeedback";
import { emptyFeedback } from "@/features/feed/feedback";
import PushSettings from "@/features/notifications/PushSettings";
import TopBar from "@/components/ui/TopBar";
import { IconChevronRight } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { clearDiagnostics, diagnosticReport } from "@/lib/diagnostics";
import { preferences, setPreference, watchPreferences, type Preferences } from "@/lib/experience";

export default function SettingsPage() {
  const [values, setValues] = useState<Preferences>();
  const [report, setReport] = useState("");
  const { data: feedback, save, undo } = useFeedback();
  const total = Object.values(feedback).reduce((n, items) => n + items.length, 0);
  const toast = useToast();
  const mascot = useMascotStore(state => state.enabled);
  const setMascot = useMascotStore(state => state.setEnabled);
  useEffect(() => watchPreferences(() => {
    setValues(preferences());
    setReport(diagnosticReport());
  }), []);

  function toggle(field: keyof Preferences, title: string, description?: string) {
    return <button className="lm-list-item" role="switch" aria-checked={!!values?.[field]}
      disabled={!values} onClick={() => {
        try { setPreference(field, !values?.[field]); }
        catch { toast.show("设置未保存，请检查本机存储权限", "error"); }
      }}>
      <span className="lm-list-item__main lm-col">
        <b>{title}</b>
        {description && <span className="lm-meta">{description}</span>}
      </span>
      <span className="lm-switch" aria-hidden />
    </button>;
  }

  async function copy() {
    const latest = diagnosticReport();
    setReport(latest);
    if (!latest) return;
    try {
      await navigator.clipboard.writeText(latest);
      toast.show("已复制，可粘贴到反馈中", "success");
    } catch { toast.show("无法访问剪贴板，请长按报告复制", "info"); }
  }

  return <>
    <TopBar title="设置" showBack backHref="/me" />
    <div className="lm-page lm-settings">
      {internationalEdition && <section>
        <h2>乐模国际版</h2>
        <div className="lm-panel">
          <a className="lm-list-item" href={domesticOrigin + "/me"}><span className="lm-list-item__main">切回国内版</span><IconChevronRight size={18} /></a>
          <a className="lm-list-item" href={domesticOrigin + "/community?manage=1"}><span className="lm-list-item__main">管理授权</span><IconChevronRight size={18} /></a>
        </div>
      </section>}
      {domesticEdition && <section>
        <h2>网站版本</h2>
        <div className="lm-panel">
          {communityEntry && <Link prefetch={false} href="/community" className="lm-list-item">
            <span className="lm-list-item__main">切换到国际版</span><IconChevronRight size={18} />
          </Link>}
          <Link prefetch={false} href="/community?manage=1" className="lm-list-item">
            <span className="lm-list-item__main">国际社区数据授权</span><IconChevronRight size={18} />
          </Link>
        </div>
      </section>}
      <section>
        <h2>浏览偏好</h2>
        <div className="lm-panel">
          {toggle("saver", "省流模式", "关闭预加载和自动翻页")}
          {toggle("continuous", "自动加载更多")}
          {toggle("hideAds", "隐藏发现页推广")}
          {toggle("quiet", "减少动效")}
          {featureFlags.mascot && <button className="lm-list-item" role="switch" aria-checked={mascot}
            onClick={() => {
              if (!setMascot(!mascot)) toast.show("仅本次生效，无法保存小乐显示偏好", "error");
            }}>
            <span className="lm-list-item__main lm-col">
              <b>小乐悬浮入口</b>
            </span>
            <span className="lm-switch" aria-hidden />
          </button>}
        </div>
      </section>
      <section>
        <h2>推荐反馈</h2>
        <div className="lm-panel">
          <button className="lm-list-item" disabled={!total} onClick={() => save(emptyFeedback)}>
            <span className="lm-list-item__main">重置本机偏好</span>
            <span className="lm-meta">{total} 条</span>
          </button>
          {undo && <button className="lm-list-item" onClick={undo}>撤销重置</button>}
        </div>
        {total > 0 && <p className="lm-meta">隐藏 {feedback.hidden.length} 篇 · 作者 {feedback.muted.length} 位 · 话题 {feedback.more.length + feedback.less.length} 个</p>}
      </section>
      <section>
        <h2>消息提醒</h2>
        <div className="lm-panel">
          {toggle("liveAlerts", "应用内实时提醒", featureFlags.privateMessages ? "私信和互动不显示正文" : "互动和通知不显示正文")}
        </div>
      </section>
      <PushSettings />
      <section>
        <h2>账号与服务</h2>
        <div className="lm-panel">
          <AppEntry />
          {[
            ["/me/privacy", "隐私与账号"],
            ["/help", "帮助与反馈"],
            ["/about", "关于乐模与检查更新"],
          ].map(([href, label]) => <Link key={href} className="lm-list-item" href={href}>
            <span className="lm-list-item__main">{label}</span><IconChevronRight size={16} />
          </Link>)}
        </div>
      </section>
      <section>
        <h2>故障排查</h2>
        <div className="lm-panel">
          {process.env.NODE_ENV === "development" && <Link className="lm-list-item" href="/dev/discovery">推荐算法调试</Link>}
          {toggle("diagnostics", "本机运行诊断", "仅本机记录耗时和异常，刷新或关闭后清空。")}
          {values?.diagnostics && <>
            <output className="lm-settings__report">{report}</output>
            <button className="lm-list-item" onClick={() => void copy()}>复制最新报告</button>
            <button className="lm-list-item" onClick={() => {
              clearDiagnostics();
              setReport(diagnosticReport());
              toast.show("已清空诊断数据", "success");
            }}>清空诊断数据</button>
          </>}
        </div>
      </section>
    </div>
  </>;
}
