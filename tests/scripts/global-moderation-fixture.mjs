// 仅由离线测试子进程预加载，签名材料在进程退出时一并销毁。
import { generateKeyPairSync, sign } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { Socket } from "node:net";
import { basename, join } from "node:path";

if (!process.env.TEST_REVIEW_MODE || !/^lemo-moderation-[a-zA-Z0-9]+$/.test(basename(process.cwd())) ||
    readdirSync(process.cwd()).length) throw Error("仅允许在空白合成测试目录中运行");

const forbidden = () => { throw Error("禁止访问网络或加载国内审核依赖"); };
globalThis.fetch = forbidden;
Socket.prototype.connect = forbidden;
registerHooks({
  resolve(specifier, context, next) {
    if (/^(@alicloud\/|ali-oss$)|green-review\.mjs$/.test(specifier)) forbidden();
    return next(specifier, context);
  },
});

const { communityStore } = await import("../../international/archive/store.mjs");
const { openPublicationAuthority, evidencePayload } = await import("../../international/archive/publication-authority.mjs");
const { receiptPayload } = await import("../../international/archive/publication-review-evidence.mjs");
const { openPublicationIntake } = await import("../../international/archive/publication-runtime.mjs");
const mode = process.env.TEST_REVIEW_MODE;
const owner = "a".repeat(32);
const id = "intl_post_offline";
const dir = process.cwd();
const keys = Object.fromEntries(["author", "review", "receipt", "publication"]
  .map(role => [role, generateKeyPairSync("ed25519")]));
const publicKeys = Object.fromEntries(Object.entries(keys).map(([role, pair]) => [role, pair.publicKey]));
const encoded = Object.fromEntries(Object.entries(publicKeys).map(([role, key]) =>
  [role, key.export({ type: "spki", format: "der" }).toString("base64")]));
const signed = (role, data) => sign(null, data, keys[role].privateKey).toString("base64");
const evidencePath = join(dir, "evidence.db");
process.env.DB_PATH = join(dir, "community.db");
process.env.LEMO_PUBLICATION_CONFIG = join(dir, "config.json");
writeFileSync(process.env.LEMO_PUBLICATION_CONFIG, JSON.stringify({ mode: "read", evidencePath, keys: encoded }), { flag: "wx" });
const issuedAt = Date.now();
const validity = { sequence: 1, issuedAt, expiresAt: issuedAt + 60000 };
const authority = openPublicationAuthority(evidencePath, publicKeys);
const author = { ...validity, owner, kind: "author", decision: "eligible" };
authority.accept(author, sign(null, evidencePayload(author), keys.author.privateKey));
authority.close();
const store = communityStore(process.env.DB_PATH);
store.register(owner);
store.publication({ subject: owner, paused: false }, {
  metadata: { action: "submit", id, post: { title: "合成标题", excerpt: "测试正文", board: "广场", tags: [] },
    rights: { version: 1, origin: "own", source: "", grant: "view", agree: true }, coverIndex: 0 },
  files: [{ mime: "image/gif", bytes: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }],
});
store.close();

function response(index, level) {
  return { statusCode: 200, body: { requestId: "item-" + index, code: 200,
    data: { riskLevel: level, result: [{ label: "nonLabel" }] } } };
}
export const service = {
  text() {
    if (mode === "error") throw Error("不可回显测试正文");
    if (mode === "revoked") {
      const intake = openPublicationIntake(process.env);
      const record = { ...author, sequence: 2, decision: "revoke", expiresAt: null };
      try { intake.receive({ record, signature: signed("author", evidencePayload(record)) }); }
      finally { intake.close(); }
    }
    return response(0, "none");
  },
  image() { return response(1, mode === "risk" ? "high" : "none"); },
};

export function issueReceipt({ binding, nonceHash, expires, items }) {
  if (items.length !== 2 || items.some((item, index) => item.reference !== "item-" + index)) throw Error();
  const record = { ...binding, ...validity, issuedAt: Date.now(), kind: "review", decision: "clear" };
  const report = { source: "service", decision: "pass", error: false, nonceHash, expires,
    items: items.map(({ digest }) => ({ digest, verdict: "none" })) };
  return { report, record, receiptSignature: signed("receipt", receiptPayload(report, record)),
    evidenceSignature: signed(mode === "wrong-review" ? "author" : "review", evidencePayload(record)) };
}

export function publicationPermit(binding) {
  const record = { ...binding, ...validity, kind: "publication", decision: "allow" };
  return { record, signature: signed(mode === "wrong-permit" ? "review" : "publication", evidencePayload(record)) };
}
