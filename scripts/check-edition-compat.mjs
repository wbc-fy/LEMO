// 只从管道读取 compose config --format json。完整输出含服务端密钥，不回显、不存盘。
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

const api = "https://api.lemo67.com";
const hk = "https://lemo67.net";
function requireSetting(ok, name) {
  if (!ok) throw Error("双版配置不匹配，请检查 " + name);
}

export function mediaSettings(args) {
  const { NEXT_PUBLIC_ASSETS_BASE: models, NEXT_PUBLIC_PHOTO_CDN: photos, NEXT_PUBLIC_PHOTO_UPLOAD: upload } = args;
  requireSetting(/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9-]+)*$/.test(models), "NEXT_PUBLIC_ASSETS_BASE");
  requireSetting(/^https:\/\/[a-z0-9.-]+\/[a-z0-9-]+$/.test(photos), "NEXT_PUBLIC_PHOTO_CDN");
  requireSetting(upload === "1" || upload === "0", "NEXT_PUBLIC_PHOTO_UPLOAD");
  return { NEXT_PUBLIC_ASSETS_BASE: models, NEXT_PUBLIC_PHOTO_CDN: photos, NEXT_PUBLIC_PHOTO_UPLOAD: upload };
}

export function checkInternational(services, media) {
  const { web, community, pocketbase, worker } = services;
  const paired = !!pocketbase;
  const server = paired ? pocketbase : community;
  const internal = "http://pocketbase:8090";
  if (paired) {
    requireSetting(Object.keys(services).every(key => ["web", "pocketbase", "worker", "thumbnails"].includes(key)),
      "完整站不能混用独立社区或国内后台任务");
    requireSetting(web?.build?.dockerfile === "Dockerfile" && pocketbase.build?.dockerfile === "Dockerfile" &&
      !Object.keys(pocketbase.build.args ?? {}).length, "原站镜像入口");
    const env = pocketbase.environment;
    const runtime = web.environment;
    requireSetting(!!web.build.args?.NEXT_PUBLIC_TURNSTILE_SITEKEY?.trim() && !!runtime?.TURNSTILE_SECRET?.trim() &&
      env?.TURNSTILE_SECRET === runtime.TURNSTILE_SECRET, "完整站校验密钥");
    const r2 = /^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/;
    requireSetting(r2.test(runtime.R2_ENDPOINT) && runtime.R2_MODS_BUCKET === "lemo-intl-mods" &&
      /^[a-f0-9]{32}$/.test(runtime.R2_MODS_AK) && /^[a-f0-9]{64}$/.test(runtime.R2_MODS_SK),
      "完整站改件 R2");
    const fields = ["R2_ENDPOINT", "R2_MODS_BUCKET", "R2_MODS_AK", "R2_MODS_SK"];
    requireSetting(!worker || fields.every(key => worker.environment?.[key] === runtime[key]), "加工服务存储归属");
    for (const service of [web, pocketbase, worker].filter(Boolean)) {
      requireSetting(!Object.entries(service.environment ?? {}).some(([key, value]) => value &&
        /^(?:OSS_MODS_|SMTP_|CF_|R2_MEDIA_|R2_BACKUP_|RCLONE_|R2_BUCKET$)/.test(key)), "完整站凭证隔离");
    }
    requireSetting(!fields.some(key => env[key]), "改件凭证不可传入账号服务");
    requireSetting(env?.LEMO_EDITION === "legacy" && env.LEMO_SHARED_ACCOUNT === "1" &&
      env.LEMO_SECURITY_STRICT === "1" && env.LEMO_ALLOW_DEMO === "0" && env.LEMO_RATE_LIMITS_ENABLED === "1" &&
      !env.LEMO_INTERNAL_ALLOW_OPEN && env.APP_URL === hk && web.environment?.LEMO_SECURITY_STRICT === "1",
      "完整站服务权限");
    const mounted = (service, source, target, readOnly = false) => service.volumes?.some(v =>
      v.type === "volume" && v.source === source && v.target === target && !!v.read_only === readOnly);
    requireSetting(pocketbase.volumes?.length === 2 && mounted(pocketbase, "global_data", "/pb/pb_data") &&
      mounted(pocketbase, "worker_auth", "/run/lemo-worker"), "完整站独立数据卷");
    const thumb = services.thumbnails;
    if (thumb) {
      const config = thumb.environment;
      requireSetting(web.build.args.NEXT_PUBLIC_LEMO_MEDIA === "1" && thumb.image === "lemo-global-web:latest" &&
        !thumb.ports?.length && thumb.volumes?.length === 2 && mounted(thumb, "global_media_state", "/media-state") &&
        web.volumes?.length === 1 && mounted(web, "global_media_state", "/media-state", true) &&
        config?.R2_MEDIA_BUCKET === "lemo-intl-media" && config.R2_MEDIA_PUBLIC_URL === "https://media.lemo67.net" &&
        config.R2_ENDPOINT === runtime.R2_ENDPOINT && config.R2_MEDIA_AK !== runtime.R2_MODS_AK &&
        /^[a-f0-9]{32}$/.test(config.R2_MEDIA_AK) && /^[a-f0-9]{64}$/.test(config.R2_MEDIA_SK) &&
        /^[a-f0-9]{32}$/.test(config.CF_ZONE_ID) && /^[\w-]{35,120}$/.test(config.CF_PURGE_TOKEN) &&
        Object.keys(config).every(k => /^(R2_ENDPOINT|R2_MEDIA_(BUCKET|PUBLIC_URL|AK|SK)|CF_(ZONE_ID|PURGE_TOKEN))$/.test(k)),
        "公开缩略图权限隔离");
    } else requireSetting(!web.volumes?.length && !web.build.args.NEXT_PUBLIC_LEMO_MEDIA, "完整站独立数据卷");
    requireSetting(!worker || (worker.build?.dockerfile === "worker/Dockerfile" &&
      worker.environment?.LEMO_PB_SERVER_URL === internal && !worker.ports?.length &&
      worker.read_only === true && !Object.keys(worker.build.args ?? {}).length &&
      worker.volumes?.length === 1 && mounted(worker, "worker_auth", "/run/lemo-worker", true)), "加工服务归属");
  }
  const expected = {
    ...mediaSettings(media),
    NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: hk, NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
    ...(paired ? {
      NEXT_PUBLIC_LEMO_EDITION: "legacy", NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1",
      NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo67.net", NEXT_PUBLIC_LEMO_TOOL_PB_URL: api,
      NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN: "https://lemo67.com",
    } : { NEXT_PUBLIC_LEMO_EDITION: "international", NEXT_PUBLIC_POCKETBASE_URL: api }),
  };
  const args = web?.build?.args;
  for (const [name, value] of Object.entries(expected)) requireSetting(args?.[name] === value, name);
  const prefix = args.NEXT_PUBLIC_ASSET_PREFIX;
  requireSetting(prefix === undefined || prefix === "" || (paired && prefix === "https://static.lemo67.net"),
    "国际站静态资源前缀");
  requireSetting(!Object.keys(args).some(k => !k.startsWith("NEXT_PUBLIC_") || /SECRET|PASSWORD|TOKEN/.test(k)),
    "国际站网页构建参数中存在非公开项");
  requireSetting(web.environment?.LEMO_PB_SERVER_URL === (paired ? internal : api) && web.environment?.APP_URL === hk,
    "国际站网页地址");
  const env = server?.environment;
  if (!paired) requireSetting((env?.LEMO_SHARED_ACCOUNT ?? "0") === "0" &&
    (args.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT ?? "0") === "0", "旧社区入口不能启用配对");
  requireSetting((paired || env?.WEB_ORIGIN === "https://lemo67.com") && env.LEMO_COMMUNITY_ORIGIN === hk &&
    env.LEMO_PB_ORIGIN === api, "社区签发地址");
  requireSetting(env.LEMO_BRIDGE_SECRET?.length >= 32 && env.LEMO_BRIDGE_SECRET.length <= 256, "社区桥接密钥长度");
  for (const [service, port, target] of [[web, "8788", 3000], [server, "8787", paired ? 8090 : 8787]]) {
    requireSetting(!service.network_mode && !Object.entries(service.extra_hosts ?? {}).some(([key, value]) =>
      /^(api\.)?lemo67\.(com|net)(?:[:=]|$)/i.test(key) || /^(api\.)?lemo67\.(com|net)[:=]/i.test(value)),
    "extra_hosts 临时解析");
    const binding = service.ports?.[0];
    requireSetting(service.ports?.length === 1 && binding.host_ip === "127.0.0.1" &&
      binding.published === port && binding.target === target, "回环监听和反代端口");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { services } = JSON.parse(readFileSync(0, "utf8"));
    if (process.argv[2] === "--media") {
      const args = mediaSettings(services.web.build.args);
      requireSetting(new URL(args.NEXT_PUBLIC_PHOTO_CDN).pathname === "/" + services.web.environment.PHOTO_PREFIX,
        "PHOTO_PREFIX");
      for (const [key, value] of Object.entries(args)) console.log(key + "=" + value);
    } else if (process.argv[2] === "--check" && process.argv[3]) {
      checkInternational(services, parseEnv(readFileSync(process.argv[3], "utf8")));
      console.log("双版构建参数匹配。仍须核验镜像、OSS 跨域、CDN 与真实登录。");
    } else throw Error();
  } catch (error) {
    // JSON 解析失败时 Node 的错误可能包含输入片段。
    console.error(error.message.startsWith("双版配置不匹配") ? error.message :
      "检查失败。请将 Compose JSON 通过管道传入，并指定 --media 或 --check 国内公开配置文件。");
    process.exitCode = 1;
  }
}
