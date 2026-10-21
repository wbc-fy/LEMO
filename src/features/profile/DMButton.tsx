"use client";

/**
 * 私信按钮（批次12，Q1 可分离单点——互发门槛若调整只动本文件+sendMessage 前置校验）。
 * /u/[handle] 操作行消费：点击 router.push /messages/[id]（历史与 realtime 归 ChatPane）。
 * 三态门控 FollowButton 同款：isSelf/flag=false → null；非远程 → toast info；
 * 未登录 → /login。Q1 拍板=登录即可互发（无关注/粉丝关系链门槛）。
 */
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { IconMail } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { featureFlags } from "@/lib/config";

export default function DMButton({ profileUserId }: { profileUserId: string }) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const isSelf = Boolean(user?.id) && user?.id === profileUserId;

  if (!featureFlags.privateMessages || isSelf) return null;

  const onClick = () => {
    if (!ready || !isRemote) {
      toast.show("后端不可达，离线演示模式暂不能发私信", "info");
      return;
    }
    if (!isLoggedIn) {
      router.push("/login");
      return;
    }
    router.push(`/messages/${profileUserId}`);
  };

  return (
    <Button
      size="sm"
      variant="secondary"
      icon={<IconMail size={15} strokeWidth={1.8} />}
      onClick={onClick}
      style={{ minWidth: 72 }}
    >
      私信
    </Button>
  );
}
