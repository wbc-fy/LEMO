"use client";

/**
 * 作品「单挂商品链接」入口（迁移 1800012000）。
 *
 * 与 3D 体验/适配机体同一种入口行（图标 + 标题/说明 + ›）；链接指向作者填写的
 * 具体商品页，作品页优先展示它，店铺列表继续作兜底。
 *
 * 产品口径「立即可点」：保存后即渲染 href（服务端仍做 https + authority 白名单）。
 * 点击上报 jump 事件，与店铺跳转同口径计入作者看板。
 */
import { IconChevronRight, IconShop } from "@/components/ui/Icons";
import { reportModEvent } from "@/lib/api/modparts";

interface Props {
  partId: string;
  url: string;
  label?: string;
  /** 域名（无说明时当副标题） */
  host?: string;
}

export function PartBuyEntry({ partId, url, label, host }: Props) {
  const name = label || host || "站外购买页";
  return (
    <a
      className="lm-work__entry"
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      aria-label={`前往商品链接：${name}（新窗口打开）`}
      onClick={() => reportModEvent(partId, "jump", url)}
    >
      <span className="lm-work__entry-icon" aria-hidden><IconShop size={20} strokeWidth={1.7} /></span>
      <span className="lm-work__entry-main">
        <span className="lm-work__entry-title">商品链接</span>
        <span className="lm-meta">{name}</span>
      </span>
      <IconChevronRight size={16} aria-hidden />
    </a>
  );
}

/** 详情页固定互动栏的主按钮：有已核准商品链接时优先去商品页。 */
export function PartBuyButton({ partId, url }: { partId: string; url: string }) {
  return (
    <a
      className="lm-btn lm-btn--primary"
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={() => reportModEvent(partId, "jump", url)}
    >
      去购买
    </a>
  );
}
