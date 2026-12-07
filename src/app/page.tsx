/**
 * 首页（一级入口 1/5）
 * 结构（向小红书看齐）：顶部 56px 头部（标识/通知）+ 居中标签
 * 发现 / 论坛 / 官方 —— 首屏服务端只取「发现」与站点公告；论坛/官方在用户
 * 第一次点开该频道时才由客户端取数并挂载（2026-12-07 首屏性能批）。
 */
import TopBar from "@/components/ui/TopBar";
import AnnouncementBanner from "@/features/feed/AnnouncementBanner";
import HomeSearchEntry from "@/features/feed/HomeSearchEntry";
import HomeTabs from "@/features/feed/HomeTabs";
import MessagesBadge from "@/features/messages/MessagesBadge";
import { getActiveAnnouncement } from "@/lib/api/admin/announcements";
import { getPlazaAds, getPlazaFeed, getPlazaFeedPaged, type PlazaPage } from "@/lib/api/posts/queries";
import { featureFlags } from "@/lib/config";
import type { AdSlot } from "@/lib/types";

export const metadata = { title: "首页" };

/** ISR 60s（2026-11-14 王睿报正式端首屏卡 2s 排查后拍 A 案）：2C2G 慢核上动态 RSC
 *  每请求现渲染 0.3–0.5s，缓存后 TTFB 毫秒级；新帖/新板块最多迟 60s 可见。 */
export const revalidate = 60;

/**
 * 广场首屏（批次13③：getPlazaFeedPaged 第 1 页 × 无关键词，PlazaFeedLoader 消费）。
 * 真分页查询失败 → getPlazaFeed 全量旧路径（内部已含离线/mock 容错），首页永不崩；
 * paged=false 时 loader 不渲染「加载更多」，chip 切换仍会重试真分页。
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
  /* 首屏只并行取「必须可见」的三样：广场第 1 页、站点公告、以及仅在
     广告开关打开时才需要的广告位（flag 关闭时连查询都不发——旧实现无条件
     getPlazaAds 后 HomeTabs 又因 flag=false 永不渲染，纯白等）。
     论坛与官方列表已下沉到频道首次挂载（ForumFeedLoader / OfficialOrgsPanel），
     不再阻塞首屏 RSC，也不再进首屏 HTML/RSC payload。
     这些是 ISR 缓存页：数据成本主要落在每 60s 的一次重验证上；少三条查询
     减轻重验证工作量，但**不把它当成用户可见 TTFB 的收益**——实测重验证
     在 Next 15 下先回 STALE 再后台刷新，用户侧 TTFB 本来就不是毫秒级瓶颈。 */
  const [plazaInitial, announcement, ads] = await Promise.all([
    plazaFirstScreen(),
    getActiveAnnouncement(),
    featureFlags.plazaAds ? getPlazaAds() : Promise.resolve([] as AdSlot[]),
  ]);

  return (
    <>
      <TopBar>
        {/* 移动端顶栏右侧：搜索（原 ✉ 位置）+ 消息中心（私信/通知合并）
            2026-12-01 用户令：搜索从渠道条右上角挪到这里；✉ 与 🔔 合成一枚，
            内部再分「私信 / 通知」。桌面端搜索在顶栏中栏、消息入口由 CSS 隐藏。 */}
        <HomeSearchEntry />
        <MessagesBadge />
      </TopBar>
      {/* 站点公告横幅（批次7）：/admin 发布的最新置顶公告，可关闭+本机记忆。
          外层限宽容器与内容区对齐；无公告时整块不渲染（RSC 判定，零客户端成本） */}
      {announcement ? (
        <div className="lm-page" style={{ paddingTop: 10, paddingBottom: 0 }}>
          <AnnouncementBanner announcement={announcement} />
        </div>
      ) : null}
      {/* 渠道条全宽吸顶 + 内容区限宽，均由 HomeTabs 内部管理；
          论坛/官方面板由 HomeTabs 首次点开时动态挂载（代码与数据都不进首屏） */}
      <HomeTabs plazaInitial={plazaInitial} ads={ads} />
    </>
  );
}
