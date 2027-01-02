import { describe, expect, it, vi, afterEach } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { deliver, pushConfig, supportedEndpoint } from "../services/notification/webPush";
import { growth } from "../src/lib/growth";
import { feedbackChange, emptyFeedback } from "../src/features/feed/feedback";
import { arrangeFeed, defaultTaste } from "../src/features/feed/recommend";
import type { Post } from "../src/lib/types";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("成长值按有效作品计算，分项封顶，拒绝负值", () => {
  const counts = { notes: 1, parts: 0, models: 0, sets: 0 };
  expect(growth(counts)).toMatchObject({ score: 10, level: 2 });
  expect(growth({ notes: 900, parts: 900, models: 500, sets: 100 }).score).toBe(750);
  expect(() => growth({ ...counts, notes: -1 })).toThrow();
});

it("反馈不修改原列表，最新不使用负反馈，话题增减互斥", () => {
  const a = { id: "a", authorId: "u", tags: ["机甲"] } as Post;
  const b = { id: "b", authorId: "v", tags: ["模型"] } as Post;
  const more = feedbackChange(emptyFeedback, "more", "模型");
  const less = feedbackChange(more, "less", "模型");
  expect(less.more).toEqual([]);
  expect(arrangeFeed([], [[a, b]], defaultTaste, false, more)).toEqual([b, a]);
  const muted = feedbackChange(less, "muted", "u");
  expect(arrangeFeed([], [[a, b]], defaultTaste, false, muted)).toEqual([b]);
  expect(arrangeFeed([], [[a, b]], { ...defaultTaste, mode: "最新" }, false, muted)).toEqual([a, b]);
  expect(emptyFeedback.muted).toEqual([]);
});

describe("浏览器推送", () => {
  const url = "https://fcm.googleapis.com/fcm/send/sample";
  it("只允许已支持的 HTTPS 推送服务与路径", () => {
    expect(supportedEndpoint(url)).toBe(true);
    for (const endpoint of ["https://example.org/x", url + "/../../x", url + "?token=a",
      "https://fcm.googleapis.com.example.org/fcm/send/sample", "http://127.0.0.1/"])
      expect(supportedEndpoint(endpoint)).toBe(false);
  });
  it("校验密钥，签名空载荷并区分永久、临时失败", async () => {
    const keys = generateVAPIDKeys();
    vi.stubEnv("LEMO_PUSH_SECRET", "a".repeat(32));
    vi.stubEnv("LEMO_VAPID_SUBJECT", "mailto:test@example.invalid");
    vi.stubEnv("LEMO_VAPID_PRIVATE_KEY", keys.privateKey);
    vi.stubEnv("LEMO_VAPID_PUBLIC_KEY", generateVAPIDKeys().publicKey);
    expect(pushConfig()).toBeNull();
    vi.stubEnv("LEMO_VAPID_PUBLIC_KEY", keys.publicKey);
    const config = pushConfig()!;
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    for (const [status, outcome] of [[201, "sent"], [410, "gone"], [503, "retry"]] as const) {
      send.mockResolvedValueOnce(new Response(null, { status }));
      expect(await deliver(url, config)).toBe(outcome);
    }
    const request = send.mock.calls[0][1];
    expect(request.headers.Authorization).toMatch(/^vapid t=/);
    expect(request.body).toBeUndefined();
    expect(request.redirect).toBe("error");
  });
});
