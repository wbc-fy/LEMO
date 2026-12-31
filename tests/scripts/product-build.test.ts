import { expect, it } from "vitest";
import { checkProductBuild } from "../../scripts/lib/product-build.mjs";

const origin = "https://lemo67.net";
const api = "https://api.lemo67.com";
const secret = "synthetic-only-".repeat(3);

function configs(edition = "cn", entry = origin) {
  const args = {
    NEXT_PUBLIC_ASSETS_BASE: "https://assets.example.invalid",
    NEXT_PUBLIC_PHOTO_CDN: "https://photos.example.invalid/gallery",
    NEXT_PUBLIC_PHOTO_UPLOAD: "1",
    NEXT_PUBLIC_LEMO_OPERATOR: "示例运营方",
    NEXT_PUBLIC_POCKETBASE_URL: api,
  };
  const binding = (published: string, target: number) => [{ host_ip: "127.0.0.1", published, target }];
  const cn = {
    web: {
      build: { args: { ...args, NEXT_PUBLIC_LEMO_EDITION: edition, NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: entry,
        NEXT_PUBLIC_LEMO_BACKEND: "auto", NEXT_PUBLIC_LEMO_DEMO_PASSWORD: "" } },
      environment: { PHOTO_PREFIX: "gallery" },
    },
    pocketbase: { environment: {
      LEMO_EDITION: edition, LEMO_COMMUNITY_ORIGIN: entry, APP_URL: "https://lemo67.com",
      LEMO_BRIDGE_SECRET: entry ? secret : "",
      LEMO_COMMUNITY_RECIPIENT: "示例接收方", LEMO_COMMUNITY_REGION: "示例地区",
      LEMO_COMMUNITY_CONTACT: "contact@example.invalid", LEMO_COMMUNITY_RIGHTS: "示例渠道",
      LEMO_COMMUNITY_VERSION: entry ? "v1" : "",
    } },
  };
  const intl = {
    web: {
      build: { args: { ...args, NEXT_PUBLIC_LEMO_EDITION: "international",
        NEXT_PUBLIC_LEMO_BACKEND: "pocketbase", NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: origin } },
      environment: { LEMO_PB_SERVER_URL: api, APP_URL: origin },
      ports: binding("8788", 3000),
    },
    community: {
      build: {},
      environment: { WEB_ORIGIN: "https://lemo67.com", LEMO_COMMUNITY_ORIGIN: origin,
        LEMO_PB_ORIGIN: api, LEMO_BRIDGE_SECRET: secret },
      ports: binding("8787", 8787),
    },
  };
  return { cn, intl };
}

it("所有国内版本均拒绝旧社区编排", () => {
  for (const [edition, entry] of [["legacy", ""], ["cn", ""], ["cn", origin]]) {
    const { cn, intl } = configs(edition, entry);
    expect(() => checkProductBuild({ services: cn }, { services: intl })).toThrow();
  }
});

it("拒绝站点互换、入口不匹配、临时解析或构建变量串用，错误不带配置原文", () => {
  const cases: ((input: ReturnType<typeof paired>) => void)[] = [
    ({ cn }) => { cn.services.web.build.args.NEXT_PUBLIC_LEMO_EDITION = "legacy"; },
    ({ cn }) => { cn.services.pocketbase.environment.LEMO_COMMUNITY_ORIGIN = ""; },
    ({ cn }) => { cn.services.pocketbase.environment.LEMO_BRIDGE_SECRET = "x".repeat(32); },
    ({ cn }) => { cn.services.pocketbase.environment.LEMO_COMMUNITY_RIGHTS = "<未填写>"; },
    ({ cn }) => { cn.services.pocketbase.environment.APP_URL = origin; },
    ({ cn }) => { cn.services.web.build.args.NEXT_PUBLIC_LEMO_BACKEND = "mock"; },
    ({ cn }) => { cn.services.web.environment.PHOTO_PREFIX = "other"; },
    ({ cn }) => { cn.services.web.build.args.NEXT_PUBLIC_LEMO_DEMO_PASSWORD = "private"; },
    ({ global }) => { global.services.web.build.args.NEXT_PUBLIC_LEMO_OPERATOR = secret; },
    ({ global }) => { global.services.web.build.args.NEXT_PUBLIC_LEMO_OPERATOR = "other"; },
    ({ global }) => { global.services.web.build.args.NEXT_PUBLIC_PHOTO_UPLOAD = "0"; },
    ({ global }) => { global.services.pocketbase.ports[0].host_ip = "0.0.0.0"; },
    ({ global }) => { Object.assign(global.services.web, { extra_hosts: { "api.lemo67.com": "127.0.0.1" } }); },
    ({ global }) => { Object.assign(global.services.pocketbase.build, { args: { LEMO_BRIDGE_SECRET: secret } }); },
    ({ global }) => { Object.assign(global.services.web.build.args, { NEXT_PUBLIC_BRIDGE_KEY: "private" }); },
  ];
  for (const mutate of cases) {
    const input = paired();
    mutate(input);
    const inspect = () => checkProductBuild(input.cn, input.global);
    expect(inspect).toThrow(/[一-龥]/);
    expect(inspect).not.toThrow(/synthetic-only|private|lemo67|example.invalid|未填写/);
  }
  const { cn, intl } = configs("legacy", origin);
  expect(() => checkProductBuild({ services: cn }, { services: intl })).toThrow();
  expect(() => checkProductBuild({ services: intl }, { services: cn })).toThrow();
  expect(() => checkProductBuild({}, null)).toThrow();
});

