import { workspaceFiles } from "./workspace-scope.mjs";

// 产品联验范围按当前消费者判断。不能据此缩减 ci-impact 的验证计划或授权发布。
export const targets = ["web-cn", "web-global", "android-cn", "pwa-cn", "android-global", "community", "worker"];
const pages = ["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"];
const browser = ["web-cn", "web-global", "pwa-cn"];

const rules = [
  [/^src\/lib\/edition\/(?:product|capabilities)\.ts$/, targets, "完整产品与国内裁剪必须双端联验"],
  [/^src\/(?:lib\/modPartCover|features\/cabinet\/useCabinetKits)\.ts$|^src\/features\/(?:cabinet\/(?:JournalMedia|BatchEntry)|feed\/CommentReactions|kits\/KitSelector)\.tsx$/, pages, "共享页面和展示适配"],
  [/^packages\/ui\/(?:package\.json|Icons\.tsx|icons\/\w+\.tsx|(?:mobileGesture|useTouchPress|useDrawerMotion)\.ts)$/, pages, "图标与移动手势由两端共用"],
  [/^packages\/model-library\/(?:kitLooks|kitLookRanking|searchRank|discovery)\.ts$/, pages, "搜索与兴趣排序影响两端展示"],
  [/^services\/notification\/(?:androidPush|webPush)\.ts$/, targets, "推送通道由服务端投递"],
  [/^src\/lib\/(?:agent\/chat\/(?:request|catalog)|knowledge\/(?:citation-types|citations|citation-metadata|evidence|metrics|review-links|sources|types)|tools\/(?:color|paint|scale))\.ts$/, targets, "原站转接的知识与工具能力需要核对服务端和用户入口"],
  [/^scripts\/(?:gate\/(?:cdp-skeleton|probe-skeleton|results)|p2g-(?:eval-runner|formal-plan)|lib\/p2g-frozen)\.mjs$/, targets, "共享验收与评测工具保留全量检查"],
  [/^packages\/model-library\/(?:prices|tags|requests|search)\.ts$/, targets, "模型库报价、标签和补录申请沿用原站工具身份"],
  [/^packages\/(?:viewer-3d|model-library|mascot)\/package\.json$/, targets, "包清单改变镜像的安装与构建"],
  [/^packages\/viewer-3d\/(?:(?:realAssets|workbenchStore|labelBridge|partColors|parts)\.ts|(?:SceneFit|ViewportModeRig|glbScene|PartMesh)\.tsx)$/, [...pages, "worker"], "查看器复用加工资产和工作台状态"],
  [/^packages\/model-library\/kit(?:Catalog|Discovery|Matching|Product|Query|Recommendations|Text)\.ts$/, pages, "模型库检索、索引与推荐共用原站资料"],
  [/^packages\/mascot\/(?:kaomoji|level|memory|store|entry|progress|conversation)\.ts$/, targets, "小乐展示与对话权限覆盖两端"],
  [/^services\/ai\/(?:(?:tools|knowledge)\/[\w-]+|chat\/(?:catalog|citations|events|evidence|history|request|turn)|providers\/(?:deepseek|defaults|index|openai-compat|types|zhipu)|context|eval-budget|interpret|orchestrator|personal|prompts|provider-stats|registry|style)\.ts$/, targets, "小乐服务沿用原站鉴权和计费上限"],
  [/^src\/lib\/appVersion\.ts$/, pages, "安装清单和升级地址影响两站和安卓"],
  [/^(?:src\/lib\/server\/r2\.ts|services\/backend-global\/(?:media|backup)(?:\.compose\.yml|\.mjs))$/, targets, "存储及配对站运行时权限须联验"],
  [/^(?:services\/backend-global\/compose\.yml|scripts\/(?:deploy|lib\/edition-build|check-edition-compat)\.mjs)$/, targets, "双站构建参数与运行时分区共同核对"],
  [/^(?:packages\/(?:auth|cabinet|community|mod-parts)\/package\.json|src\/lib\/(?:formSchemas|server\/shared-entry)\.ts)$/, targets, "核心包导出与跨站接收端影响各端授权或构建"],
  [/^packages\/assembly\/(?:package\.json|sessions\.ts)$/, targets, "预拼装进度和虚拟收藏需核对登录归属及本地恢复"],
  [/^packages\/cabinet\/(?:filters|journal|offline|photo-upload|links|identity|repository|owner-record)\.ts$/, targets, "展柜读写、同步及媒体涉及可见性与账号归属"],
  [/^(?:packages\/mod-parts\/(?:jobs|sort|discovery|designers|availability|job-client|model-upload|links|authoring|catalog)|src\/lib\/modPartAvailability)\.ts$/, [...pages, "worker"], "改件发现、排序和可预览状态需核对加工服务"],
  [/^(?:services\/backend-global\/static\.caddy|scripts\/ops\/prepare-global-static\.mjs)$/, ["web-global", "android-global"], "国际网页与原生壳静态资源交付"],
  [/^(?:services\/(?:backend-cn|notification|ai)\/index\.(?:mjs|ts)|src\/lib\/agent\/chat\/usage\.ts)$/, targets, "后端启动、额度结算和通知投递保留完整验证"],
  [/^apps\/android-cn\//, ["android-cn", "android-global"], "安卓配置由正式壳与调试预览构建共用"],
  [/^apps\/pwa-cn\/manifest\.ts$/, browser, "两站安装清单沿用原网页路由"],
  [/^apps\/pwa-cn\/install\.ts$/, pages, "网页与安卓壳共享安装提示"],
  [/^(?:apps\/admin\/|packages\/(?:auth|api-client)\/|src\/lib\/timeoutSignal\.ts$)/, targets, "管理、账号或共享请求需完整核对"],
  [/^packages\/community\//, [...pages, "community"], "社区评论和私信跨端契约"],
  [/^(?:apps\/(?:(?:web|build)\.mjs|web-(?:cn|global)\/index\.mjs)$|packages\/model-library\/kit(?:Prices|MarketBars|Titles)\.ts$|src\/lib\/kit(?:Prices|MarketBars|Titles)\.ts$)/, pages, "共用构建及模型库价格、标题逻辑需两站联验"],
  [/^mobile\/android\/app\/src\/debug\/(?:assets\/legacy-cabinet\.js|java\/com\/lemo67\/app\/(?:LegacyProbe|CabinetArchive|NativeActivity|ShelfModel|NativeAccount|ShelfNetwork|ShelfRepository|ShelfSync)\.kt)$/, ["web-cn", "android-global"], "国际安卓预览使用国内账号及展柜，联验登录状态、按账号隔离的草稿与待同步队列"],
  [/^mobile\/android\/app\/src\/debug\/java\/com\/lemo67\/app\/InternationalCommunity\.kt$/, ["web-cn", "web-global", "android-global", "community"], "国际安卓预览经原站授权后交给外部浏览器"],
  [/^mobile\/android\/app\/src\/debug\//, ["android-global"], "国际安卓原生预览"],
  [/^mobile\/android\/app\/src\/release\//, ["android-cn", "android-global"], "正式安卓壳专用代码"],
  [/^scripts\/(?:product-impact|edition-inventory|lib\/(?:product-scope|product-build|media-plan))\.mjs$/, [], "本地检查工具不随产品发布，仍按 CI 规则验证"],
  [/^(?:mobile\/android\/app\/src\/main\/java\/.*\/(?:CabinetQueue|CabinetUpload|MainActivity|LemoPush|PushPolicy)\.java|src\/lib\/native(?:Cabinet|Push)\.ts)$/, ["web-cn", "web-global", "android-cn", "android-global"], "安卓桥接、离线队列或推送与双站网页共同验证"],
  [/^(?:src\/features\/cabinet\/(?:albumQueue|offlineAssets)\.ts|src\/features\/cabinet\/OfflineEditor\.tsx|src\/lib\/(?:cabinetPhotos|photoOssV4|photoCdn)\.ts)$/, pages, "展柜上传、离线重放与媒体读取需要跨端核对"],
  [/^(?:docs\/(?!help\/).+\.md|(?!(?:docs\/help|services\/knowledge\/fixtures)\/)(?:.*\/)?README\.md|(?:AGENTS|CLAUDE|CHANGELOG)\.md|\.github\/(?:pull_request_template|ISSUE_TEMPLATE\/[^/]+)\.md)$/, [], "说明文档不产生发布目标"],
  [/^tests\//, [], "测试文件按 CI 规则验证，无独立发布目标"],
  [/^(?:mobile\/|\.github\/workflows\/android-app\.yml$)/, ["android-cn", "android-global"], "安卓共享工程与打包工作流"],
  [/^(?:public\/(?:lemo-push\.js$|pwa\/)|src\/app\/manifest\.ts$)/, browser, "两站浏览器共用安装清单、离线资源和服务工作线程，原生壳跳过注册"],
  [/^src\/features\/pwa\//, pages, "安装提示与缓存界面由两站网页和安卓壳共同加载"],
  [/^(?:src\/features\/edition\/|src\/app\/community\/|src\/lib\/(?:api\/international\.ts$|edition\/))/, [...pages, "community"], "跨站授权与双站接口需核对两站及其客户端"],
  [/^(?:scripts\/(?:lib\/green-protocol|green-review)|services\/moderation\/green-(?:protocol|review))\.mjs$/,
    [...pages, "community"], "原站审核与各端投稿共用审核结果，保留审核协议联验"],
  [/^(?:worker|services\/model-worker)\//, ["worker"], "模型加工服务独立运行，交付前验证产物可被网页读取"],
  [/^(?:src\/app\/api\/mod-parts\/|src\/lib\/(?:api\/modparts\/|oss\.ts$))/, [...pages, "worker"], "改件上传、加工、分发链路共用文件标识与权限"],
  [/^(?:backend\/|docker-compose\.yml$|next\.config\.mjs$|Dockerfile$|package(?:-lock)?\.json$|src\/lib\/(?:api\/|config\.ts$|types\.ts$|pocketbase\.ts$)|src\/features\/(?:auth|admin)\/|src\/app\/(?:api|login|verify|admin|me\/privacy)\/)/, targets, "后端、公共配置或共享接口可能改变权限及数据契约"],
  [/^(?:src\/(?:app|components|features|styles)\/|public\/|docs\/help\/|services\/knowledge\/)/, pages, "两站共用网页与工具，双端安卓壳和国内 PWA 复用网页"],
];

// 输入应为仓库根相对路径。先拦截异常路径，避免 docs/../ 或 tests/../ 隐藏真实改动。
export function productScope(files) {
  const affected = new Set();
  const reasons = new Set();
  const unknown = new Set();
  for (const path of files) {
    const file = path.replaceAll("\\", "/");
    const invalid = /[\x00-\x1f:]|(?:^|\/)\.{0,2}(?:\/|$)/.test(file);
    if (workspaceFiles.has(file) && file.startsWith("packages/")) {
      for (const product of pages) affected.add(product);
      reasons.add("共用工作区实现由两站网页、国内安卓壳和 PWA 消费");
      continue;
    }
    const rule = !invalid && rules.find(([pattern]) => pattern.test(file));
    if (!rule) {
      unknown.add(file);
      continue;
    }
    const [, products, reason] = rule;
    for (const product of products) affected.add(product);
    reasons.add(reason);
  }
  if (unknown.size || !files.length) {
    for (const product of targets) affected.add(product);
    reasons.add(unknown.size ? "存在路径异常或尚未映射的改动，按全端核对" : "无可确认的差异，按全端核对");
  }
  return {
    targets: targets.filter(target => affected.has(target)),
    shared: affected.size > 1,
    unknown: [...unknown].sort(),
    reasons: [...reasons].sort(),
  };
}
