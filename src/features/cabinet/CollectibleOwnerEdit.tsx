"use client";

/**
 * 公开展品页的本人编辑入口（指南 11「本人编辑入口按权限」）。
 * RSC 页面拿不到客户端会话，故本组件挂载后读持久化身份：
 * 只有当前登录者就是藏品主人时才渲染入口，避免访客看到不可用的编辑按钮。
 *
 * variant：概念图版式把页面级动作都收在顶栏，所以默认给图标按钮；
 * 需要正文内的大按钮时才传 button。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconEdit } from "@/components/ui/Icons";
import { persistedUserId } from "@/lib/pocketbase";

export default function CollectibleOwnerEdit({
  ownerId,
  variant = "icon",
}: {
  ownerId: string;
  variant?: "button" | "icon";
}) {
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    setIsOwner(Boolean(ownerId) && persistedUserId() === ownerId);
  }, [ownerId]);

  if (!isOwner) return null;
  if (variant === "icon") {
    return (
      <Link href="/cabinet" className="lm-icon-btn" aria-label="编辑这件藏品">
        <IconEdit size={22} aria-hidden />
      </Link>
    );
  }
  return (
    <Link href="/cabinet" className="lm-btn lm-btn--secondary">
      编辑这件藏品
    </Link>
  );
}
