import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// 仅显式指定的临时模拟器。固定独立 adb 端口和 serial，没有设备自动选择或个人设备回退。
export async function auditHandoff(cn, user, there, origin) {
  const endpoint = new URL(cn.baseUrl);
  assert.equal(endpoint.hostname,"127.0.0.1");
  assert.equal(process.env.LEMO_HANDOFF_AVD,"handoff01a2");
  const hosted = process.env.GITHUB_ACTIONS === "true" && process.env.LEMO_HANDOFF_RUNNER === "ubuntu-latest";
  const device = hosted ? ["-P","5037","-s","emulator-5554"] : ["-P","5087","-s","emulator-5684"];
  const adb = (...args) => execFileSync("adb",[...device,...args],
    { windowsHide:true, encoding:"utf8", timeout:150000 }).trim();
  assert.equal(adb("emu","avd","name").split("\n")[0].trim(),"handoff01a2");
  assert.equal(adb("shell","getprop","ro.kernel.qemu"),"1");
  assert.ok(!adb("reverse","--list").includes("tcp:13768"));
  const models = "/api/collections/owned_models/records";
  const parts = "/api/collections/owned_model_parts/records";
  const kit = await cn.superuser.create("kits",{name:"联验机体",brand:"万代"});
  const replacement = await cn.superuser.create("kits",{name:"女神装置 BUSTER DOLL",brand:"寿屋"});
  const create = await there(models,user.tools,{
    legacyId:"om_legacy01", modelName:"网页新增", ownerId:user.original, status:"done", boxes:1,
    brand:"万代", kitId:kit.id, productLine:"万代 · 高达", isPublic:false,
    addedAt:new Date().toISOString(), cover:{gradient:["#123456","#234567"]},
  },origin);
  assert.equal(create.status,200,JSON.stringify(create.body));
  const id = create.body.id;
  for (const [index,note] of ["甲","乙"].entries()) {
    const link = await there(parts,user.tools,{id:"notefixture000"+index,ownedModelId:id,note});
    assert.equal(link.status,200,JSON.stringify(link.body));
  }
  adb("reverse","tcp:13768","tcp:"+endpoint.port);
  try {
    const result = adb("shell","am","instrument","-w","-e","class","com.lemo67.app.ShelfHandoffTest",
      "-e","handoff","fixture","-e","fixtureKit",replacement.id,"-e","fixtureOwner",user.original,"-e","fixtureSite",user.id,
      "-e","fixturePassword",user.password,"com.lemo67.app.debug.test/androidx.test.runner.AndroidJUnitRunner");
    assert.match(result,/OK \(1 test\)/);
  } finally { adb("reverse","--remove","tcp:13768"); }
  const updated = (await there(models+"/"+id,user.tools)).body;
  assert.equal(updated.modelName,"网页新增");
  assert.equal(updated.brand,"寿屋");
  assert.equal(updated.kitId,"");
  assert.equal(updated.productLine,"");
  assert.equal(updated.note,"网页起稿");
  assert.equal(updated.photo.length,9);
  assert.equal(updated.cover.photo,updated.photo[7]);
  const notes = (await there(parts+"?filter="+encodeURIComponent("ownedModelId='"+id+"'"),user.tools)).body.items;
  assert.deepEqual(notes.map(r=>r.note).sort(),["甲","乙"].sort());
  const pending = (await there(models+"?filter="+encodeURIComponent("legacyId='om_legacy02'"),user.tools)).body;
  assert.equal(pending.totalItems,1);
  assert.equal(pending.items[0].modelName,"旧版待办");
  assert.equal(pending.items[0].cover.emoji,"🌿");
  assert.equal(pending.items[0].ownerId,user.original);
  console.log("HANDOFF_DEVICE_PASS");
}
