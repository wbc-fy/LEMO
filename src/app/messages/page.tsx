/**
 * 消息中心（路由 /messages，批次12 私信 + 批次14 通知合并入口）。
 *
 * 2026-12-01 用户令：顶栏的两枚图标（✉ 私信 / 🔔 通知）合并成一枚 ✉，
 * 私信与通知在本页内用「私信 / 通知」两个分类切换（MessagesHub 负责分类）。
 * 深链 `/messages?tab=notif` 可直达通知；旧 `/notifications` 路由保留可用。
 *
 * 瘦 RSC 壳：TopBar + 客户端 Hub；取数与 realtime 全在客户端（隐私语义实体
 * 不做假数据，离线/未登录一律诚实空态）。本页保留 BottomNav（config
 * fullscreenRoutePrefixes 是 "/messages/" 带斜杠——仅聊天子路由全屏）。
 */
import TopBar from "@/components/ui/TopBar";
import MessagesHub from "@/features/messages/MessagesHub";

export const metadata = { title: "消息" };

export default function MessagesPage() {
  return (
    <>
      <TopBar title="消息" showBack backHref="/" />
      <div className="lm-page lm-v31-conversations" style={{ maxWidth: 720 }}>
        <MessagesHub />
      </div>
    </>
  );
}
