/**
 * 消息通知（路由 /notifications，向小红书"消息"页看齐）—— 批次4 改瘦 RSC 壳：
 * 通知已是服务端事实（pb_hooks 产行，list 规则按 ownerId 隔离本人），而会话
 * 持久化在 localStorage（服务端读不到）→ 取数与 realtime 订阅全部下沉客户端
 * NotificationsLoader（照 CabinetLoader 先例）。互动消息类型：赞/收藏/评论/关注/系统，
 * 带 postId 的消息点击跳转笔记详情。
 */
import TopBar from "@/components/ui/TopBar";
import MessageNavigation, { notificationGroups } from "@/features/messages/MessageNavigation";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";
import MarkNotificationsReadButton from "@/features/notifications/MarkNotificationsReadButton";

export const metadata = { title: "消息通知" };

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string | string[] }>;
}) {
  const { group } = await searchParams;
  const activeGroup = notificationGroups.find(({ id }) => id === group);

  return (
    <>
      <TopBar title="消息通知" showBack><MarkNotificationsReadButton /></TopBar>
      <div className="lm-page lm-task lm-col lm-v3-messages lm-v31-notification-page">
        <MessageNavigation current="notifications" group={activeGroup?.id} />
        <section aria-labelledby="notification-list-title">
          <h1 id="notification-list-title" className="lm-v3-messages__title">{activeGroup?.label ?? "全部通知"}</h1>
          <NotificationsLoader kinds={activeGroup?.kinds} />
        </section>
      </div>
    </>
  );
}
