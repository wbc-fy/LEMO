/**
 * 广场广告卡片 / 新品推广横幅（规范 §08.2）
 * - 商业内容必须有清晰"广告"或"赞助"字样
 * - 品牌可购买展示位，但不能购买虚假好评（渲染层无好评入口）
 */
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import type { AdSlot } from "@/lib/types";

export default function AdCard({ ad }: { ad: AdSlot }) {
  if (!ad) return null;
  return (
    <div
      className="lm-card lm-row"
      style={{ gap: 12, padding: 12 }}
      role="complementary"
      aria-label={`广告：${ad.title}`}
    >
      <div style={{ flex: "none", width: 88, borderRadius: "var(--lemo-radius-content-card)", overflow: "hidden" }}>
        <Cover cover={ad.cover} ratio="1-1" artSize={30} />
      </div>
      <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <div className="lm-row" style={{ gap: 6 }}>
          <AdBadge label={ad.label} />
          <span className="lm-meta lm-ellipsis-1">{ad.brand}</span>
        </div>
        <div className="lm-ellipsis-2" style={{ fontWeight: 600 }}>
          {ad.title}
        </div>
      </div>
    </div>
  );
}
