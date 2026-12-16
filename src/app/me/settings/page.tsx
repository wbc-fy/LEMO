"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { featureFlags } from "@/lib/config";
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

  function toggle(field: keyof Preferences, title: string, description: string) {
    return <button className="lm-list-item" role="switch" aria-checked={!!values?.[field]}
      disabled={!values} onClick={() => {
        try { setPreference(field, !values?.[field]); }
        catch { toast.show("设置未保存，请检查本机存储权限", "error"); }
      }}>
      <span className="lm-list-item__main lm-col">
        <b>{title}</b>
        <span className="lm-meta">{description}</span>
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
      <section>
        <h2>浏览偏好</h2>
        <div className="lm-panel">
          {toggle("saver", "省流模式", "停止图集预取、底栏预取和发现页自动续页")}
          {toggle("continuous", "自动加载更多", "靠近发现页末尾时加载下一页，省流时改为手动")}
          {toggle("hideAds", "隐藏发现页推广", "过滤标有广告或赞助的笔记和推广横幅")}
          {toggle("quiet", "减少动效", "简化页面切换、按钮和点赞收藏动画")}
          {featureFlags.mascot && <button className="lm-list-item" role="switch" aria-checked={mascot}
            onClick={() => {
              try { setMascot(!mascot); }
              catch { toast.show("无法保存小乐显示偏好", "error"); }
            }}>
            <span className="lm-list-item__main lm-col">
              <b>小乐悬浮入口</b>
              <span className="lm-meta">在浏览页面显示，可随时在这里重新开启</span>
            </span>
            <span className="lm-switch" aria-hidden />
          </button>}
        </div>
        <p className="lm-meta">偏好保存在本机。系统省流或 2G 网络下会自动减少预取。</p>
      </section>
      <section>
        <h2>推荐反馈</h2>
        <div className="lm-panel">
          <button className="lm-list-item" disabled={!total} onClick={() => save(emptyFeedback)}>
            <span className="lm-list-item__main">重置当前账号的本机反馈</span>
            <span className="lm-meta">{total} 条</span>
          </button>
          {undo && <button className="lm-list-item" onClick={undo}>撤销重置</button>}
        </div>
        <p className="lm-meta">隐藏 {feedback.hidden.length} 篇 · 减少推荐 {feedback.muted.length} 位作者 · 话题偏好 {feedback.more.length + feedback.less.length} 条</p>
      </section>
      <section>
        <h2>消息提醒</h2>
        <div className="lm-panel">
          {toggle("liveAlerts", "应用内实时提醒", "打开乐模时提示新私信与互动，不展示正文，15 秒内最多一次")}
        </div>
      </section>
      <PushSettings />
      <section>
        <h2>账号与服务</h2>
        <div className="lm-panel">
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
          {toggle("diagnostics", "本机运行诊断", "记录本次打开的加载耗时和异常次数，仅在本机查看。关闭或刷新后清空，不会自动上传。")}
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
