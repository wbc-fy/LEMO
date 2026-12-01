/**
 * 站点页脚（备案公示）
 * - 合规要求：ICP 备案号 + 公安联网备案号常驻可见，且都链官方查询页
 *   （出处 docs/DEPLOY.md §9「合规两件」；号码集中在 config.filingConfig）
 * - 位置：MainShell 末尾，content 之后、底部导航留白之内；
 *   全屏页（3D 工作台 / 发布 / 帖子详情 / 私信会话）由 MainShell 判定后不渲染
 * - 纯展示：无状态、无请求，服务端渲染即可，不额外增加客户端负担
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
          {filingConfig.police.label}
        </a>
      </div>
    </footer>
  );
}
