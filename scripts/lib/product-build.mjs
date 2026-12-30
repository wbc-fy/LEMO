import { checkInternational, mediaSettings } from "../check-edition-compat.mjs";
import { webBuildSettings } from "./edition-build.mjs";

// 仅允许固定文案经命令行显示。底层异常可能包含未脱敏的配置片段。
export class ProductBuildError extends Error {}

function requireBuild(ok, message) {
  if (!ok) throw new ProductBuildError(message);
}

// 只接受当前 Dockerfile 声明的公开项。NEXT_PUBLIC_ 前缀本身不能证明内容可公开。
const shared = [
  "NEXT_PUBLIC_LEMO_EDITION", "NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN",
  "NEXT_PUBLIC_LEMO_BACKEND", "NEXT_PUBLIC_POCKETBASE_URL", "NEXT_PUBLIC_LEMO_OPERATOR",
  "NEXT_PUBLIC_ASSETS_BASE", "NEXT_PUBLIC_PHOTO_CDN", "NEXT_PUBLIC_PHOTO_UPLOAD",
  "NEXT_PUBLIC_ASSET_PREFIX",
];
const browser = [...shared, "NEXT_PUBLIC_TURNSTILE_SITEKEY", "NEXT_PUBLIC_LEMO_SHARED_ACCOUNT"];
const domestic = [...browser, "NEXT_PUBLIC_LEMO_DEMO_PASSWORD"];
const pairedWeb = [...browser, "NEXT_PUBLIC_LEMO_MEDIA", "NEXT_PUBLIC_LEMO_TOOL_PB_URL", "NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN"];

function publicArgs(web, allowed, keys) {
  const args = web?.build?.args;
  requireBuild(args && typeof args === "object" && !Array.isArray(args), "缺少网页构建参数");
  for (const [name, value] of Object.entries(args)) {
    requireBuild(allowed.includes(name) && typeof value === "string" && !/[\r\n]/.test(value),
      "网页构建包含未允许的参数或多行值");
    requireBuild(!keys.some(key => value.includes(key)), "网页构建参数含服务端桥接密钥");
  }
  requireBuild(!args.NEXT_PUBLIC_LEMO_DEMO_PASSWORD, "正式网页不得打包演示密码");
  return args;
}

// 两个输入都是 Compose 解析结果。仅在内存中比较，不能返回输入、错误原文或密钥摘要。
export function checkProductBuild(cn, international) {
  const web = cn?.services?.web;
  const pb = cn?.services?.pocketbase?.environment;
  const site = international?.services;
  const community = site?.community;
  const paired = !!site?.pocketbase;
  const backend = paired ? site.pocketbase : community;
  const secret = backend?.environment?.LEMO_BRIDGE_SECRET;
  requireBuild(pb && typeof secret === "string" && /^[!-~]{32,256}$/.test(secret) && !/[<>]/.test(secret),
    "国内账号服务或国际桥接配置不完整");
  const keys = [pb, web?.environment, backend.environment, site.web?.environment, site.worker?.environment, site.thumbnails?.environment]
    .flatMap(env => Object.entries(env ?? {}).filter(([name]) => /SECRET|PASSWORD|TOKEN|_KEY$|_(?:AK|SK)$|ACCESS_KEY_ID$|_SALT$/.test(name)))
    .map(([,value]) => value).filter(value => typeof value === "string" && value.length >= 16);
  const args = publicArgs(web, domestic, keys);
  const globalArgs = publicArgs(site.web, paired ? pairedWeb : shared, keys);
  requireBuild(!Object.keys(backend.build?.args ?? {}).length, "社区服务构建不应注入任何参数");
  const flag = paired ? "1" : "0";
  requireBuild((pb.LEMO_SHARED_ACCOUNT ?? "0") === flag && (args.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT ?? "0") === flag,
    "两端网页与账号服务须使用相同配对模式");
  if (paired) {
    requireBuild(args.NEXT_PUBLIC_LEMO_BACKEND === "pocketbase" && args.NEXT_PUBLIC_LEMO_EDITION === "cn" &&
      args.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN === "https://lemo67.net", "配对站须启用国内工具入口");
    const data = international.volumes?.global_data;
    const auth = international.volumes?.worker_auth;
    const domesticNames = Object.values(cn.volumes ?? {}).map(volume => volume?.name);
    requireBuild([data, auth].every(volume => volume?.name && !volume.external && !volume.driver_opts &&
      !domesticNames.includes(volume.name)) && data.name !== auth.name, "两站数据与加工凭证须独立存放");
    requireBuild(!site.web.environment?.LEMO_BRIDGE_SECRET && !web.environment?.LEMO_BRIDGE_SECRET,
      "网页服务不应接收桥接密钥");
  }
  requireBuild(pb.APP_URL === "https://lemo67.com" && args.NEXT_PUBLIC_POCKETBASE_URL === "https://api.lemo67.com" &&
    ["pocketbase", "auto"].includes(args.NEXT_PUBLIC_LEMO_BACKEND), "国内网页或账号服务地址不匹配");
  requireBuild((args.NEXT_PUBLIC_LEMO_OPERATOR ?? "") === (globalArgs.NEXT_PUBLIC_LEMO_OPERATOR ?? ""),
    "两站公开运营方配置不一致");

  const edition = args.NEXT_PUBLIC_LEMO_EDITION;
  const origin = args.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
  requireBuild(edition && typeof origin === "string" && pb.LEMO_EDITION === edition &&
    pb.LEMO_COMMUNITY_ORIGIN === origin, "国内网页与账号服务的版本或入口不一致");
  try {
    const normalized = webBuildSettings([`LEMO_EDITION=${edition}`, `LEMO_COMMUNITY_ORIGIN=${origin}`].join("\n"));
    requireBuild(normalized.NEXT_PUBLIC_LEMO_EDITION === edition &&
      normalized.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN === origin, "版本或入口含空白字符");
  } catch {
    throw new ProductBuildError("国内网页构建版本或入口无效");
  }
  const entryEnabled = origin !== "";
  if (entryEnabled) {
    requireBuild(edition === "cn" && pb.LEMO_BRIDGE_SECRET === secret, "启用入口时须使用国内版并配对桥接密钥");
    for (const field of ["RECIPIENT", "REGION", "CONTACT", "RIGHTS", "VERSION"]) {
      const value = pb["LEMO_COMMUNITY_" + field];
      requireBuild(typeof value === "string" && value.trim() && !value.includes("<") && value.length <= 500,
        "启用入口时须完整配置跨站告知");
    }
  }
  try {
    const media = mediaSettings(args);
    if (new URL(media.NEXT_PUBLIC_PHOTO_CDN).pathname !== "/" + web.environment?.PHOTO_PREFIX) throw Error();
    checkInternational(site, media);
  } catch {
    throw new ProductBuildError("请核对共享媒体、照片前缀、国际网页构建与社区反代配置");
  }
  return { ok: true, entryEnabled };
}
