/**
 * 关注与粉丝（路由 /me/follows，批次4）
 * 瘦 RSC 壳（照 /me/favorites 与 CabinetLoader 先例）：取数与登录态门控
 * 全部下沉客户端 FollowLists（服务端读不到 localStorage 会话）。
 */
import TopBar from "@/components/ui/TopBar";
import FollowLists from "@/features/profile/FollowLists";

export const metadata = { title: "关注与粉丝" };

export default async function MyFollowsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  const initialTab = tab === "followers" ? "followers" : "following";
  return (
    <>
      <TopBar title="关注与粉丝" showBack backHref="/me" className="lm-follow-list__topbar" />
      <main className="lm-page lm-follow-list">
        <FollowLists key={initialTab} initialTab={initialTab} />
      </main>
    </>
  );
}
