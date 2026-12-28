/**
 * 备案公示链接组（ICP + 公安）
 * - 合规口径：双号都要能点进官方查询页，公安号前必须带平台下发的官方图标
 *   （图标在 public/beian/gongan.png，不热链官方域名；来源见 docs/DEPLOY.md §9）
 * - 两处复用：桌面端页脚（SiteFooter）与移动端「帮助与反馈」页（/help）——
 *   号码与链接只在 config.filingConfig 里出现一次
 * - 可读性：号码用 --lemo-text（#333 ≈ 11.5:1）+ 常态下划线，触屏也看得出可点
 */
import { filingConfig, internationalEdition } from "@/lib/config";
import { cn } from "@/lib/utils";

export default function FilingLinks({ className }: { className?: string }) {
  if (internationalEdition) return null;
  return (
    <span className={cn("lm-filing", className)}>
      <a
        className="lm-filing__link"
        href={filingConfig.icp.href}
        target="_blank"
        rel="noreferrer"
      >
        {filingConfig.icp.label}
      </a>
      <a
        className="lm-filing__link"
        href={filingConfig.police.href}
        target="_blank"
        rel="noreferrer"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="lm-filing__icon"
          src="/beian/gongan.png"
          alt="公安备案图标"
          width={20}
          height={20}
          /* 移动端页脚由 CSS 隐藏：不 lazy 的话这张 19KB 图标仍会参与首屏下载竞争 */
          loading="lazy"
          decoding="async"
        />
        {filingConfig.police.label}
      </a>
    </span>
  );
}
