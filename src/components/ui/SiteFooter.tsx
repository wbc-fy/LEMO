/**
 * 站点页脚（备案公示）
 * - 合规要求：ICP 备案号 + 公安联网备案号常驻可见，且都链官方查询页
 *   （出处 docs/DEPLOY.md §9「合规两件」；号码集中在 config.filingConfig）
 * - 公安号前必须有官方图标：图标取自平台下载中心（beian.mps.gov.cn →
 *   下载中心 →「备案编号图标」，20×20 PNG），已落库 public/beian/gongan.png，
 *   不热链官方域名——图标域名欠费/改版不该让页脚变破图
 * - 位置：MainShell 末尾，content 之后、底部导航留白之内；
 *   全屏页（3D 工作台 / 发布 / 帖子详情 / 私信会话）由 MainShell 判定后不渲染
 * - 可读性：正文色 --lemo-text-secondary（#666 on #f5f5f5 = 5.2:1）、号码用
 *   --lemo-text（#333 = 11.5:1）且常态下划线，过 WCAG AA 4.5:1 且触屏也看得出可点
 */
import { filingConfig } from "@/lib/config";

export default function SiteFooter() {
  return (
    <footer className="lm-footer">
      <div className="lm-footer__inner">
        <span>© 2026 乐模 LEMO</span>
        <a
          className="lm-footer__link"
          href={filingConfig.icp.href}
          target="_blank"
          rel="noreferrer"
        >
          {filingConfig.icp.label}
        </a>
        <a
          className="lm-footer__link"
          href={filingConfig.police.href}
          target="_blank"
          rel="noreferrer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="lm-footer__icon"
            src="/beian/gongan.png"
            alt="公安备案图标"
            width={20}
            height={20}
          />
          {filingConfig.police.label}
        </a>
      </div>
    </footer>
  );
}
