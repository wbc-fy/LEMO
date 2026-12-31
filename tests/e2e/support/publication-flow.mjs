// 仅限双版 Chromium 临时库。模拟外部资格与审核签发方，不给浏览器开放提权、测试或审核路由。
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { basename, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { communityStore } from "../../../international/archive/store.mjs";

const actor = subject => ({ subject, eligible:true, paused:false });
export const testAuthority = {
  author: actor,
  review: ref => ({ ...ref,trusted:true }),
  publication: ref => ({ ...ref,allowed:true }),
};

// 由 Playwright 以独立 Node 进程调用，沿用服务原生 ESM 模块与 import.meta 资源路径。
function reviewFixture(id, publicId, comment) {
  const file = process.env.E2E_PUBLICATION_DB;
  assert.equal(process.env.E2E_EDITIONS,"1");
  assert.equal(basename(file),"community.sqlite");
  assert.equal(dirname(dirname(file)),resolve(tmpdir()));
  assert.match(basename(dirname(file)),/^lemo-editions-[a-zA-Z0-9]+$/);
  const db = new DatabaseSync(file,{ readOnly:true });
  let owner;
  try {
    const rows = db.prepare("SELECT owner FROM publication_inbox WHERE id=? AND status='pending'").all(id);
    assert.equal(rows.length,1);
    owner = rows[0].owner;
  } finally { db.close(); }
  const author = actor(owner);
  const store = communityStore(file);
  try {
    if (publicId) {
      store.moderatePublicationComment({ ...author,admin:true },
        { id:publicId,target:Number(comment),action:"publish" },testAuthority);
      return;
    }
    const call = input => store.publicationReview(author,input);
    const { ticket,nonce,images,text } = call({ action:"claim" });
    assert.equal(images,2);
    assert.ok(text.includes("仅国际站接收本稿"));
    const results = ["none"];
    for (let index=0;index<images;index++) {
      assert.ok(call({ action:"image",ticket,nonce,index }).length);
      results.push("none");
    }
    assert.equal(call({ action:"finish",ticket,nonce,results,error:false }).state,"clear");
    process.stdout.write(store.authorizePublication(author,{ id,ticket },testAuthority).id);
  } finally { store.close(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  reviewFixture(...process.argv.slice(2));
}
