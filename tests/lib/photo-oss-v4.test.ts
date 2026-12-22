import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { photoObjectUrl, photoRegion, photoUploadForm } from "../../src/lib/photoOssV4";
import { signUploadForm } from "../../src/lib/oss";

// 固定时间与测试密钥。预期值由 ali-oss 6.23.0 的 signatureUrlV4 和 getSignatureV4 离线生成。
const creds = {
  bucket: "photo-fixture",
  ak: "ExampleAK",
  sk: "test-secret",
  region: "cn-beijing",
  endpoint: "oss-cn-beijing.aliyuncs.com",
};
const key = "test/0123456789abcdefghijklmnopqr/1440.jpg";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:01Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

it("从公网地域域名取得地域，拒绝无地域或内网域名", () => {
  expect(photoRegion(creds.endpoint)).toBe("cn-beijing");
  expect(photoRegion("oss-ap-southeast-1.aliyuncs.com")).toBe("ap-southeast-1");
  expect(photoRegion("oss-accelerate.aliyuncs.com")).toBeUndefined();
  expect(photoRegion("oss-cn-beijing-internal.aliyuncs.com")).toBeUndefined();
});

it("照片表单与 SDK 的 V4 签名一致，策略与提交字段逐项对应", () => {
  const t = photoUploadForm(creds, key, 351138);
  const { policy, "x-oss-signature": signature, ...fields } = t.fields;
  expect(signature).toBe("fb3880a876b47c8e3d564e88d8cc72d0c0e5b26033716ff261ac008aedc4374a");
  expect(fields).toEqual({
    key,
    "Content-Type": "image/jpeg",
    "x-oss-forbid-overwrite": "true",
    "x-oss-signature-version": "OSS4-HMAC-SHA256",
    "x-oss-credential": "ExampleAK/20260101/cn-beijing/oss/aliyun_v4_request",
    "x-oss-date": "20260101T000001Z",
  });
  const parsed = JSON.parse(Buffer.from(policy, "base64").toString());
  expect(parsed.expiration).toBe("2026-01-01T00:15:01.000Z");
  expect(parsed.conditions).toContainEqual({ bucket: creds.bucket });
  for (const [name, value] of Object.entries(fields))
    expect(parsed.conditions).toContainEqual({ [name]: value });
  expect(parsed.conditions).toContainEqual(["content-length-range", 351138, 351138]);
  const hd = photoUploadForm(creds, key.replace("1440", "2560"), 2000000, 100);
  expect(JSON.parse(Buffer.from(hd.fields.policy, "base64").toString()).conditions).toContainEqual([
    "content-length-range",
    100,
    2000000,
  ]);
});

it.each([
  ["GET", "5b6b6b4580122fa8dc5a8a70a4ac46e2f51b1cd570c07ca1c7d14e24fbafa555"],
  ["DELETE", "d193b2e0ebeb43402afa90d146b602a70e45a0787a5ac4e128c49e1dcac7cebb"],
] as const)("照片 %s URL 绑定方法、主机和 60 秒期限", (method, signature) => {
  const url = new URL(photoObjectUrl(creds, key, method));
  expect(url.host).toBe(creds.bucket + "." + creds.endpoint);
  expect(url.searchParams.get("x-oss-additional-headers")).toBe("host");
  expect(url.searchParams.get("x-oss-expires")).toBe("60");
  expect(url.searchParams.get("x-oss-signature")).toBe(signature);
  expect(url.searchParams.has("Signature")).toBe(false);
});

it("同进程签发照片后，改件仍使用原有 V1 字段", () => {
  photoUploadForm(creds, key, 1000);
  const { fields } = signUploadForm(creds, "mod-parts/fixture/part.glb", "model/gltf-binary", 1024);
  expect(fields.OSSAccessKeyId).toBe(creds.ak);
  expect(fields.Signature).toBeTruthy();
  expect(fields).not.toHaveProperty("x-oss-signature");
});
