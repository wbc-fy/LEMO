/**
 * 我的收藏（路由 /me/favorites）
 * 本机收藏（★）的笔记列表 —— 数据来自本地互动记录，向小红书"收藏"列表看齐。
 */
import TopBar from "@/components/ui/TopBar";
import SavedPostList from "@/features/profile/SavedPostList";

export default function MyFavoritesPage() {
  return (
    <>
      <TopBar title="我的收藏" showBack backHref="/me" />
      <div className="lm-page lm-v3-profile lm-v31-account-list">
        <SavedPostList kind="favorited" />
      </div>
    </>
  );
}
