import { VerifyBadge } from "@/components/ui/Badges";
import { IconChevronRight, IconShop } from "@/components/ui/Icons";
import { shopPlatformMeta } from "@/lib/config";
import type { DesignerShop } from "@/lib/types";

export default function DesignerShops({ shops, official, onVisit }: {
  shops: DesignerShop[];
  official?: boolean;
  onVisit?: (url: string) => void;
}) {
  const active = shops.filter(shop => shop.status !== "disabled");
  if (!active.length) return null;
  return (
    <section className="lm-profile-shops" aria-labelledby="profile-shops-title">
      <div className="lm-profile-shops__head">
        <IconShop size={20} strokeWidth={1.7} aria-hidden />
        <h2 id="profile-shops-title">设计师店铺</h2>
        {official && <VerifyBadge />}
        <span className="lm-meta">{active.length} 家</span>
      </div>
      <ul>
        {active.map(shop => {
          const platform = shopPlatformMeta[shop.platform].label;
          const name = shop.label || platform;
          const content = (
            <>
              {shop.label && shop.label !== platform && <span className="lm-badge lm-badge--neutral">{platform}</span>}
              <span className="lm-ellipsis-1">{name}</span>
            </>
          );
          return (
            <li key={shop.id}>
              {shop.needsReview ? (
                <div className="lm-profile-shops__row">
                  {content}
                  <span className="lm-meta">待复核</span>
                </div>
              ) : (
                <a href={shop.url} target="_blank" rel="noopener noreferrer"
                  onClick={() => onVisit?.(shop.url)}
                  className="lm-profile-shops__row"
                  aria-label={`前往小店：${name}（站外链接，新窗口打开）`}>
                  {content}
                  <IconChevronRight size={16} aria-hidden />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
