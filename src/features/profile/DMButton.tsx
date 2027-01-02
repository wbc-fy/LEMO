"use client";

/**
 * 私信按钮（批次12，Q1 可分离单点——互发门槛若调整只动本文件+sendMessage 前置校验）。
 * /u/[handle] 操作行消费：点击 router.push /messages/[id]（历史与 realtime 归 ChatPane）。
 * 本人不显示。国内入口交给小乐提示，其他站点非远程 → toast info；
 * 未登录 → /login。Q1 拍板=登录即可互发（无关注/粉丝关系链门槛）。
 */
import { capabilities } from "@/lib/edition/capabilities";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { IconMail } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { showUnsupported } from "@/features/mascot/unsupported";
import { featureFlags } from "@/lib/config";

export default function DMButton({ profileUserId }: { profileUserId: string }) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const isSelf = Boolean(user?.id) && user?.id === profileUserId;

  if (isSelf || (capabilities.privateMessages && !featureFlags.privateMessages)) return null;

  const onClick = () => {
    if (!capabilities.privateMessages) return showUnsupported();
    if (!ready || !isRemote) {
      toast.show("离线时无法发送私信", "info");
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
    >
      私信
    </Button>
  );
}
