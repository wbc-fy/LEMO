import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { runModeration } from "../../services/moderation/index.mjs";
import { publications } from "../../international/archive/publications.mjs";
import { publicationReview } from "../../international/archive/publication-review.mjs";
import { evidencePayload, openPublicationAuthority } from "../../international/archive/publication-authority.mjs";
import { receiptPayload } from "../../international/archive/publication-review-evidence.mjs";

const owner = "a".repeat(32);
const id = "intl_post_synthetic";
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const files = ["first", "second"].map(item => ({ mime: "image/png", bytes: Buffer.from(item) }));
const close: (() => void)[] = [];
afterEach(() => {
  while (close.length) close.pop()!();
  vi.restoreAllMocks();
});

type Binding = { owner: string; ticket: string; id: string; fingerprint: string };
type Request = { binding: Binding; nonceHash: string; expires: number; items: { digest: string; reference: string }[] };

// 在内存中接入原收稿、领取、双签验证和证据库，不连接外部服务。
function fixture(images = files, source = "service") {
  const db = new DatabaseSync(":memory:");
  close.push(() => db.close());
  db.exec("CREATE TABLE members(subject TEXT PRIMARY KEY)");
  db.prepare("INSERT INTO members VALUES (?)").run(owner);
  const actor = { subject: owner, paused: false, eligible: true };
  publications(db)(actor, { metadata: {
    action: "submit", id, post: { title: "合成标题", excerpt: "合成正文", board: "广场", tags: [] },
    rights: { origin: "own", version: 1, grant: "view", agree: true, source: "" },
    coverIndex: images.length ? 0 : null,
  }, files: images });

  const review = generateKeyPairSync("ed25519");
  const receipt = generateKeyPairSync("ed25519");
  const evidence = openPublicationAuthority(":memory:", {
    review: review.publicKey, author: generateKeyPairSync("ed25519").publicKey,
    publication: generateKeyPairSync("ed25519").publicKey,
  });
  close.push(() => evidence.close());
  let pending: unknown;
  const queue = publicationReview(db, {
    receiptKey: receipt.publicKey, evidence, lookup: () => pending,
  });
  const binding = () => db.prepare("SELECT owner,id,ticket,fingerprint FROM publication_reviews").get() as Binding;
  const stored = () => db.prepare("SELECT state FROM publication_reviews").get()?.state;
  const issueReceipt = vi.fn(({ binding, nonceHash, expires, items }: Request) => {
    const issuedAt = Date.now();
    const record = { ...binding, kind: "review", decision: "clear", sequence: 1, issuedAt, expiresAt: issuedAt + 60_000 };
    const report = { source, decision: "pass", error: false, expires, nonceHash,
      items: items.map(({ digest }) => ({ digest, verdict: "none" })) };
    return { record, report,
      receiptSignature: sign(null, receiptPayload(report, record), receipt.privateKey).toString("base64"),
      evidenceSignature: sign(null, evidencePayload(record), review.privateKey).toString("base64"),
    };
  });
  const intake = {
    claim: vi.fn(() => {
      const job = queue(actor, { action: "claim" });
      if (job instanceof Error) throw job;
      return job && { ...job, binding: binding() };
    }),
    image: vi.fn((subject: string, ticket: string, nonce: string, index: number) =>
      queue({ ...actor, subject }, { action: "image", ticket, nonce, index })),
    receive: vi.fn(({ nonce, envelope }: { nonce: string; envelope: ReturnType<typeof issueReceipt> }) => {
      pending = { ...envelope, receiptSignature: Buffer.from(envelope.receiptSignature, "base64"),
        evidenceSignature: Buffer.from(envelope.evidenceSignature, "base64") };
      return queue(actor, { action: "finish", nonce, ticket: envelope.record.ticket,
        error: envelope.report.error, results: envelope.report.items.map(item => item.verdict) });
    }),
  };
  const inspect = (_: unknown, { index }: { index: number }) => ({ verdict: "none", reference: "ref-" + index });
  const reviewer = { text: vi.fn(inspect), image: vi.fn(inspect) };
  const finishRejected = vi.fn((subject: string, request: object) => queue({ ...actor, subject }, request));
  const options = { enabled: true, owner, intake, reviewer, issueReceipt, finishRejected };
  return { options, db, actor, binding, stored, evidence, intake, reviewer, issueReceipt };
}

it("默认关闭，缺少审核端或签发端时不领取", async () => {
  const claim = vi.fn();
  expect(await runModeration()).toBe("off");
  expect(await runModeration({ enabled: "true", intake: { claim } })).toBe("off");
  expect(await runModeration({ enabled: true, owner, intake: { claim } })).toBe("error");
  expect(claim).not.toHaveBeenCalled();
});

