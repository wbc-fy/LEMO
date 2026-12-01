/**
 * 我的喜欢（路由 /me/likes）
 * 本机赞过（❤）的笔记列表 —— 数据来自本地互动记录，向小红书"赞"列表看齐。
 */
import TopBar from "@/components/ui/TopBar";
import SavedPostList from "@/features/profile/SavedPostList";

export default function MyLikesPage() {
  return (
    <>
      <TopBar title="我的喜欢" showBack backHref="/me" />
      <div className="lm-page lm-v3-profile lm-v31-account-list">
        <SavedPostList kind="liked" />
      </div>
    </>
  );
}
