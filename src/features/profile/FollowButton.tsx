"use client";

/**
 * 个人主页操作按钮（小红书式）：
 * - 看别人：红色「关注」按钮（演示版点击给反馈；后端接入后调关注接口）
 * - 看自己：白底「编辑资料」按钮，跳转 /me
 */
import Link from "next/link";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

interface FollowButtonProps {
  /** 主页主人是否为当前登录用户 */
  isSelf: boolean;
}

export default function FollowButton({ isSelf }: FollowButtonProps) {
  const toast = useToast();

  if (isSelf) {
    return (
      <Link
        href="/me"
        className="lm-btn lm-btn--secondary"
        style={{ minWidth: 96, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
      >
        编辑资料
      </Link>
    );
  }
  return (
    <Button
      variant="primary"
      style={{ minWidth: 96 }}
      onClick={() => toast.show("演示版：关注功能将在后端接入后开放", "info")}
    >
      关注
    </Button>
  );
}
