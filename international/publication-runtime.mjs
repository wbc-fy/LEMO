import { createHash, createPublicKey } from "node:crypto";
import { closeSync, openSync, readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { openPublicationAuthority } from "./publication-authority.mjs";
import { checkStorage } from "./publication-storage.mjs";
import { configuredStorage } from "./object-storage.mjs";
import { communityStore } from "./store.mjs";

const limit = 16384;
function check(ok) {
  if (!ok) throw Error("图文配置或证据无效");
}

function exact(value, fields) {
  check(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value,field)));
}

function decode(value, size) {
  check(typeof value === "string" && value.length === Math.ceil(size/3)*4);
  const bytes = Buffer.from(value,"base64");
  check(bytes.length === size && bytes.toString("base64") === value);
  return bytes;
}

function json(bytes) {
  check(bytes.length > 0 && bytes.length <= limit);
  return JSON.parse(new TextDecoder("utf-8",{ fatal:true }).decode(bytes));
}

// 只接受外部 SPKI 公钥。createPublicKey 也能从私钥派生公钥，故须核对输入本身。
function configuration(env) {
  const file = env.LEMO_PUBLICATION_CONFIG;
  check(isAbsolute(file));
  const info = statSync(file);
  check(info.isFile() && info.size <= limit);
  const config = json(readFileSync(file));
  exact(config,["mode","evidencePath","keys"]);
  const { mode, evidencePath, keys } = config;
  check((mode === "read" || mode === "discussion") && isAbsolute(evidencePath) && isAbsolute(env.DB_PATH));
  const roles = ["author","review","publication","receipt"];
  exact(keys,roles);
  const trusted = {};
  for (const role of roles) {
    const der = decode(keys[role],44);
    const key = createPublicKey({ key:der,format:"der",type:"spki" });
    check(key.asymmetricKeyType === "ed25519" && key.export({ format:"der",type:"spki" }).equals(der));
    trusted[role] = key;
  }
  check(new Set(Object.values(keys)).size === roles.length);
  return { mode, evidencePath, trusted };
}

function open(env, initialize = false) {
  let community, evidence;
  function close() {
    try { evidence?.close(); } finally { community?.close(); }
  }
  try {
    const { mode, evidencePath, trusted } = configuration(env);
    const db = statSync(env.DB_PATH,{ bigint:true });
    check(db.isFile() && db.size > 0n);
    community = new DatabaseSync(env.DB_PATH,{ readOnly:true });
    community.exec("PRAGMA trusted_schema=OFF");
    checkStorage(community, configuredStorage(env));
    // 普通模拟队列没有领取来源。即使另一个导入工具写过单签 clear，也不能用它展示。
    const source = community.prepare(`SELECT 1 FROM publication_review_sources s
      JOIN publication_reviews r USING(ticket) WHERE s.key_id=? AND r.ticket=? AND r.owner=?
      AND r.id=? AND r.fingerprint=? AND r.state='clear' AND r.nonce_hash=''`);
    const keyId = createHash("sha256").update(trusted.receipt.export({ format:"der",type:"spki" })).digest("hex");
    if (initialize) closeSync(openSync(evidencePath,"wx",0o600));
    const proof = statSync(evidencePath,{ bigint:true });
    check(proof.isFile() && (initialize || proof.size > 0n) && (db.dev !== proof.dev || db.ino !== proof.ino));
    if (!initialize) {
      // 普通启动不得把空库当成新授权库，避免路径错配造成撤权历史丢失。
      const existing = new DatabaseSync(evidencePath,{ readOnly:true });
      try { check(existing.prepare("PRAGMA application_id").get().application_id === 0x4c4d4556); }
      finally { existing.close(); }
    }
    evidence = openPublicationAuthority(evidencePath,trusted);
    const authority = Object.freeze({
      ...evidence.authority,
      review(binding) {
        const result = evidence.authority.review(binding);
        if (!result) return null;
        const { ticket, owner, id, fingerprint } = result;
        return source.get(keyId,ticket,owner,id,fingerprint) ? result : null;
      },
    });
    const binding = community.prepare(`SELECT owner,id,ticket,fingerprint FROM publication_reviews
      WHERE owner=? AND ticket=? AND state='claimed'`);
    return { mode, authority, evidence, receiptKey:trusted.receipt, binding, close };
  } catch {
    close();
    throw Error("图文配置无效或本地证据库不可用");
  }
}

