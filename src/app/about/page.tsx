"use client";

import { AppEntry } from "@/features/pwa/WebApp";

import BrandMark from "@/components/ui/BrandMark";
import Link from "next/link";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import Policies from "@/components/ui/Policies";
import { installedApp, parseRelease, releasePath } from "@/lib/appVersion";

export default function AboutPage() {
  const [app, setApp] = useState<ReturnType<typeof installedApp>>(null);
  const [release, setRelease] = useState<ReturnType<typeof parseRelease>>();
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "unavailable" | "done">("idle");
  useEffect(() => setApp(installedApp(navigator.userAgent)), []);
  async function check() {
    setStatus("loading");
    setRelease(undefined);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(releasePath, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data?.available === false) {
        setStatus("unavailable");
        return;
      }
      setRelease(parseRelease(data));
      setStatus("done");
    } catch {
      setStatus("error");
    } finally {
      window.clearTimeout(timeout);
    }
  }
  const newer = app && release && release.code > app.code;
  return (
    <>
      <TopBar title="关于乐模" showBack backHref="/me" />
      <div className="lm-page lm-about">
        <section className="lm-panel lm-about__version">
          <h1><BrandMark size={56} /> <span>乐模</span></h1>
          <p className="lm-meta">{app ? "Android · " + app.name + " (" + app.code + ")" : "网页版 · Android 客户端可选"}</p>
          <Button loading={status === "loading"} onClick={check}>
            {status === "loading" ? "正在检查" : status === "error" ? "重新检查" : app ? "检查更新" : "查看 Android 版"}
          </Button>
          <div role="status">
            {status === "unavailable" && "本站暂未发布 Android 安装包。"}
            {status === "error" && "暂时无法获取版本信息，请稍后重试。"}
            {release && (!app ? "Android 最新发布版本 " + release.name :
              newer ? "发现新版本 " + release.name : "当前已是最新版本")}
            {app && release && app.code < release.minimum && <p>当前版本已停止支持，请尽快更新。</p>}
            {release && release.changes.length > 0 && <ul>{release.changes.map((line, index) =>
              <li key={index}>{line}</li>)}</ul>}
            {newer && !release.url && <p className="lm-meta">暂未提供下载链接，请留意原安装渠道。</p>}
          </div>
          {release && (newer || !app) && release.url && <a className="lm-btn lm-btn--soft" href={release.url} target="_blank" rel="noopener noreferrer">{app ? "查看更新" : "获取 Android 版"}</a>}
        </section>
        <section className="lm-panel" aria-label="协议与支持">
          <AppEntry />
          <Policies />
          <Link className="lm-list-item" href="/help"><span className="lm-list-item__main">帮助与反馈</span>›</Link>
        </section>
      </div>
    </>
  );
}
