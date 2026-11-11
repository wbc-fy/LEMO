"use client";

/**
 * 摆位编辑路由（M1-g）：/me/parts/[id]/place。
 * 入口两处：上传成功后的下一站（可跳过）、我的投稿每行的「摆位」按钮。
 * 页壳只做 TopBar + 编辑器；鉴权与空态在 PlacementEditor 内（getOne 404 = 非本人/已删）。
 */
import { useParams } from "next/navigation";
import PlacementEditor from "@/features/modparts/PlacementEditor";
import TopBar from "@/components/ui/TopBar";

export default function PlacementPage() {
  const params = useParams<{ id: string }>();
  return (
    <>
      <TopBar title="摆位编辑" showBack backHref="/me/parts" />
      <div className="lm-page">
        <PlacementEditor partId={params.id} />
      </div>
    </>
  );
}
