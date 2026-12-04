"use client";

/**
 * 公开展品页的本人编辑入口（指南 11「本人编辑入口按权限」）。
 * RSC 页面拿不到客户端会话，故本组件挂载后读持久化身份：
 * 只有当前登录者就是藏品主人时才渲染入口，避免访客看到不可用的编辑按钮。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { persistedUserId } from "@/lib/pocketbase";

export default function CollectibleOwnerEdit({ ownerId }: { ownerId: string }) {
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    setIsOwner(Boolean(ownerId) && persistedUserId() === ownerId);
  }, [ownerId]);

  if (!isOwner) return null;
  return (
    <Link href="/cabinet" className="lm-btn lm-btn--secondary">
      编辑这件藏品
    </Link>
  );
}
