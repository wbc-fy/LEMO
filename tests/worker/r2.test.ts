// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { makeModelTransport } from "../../services/model-worker/transport-private.mjs";
import { resolveWorkerLimits } from "../../services/model-worker/limits.mjs";
import { runOnce } from "../../services/model-worker/index.mjs";

const env = {
  R2_ENDPOINT: "https://" + "1".repeat(32) + ".r2.cloudflarestorage.com",
  R2_MODS_BUCKET: "lemo-intl-mods", R2_MODS_AK: "2".repeat(32), R2_MODS_SK: "3".repeat(64),
};
const oss = { ak:"local", sk:"local", bucket:"test", endpoint:"test.invalid" };
const source = "mod-parts/test/ticket-123.glb";
const output = source.replace(".glb", ".processed.v1-lease.glb");
const etag = "a".repeat(32);
const payload = new Uint8Array([1, 2, 3, 4]);
const headers = { etag: '"' + etag + '"', "content-length":"4" };
afterEach(() => vi.unstubAllGlobals());

it("未配置仍用 OSS，R2 残缺、错误主机或错误桶均不得回落", () => {
  expect(makeModelTransport(oss, {}).name).toBe("oss:test@test.invalid");
  for (const field of Object.keys(env)) {
    expect(() => makeModelTransport(oss, { ...env, [field]: "" })).toThrow(/R2/);
  }
  for (const bad of [{ R2_ENDPOINT:env.R2_ENDPOINT+".invalid" }, { R2_MODS_BUCKET:"other" },
    { R2_MODS_AK:"invalid" }, { R2_MODS_SK:"invalid" }]) {
    expect(() => makeModelTransport(oss, { ...env, ...bad })).toThrow(/R2/);
  }
});

it("原协议对私有源件与加工件发送签名请求，上传防覆盖，清理 404 幂等", async () => {
  const request = vi.fn(async (_url: URL, options: RequestInit) =>
    new Response(options.method === "GET" ? payload : null, { headers, status:options.method === "DELETE" ? 404 : 200 }));
  vi.stubGlobal("fetch", request);
  const store = makeModelTransport(oss, env);
  const head = await store.head(source);
  expect(head).toEqual({ size:4, etag });
  expect(await store.get(source, head)).toEqual(payload);
  expect(await store.put(output, payload)).toBe(output);
  expect(await store.del(output)).toBe(404);
  expect(request.mock.calls.map(([, init]) => init.method)).toEqual(["HEAD","GET","PUT","DELETE"]);
  for (const [url, init] of request.mock.calls) {
    expect(url.href).toBe(env.R2_ENDPOINT + "/" + env.R2_MODS_BUCKET + "/" +
      (init.method === "HEAD" || init.method === "GET" ? source : output));
    expect(init.redirect).toBe("error");
    const h = new Headers(init.headers);
    expect(h.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=2{32}\/\d{8}\/auto\/s3\/aws4_request, .*Signature=[0-9a-f]{64}$/);
    if (init.method === "GET") expect(h.get("if-match")).toBe(headers.etag);
    if (init.method === "PUT") {
      expect(h.get("if-none-match")).toBe("*");
      expect(h.get("content-type")).toBe("model/gltf-binary");
      expect(h.get("x-amz-content-sha256")).toBe(createHash("sha256").update(payload).digest("hex"));
      expect(init.body).toEqual(payload);
    }
  }
});

it("不写入源件、不接受越界路径，版本变化和拒绝写入不会泄露上游信息", async () => {
  const request = vi.fn(async () => new Response(env.R2_MODS_SK, { status:412 }));
  vi.stubGlobal("fetch", request);
  const store = makeModelTransport(oss, env);
  await expect(store.del("mod-parts/../other.glb")).rejects.toThrow(/模型键/);
  await expect(store.put(source, payload)).rejects.toThrow(/加工产物/);
  expect(request).not.toHaveBeenCalled();
  await expect(store.put(output, payload)).rejects.toThrow(/^R2 PUT 失败 status=412$/);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(new Response(payload, { headers }));
  await expect(store.get(source, { size:7, etag })).rejects.toThrow(/长度/);
});

it("沿用原队列的超限前置拦截，STL 只取元信息并回传原版本", async () => {
  const request = vi.fn(async (_url: URL, _options: RequestInit) => new Response(null, { headers:{ ...headers, "content-length":"134" } }));
  vi.stubGlobal("fetch", request);
  const transport = makeModelTransport(oss, env);
  const job = { id:"job", inputKey:source.replace(".glb",".stl"), leaseToken:"lease" };
  const pb = { claimNext:async () => job, heartbeat:async () => true, succeed:vi.fn(async () => true), fail:vi.fn() };
  const limits = resolveWorkerLimits({});
  await runOnce({ pb, transport, limits: { ...limits, maxGlbBytes: 100 }, executor:"child" });
  expect(pb.fail).toHaveBeenCalledOnce();
  expect(pb.fail).toHaveBeenCalledWith(job.id, expect.stringMatching(/134 字节.*超上限.*100 字节.*下载前拦下/), job.leaseToken);
  expect(request.mock.calls.map(([, init]) => init.method)).toEqual(["HEAD"]);
  expect(pb.succeed).not.toHaveBeenCalled();
  await runOnce({ pb, transport, limits, executor:"child" });
  expect(pb.succeed).toHaveBeenCalledWith(job.id, expect.objectContaining({stage:"skipped",sourceTag:etag}), job.leaseToken);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.map(([, init]) => init.method)).toEqual(["HEAD", "HEAD"]);
  expect(pb.succeed).toHaveBeenCalledOnce();
  expect(pb.fail).toHaveBeenCalledOnce();
});
