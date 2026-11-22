/**
 * 404 页面：空状态规范（图标 + 一句话说明 + 一个主要按钮）
 */
import Link from "next/link";
import BackButton from "@/components/ui/BackButton";
import { IconCompass } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";

export default function NotFound() {
  return (
    <div className="lm-page">
      <EmptyState
        icon={<IconCompass size={40} strokeWidth={1.5} />}
        text="页面不存在或已被移除，去首页逛逛作品吧"
        action={
          <span className="lm-row" style={{ gap: 8 }}>
            <BackButton />
            <Link href="/" className="lm-btn lm-btn--primary">
              回到首页
            </Link>
          </span>
        }
      />
    </div>
  );
}
