// 仅供合成快照演练。没有生产入口、外部目标或默认授权，返回值仅含对账数字。
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { array, checkImage, withSnapshot } from "../edition-inventory.mjs";
import { communityStore } from "../../international/archive/store.mjs";
import { readPublication } from "../../international/archive/publication-files.mjs";
import { submissionDigest } from "../../international/archive/publications.mjs";
import { readTagKey } from "../../src/lib/siteTags.ts";
import { isSubject } from "../../international/archive/protocol.mjs";

function ensure(ok) {
  if (!ok) throw Error("历史图文演练已回滚");
}

const formats = new Map(["jpeg", "png", "webp", "gif", "avif", "jpg"]
  .map(type => ["." + type, "image/" + (type === "jpg" ? "jpeg" : type)]));

async function prepare(root, collection, row, rights) {
  const photos = array(row.photo, true);
  const covers = array(row.covers);
  ensure(photos && photos.length <= 9 && new Set(photos).size === photos.length && covers);
  const cover = covers[0];
  const coverIndex = photos.length ? (cover?.photo ? photos.indexOf(cover.photo) : 0) : null;
  ensure(!cover?.photo || photos.includes(cover.photo));
  // 与 postSchema 一致，站内分类按首次出现的顺序去重，不混进公开话题。
  const tags = array(row.tags);
  ensure(tags?.every(tag => typeof tag === "string"));
  const typed = new Set(tags.filter(tag => readTagKey(tag)));
  const post = {
    title: row.title, excerpt: row.excerpt, board: row.board, tags: tags.filter(tag => !typed.has(tag)),
    siteTags: typed.size ? [...typed] : undefined,
    kitId: row.kitId || undefined,
    cover: cover && { gradient: cover.gradient, emoji: cover.emoji, noteArt: cover.noteArt, focus: cover.focus },
  };
  const id = "intl_post_pb_" + createHash("sha256").update(JSON.stringify([collection, row.id])).digest("hex");
  const form = new FormData();
  form.set("metadata", JSON.stringify({ action: "submit", id, post, rights, coverIndex }));
  for (const name of photos) {
    ensure(!checkImage(root, collection, row.id, name, createHash("sha256")));
    const file = join(root, "storage", collection, row.id, name);
    const type = formats.get(extname(name).toLowerCase());
    ensure(type && lstatSync(file).size <= 5 * 1024 ** 2);
    form.append("photo", new Blob([readFileSync(file)], { type }), "image");
  }
  // 只用内存流，复用实际收稿的表单限额、格式检查、图片顺序和内容指纹。
  const body = new Response(form);
  const stream = Readable.fromWeb(body.body);
  stream.headers = { "content-type": body.headers.get("content-type") };
  const input = await readPublication(stream);
  const digest = submissionDigest(input.metadata.post, input.metadata.rights, coverIndex, true);
  for (const { mime, bytes } of input.files) digest.add(mime, bytes);
  return { input, fingerprint: digest.finish() };
}

function authorize(check, binding) {
  // 由独立合成授权源逐项返回完整绑定，不能仅凭社区同意记录或原站已发布状态放行。
  const receipt = check({ ...binding });
  ensure(receipt?.allowed === true && receipt.revoked === false && receipt.eligible === true &&
    receipt.paused === false && Number.isSafeInteger(receipt.expires) && receipt.expires > Date.now() &&
    Object.keys(binding).every(key => receipt[key] === binding[key]));
  return { subject: binding.subject, eligible: true, paused: false };
}

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const reviewKey = (text, hashes) => JSON.stringify([text, hashes]);