// 服务只拿查询函数，不持有导入入口。未配置时不连接任何证据库。
export function publicationRuntime(env) {
  if (env.LEMO_PUBLICATION_CONFIG === undefined) return { options:{}, close() {} };
  const { mode, authority, close } = open(env);
  return { options:{ publicationAuthority:authority, publicationDiscussion:mode === "discussion" }, close };
}

// 仅供受信本地进程调用。领取、取图、确认、展示授权各自重新查询作者资格。
export function openPublicationIntake(env) {
  const runtime = open(env);
  const { authority, evidence, receiptKey } = runtime;
  let store, pending;
  try {
    store = communityStore(env.DB_PATH,{ publicationRemote:configuredStorage(env), reviewEvidence:{
      receiptKey, evidence, lookup:ticket => pending?.record.ticket === ticket ? pending : null,
    } });
  } catch {
    runtime.close();
    throw Error("无法打开图文审核库");
  }
  function actor(owner) {
    const result = authority.author(owner);
    check(result && result.subject === owner && result.eligible === true && result.paused === false);
    return result;
  }

  function receive(input) {
    if (Object.hasOwn(input,"signature")) {
      exact(input,["record","signature"]);
      const { record, signature } = input;
      // 审核撤权可直接接收；肯定结论必须走可信领取和完整双签回执。
      check(record.kind === "author" || record.kind === "publication" ||
        (record.kind === "review" && record.decision === "revoke"));
      return { accepted:evidence.accept(record,decode(signature,64)) };
    }
    exact(input,["nonce","envelope"]);
    const { nonce, envelope } = input;
    exact(envelope,["record","report","receiptSignature","evidenceSignature"]);
    const { record, report, receiptSignature, evidenceSignature } = envelope;
    check(Array.isArray(report.items) && report.items.length <= 10);
    try {
      pending = { record,report,receiptSignature:decode(receiptSignature,64),evidenceSignature:decode(evidenceSignature,64) };
      const result = store.publicationReview(actor(record.owner),{
        action:"finish", ticket:record.ticket, nonce, error:report.error,
        results:report.items.map(item => item.verdict),
      });
      check(result.state === "clear");
      return result;
    } finally { pending = undefined; }
  }

  return {
    receive,
    claim(owner) {
      const task = store.publicationReview(actor(owner),{ action:"claim" });
      if (!task) return null;
      const binding = runtime.binding.get(owner,task.ticket);
      check(binding);
      return { ...task, binding:{ ...binding } };
    },
    image:(owner,ticket,nonce,index) => store.publicationReview(actor(owner),{ action:"image",ticket,nonce,index }),
    // 负向收尾不接受外部逐项结论。固定空列表永远无法满足正文及所有图片通过的条件。
    reject(owner,ticket,nonce,state) {
      check(state === "risk" || state === "error");
      return store.publicationReview(actor(owner),{
        action:"finish", ticket, nonce, results:[], error:state === "error",
      });
    },
    authorize:(owner,id,ticket) => store.authorizePublication(actor(owner),{ id,ticket },authority),
    close() { try { store.close(); } finally { runtime.close(); } },
  };
}

// 命令行只接收一个有界 JSON 对象，不打印原件、票据、签名或配置值。
async function run(env, args) {
  check(args.length === 1);
  const [action] = args;
  if (action === "check" && env.LEMO_PUBLICATION_CONFIG === undefined) {
    const remote = configuredStorage(env);
    check(remote && isAbsolute(env.DB_PATH));
    const db = new DatabaseSync(env.DB_PATH,{ readOnly:true });
    try {
      db.exec("PRAGMA trusted_schema=OFF");
      check(db.prepare("PRAGMA user_version").get().user_version === 2);
      db.prepare("SELECT original FROM publication_files LIMIT 0");
      return { mode:"off", storage:checkStorage(db, remote) ? "bound" : "unbound" };
    } finally { db.close(); }
  }
  if (action === "init" || action === "check") {
    const runtime = open(env,action === "init");
    runtime.close();
    return { mode:runtime.mode };
  }
  check(action === "receive");
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    check(length <= limit);
    chunks.push(chunk);
  }
  const input = json(Buffer.concat(chunks));
  const intake = openPublicationIntake(env);
  try { return intake.receive(input); } finally { intake.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await run(process.env,process.argv.slice(2)))); }
  catch {
    console.error("图文配置检查或证据接收失败");
    process.exitCode = 1;
  }
}
