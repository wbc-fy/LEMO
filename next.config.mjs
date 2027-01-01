if (process.env.NEXT_PUBLIC_LEMO_EDITION === "international") {
  throw new Error("独立社区构建已移除。请使用 web-global 配对构建。");
}

/**
 * Next.js 全局配置
 * 文档依据：《LEMO UI/UX 前端设计规范 V1.0》§10 前端工程落地约定
 */
import { webForEdition, verifyPairedTarget } from "./apps/web.mjs";
import { randomUUID } from "node:crypto";

verifyPairedTarget(process.env);

// 同一次构建的浏览器代码、静态版本接口和展柜文档共用一个版本。
const webBuild = process.env.LEMO_WEB_BUILD ||= randomUUID();

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 严格模式：开发期自动检测副作用与不安全生命周期，提升鲁棒性
  reactStrictMode: true,
  env: { NEXT_PUBLIC_LEMO_WEB_BUILD: webBuild },
  async headers() {
    const rules = ["/web-version", "/lemo-push.js"].map(source => ({
      source, headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }));
    const origin = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
    const local = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "") &&
      /^http:\/\/localhost:\d+$/.test(origin ?? "");
    if (webForEdition(process.env.NEXT_PUBLIC_LEMO_EDITION)?.servesSharedApi && (origin === "https://lemo67.net" || local)) {
      // 仅开放原有网页使用的路由。无跨站 Cookie，接口仍逐个核验显式凭证。
      const shared = ["agent/chat", "agent/history", "agent/state", "cabinet/photos", "admin/automation",
        "mod-parts/play-url", "mod-parts/job-status", "mod-parts/upload-ticket", "model-sync", "model-sync/admin",
        "kit-titles", "kit-tags", "kit-previews", "kit-releases", "search/kits", "search/discover", "kits/trends", "kits/similar", "push/deliver"];
      for (const path of shared) rules.push({ source: "/api/" + path, headers: [
        { key: "Access-Control-Allow-Origin", value: origin },
        { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
        { key: "Access-Control-Allow-Headers", value: "Authorization, Content-Type, X-Lemo-Sync, X-Lemo-Automation" },
      ] });
    }
    return rules;
  },
  // 生产响应压缩（Next 默认即 true）：首屏 HTML 实测 145KB → 18.6KB（gzip）。
  // 显式写出来是为了让「压缩是否生效」成为可审计的配置事实，而不是隐含默认值。
  compress: true,
  // 不暴露 X-Powered-By（安全顺手项，无性能副作用）
  poweredByHeader: false,
  // B 案（11-16 王睿拍）：_next/static 上 CDN。独立新键 NEXT_PUBLIC_ASSET_PREFIX
  // （不复用 NEXT_PUBLIC_ASSETS_BASE——那是模型 GLB 的 CDN 基址且服务器已有值，
  // 复用会让 static 前缀在 CDN 规则就绪前被误启用）。服务器 .env 未设 = 空 = 同源现状；
  // 控制台 /_next/static 回源规则就绪 + .env 设值 + 发版，三步齐才生效。
  assetPrefix: (process.env.NEXT_PUBLIC_ASSET_PREFIX ?? "").replace(/\/+$/, "") || undefined,
  // three 生态包含 ESM/CJS 混合产物，交由 Next 统一转译（M2：R3F 3D 视口）
  transpilePackages: [
    "@lemo/api-client", "@lemo/assembly", "@lemo/auth", "@lemo/cabinet",
    "@lemo/community", "@lemo/mascot", "@lemo/mod-parts",
    "@lemo/model-library", "@lemo/ui", "@lemo/viewer-3d",
    "three", "@react-three/fiber", "@react-three/drei", "three-stdlib",
  ],
  // 浏览器 E2E（tests/e2e/run.mjs）用独立构建目录：生产/普通验证的 .next 不被 E2E
  // 的内联地址污染，E2E 也不会复用普通构建。未设该 env 时行为完全不变（.next）。
  distDir: process.env.LEMO_E2E_DIST_DIR || ".next",
  // 批次5⑦：产出 .next/standalone 自包含运行包（仅含用到的 node_modules 子集），
  // Docker 运行层直接 COPY 即跑（node server.js），镜像体积大幅下降；
  // 本地 next dev / next start 行为不变
  output: "standalone",
};

export default nextConfig;
