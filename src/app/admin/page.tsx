/**
 * 运营后台（批次7，路由 /admin）—— 中文可视化管理面板，替代 PB 自带 /_/ 的日常运营操作。
 * 瘦 RSC 壳（notifications/page.tsx 范式）：布局归本页，一切状态与取数归 AdminLoader。
 *
 * 准入：站内账号 isAdmin 标记（服务端权威探针在 AdminLoader 内，本壳不做判断——
 * RSC 读不到客户端会话）。低频深度设置（SMTP 测试/备份/超管改密/删号）仍留 /_/。
 * 底部导航隐藏：config.fullscreenRoutePrefixes 已含 "/admin"。
 */
import TopBar from "@/components/ui/TopBar";
import AdminLoader from "@/features/admin/AdminLoader";

export const metadata = { title: "运营后台" };

export default function AdminPage() {
  return (
    <>
      <TopBar title="运营后台" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 960 }}>
        <AdminLoader />
      </div>
    </>
  );
}
