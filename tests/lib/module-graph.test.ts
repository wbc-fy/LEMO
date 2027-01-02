// @vitest-environment node
import { expect, it } from "vitest";
import { checkModuleEdge } from "../../scripts/lib/model-dependents.mjs";

const paths = { "@lemo/ui/Icons": ["packages/ui/Icons.tsx"] };

it.each([
  ["src/features/kits/Card.tsx", "../modparts/KitMarket", "src/features/modparts/KitMarket.tsx", "跨业务"],
  ["src/features/cabinet/Card.tsx", "../kits/Library", "src/features/kits/Library.tsx", "跨业务"],
  ["src/features/kits/Card.tsx", "../cabinet/AddItemSheet", "src/features/cabinet/AddItemSheet.tsx", "跨业务"],
  ["src/app/page.tsx", "../../apps/web-cn/index.mjs", "apps/web-cn/index.mjs", "发行入口"],
  ["src/app/page.tsx", "../../packages/ui/Icons", "packages/ui/Icons.tsx", "经包名"],
  ["src/app/page.tsx", "@lemo/ui/icons/base", "packages/ui/icons/base.tsx", "未公开"],
  ["services/notification/webPush.ts", "@/lib/config", "src/lib/config.ts", "反向依赖"],
  ["services/ai/chat/history.ts", "../../../apps/admin/api", "apps/admin/api/index.ts", "反向依赖"],
  ["services/model-worker/index.mjs", "../../worker/index.mjs", "worker/index.mjs", "反向依赖"],
  ["apps/admin/AdminHome.tsx", "@/lib/config", "src/lib/config.ts", "由 host"],
  ["src/features/feed/Feed.tsx", "../../../services/notification", "services/notification/index.ts", "服务端路由"],
])("拒绝越界依赖 %s → %s", (file, name, target, reason) => {
  expect(() => checkModuleEdge(file, name, target, paths)).toThrow(reason);
});

it("允许正式包入口、管理宿主和独立安装的加工依赖", () => {
  checkModuleEdge("src/features/kits/KitActions.tsx", "../cabinet/AddItemSheet", "src/features/cabinet/AddItemSheet.tsx", paths, true);
  checkModuleEdge("src/app/page.tsx", "@lemo/ui/Icons", "packages/ui/Icons.tsx", paths);
  checkModuleEdge("apps/admin/host/media.ts", "@/lib/config", "src/lib/config.ts", paths);
  checkModuleEdge("services/model-worker/process.mjs", "../../worker/codecs.mjs", "worker/codecs.mjs", paths);
});
