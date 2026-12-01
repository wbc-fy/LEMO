/**
 * 私信聊天页（路由 /messages/[userId]，批次12）—— 瘦 RSC 壳：TopBar + ChatPane。
 * userId = 对端 PB 行 id（会话卡/DMButton 均按 id 跳转；handle 语义留给公开主页）。
 * 本路由命中 fullscreenRoutePrefixes "/messages/"（带斜杠）→ 隐藏 BottomNav，
 * 吸底输入栏接管底部（贴吧贴页语义）；TopBar 返回默认回 /messages 会话列表。
 * flag=false RSC 直判空态不崩（Q4 验收）；isSelf 直访防御在 ChatPane 内。
 */
import { EmptyState } from "@/components/ui/States";
import { IconMail } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import ChatPane from "@/features/messages/ChatPane";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "私信对话" };

interface Props {
  params: Promise<{ userId: string }>;
}

export default async function MessageChatPage({ params }: Props) {
  const { userId } = await params;
  return (
    <>
      {featureFlags.privateMessages ? <ChatPane key={userId} userId={userId} /> : (
        <>
          <TopBar title="私信" showBack backHref="/messages" />
          <div className="lm-page lm-task">
          <EmptyState
            icon={<IconMail size={40} strokeWidth={1.5} />}
            text="私信功能暂未开放"
          />
          </div>
        </>
      )}
    </>
  );
}
