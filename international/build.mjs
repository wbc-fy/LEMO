// 独立构建只复用样式、通用控件和工具。不得把主站 Next 应用、账号 SDK 或环境文件打包过来。
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { build, normalizePath } from "vite";

const entry = fileURLToPath(import.meta.url);
const base = dirname(entry);
const web = resolve(base, "web");

export async function buildCommunityWeb(testOrigin) {
  if (testOrigin !== undefined && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(testOrigin))
    throw Error("测试构建仅允许编排器的国内站回环地址");
  const outDir = resolve(base, testOrigin ? ".e2e-public" : "public");
  await build({
    configFile: false, envDir: false, publicDir: false, root: web,
    // 关闭宿主环境的 VITE_* 自动注入。只编入固定的国内站返回地址。
    envPrefix: "__LEMO_PUBLIC_NONE__",
    define: { __LEMO_DOMESTIC_ORIGIN__: JSON.stringify(testOrigin ?? "https://lemo67.com") },
    resolve: { alias: [
      // 共用确认框需要当前账号和手机绑定入口，国际站只提供社区编号与国内验证提示。
      { find: /^@\/lib\/pocketbase$/, replacement: normalizePath(resolve(web, "session.ts")) },
      { find: /^@\/features\/auth\/SmsVerification$/, replacement: normalizePath(resolve(web, "dialogRuntime.tsx")) },
      { find: "@", replacement: normalizePath(resolve(base, "../src")) },
    ] },
    oxc: { jsx: { runtime: "automatic" } },
    build: {
      outDir, emptyOutDir: true, assetsInlineLimit: 0, sourcemap: false, target: "es2020",
      rolldownOptions: {
        onwarn(warning, warn) {
          // 独立页面全部在浏览器渲染，复用控件中的 Next 客户端标记没有额外作用。
          if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
          warn(warning);
        },
      },
    },
    plugins: [{
      name: "lemo-community-boundary",
      generateBundle(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== "chunk") continue;
          for (const id of Object.keys(file.modules)) {
            if (/\/(?:node_modules\/(?:next|pocketbase)\/|src\/(?:app\/|features\/|lib\/(?:pocketbase|api\/)))/.test(normalizePath(id)))
              this.error("独立站不允许依赖国内应用模块 " + id);
          }
        }
      },
    }],
  });
  return outDir;
}

if (process.argv[1] && resolve(process.argv[1]) === entry) await buildCommunityWeb();
