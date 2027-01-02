import { workspaceFiles } from "./workspace-scope.mjs";

// 产品联验范围按当前消费者判断。不能据此缩减 ci-impact 的验证计划或授权发布。
const online = ["web-cn", "web-global", "android-cn", "pwa-cn", "android-global", "community", "worker"];
export const targets = [...online, "android-pocket"];
const pages = ["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"];
const browser = ["web-cn", "web-global", "pwa-cn"];

const rules = [
  [/^(?:mobile\/android\/app\/src\/androidTest\/java\/com\/lemo67\/app\/ShelfHandoffTest\.kt|tests\/pocketbase\/android-handoff\.mjs)$/, ["web-cn", "web-global", "android-global"], "旧库迁移演练覆盖双站委托身份和国际原生展柜"],
  [/^src\/lib\/kitReleaseSeed\.json$/, [...pages, "android-pocket"], "网页发行日历与两个原生入口共用离线型号目录"],
  [/^src\/(?:lib\/releaseProduct\.ts|app\/api\/kit-releases\/resolve\/route\.ts)$/, pages, "原生展柜经公开型号库解析入柜关联"],
  [/^mobile\/android\/pocket\//, ["android-pocket"], "随身版独立离线应用"],
  [/^mobile\/android\/shared\//, ["android-global", "android-pocket"], "国际原生与随身版共用控件、图片解码和离线型号"],
  [/^(?:mobile\/android\/(?:settings\.gradle|build\.gradle|gradle\.properties|variables\.gradle|gradle\/.*)|mobile\/(?:package(?:-lock)?\.json|scripts\/patch-sync\.mjs)|\.github\/workflows\/android-app\.yml)$/, ["android-cn", "android-global", "android-pocket"], "安卓根工程、依赖与构建工作流"],
  [/^mobile\/android\/app\/src\/international\//, ["android-global"], "国际正式原生入口"],
  [/^mobile\/android\/app\/src\/testDebug\//, ["web-cn", "web-global", "android-global"], "双站与国际原生展柜共享测试契约"],
  [/^scripts\/(?:ci-impact|lib\/(?:model-dependents|route-parity))\.mjs$/, [], "验证工具无独立发布目标"],
  [/^src\/lib\/(?:kitLooks|photoRank|searchDiscovery|siteDiscovery)\.server\.ts$/, pages, "型号检索与相似款排序共用公开特征"],
  [/^src\/lib\/agent\/session\.ts$/, online, "小乐对话和工具身份映射"],
  [/^src\/lib\/edition\/(?:product|capabilities)\.ts$/, online, "完整产品与国内裁剪必须双端联验"],
  [/^src\/(?:lib\/modPartCover|features\/cabinet\/useCabinetKits)\.ts$|^src\/features\/(?:cabinet\/(?:JournalMedia|BatchEntry)|feed\/CommentReactions|kits\/KitSelector)\.tsx$/, pages, "共享页面和展示适配"],
  [/^packages\/ui\/(?:package\.json|Icons\.tsx|icons\/\w+\.tsx|(?:mobileGesture|useTouchPress|useDrawerMotion)\.ts)$/, pages, "图标与移动手势由两端共用"],
  [/^packages\/model-library\/(?:kitLooks|kitLookRanking|searchRank|discovery)\.ts$/, pages, "搜索与兴趣排序影响两端展示"],
  [/^services\/notification\/(?:androidPush|webPush)\.ts$/, online, "推送通道由服务端投递"],
  [/^src\/lib\/(?:agent\/chat\/(?:request|catalog)|knowledge\/(?:citation-types|citations|citation-metadata|evidence|metrics|review-links|sources|types)|tools\/(?:color|paint|scale))\.ts$/, online, "原站转接的知识与工具能力需要核对服务端和用户入口"],
  [/^scripts\/(?:gate\/(?:cdp-skeleton|probe-skeleton|results)|p2g-(?:eval-runner|formal-plan)|lib\/p2g-frozen)\.mjs$/, online, "共享验收与评测工具保留全量检查"],
  [/^packages\/model-library\/(?:prices|tags|requests|search)\.ts$/, online, "模型库报价、标签和补录申请沿用原站工具身份"],
  [/^packages\/(?:viewer-3d|model-library|mascot)\/package\.json$/, online, "包清单改变镜像的安装与构建"],
  [/^packages\/viewer-3d\/(?:(?:realAssets|workbenchStore|labelBridge|partColors|parts)\.ts|(?:SceneFit|ViewportModeRig|glbScene|PartMesh)\.tsx)$/, [...pages, "worker"], "查看器复用加工资产和工作台状态"],
  [/^packages\/model-library\/kit(?:Catalog|Discovery|Matching|Product|Query|Recommendations|Text)\.ts$/, pages, "模型库检索、索引与推荐共用原站资料"],
  [/^packages\/mascot\/(?:kaomoji|level|memory|store|entry|progress|conversation)\.ts$/, online, "小乐展示与对话权限覆盖两端"],
  [/^services\/ai\/(?:(?:tools|knowledge)\/[\w-]+|chat\/(?:catalog|citations|events|evidence|history|request|turn)|providers\/(?:deepseek|defaults|index|openai-compat|types|zhipu)|context|eval-budget|interpret|orchestrator|personal|prompts|provider-stats|registry|style)\.ts$/, online, "小乐服务沿用原站鉴权和计费上限"],
  [/^src\/lib\/appVersion\.ts$/, pages, "安装清单和升级地址影响两站和安卓"],
  [/^(?:src\/lib\/server\/r2\.ts|services\/backend-global\/(?:media|backup)(?:\.compose\.yml|\.mjs))$/, online, "存储及配对站运行时权限须联验"],
  [/^(?:services\/backend-global\/compose\.yml|scripts\/(?:deploy|lib\/edition-build|check-edition-compat)\.mjs)$/, online, "双站构建参数与运行时分区共同核对"],
  [/^(?:packages\/(?:auth|cabinet|community|mod-parts)\/package\.json|src\/lib\/(?:formSchemas|server\/shared-entry)\.ts)$/, online, "核心包导出与跨站接收端影响各端授权或构建"],
  [/^packages\/assembly\/(?:package\.json|sessions\.ts)$/, online, "预拼装进度和虚拟收藏需核对登录归属及本地恢复"],
  [/^packages\/cabinet\/(?:filters|journal|offline|photo-upload|links|identity|repository|owner-record)\.ts$/, online, "展柜读写、同步及媒体涉及可见性与账号归属"],
  [/^(?:packages\/mod-parts\/(?:jobs|sort|discovery|designers|availability|job-client|model-upload|links|authoring|catalog)|src\/lib\/modPartAvailability)\.ts$/, [...pages, "worker"], "改件发现、排序和可预览状态需核对加工服务"],
  [/^(?:services\/backend-global\/static\.caddy|scripts\/ops\/prepare-global-static\.mjs)$/, ["web-global", "android-global"], "国际网页与原生壳静态资源交付"],
  [/^(?:services\/(?:backend-cn|notification|ai)\/index\.(?:mjs|ts)|src\/lib\/agent\/chat\/usage\.ts)$/, online, "后端启动、额度结算和通知投递保留完整验证"],
  [/^apps\/android-cn\//, ["android-cn", "android-global"], "两种安卓发行构建共用目标配置"],
  [/^apps\/pwa-cn\/manifest\.ts$/, browser, "两站安装清单沿用原网页路由"],
  [/^apps\/pwa-cn\/install\.ts$/, pages, "网页与安卓壳共享安装提示"],
  [/^(?:apps\/admin\/|packages\/(?:auth|api-client)\/|src\/lib\/timeoutSignal\.ts$)/, online, "管理、账号或共享请求需完整核对"],
  [/^packages\/community\//, [...pages, "community"], "社区评论和私信跨端契约"],
  [/^(?:apps\/(?:(?:web|build)\.mjs|web-(?:cn|global)\/index\.mjs)$|packages\/model-library\/kit(?:Prices|MarketBars|Titles)\.ts$|src\/lib\/kit(?:Prices|MarketBars|Titles)\.ts$)/, pages, "共用构建及模型库价格、标题逻辑需两站联验"],
  [/^mobile\/android\/app\/src\/debug\/(?:assets\/legacy-cabinet\.js|java\/com\/lemo67\/app\/(?:LegacyProbe|CabinetArchive|NativeActivity|LegacyHandoff|ShelfLegacyForms)\.kt)$/, ["web-cn", "web-global", "android-global"], "旧展柜盘点与迁移涉及原站账号和配对站会话"],
  [/^mobile\/android\/app\/src\/debug\/(?:java\/com\/lemo67\/app\/(?:ShelfModel|NativeAccount|ShelfNetwork|ShelfRepository|ShelfSync|ShelfLinks|ShelfMutations|ShelfRecovery|ShelfDatabase|ShelfImages|ShelfEditor|ShelfWakeJob)\.(?:kt|java))$/, ["web-cn", "android-global"], "国际安卓原生入口使用国内账号及展柜，联验登录状态、按账号隔离的草稿与待同步队列"],
  [/^mobile\/android\/app\/src\/debug\/java\/com\/lemo67\/app\/InternationalCommunity\.kt$/, ["web-cn", "web-global", "android-global", "community"], "国际安卓经原站授权后交给外部浏览器"],
  [/^mobile\/android\/app\/src\/debug\//, ["android-global"], "国际安卓原生功能"],
  [/^mobile\/android\/app\/src\/release\//, ["android-cn", "android-global"], "正式安卓壳专用代码"],
  [/^scripts\/(?:product-impact|edition-inventory|lib\/(?:product-scope|product-build|media-plan))\.mjs$/, [], "本地检查工具不随产品发布，仍按 CI 规则验证"],
  [/^(?:mobile\/android\/app\/src\/main\/java\/.*\/(?:CabinetQueue|CabinetUpload|MainActivity|LemoPush|PushPolicy)\.java|src\/lib\/native(?:Cabinet|Push)\.ts)$/, ["web-cn", "web-global", "android-cn", "android-global"], "安卓桥接、离线队列或推送与双站网页共同验证"],
  [/^(?:src\/features\/cabinet\/(?:albumQueue|offlineAssets)\.ts|src\/features\/cabinet\/OfflineEditor\.tsx|src\/lib\/(?:cabinetPhotos|photoOssV4|photoCdn)\.ts)$/, pages, "展柜上传、离线重放与媒体读取需要跨端核对"],
  [/^(?:docs\/(?!help\/).+\.md|(?!(?:docs\/help|services\/knowledge\/fixtures)\/)(?:.*\/)?README\.md|(?:AGENTS|CLAUDE|CHANGELOG)\.md|\.github\/(?:pull_request_template|ISSUE_TEMPLATE\/[^/]+)\.md)$/, [], "说明文档不产生发布目标"],
  [/^\.github\/workflows\/vertical\.yml$/, ["web-cn", "web-global", "android-global"], "跨端联验依赖双站身份和国际安卓模拟器"],
  [/^tests\//, [], "测试文件按 CI 规则验证，无独立发布目标"],
  [/^(?:mobile\/|\.github\/workflows\/android-app\.yml$)/, ["android-cn", "android-global"], "安卓共享工程与打包工作流"],
  [/^(?:public\/(?:lemo-push\.js$|pwa\/)|src\/app\/manifest\.ts$)/, browser, "两站浏览器共用安装清单、离线资源和服务工作线程，原生壳跳过注册"],
  [/^src\/features\/pwa\//, pages, "安装提示与缓存界面由两站网页和安卓壳共同加载"],
  [/^(?:src\/features\/edition\/|src\/app\/community\/|src\/lib\/(?:api\/international\.ts$|edition\/))/, [...pages, "community"], "跨站授权与双站接口需核对两站及其客户端"],
  [/^(?:scripts\/(?:lib\/green-protocol|green-review)|services\/moderation\/green-(?:protocol|review))\.mjs$/,
    [...pages, "community"], "原站审核与各端投稿共用审核结果，保留审核协议联验"],
  [/^(?:worker|services\/model-worker)\//, ["worker"], "模型加工服务独立运行，交付前验证产物可被网页读取"],
  [/^(?:src\/app\/api\/mod-parts\/|src\/lib\/(?:api\/modparts\/|oss\.ts$))/, [...pages, "worker"], "改件上传、加工、分发链路共用文件标识与权限"],
  [/^(?:backend\/|docker-compose\.yml$|next\.config\.mjs$|Dockerfile$|package(?:-lock)?\.json$|src\/lib\/(?:api\/|config\.ts$|types\.ts$|pocketbase\.ts$)|src\/features\/(?:auth|admin)\/|src\/app\/(?:api|login|verify|admin|me\/privacy)\/)/, online, "后端、公共配置或共享接口可能改变权限及数据契约"],
  [/^(?:src\/(?:app|components|features|styles)\/|public\/|docs\/help\/|services\/knowledge\/)/, pages, "两站共用网页与工具，国内安卓壳与 PWA 复用网页，国际安卓联验浏览器入口"],
  [/^src\/lib\/(?:kitData\/|kitTags\/|kit(?:Art|Catalog|Demand|Discovery|Exposure|Index|Lines|LookRanking|Market|Matching|Pinyin|Previews|Product|Query|Recommendations|References|Releases|Rights|Text|Trends|Watch)(?:\.server)?\.ts$|kit(?:CatalogNotes|Names|ProductNotes|SearchTerms)\.json$|kitOfficials\.mjs$)/, pages, "公开目录、选型与产品线由网页和国际原生解析接口共用"],
  [/^src\/lib\/(?:brandCategories|cabinetAddIntent|cabinetPage|cabinetPicks|collectionTags|cardPhoto|coverBatch|discovery|discoveryTags|experience|explore|externalUrl|image|keyboard|listCover|liveCovers|makerCovers|makerRelease|modPartFits|navSection|noteCovers|partTarget|postCoverPath|publicKitCovers|restoreListScroll|searchHistory|searchIntent|searchPrivacy|searchRank|searchTerms|shopLinks|useDebouncedValue|useDraftForm|useKeyboardInset)\.ts$/, pages, "网页展柜、模型库、检索与交互"],
  [/^src\/lib\/(?:(?:catalogNote|liveNotes|modelSnapshot)\.server\.ts|(?:catalogRegistry|domesticSources|liveSource|modelBrands|releasedBrands|reviewedEditions|visualSignature)\.mjs|(?:kotobukiyaLines|modelBriefs|weiboAccounts)\.json|modelSync\.ts)$/, pages, "型号数据与公开资料同步"],
  [/^src\/lib\/(?:communityLinks|forumProjection|growth|interactions|siteTags)\.ts$/, [...pages, "community"], "社区入口、互动与站点标签"],
  [/^src\/lib\/(?:modDelivery\.ts|modparts\/license\.ts)$/, [...pages, "worker"], "改件交付与授权"],
  [/^(?:src\/instrumentation\.ts|src\/lib\/(?:server\/rateLimit|devicePush|diagnostics|edition|isolatedRealtime|network|phoneGate|profileRegion|requestGate|schemas|utils)\.ts)$/, online, "跨产品运行时、权限与数据契约"],
  [/^(?:services\/rerank\/|src\/lib\/(?:knowledge|agent)\/)/, online, "小乐、知识检索及工具调用"],
  [/^src\/lib\/mock\//, pages, "演示数据和页面行为联验"],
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
    // 随身原生精简版的 Gradle sourceSet 直接编译这些文件，保留原消费者。
    if (!invalid && (/^mobile\/android\/app\/src\/debug\/java\/com\/lemo67\/app\/(?:Shelf(?!Integrations\.kt$)\w*\.kt|ShelfDatabase\.java|(?:SignIn|NativeAccount|BackgroundGuide)\.kt)$/.test(file) ||
        file === "src/features/cabinet/coverPresets.json")) {
      affected.add("android-pocket");
      reasons.add("随身原生版复用展柜源文件和离线资源，需核对独立入口");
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
