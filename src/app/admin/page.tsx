/**
 * 运营后台（批次7，路由 /admin）—— 中文可视化管理面板，替代 PB 自带 /_/ 的日常运营操作。
 * 服务端只声明路由标题，AdminLoader 负责身份校验、顶栏与面板切换。
 *
 * 准入：站内账号 isAdmin 标记（服务端权威探针在 AdminLoader 内，本壳不做判断——
 * RSC 读不到客户端会话）。低频深度设置（SMTP 测试/备份/超管改密/删号）仍留 /_/。
 * 底部导航隐藏：config.fullscreenRoutePrefixes 已含 "/admin"。
 */
import AdminLoader from "../../../apps/admin/AdminLoader";

export const metadata = { title: "运营后台" };

export default function AdminPage() {
  return <AdminLoader />;
}
