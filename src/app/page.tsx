/**
 * 首页（一级入口 1/5）
 * 公开频道服务端预取，关注频道通过浏览器会话加载。
 */
import TopBar from "@/components/ui/TopBar";
import Link from "next/link";
import { IconUser } from "@/components/ui/Icons";
import AnnouncementBanner from "@/features/feed/AnnouncementBanner";
import HomeSearchEntry from "@/features/feed/HomeSearchEntry";
import HomeTabs from "@/features/feed/HomeTabs";
import MessagesBadge from "@/features/messages/MessagesBadge";
import {
  getActiveAnnouncement,
  getOrgs,
  getPlazaAds,
  getPlazaFeed,
  getPlazaFeedPaged,
  getPosts,
  getPostsPaged,
  type PlazaPage,
  type PostsPage,
} from "@/lib/api";

export const metadata = { title: "首页" };

/** ISR 60s（2026-11-14 王睿报正式端首屏卡 2s 排查后拍 A 案）：2C2G 慢核上动态 RSC
 *  每请求现渲染 0.3–0.5s，缓存后 TTFB 毫秒级；新帖/新板块最多迟 60s 可见。 */
export const revalidate = 60;

/**
 * 论坛首屏（批次11：服务端真分页的第 1 页，ForumFeedLoader 消费）。
 * 真分页查询失败 → 降级 getPosts 全量旧路径（内部已含离线/mock 容错，首页永不崩；
 * paged=false 时 loader 不渲染「加载更多」，chip 切换仍会重试真分页）。
 */
async function forumFirstScreen(): Promise<PostsPage> {
  try {
    return await getPostsPaged({ page: 1 });
  } catch {
    const items = await getPosts();
    return { items, totalItems: items.length, page: 1, totalPages: 1, paged: false, remote: false };
  }
}

/**
 * 广场首屏（批次13③：getPlazaFeedPaged 第 1 页 × 无关键词，PlazaFeedLoader 消费）。
 * forumFirstScreen 同款降级：真分页查询失败 → getPlazaFeed 全量旧路径（内部已含
 * 离线/mock 容错），首页永不崩；广告位独立 getPlazaAds（一次拉取不随续页重复）。
 */
async function plazaFirstScreen(): Promise<PlazaPage> {
  try {
    return await getPlazaFeedPaged({ page: 1 });
  } catch {
    const feed = await getPlazaFeed();
    return { items: feed.posts, totalItems: feed.posts.length, page: 1, totalPages: 1, paged: false, remote: false };
  }
}

export default async function HomePage() {
  /* 并行取数，缩短首屏时间（规范 §09.1：优先优化首屏可见内容加载）。
   * getActiveAnnouncement（批次7 站点公告）容错设计：离线/无置顶公告/查询失败
   * 一律返回 null，绝不拖垮首页 Promise.all。 */
  const [plazaInitial, ads, forumInitial, orgs, announcement] = await Promise.all([
    plazaFirstScreen(),
    getPlazaAds(),
    forumFirstScreen(),
    getOrgs(),
    getActiveAnnouncement(),
  ]);

  return (
    <>
      <TopBar className="lm-v3-home-topbar">
        {/* 移动端顶栏右侧：搜索 + 消息（私信/通知合并）+ 个人中心。
            V3.1 指南：56px 顶栏放品牌、搜索、消息；底栏只有五个位（无「我的」），
            故移动端个人入口落在顶栏（桌面端由 TopNavActions 头像承担）。
            搜索只派事件给 HomeTabs（关键词状态只有一份），详见 HomeSearchEntry 头注。 */}
        <HomeSearchEntry />
        <MessagesBadge />
        <Link href="/me" className="lm-icon-btn lm-topbar__mobile-action" aria-label="个人中心">
          <IconUser size={22} aria-hidden />
        </Link>
      </TopBar>
      <HomeTabs
        plazaInitial={plazaInitial}
        ads={ads}
        forumInitial={forumInitial}
        orgs={orgs}
      >
        {announcement ? <AnnouncementBanner announcement={announcement} /> : null}
      </HomeTabs>
    </>
  );
}
