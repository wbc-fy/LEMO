/**
 * 消息通知（路由 /notifications，向小红书"消息"页看齐）—— 批次4 改瘦 RSC 壳：
 * 通知已是服务端事实（pb_hooks 产行，list 规则按 ownerId 隔离本人），而会话
 * 持久化在 localStorage（服务端读不到）→ 取数与 realtime 订阅全部下沉客户端
 * NotificationsLoader（照 CabinetLoader 先例）。互动消息类型：赞/收藏/评论/关注/系统，
 * 带 postId 的消息点击跳转笔记详情。
 */
import TopBar from "@/components/ui/TopBar";
import MessageNavigation from "@/features/messages/MessageNavigation";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";

export const metadata = { title: "消息" };

export default function NotificationsPage() {
  return (
    <>
      <TopBar title="消息" showBack />
      <div className="lm-page lm-task lm-col lm-col--loose">
        <MessageNavigation current="notifications" />
        <NotificationsLoader />
      </div>
    </>
  );
}
