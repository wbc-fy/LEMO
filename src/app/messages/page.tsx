/**
 * 私信会话列表（路由 /messages，批次12）—— 瘦 RSC 壳：TopBar + MessagesLoader。
 * 取数与 realtime 全在客户端（零 mock 首例：隐私语义实体不做假数据，离线/未登录
 * 一律诚实空态，Loader 内 LoginPrompt/EmptyState 分支）。
 * flag=false 在此 RSC 直判空态不崩（构建期常量判定，零客户端成本；Q4 验收=
 * 入口全隐藏 + 直访两路由空态）。
 * 本页保留 BottomNav（config fullscreenRoutePrefixes 是 "/messages/" 带斜杠——
 * 仅聊天子路由全屏给吸底输入栏让位，与 "/build/" 列表页保留同构）。
 */
import { EmptyState } from "@/components/ui/States";
import { IconMail } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import MessagesLoader from "@/features/messages/MessagesLoader";
import MessageNavigation from "@/features/messages/MessageNavigation";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "私信" };

export default function MessagesPage() {
  return (
    <>
      <TopBar title="消息" showBack />
      <div className="lm-page lm-task lm-col lm-v3-messages">
        <MessageNavigation current="messages" />
        <section aria-labelledby="direct-messages-title">
          <h1 id="direct-messages-title" className="lm-v3-messages__title">私信</h1>
          {featureFlags.privateMessages ? (
            <MessagesLoader />
          ) : (
            <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="私信功能暂未开放" />
          )}
        </section>
      </div>
    </>
  );
}
