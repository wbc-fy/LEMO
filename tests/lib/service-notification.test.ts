import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliverJobs } from "../../services/notification";

const api = vi.hoisted(() => ({
  androidConfig: vi.fn(), pushConfig: vi.fn(), sendAndroid: vi.fn(), deliver: vi.fn(),
}));
vi.mock("../../services/notification/androidPush", () => ({
  androidConfig: api.androidConfig, nativeEndpoint: (value: string) => value.startsWith("fcm:"), sendAndroid: api.sendAndroid,
}));
vi.mock("../../services/notification/webPush", () => ({ pushConfig: api.pushConfig, deliver: api.deliver }));
import { GET, POST } from "@/app/api/push/deliver/route";

const secret = "s".repeat(32);
const android = { id: "a".repeat(15), endpoint: "fcm:fixture" };
const web = { id: "b".repeat(15), endpoint: "https://push.invalid/test" };
function request(jobs: unknown, token = secret, length?: number) {
  const body = JSON.stringify({ jobs });
  return new Request("http://localhost/api/push/deliver", {
    method: "POST", body, headers: { "X-Lemo-Push": token, "content-length": String(length ?? body.length) },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("LEMO_PUSH_SECRET", secret);
  api.androidConfig.mockReturnValue({ id: "android" });
  api.pushConfig.mockReturnValue({ publicKey: "public", privateKey: "never-return" });
  api.sendAndroid.mockResolvedValue("gone");
  api.deliver.mockResolvedValue("sent");
});
afterEach(() => { vi.unstubAllEnvs(); });

it("原路由先校验凭据、大小、批量上限和设备编号，整批拒绝时不投递", async () => {
  expect((await POST(request([android], "bad"))).status).toBe(403);
  for (const n of [0, 65537]) expect((await POST(request([web], secret, n))).status).toBe(413);
  for (const jobs of [Array(31).fill(web), [web, { ...android, id: "bad" }], [null], {}, [{ ...web, endpoint: 1 }]]) {
    expect((await POST(request(jobs))).status).toBe(400);
  }
  expect(api.androidConfig).not.toHaveBeenCalled();
  expect(api.pushConfig).not.toHaveBeenCalled();
  expect(api.deliver).not.toHaveBeenCalled();
  expect(api.sendAndroid).not.toHaveBeenCalled();
});

it("原路由保持公开配置与逐设备结果格式，只调用各自的适配器", async () => {
  const response = GET();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ publicKey: "public", android: true });
  const result = await POST(request([android, web]));
  expect(await result.json()).toEqual({ results: { [android.id]: "gone", [web.id]: "sent" } });
  expect(api.sendAndroid).toHaveBeenCalledExactlyOnceWith(android.endpoint, { id: "android" });
  expect(api.deliver).toHaveBeenCalledExactlyOnceWith(web.endpoint, api.pushConfig.mock.results[0].value);
});

it("没有 Web 配置仍处理原生端点，缺少安卓配置不改投 Web", async () => {
  api.pushConfig.mockReturnValue(null);
  api.androidConfig.mockReturnValue(null);
  api.sendAndroid.mockResolvedValue("retry");
  expect(await (await POST(request([web, android]))).json()).toEqual({
    results: { [android.id]: "retry", [web.id]: "retry" },
  });
  expect(api.sendAndroid).toHaveBeenCalledWith(android.endpoint, null);
  expect(api.deliver).not.toHaveBeenCalled();
});

it("并行投递完成顺序不影响同一设备最后一项的结果", async () => {
  let finish!: (value: "gone") => void;
  const pending = new Promise<"gone">(resolve => { finish = resolve; });
  const send = vi.fn(async () => "sent" as const);
  const result = deliverJobs([android, { ...web, id: android.id }], {
    nativeEndpoint: value => value.startsWith("fcm:"), android: () => pending, web: send,
  });
  expect(send).toHaveBeenCalledWith(web.endpoint);
  finish("gone");
  expect(await result).toEqual({ [android.id]: "sent" });
});
