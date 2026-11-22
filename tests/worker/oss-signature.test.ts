/**
 * 两份 OSS V1 签名实现的一致性闸门（M1 审查 C5）
 *
 * 为什么会有两份：worker 是独立镜像、不装 Next 依赖，跨目录 import 会把前端运行时
 * 拖进来，所以 `src/lib/oss.ts`（签发路由用）与 `worker/transport-oss.mjs`（worker 用）
 * 各自实现了一遍 V1 签名，两边头注都立了"改签名口径两处一起改"的纪律。
 *
 * 纪律靠人记不住——这条测试把它变成会红的闸门：任一边改了 StringToSign 的拼接
 * （少一个 \n、Content-MD5 位放了值、host 进了签名、编码方式变了），签名就对不上。
 *
 * ⚠ 断言的是**签名字面量**，不是"能不能上传成功"：真桶验通归 e2e-oss.mjs 与
 *   上线前的云端探针，这里只管两份实现不分叉。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// vitest 没配 `@/` 别名（vitest.config.ts 只有 include/environment），与 tests/build 同款走相对路径
import { modGlbConfig } from "../../src/lib/config";
import { presignGet, presignPut, signUploadForm } from "../../src/lib/oss";

it("浏览器直传签名策略锁定键、字节数并禁止覆盖", () => {
  const ticket = signUploadForm(CREDS, KEY, "model/stl", 124);
  const policy = JSON.parse(Buffer.from(ticket.fields.policy, "base64").toString("utf8"));
  expect(policy.conditions).toEqual(expect.arrayContaining([
    { key: KEY }, { "Content-Type": "model/stl" }, { "x-oss-forbid-overwrite": "true" },
    ["content-length-range", 124, 124],
  ]));
});
// worker 侧那份（.mjs，allowJs=true 可直接 import）
import { makeOssTransport } from "../../worker/transport-oss.mjs";

const CREDS = {
  ak: "LTAIprobeAk",
  sk: "probe-secret-not-real",
  bucket: "lemo-mods-hb2",
  endpoint: "oss-cn-beijing.aliyuncs.com",
};
const KEY = "mod-parts/u_probe123/9f2c1a.glb";
/** transport-oss 内部把有效期写死成 600s；要让两边签出同一个串，唯一能对齐的就是它 */
const WORKER_EXPIRES = 600;

const queryOf = (url: string): Record<string, string> => Object.fromEntries(new URL(url).searchParams);
const baseOf = (url: string): string => url.split("?")[0];

/** 捕获 transport 实际请求的 URL（不发网络） */
async function captureUrl(run: () => Promise<unknown>): Promise<string> {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) => {
      seen.push(String(url));
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-length": "3" }),
        text: async () => "",
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as unknown as Response;
    })
  );
  await run();
  vi.unstubAllGlobals();
  if (seen.length !== 1) throw new Error("期望恰好一次 fetch，实得 " + seen.length);
  return seen[0];
}

describe("两份 V1 签名实现必须逐字一致", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 冻结时钟：两边的 Expires 都是 Date.now()/1000 + 有效期，不冻结就没有可比性
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("GET：签名、有效期、host+path 全同（这条是纯对齐，无需改配置）", async () => {
    const t = makeOssTransport(CREDS);
    const workerUrl = await captureUrl(() => t.get(KEY));
    const mine = presignGet(CREDS, KEY, WORKER_EXPIRES);
    expect(queryOf(workerUrl).Signature).toBe(queryOf(mine).Signature);
    expect(queryOf(workerUrl).Expires).toBe(queryOf(mine).Expires);
    expect(queryOf(workerUrl).OSSAccessKeyId).toBe(CREDS.ak);
    expect(baseOf(workerUrl)).toBe(baseOf(mine));
  });

  it("PUT：Content-Type 进签名串这件事两边一致", async () => {
    // 有效期是两份实现唯一的差异输入（路由 900s / worker 600s），临时对齐后比对，
    // afterEach 里 vi.restoreAllMocks 不管配置，所以显式还原
    const saved = modGlbConfig.putExpiresSec;
    modGlbConfig.putExpiresSec = WORKER_EXPIRES;
    try {
      const t = makeOssTransport(CREDS);
      const workerUrl = await captureUrl(() => t.put(KEY, new Uint8Array([1, 2, 3])));
      const mine = presignPut(CREDS, KEY, "model/gltf-binary");
      expect(queryOf(workerUrl).Signature).toBe(queryOf(mine.uploadUrl).Signature);
      expect(baseOf(workerUrl)).toBe(baseOf(mine.uploadUrl));
      // 签的是同一个 Content-Type：改任一边都会让签名对不上，这里把值也钉住
      expect(mine.contentType).toBe("model/gltf-binary");
    } finally {
      modGlbConfig.putExpiresSec = saved;
    }
  });

  it("HEAD 与 GET 同签名口径（体积闸门靠它，签错就是每件都 403）", async () => {
    const t = makeOssTransport(CREDS);
    const headUrl = await captureUrl(() => t.head(KEY));
    const getUrl = await captureUrl(() => t.get(KEY));
    expect(queryOf(headUrl).Signature).not.toBe(queryOf(getUrl).Signature); // VERB 进签名 ⇒ 必须不同
    expect(baseOf(headUrl)).toBe(baseOf(getUrl));
  });

  it("键里的路径分隔符不被编码，段内字符按 encodeURIComponent（两边同一套 encodeKey）", async () => {
    const t = makeOssTransport(CREDS);
    const workerUrl = await captureUrl(() => t.get(KEY));
    expect(baseOf(workerUrl)).toBe(`https://${CREDS.bucket}.${CREDS.endpoint}/${KEY}`);
    expect(baseOf(presignGet(CREDS, KEY, WORKER_EXPIRES))).toBe(baseOf(workerUrl));
  });
});
