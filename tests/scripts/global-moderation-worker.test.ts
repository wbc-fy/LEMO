// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { runReviewTask } from "../../services/moderation/worker.mjs";

// 一旦国际入口加载国内脚本或供应商依赖，导入本测试文件即失败。
const forbidden = vi.hoisted(() => vi.fn(() => { throw Error("不应加载国内审核"); }));
vi.mock("../../scripts/green-review.mjs", () => forbidden());
vi.mock("@alicloud/green20220302", () => forbidden());
vi.mock("@alicloud/openapi-core", () => forbidden());
vi.mock("ali-oss", () => forbidden());

const owner = "a".repeat(32), ticket = "b".repeat(48), nonce = "c".repeat(48);
const binding = { owner, ticket, id: "intl_post_sample", fingerprint: "d".repeat(64) };
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const response = (requestId: string, riskLevel = "none") => ({
  statusCode: 200, body: { requestId, code: 200, data: { riskLevel, result: [{ label: "nonLabel" }] } },
});

function fixture() {
  const bytes = Buffer.from("合成图");
  const job = { ticket, nonce, binding, expires: Date.now() + 90000, text: "合成正文", images: 1 };
  const intake = {
    claim: vi.fn(() => job), image: vi.fn(() => bytes), close: vi.fn(),
    reject: vi.fn(), receive: vi.fn(() => ({ state: "error" })),
  };
  const service = { text: vi.fn(() => response("text-ref")), image: vi.fn(() => response("image-ref")) };
  const openIntake = vi.fn(() => intake);
  const issueReceipt = vi.fn(async () => { throw Error("无签发服务"); });
  return { intake, job, bytes, options: { enabled: true, owner, service, openIntake, issueReceipt } };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(forbidden).not.toHaveBeenCalled();
});

it("默认关闭，缺少服务、签发接口或有效社区号都不打开接收器", async () => {
  const { options } = fixture();
  expect(await runReviewTask()).toBe("off");
  expect(await runReviewTask({ ...options, enabled: "true" })).toBe("off");
  expect(await runReviewTask({ ...options, service: null })).toBe("error");
  expect(await runReviewTask({ ...options, issueReceipt: null })).toBe("error");
  expect(await runReviewTask({ ...options, owner: "wrong" })).toBe("error");
  expect(options.openIntake).not.toHaveBeenCalled();
});

it("导入原脚本只复用协议，逐项绑定请求编号，不向签发方提供正文、原图和领取口令", async () => {
  vi.stubGlobal("fetch", forbidden);
  vi.stubEnv("LEMO_AI_REVIEW", "relaxed");
  const { options, intake, job, bytes } = fixture();
  expect(await runReviewTask(options)).toBe("error");
  expect(options.service.text).toHaveBeenCalledWith(job.text, {
    digest: digest(job.text), index: 0, nonceHash: digest(nonce), expires: job.expires,
  });
  expect(options.service.image).toHaveBeenCalledWith(bytes, {
    digest: digest(bytes), index: 1, nonceHash: digest(nonce), expires: job.expires,
  });
  expect(options.issueReceipt).toHaveBeenCalledExactlyOnceWith({
    binding, expires: job.expires, nonceHash: digest(nonce),
    items: [{ digest: digest(job.text), reference: "text-ref" }, { digest: digest(bytes), reference: "image-ref" }],
  });
  expect(intake.reject).toHaveBeenCalledExactlyOnceWith(owner, ticket, nonce, "error");
  expect(intake.receive).not.toHaveBeenCalled();
  expect(intake.close).toHaveBeenCalledTimes(1);
});

it.each([["high", "request", "risk"], ["none", "", "error"]])("不放行异常回包 %s / %s", async (level, ref, reason) => {
  const { options, intake } = fixture();
  options.service.text.mockReturnValueOnce(response(ref, level));
  expect(await runReviewTask(options)).toBe(reason);
  expect(intake.image).not.toHaveBeenCalled();
  expect(options.issueReceipt).not.toHaveBeenCalled();
  expect(intake.reject).toHaveBeenCalledExactlyOnceWith(owner, ticket, nonce, reason);
  expect(intake.close).toHaveBeenCalledTimes(1);
});

it("缺少负向收尾通道时不领取，关闭失败不回显底层异常", async () => {
  const { options, intake } = fixture();
  intake.close.mockImplementation(() => { throw Error("私有路径"); });
  expect(await runReviewTask({ ...options, openIntake: () => ({ ...intake, reject: undefined }) })).toBe("error");
  expect(intake.claim).not.toHaveBeenCalled();
  expect(intake.close).toHaveBeenCalledTimes(1);
});

it("单次命令未开启时不读输入，拒绝相对路径、附加参数和越权载荷", async () => {
  const { runCommand } = await import("../../services/moderation/command.mjs");
  const { resolve } = await import("node:path");
  const { options } = fixture();
  const adapter = resolve("unused.mjs");
  const input = vi.fn(async function* () { yield owner; });
  expect(await runCommand([], { [Symbol.asyncIterator]: input }, options.openIntake)).toBe("off");
  expect(input).not.toHaveBeenCalled();
  expect(await runCommand(["--once", "./user.mjs"], [owner], options.openIntake)).toBe("error");
  expect(await runCommand(["--once", adapter, owner], [owner], options.openIntake)).toBe("error");
  for (const body of ["", owner + "x", owner + "\n" + owner, JSON.stringify({ owner, eligible: true })]) {
    expect(await runCommand(["--once", adapter], [body], options.openIntake)).toBe("error");
  }
  expect(options.openIntake).not.toHaveBeenCalled();
});
