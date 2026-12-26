import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPocketBase } from "./instance.mjs";
import regions from "../../backend/pb_hooks/_ipRegion.js";

test("离线归属地：IPv4、IPv6、保留地址、间隙及过期", () => {
  const now = Date.UTC(2026,11,16), month = "2026-12-01";
  const pages = {
    "4.json": {month,keys:["01010101","08080808"]},
    "4-0.json":[["01010101","01010101","AU"]],
    "4-1.json":[["08080808","08080809","US"]],
    "6.json": {month,keys:["20014860000000000000000000000001"]},
    "6-0.json":[["20014860000000000000000000000001","20014860000000000000000000000010","CN-BJ"]],
  };
  const find = (ip, at=now) => regions.lookup(ip, name => pages[name], at);
  assert.equal(find("1.1.1.1"),"AU");
  assert.equal(find("::FFFF:8.8.8.8"),"US");
  assert.equal(find("::ffff:0808:0809"),"US");
  assert.equal(find("2001:4860::10"),"CN-BJ");
  assert.equal(find("1.1.1.1", now+91*86400000),"");
  assert.equal(find("1.1.1.1", now-50*86400000),"");
  for (const ip of ["1.1.1.0","2.2.2.2","8.8.8.10","2001:4860::11"]) assert.equal(find(ip),"");
  for (const ip of ["","hello","1.1.1.1, 8.8.8.8","01.1.1.1","127.0.0.1","169.254.1.2","100.64.1.1",
    "10.0.0.4","192.168.1.2","::ffff:10.0.0.1","::ffff:7f00:1","::1","fe80::1","fc00::2","2001:db8::1",
    "2001:4860::1::","2001:4860:::1","2001:4860::1%eth0","255.255.255.255"]) {
    assert.equal(regions.normalize(ip),"",ip);
  }
});

test("公开投稿采用反代最右可信地址，隔离草稿、冒填、示例和未成年，清理仅有的区域结果", {timeout:120000}, async t => {
  const dir=mkdtempSync(join(tmpdir(),"lemo-test-regions-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const write=(file, data)=>writeFileSync(join(dir,file),JSON.stringify(data));
  write("4.json",{month:new Date().toISOString().slice(0,10),keys:["01010101"]});
  write("4-0.json",[["01010101","01010101","AU"],["08080808","08080808","CN-BJ"]]);
  let db;
  t.after(() => db?.close());
  const {api,superuser,baseUrl,dataDir}=await startPocketBase(t,{
    LEMO_IP_REGION_DIR:dir,TRUSTED_PROXY_HEADERS:"X-Forwarded-For",
  });
  db=new DatabaseSync(join(dataDir,"data.db"));
  const setting=await superuser.request("PATCH","/api/settings",{trustedProxy:{headers:["X-Forwarded-For"],useLeftmostIP:false}});
  assert.equal(setting.status,200);
  const password=randomBytes(18).toString("hex"),handle="regiontester";
  const {id}=await api.create("users",{handle,name:"归属地测试",password,passwordConfirm:password,ageBand:"adult",ipRegion:"CN-HN"});
  const user=await api.signIn("users",handle,password);
  const url="/api/lemo/profile-region/"+id;
  const read=async()=> (await api.request("GET",url)).body;
  const count=()=>db.prepare("SELECT COUNT(*) AS n FROM lemo_profile_regions").get().n;
  assert.deepEqual(await read(),{code:""});
  const send=async (addr,data,path="posts/records")=>fetch(baseUrl+"/api/collections/"+path,{
    method:"POST",headers:{Authorization:user.token,"Content-Type":"application/json","X-Forwarded-For":addr},
    body:JSON.stringify(data),signal:AbortSignal.timeout(5000),
  });
  const post={authorId:id,title:"归属地",legacyId:"region_a",status:"published",kind:"text",ipRegion:"US"};
  assert.equal((await send("8.8.8.8",{...post,legacyId:"region_d",status:"draft"})).status,200);
  assert.equal(count(),0);
  assert.equal((await send("1.1.1.1, 8.8.8.8",post)).status,200);
  assert.deepEqual(await read(),{code:"CN-BJ"});
  assert.equal((await send("1.1.1.1",{...post,legacyId:"region_fail",kind:"bogus"})).ok,false);
  assert.deepEqual(await read(),{code:"CN-BJ"});
  const comment={authorId:id,postId:post.legacyId,targetType:"post",legacyId:"reg_reply",text:"收到"};
  assert.equal((await send("1.1.1.1",comment,"comments/records")).status,200);
  assert.deepEqual(await read(),{code:"AU"});
  assert.equal(count(),1);
  assert.equal((await api.request("GET","/api/collections/lemo_profile_regions/records")).status,404);
  db.exec("UPDATE lemo_profile_regions SET at=1");
  assert.deepEqual(await read(),{code:""});
  db.exec("UPDATE users SET youthBand='14-15' WHERE handle='regiontester'");
  assert.equal(count(),0);
  db.exec("UPDATE users SET youthBand='adult', accountClass='sample',platformSample=1,classRevision=classRevision+1 WHERE handle='regiontester'");
  assert.equal((await send("8.8.8.8",{...post,legacyId:"region_sample",title:"示例"})).status,403);
  assert.equal(count(),0);
  db.exec("UPDATE users SET accountClass='',platformSample=0,classRevision=classRevision+1 WHERE handle='regiontester'");
  rmSync(join(dir,"4.json"));
  assert.equal((await send("8.8.8.8",{...post,legacyId:"region_missing",title:"数据不可用"})).status,200);
  assert.equal(count(),0);
  db.prepare("INSERT INTO lemo_profile_regions VALUES (?,?,?)").run(id,"US",Date.now());
  await superuser.remove("users",id);
  assert.equal(count(),0);
});
