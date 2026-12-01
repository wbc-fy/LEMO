import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";

export default function PostNotFound() {
  return (
    <>
      <TopBar title="笔记详情" showBack />
      <div className="lm-page lm-task">
        <EmptyState
          text="这篇笔记暂不可见，可能已被移除或尚未公开。"
          action={<Link href="/" className="lm-btn lm-btn--primary">回首页</Link>}
        />
      </div>
    </>
  );
}