it.each([0, 2])("正文及 %i 张图片复用原队列，双签只产生审核证据", async count => {
  const images = files.slice(0, count);
  const f = fixture(images);
  expect(await runModeration(f.options)).toBe("clear");
  expect(f.stored()).toBe("clear");
  const input = f.issueReceipt.mock.calls[0][0];
  const text = "合成标题\n合成正文\n广场";
  expect(input.items).toEqual([text, ...images.map(item => item.bytes)]
    .map((item, i) => ({ digest: hash(item), reference: "ref-" + i })));
  expect(Object.keys(input).sort()).toEqual(["binding", "expires", "items", "nonceHash"]);
  expect(f.evidence.authority.review(f.binding())).toMatchObject({ trusted: true });
  expect(f.evidence.authority.publication(f.binding())).toBeNull();
  expect(f.db.prepare("SELECT status FROM publication_inbox").get()?.status).toBe("pending");
  expect(await runModeration(f.options)).toBe("idle");
  expect(f.issueReceipt).toHaveBeenCalledTimes(1);
});

it("仅模拟 none 不签发，风险短路，审核异常不回显或重试", async () => {
  for (const result of ["none", { verdict: "manual" }, new Error("合成正文")]) {
    const f = fixture();
    const text = vi.fn(() => { if (result instanceof Error) throw result; return result; });
    expect(await runModeration({ ...f.options, reviewer: { ...f.reviewer, text } }))
      .toBe(typeof result === "object" && !(result instanceof Error) ? "risk" : "error");
    expect(f.intake.image).not.toHaveBeenCalled();
    expect(f.issueReceipt).not.toHaveBeenCalled();
    expect(f.evidence.authority.review(f.binding())).toBeNull();
    expect(await runModeration(f.options)).toBe("idle");
  }
});

it.each(["receiptSignature", "evidenceSignature"] as const)("拒绝损坏的 %s", async field => {
  const f = fixture();
  const issueReceipt = (input: Request) => ({ ...f.issueReceipt(input), [field]: Buffer.alloc(64).toString("base64") });
  expect(await runModeration({ ...f.options, issueReceipt })).toBe("error");
  expect(f.stored()).toBe("error");
  expect(f.evidence.authority.review(f.binding())).toBeNull();
});

it("签发端拒签或返回另一票据时不交给接收端", async () => {
  for (const missing of [true, false]) {
    const f = fixture();
    const issueReceipt = (input: Request) => {
      if (missing) throw Error("签发失败");
      return f.issueReceipt({ ...input, binding: { ...input.binding, ticket: "f".repeat(48) } });
    };
    expect(await runModeration({ ...f.options, issueReceipt })).toBe("error");
    expect(f.intake.receive).not.toHaveBeenCalled();
    expect(f.stored()).toBe("error");
  }
});

it("领取后撤权，原取图守卫拒绝继续，不能产生证据", async () => {
  const f = fixture();
  f.reviewer.text.mockImplementationOnce(() => {
    f.actor.eligible = false;
    return { verdict: "none", reference: "ref" };
  });
  expect(await runModeration(f.options)).toBe("error");
  expect(f.reviewer.image).not.toHaveBeenCalled();
  expect(f.issueReceipt).not.toHaveBeenCalled();
  expect(f.evidence.authority.review(f.binding())).toBeNull();
});

it("损坏稿件保留原队列的继续领取信号，一次只检查一稿", async () => {
  const f = fixture();
  f.db.exec("UPDATE publication_inbox SET content='{}'");
  expect(await runModeration(f.options)).toBe("next");
  expect(f.stored()).toBe("error");
  expect(f.intake.claim).toHaveBeenCalledTimes(1);
  expect(f.reviewer.text).not.toHaveBeenCalled();
});

it("即使签名齐全，模拟来源的回执也不送入接收端", async () => {
  const f = fixture(files, "mock");
  expect(await runModeration(f.options)).toBe("error");
  expect(f.issueReceipt).toHaveBeenCalledTimes(1);
  expect(f.intake.receive).not.toHaveBeenCalled();
  expect(f.stored()).toBe("error");
});

it("仅有领取和双签接收能力时，图片风险不伪造收尾或继续读取原件", async () => {
  const f = fixture();
  f.reviewer.image.mockReturnValueOnce({ verdict: "risk", reference: "risk" });
  expect(await runModeration({ ...f.options, finishRejected: undefined })).toBe("risk");
  expect(f.intake.image).toHaveBeenCalledTimes(1);
  expect(f.intake.receive).not.toHaveBeenCalled();
  expect(f.issueReceipt).not.toHaveBeenCalled();
  expect(f.stored()).toBe("claimed");
  expect(f.evidence.authority.review(f.binding())).toBeNull();
  expect(await runModeration(f.options)).toBe("idle");
});