function paired() {
  const { cn, intl } = configs();
  const local = "http://pocketbase:8090";
  const models = {
    R2_ENDPOINT: "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com", R2_MODS_BUCKET: "lemo-intl-mods",
    R2_MODS_AK: "b".repeat(32), R2_MODS_SK: "c".repeat(64),
  };
  Object.assign(cn.web.build.args, { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1", NEXT_PUBLIC_LEMO_BACKEND: "pocketbase" });
  Object.assign(cn.pocketbase.environment, { LEMO_SHARED_ACCOUNT: "1" });
  const pocketbase = {
    build: { dockerfile: "Dockerfile" },
    environment: {
      APP_URL: origin, TURNSTILE_SECRET: secret+"turnstile", LEMO_SHARED_ACCOUNT: "1", LEMO_EDITION: "legacy", LEMO_SECURITY_STRICT: "1",
      LEMO_ALLOW_DEMO: "0", LEMO_RATE_LIMITS_ENABLED: "1",
      LEMO_COMMUNITY_ORIGIN: origin, LEMO_PB_ORIGIN: api, LEMO_BRIDGE_SECRET: secret,
    },
    ports: [{ ...intl.community.ports[0], target: 8090 }],
    volumes: [{ type: "volume", source: "global_data", target: "/pb/pb_data" },
      { type: "volume", source: "worker_auth", target: "/run/lemo-worker" }],
  };
  const web = {
    build: { dockerfile: "Dockerfile", args: { ...intl.web.build.args, NEXT_PUBLIC_TURNSTILE_SITEKEY: "sitekey", NEXT_PUBLIC_LEMO_EDITION: "legacy",
      NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1", NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN: "https://lemo67.com",
      NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo67.net", NEXT_PUBLIC_LEMO_TOOL_PB_URL: api } },
    environment: { ...models, TURNSTILE_SECRET: secret+"turnstile", APP_URL: origin, LEMO_PB_SERVER_URL: local, LEMO_SECURITY_STRICT: "1" },
    ports: intl.web.ports,
  };
  const worker = { build: { dockerfile: "worker/Dockerfile" }, environment: { ...models, LEMO_PB_SERVER_URL: local },
    read_only: true, volumes: [{ type: "volume", source: "worker_auth", target: "/run/lemo-worker", read_only: true }] };
  return {
    cn: { services: cn, volumes: { pb_data: { name: "cn_data" }, worker_auth: { name: "cn_worker" } } },
    global: { services: { web, pocketbase, worker },
      volumes: { global_data: { name: "hk_data" }, worker_auth: { name: "hk_worker" } } },
  };
}

it("原站配对检查工具与社区身份、共享媒体、数据卷及后台任务", () => {
  const { cn, global } = paired();
  expect(checkProductBuild(cn, global)).toEqual({ ok: true, entryEnabled: true });
  const { web, pocketbase } = global.services;
  expect(checkProductBuild(cn, { ...global, services: { web, pocketbase } })).toEqual({ ok: true, entryEnabled: true });
  const cases: ((input: ReturnType<typeof paired>) => void)[] = [
    i => { i.global.services.web.build.args.NEXT_PUBLIC_LEMO_EDITION = "international"; },
    i => { i.global.services.web.build.args.NEXT_PUBLIC_LEMO_TOOL_PB_URL = "https://api.lemo67.net"; },
    i => { i.global.services.web.build.args.NEXT_PUBLIC_POCKETBASE_URL = api; },
    i => { i.global.services.web.environment.LEMO_PB_SERVER_URL = api; },
    i => { i.global.services.pocketbase.ports[0].host_ip = "0.0.0.0"; },
    i => { i.global.services.pocketbase.environment.LEMO_ALLOW_DEMO = "1"; },
    i => { i.global.services.pocketbase.environment.LEMO_BRIDGE_SECRET = "x".repeat(35); },
    i => { i.global.services.pocketbase.environment.LEMO_SHARED_ACCOUNT = "0"; },
    i => { i.global.services.pocketbase.volumes[0].type = "bind"; },
    i => { i.global.services.worker.environment.LEMO_PB_SERVER_URL = api; },
    i => { i.global.services.worker.volumes[0].read_only = false; },
    i => { i.global.services.web.environment.TURNSTILE_SECRET = ""; },
    i => { i.global.services.web.build.args.NEXT_PUBLIC_TURNSTILE_SITEKEY = ""; },
    i => { i.global.services.web.environment.R2_ENDPOINT += ".example.invalid"; },
    i => { i.global.services.worker.environment.R2_MODS_BUCKET = "lemo-intl-backup"; },
    i => { i.global.services.web.environment.R2_MODS_SK = ""; },
    i => { i.global.services.web.environment.R2_MODS_AK = i.global.services.worker.environment.R2_MODS_AK = "short"; },
    i => { Object.assign(i.global.services.pocketbase.environment, { SMTP_HOST: "example.invalid" }); },
    i => { Object.assign(i.global.services.worker.environment, { OSS_MODS_AK: secret }); },
    i => { Object.assign(i.global.services.web.environment, { R2_BACKUP_SK: secret }); },
    i => { i.global.services.pocketbase.volumes[1].source = "cn_worker"; },
    i => { i.global.volumes.global_data.name = "cn_data"; },
    i => { i.global.volumes.worker_auth.name = "cn_worker"; },
    i => { Object.assign(i.global.services, { backup: {} }); },
    i => { Object.assign(i.global.services, { community: configs().intl.community }); },
    i => { Object.assign(i.cn.services.pocketbase.environment, { LEMO_SHARED_ACCOUNT: "0" }); },
    i => { Object.assign(i.cn.services.web.build.args, { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "0" }); },
    i => { i.global.services.web.build.args.NEXT_PUBLIC_LEMO_OPERATOR = secret; },
    i => { Object.assign(i.global.services.web.environment, { LEMO_BRIDGE_SECRET: secret }); },
  ];
  for (const mutate of cases) {
    const input = paired();
    mutate(input);
    const inspect = () => checkProductBuild(input.cn, input.global);
    expect(inspect).toThrow(/[一-龥]/);
    expect(inspect).not.toThrow(/synthetic-only|cn_worker|cn_data|lemo67|example.invalid/);
  }
});

it("公开缩略图仅使用独立媒体凭证，网页只读索引", () => {
  const { cn, global } = paired();
  const { web } = global.services;
  const state = { type: "volume", source: "global_media_state", target: "/media-state", read_only: true };
  Object.assign(web, { volumes: [state] });
  Object.assign(web.build.args, { NEXT_PUBLIC_LEMO_MEDIA: "1" });
  const config = {
    R2_MEDIA_BUCKET: "lemo-intl-media", R2_MEDIA_PUBLIC_URL: "https://media.lemo67.net",
    R2_MEDIA_AK: "d".repeat(32), R2_MEDIA_SK: "e".repeat(64), R2_ENDPOINT: web.environment.R2_ENDPOINT,
    CF_ZONE_ID: "f".repeat(32), CF_PURGE_TOKEN: "g".repeat(40),
  };
  Object.assign(global.services, { thumbnails: { image: "lemo-global-web:latest", environment: config,
    volumes: [{ ...state, read_only: false }, { type: "bind", target: "/app/media.mjs", read_only: true }] } });
  const check = () => checkProductBuild(cn, global);
  expect(check).not.toThrow();
  state.read_only = false;
  expect(check).toThrow();
  state.read_only = true;
  Object.assign(config, { R2_MODS_AK: "a".repeat(32) });
  expect(check).toThrow();
});

it("配对网页只允许同源或独立的国际静态域，不能把公开媒体桶当成脚本来源", () => {
  const { cn, global } = paired();
  const check = (origin: string) => {
    Object.assign(global.services.web.build.args, { NEXT_PUBLIC_ASSET_PREFIX: origin });
    return checkProductBuild(cn, global);
  };
  for (const prefix of ["", "https://static.lemo67.net"]) expect(check(prefix).ok).toBe(true);
  for (const prefix of ["https://static.lemo67.com", "https://media.lemo67.net", "http://static.lemo67.net",
    "https://static.lemo67.net@other.invalid", "https://static.lemo67.net/other"]) {
    expect(() => check(prefix)).toThrow();
  }
});
