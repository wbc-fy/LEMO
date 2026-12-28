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

it("允许原站和关闭入口的国内版并行预演，只有配对后才报告开启入口", () => {
  for (const [edition, entry] of [["legacy", ""], ["cn", ""], ["cn", origin]]) {
    const { cn, intl } = configs(edition, entry);
    expect(checkProductBuild({ services: cn }, { services: intl })).toEqual({ ok: true, entryEnabled: !!entry });
  }
});

it("拒绝站点互换、入口不匹配、临时解析或构建变量串用，错误不带配置原文", () => {
  const cases: ((input: ReturnType<typeof configs>) => void)[] = [
    ({ cn }) => { cn.web.build.args.NEXT_PUBLIC_LEMO_EDITION = "legacy"; },
    ({ cn }) => { cn.pocketbase.environment.LEMO_COMMUNITY_ORIGIN = ""; },
    ({ cn }) => { cn.pocketbase.environment.LEMO_BRIDGE_SECRET = "x".repeat(32); },
    ({ cn }) => { cn.pocketbase.environment.LEMO_COMMUNITY_RIGHTS = "<未填写>"; },
    ({ cn }) => { cn.pocketbase.environment.APP_URL = origin; },
    ({ cn }) => { cn.web.build.args.NEXT_PUBLIC_LEMO_BACKEND = "mock"; },
    ({ cn }) => { cn.web.environment.PHOTO_PREFIX = "other"; },
    ({ cn }) => { cn.web.build.args.NEXT_PUBLIC_LEMO_DEMO_PASSWORD = "private"; },
    ({ intl }) => { intl.web.build.args.NEXT_PUBLIC_LEMO_OPERATOR = secret; },
    ({ intl }) => { intl.web.build.args.NEXT_PUBLIC_LEMO_OPERATOR = "other"; },
    ({ intl }) => { intl.web.build.args.NEXT_PUBLIC_PHOTO_UPLOAD = "0"; },
    ({ intl }) => { intl.community.ports[0].host_ip = "0.0.0.0"; },
    ({ intl }) => { Object.assign(intl.web, { extra_hosts: { "api.lemo67.com": "127.0.0.1" } }); },
    ({ intl }) => { Object.assign(intl.community.build, { args: { LEMO_BRIDGE_SECRET: secret } }); },
    ({ intl }) => { Object.assign(intl.web.build.args, { NEXT_PUBLIC_BRIDGE_KEY: "private" }); },
  ];
  for (const mutate of cases) {
    const input = configs();
    mutate(input);
    const inspect = () => checkProductBuild({ services: input.cn }, { services: input.intl });
    expect(inspect).toThrow(/[一-龥]/);
    expect(inspect).not.toThrow(/synthetic-only|private|lemo67|example.invalid|未填写/);
  }
  const { cn, intl } = configs("legacy", origin);
  expect(() => checkProductBuild({ services: cn }, { services: intl })).toThrow();
  expect(() => checkProductBuild({ services: intl }, { services: cn })).toThrow();
  expect(() => checkProductBuild({}, null)).toThrow();
});
