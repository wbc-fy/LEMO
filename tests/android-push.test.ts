import { generateKeyPairSync } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { androidConfig, nativeEndpoint, sendAndroid } from "../services/notification/androidPush";
import { POST } from "../src/app/api/push/deliver/route";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("无配置不发送，内部投递需要独立凭据与有界请求", async () => {
  vi.stubEnv("LEMO_PUSH_SECRET", "s".repeat(32));
  vi.stubEnv("LEMO_FCM_ACCOUNT_BASE64", "");
  expect(androidConfig()).toBeNull();
  expect(nativeEndpoint("fcm:short")).toBe(false);
  expect(nativeEndpoint("fcm:" + "x".repeat(60) + "/")).toBe(false);
  expect((await POST(new Request("http://localhost"))).status).toBe(403);
  expect((await POST(new Request("http://localhost", { headers: {
    "X-Lemo-Push": "s".repeat(32), "content-length": "65537",
  } }))).status).toBe(413);
});

it("并发消息共享授权，发送固定数据，只有明确注销才删除设备", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  vi.stubEnv("LEMO_PUSH_SECRET", "s".repeat(32));
  vi.stubEnv("LEMO_FCM_ACCOUNT_BASE64", Buffer.from(JSON.stringify({
    client_email: "test@demo-123.iam.gserviceaccount.com", project_id: "demo-123",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  })).toString("base64"));
  const config = androidConfig();
  expect(config).toBeTruthy();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ access_token: "test", expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({}, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const results = await Promise.all(Array.from({ length: 3 }, () => sendAndroid("fcm:" + "X".repeat(90), config)));
  expect(results).toEqual(["sent","retry","gone"]);
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(fetcher.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/token");
  const message = JSON.parse(fetcher.mock.calls[1][1].body).message;
  expect(message.data).toEqual({ event: "inbox" });
  expect(message.notification).toBeUndefined();
});
