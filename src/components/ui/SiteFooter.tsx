/**
 * 站点页脚（备案公示，桌面端）
 * - 移动端隐藏：< 960px 走「我 → 帮助与反馈 → 备案信息」，页脚不再压在小红书式信息流末尾
 *   （2026-12-02 用户令「公安信息在移动端集成进帮助与反馈，现在太影响观感」）
 * - 号码与图标统一由 FilingLinks 渲染（与 /help 页共用，config.filingConfig 单一来源）
 * - 位置：MainShell 末尾，content 之后、底部导航留白之内；
 *   全屏页（3D 工作台 / 发布 / 帖子详情 / 私信会话）由 MainShell 判定后不渲染
 */
import Link from "next/link";
import dynamic from "next/dynamic";
import FilingLinks from "./FilingLinks";

const AppEntry = dynamic(() => import("@/features/pwa/WebApp").then(m => m.AppEntry));

export default function SiteFooter() {
  return (
    <footer className="lm-footer">
      <div className="lm-footer__inner">
        <span>© 2026 乐模 LEMO</span>
        <Link href="/about">关于乐模与隐私</Link>
        <AppEntry footer />
        <FilingLinks />
      </div>
    </footer>
  );
}