async function rehearse(db, report, root, revision, grants, check) {
  ensure(report.consentTable && !report.issues.ambiguousMapping && !report.issues.orphanMapping);
  const collections = db.prepare("SELECT id FROM _collections WHERE name='posts'").all();
  ensure(collections.length === 1);
  const collection = collections[0].id;
  const source = db.prepare(`SELECT p.id,p.legacyId,p.authorId,p.title,p.excerpt,p.board,p.kitId,
    CAST(p.tags AS TEXT) tags,CAST(p.photo AS TEXT) photo,CAST(p.covers AS TEXT) covers,
    c.subject,c.accepted FROM posts p JOIN users u ON u.id=p.authorId
    JOIN lemo_community_consent c ON c.owner=u.id
    WHERE p.id=? AND p.status='published' AND p.isAd=0 AND c.revision=? AND c.revoked=0
      AND (SELECT count(*) FROM posts WHERE legacyId=p.legacyId)=1
      AND (SELECT count(*) FROM posts WHERE id=p.id)=1`);
  const ads = db.prepare("SELECT count(*) n FROM posts WHERE status='published' AND isAd=1").get().n;
  const outside = db.prepare("SELECT count(*) n FROM posts WHERE status='published' AND isAd=0 AND board IS NOT '广场'").get().n;
  const store = communityStore(":memory:");
  const seen = new Set();
  const expected = new Map();
  const bindings = [];
  let images = 0;
  try {
    for (const { record, rights } of grants) {
      ensure(typeof record === "string" && record.trim() && !seen.has(record));
      seen.add(record);
      const rows = source.all(record, revision);
      ensure(rows.length === 1);
      const row = rows[0];
      ensure(row.id === record && row.authorId?.trim() && row.legacyId?.trim() && isSubject(row.subject) &&
        Number.isSafeInteger(row.accepted) && row.accepted > 0 && row.accepted <= Date.now());
      const { input, fingerprint } = await prepare(root, collection, row, rights);
      const binding = { collection, record, legacyId: row.legacyId, owner: row.authorId,
        subject: row.subject, accepted: row.accepted, revision, fingerprint };
      const actor = authorize(check, binding);
      store.register(actor.subject);
      const saved = store.publication(actor, input);
      // 模拟响应丢失后重投，必须得到同一份待审内容。
      const retry = store.publication(authorize(check, binding), input);
      ensure(saved.status === "pending" && saved.id === input.metadata.id && saved.updated === retry.updated &&
        saved.images === input.files.length && saved.coverIndex === input.metadata.coverIndex);
      for (let slot = 0; slot < saved.images; slot++) {
        const preview = await store.publication(authorize(check, binding), {
          metadata: { action: "preview", id: saved.id, updated: saved.updated, slot }, files: [],
        });
        authorize(check, binding);
        ensure(preview.id === saved.id && preview.slot === slot && preview.jpeg);
      }
      const { post } = input.metadata;
      const text = [post.title, post.excerpt, post.board, ...post.tags, ...(post.siteTags ?? []),
        post.kitId, post.cover?.emoji, post.cover?.noteArt, rights.source].filter(Boolean).join("\n");
      const key = reviewKey(text, input.files.map(file => hash(file.bytes)));
      expected.set(saved.id, { binding, key, saved });
      images += saved.images;
      bindings.push(binding);
    }
    const actors = new Map(bindings.map(binding => [binding.subject, authorize(check, binding)]));
    let pending = 0;
    let storedImages = 0;
    for (const actor of actors.values()) {
      const { items } = store.publication(actor, { metadata: { action: "list" }, files: [] });
      // 领取顺序不一定与列表相同。先用稳定编号逐项比对入队回执，再核审核正文和原件。
      const tasks = new Map();
      for (const item of items) {
        const { binding, key, saved } = expected.get(item.id);
        ensure(binding.subject === actor.subject && expected.delete(item.id));
        authorize(check, binding);
        ensure(item.status === "pending" && JSON.stringify(item) === JSON.stringify(saved));
        tasks.set(key, (tasks.get(key) ?? 0) + 1);
      }
      for (let i = 0; i < items.length; i++) {
        // 实际领取会重算正文和原件指纹。演练不提交审核结论，票据随临时库销毁。
        const task = store.publicationReview(actor, { action: "claim" });
        ensure(task?.ticket);
        const parts = [];
        for (let index = 0; index < task.images; index++) {
          const bytes = store.publicationReview(actor, { action: "image", ticket: task.ticket, nonce: task.nonce, index });
          ensure(bytes.length > 0);
          parts.push(hash(bytes));
        }
        const key = reviewKey(task.text, parts);
        ensure(tasks.get(key) > 0);
        tasks.set(key, tasks.get(key) - 1);
        pending++;
        storedImages += task.images;
      }
      ensure(store.publicationReview(actor, { action: "claim" }) === null);
    }
    for (const binding of bindings) authorize(check, binding);
    ensure(!expected.size && pending === grants.length && images === storedImages);
    return { pending, images, authors: actors.size,
      skipped: { ads, outside, unlicensed: report.status.published - pending - ads - outside },
      orphanComments: report.issues.missingPost ?? 0 };
  } finally {
    // 失败、撤权和正常演练结束一律销毁整批，绝不向现有库执行逆向删除。
    store.close();
  }
}

export async function rehearseHistory(snapshot, revision, grants, check) {
  try {
    ensure(typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision) && typeof check === "function");
    ensure(Array.isArray(grants) && grants.length > 0 && grants.length <= 100);
    ensure(dirname(snapshot) === tmpdir() && /^lemo-synthetic-[a-zA-Z0-9]+$/.test(basename(snapshot)) &&
      lstatSync(snapshot).isDirectory());
    const root = realpathSync(snapshot);
    ensure(dirname(root) === realpathSync(tmpdir()) && lstatSync(join(root, "data.db")).nlink === 1);
    return await withSnapshot(root, revision, false, (db, { report }) =>
      rehearse(db, report, root, revision, structuredClone(grants), check));
  } catch {
    throw Error("历史图文演练已回滚");
  }
}
