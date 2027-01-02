import { verifyCabinetKit } from "./cabinet-kit.integration.mjs";
import { verifySiteCatalog } from "./site-catalog.integration.mjs";
import { verifySharedProfile } from "./shared-profile.integration.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startPocketBase } from "./instance.mjs";

const root = "/api/lemo/international/";
const origin = "http://localhost:14329";
const claims = token => JSON.parse(Buffer.from(token.split(".")[1],"base64url"));
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|systemroot|temp|tmp|windir|comspec|home|userprofile)$/i.test(key)));

async function request(base, path, token, body, from = origin, method = body ? "POST" : "GET") {
  const headers = { Origin:from, "Content-Type":"application/json" };
  if (token) headers.Authorization = token;
  const result = await fetch(base + path, { method, headers, body:JSON.stringify(body), redirect:"error",
    signal:AbortSignal.timeout(10000) });
  return { status:result.status, body:result.status === 204 ? null : await result.json() };
}

test("两台隔离原站 PB 共用已确认的身份，业务记录和凭据按站隔离", { timeout:360000 }, async t => {
  const shared = { LEMO_SHARED_ACCOUNT:"1", LEMO_COMMUNITY_ORIGIN:origin, LEMO_BRIDGE_SECRET:randomBytes(32).toString("hex") };
  const cn = await startPocketBase(t, { ...shared, LEMO_EDITION:"cn", LEMO_COMMUNITY_REGION:"测试区",
    LEMO_COMMUNITY_RECIPIENT:"测试接收方", LEMO_COMMUNITY_VERSION:"1", LEMO_COMMUNITY_CONTACT:"help@example.invalid",
    LEMO_COMMUNITY_RIGHTS:"站内申请" }, {baseEnv});
  const worker = randomBytes(32).toString("hex");
  const internal = randomBytes(32).toString("hex");
  const full = await startPocketBase(t, { ...shared, LEMO_EDITION:"legacy", LEMO_INTERNAL_SECRET:internal,
    LEMO_AI_REVIEW:"relaxed", LEMO_GREEN_WORKER_TOKEN:worker,
    LEMO_PB_ORIGIN:cn.baseUrl, LEMO_SECURITY_STRICT:"1" }, {baseEnv});
  const cnDb = new DatabaseSync(join(cn.dataDir,"data.db"));
  const localDb = new DatabaseSync(join(full.dataDir,"data.db"));
  try {
    const here = (...args) => request(full.baseUrl,...args);
    const there = (...args) => request(cn.baseUrl,...args);
    const web = root+"web";
    const identity = root+"identity";
    const login = async handle => {
      const password = randomBytes(18).toString("hex");
      const user = await cn.api.create("users",{handle,name:"演练",password,passwordConfirm:password,ageBand:"adult"});
      const client = await cn.api.signIn("users",handle,password);
      const account = async action => client.request("POST",root+"account",{action,revision});
      const {revision} = (await client.request("POST",root+"account",{action:"status"})).body;
      assert.equal((await account("accept")).status,403);
      cnDb.prepare("UPDATE users SET smsReceipt=? WHERE id=?").run("v1."+randomBytes(36).toString("hex"),user.id);
      if (handle === "shared_a") cnDb.prepare("UPDATE users SET isAdmin=1 WHERE id=?").run(user.id);
      const {code} = (await account("accept")).body;
      assert.ok(code);
      assert.equal((await here(web,null,{code},"http://localhost:19999")).status,403);
      assert.equal((await here(web,null,{code,id:user.id})).status,403);
      const result = await here(web,null,{code});
      assert.equal(result.status,200);
      assert.equal((await here(web,null,{code})).status,403);
      const {token,subject,record,webCode} = result.body;
      assert.deepEqual(Object.keys(result.body).sort(),["record","subject","token","webCode"]);
      assert.match(token,/^lweb_/);
      assert.notEqual(record.id,user.id);
      for (const key of ["smsReceipt","password","tokenKey","_lemoSharedBound"]) assert.equal(key in record,false);
      const tools = await there(web,null,{webCode});
      assert.equal(tools.status,200);
      assert.equal(tools.body.subject,subject);
      assert.match(claims(token).toolSid,/^[a-f0-9]{64}$/);
      assert.equal(claims(token).toolSid,claims(tools.body.token).sid);
      assert.equal(tools.body.record.id,user.id);
      assert.equal((await there(web,null,{webCode})).status,403);
      assert.equal((await here(identity,tools.body.token,{})).status,401);
      assert.equal((await there(identity,token,{})).status,401);
      assert.equal((await here(identity,token,{})).body.record?.id,record.id);
      assert.equal((await here("/api/lemo/sms/status",token)).body.bound,true);
      const row = localDb.prepare("SELECT smsReceipt,isAdmin FROM users WHERE id=?").get(record.id);
      assert.equal(row.smsReceipt,"");
      assert.equal(row.isAdmin,0);
      return {id:record.id, original:user.id, client, token, account, tools:tools.body.token, password};
    };
    const a = await login("shared_a");
    const b = await login("shared_b");
    const lookup = (code, extra={}) => fetch(full.baseUrl + root+"legacy-owner", {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,...extra}),
    });
    const ticket = (await a.account("issue")).body.code;
    assert.ok(ticket);
    assert.equal((await here(root+"legacy-owner",null,{code:ticket})).status,403);
    assert.equal((await lookup(ticket,{site:b.id})).status,403);
    assert.deepEqual(await (await lookup(ticket)).json(),{site:a.id});
    assert.equal((await lookup(ticket)).status,403);
    if (process.env.LEMO_HANDOFF_AVD === "handoff01a2") {
      const { auditHandoff } = await import("./android-handoff.mjs");
      await auditHandoff(cn, await login("handoff_fixture"), there, origin);
    }
    const history = "/api/collections/agent_conversations/records";
    const chat = await here(history, a.token, {
      ownerId:a.id, title:"小乐联验", lastMessageAt:new Date().toISOString(),
    });
    assert.equal(chat.status,200);
    const conversation = history + "/" + chat.body.id;
    assert.equal((await here(conversation,a.token)).body.ownerId,a.id);
    assert.equal((await here(conversation,b.token)).status,404);
    assert.equal((await there(history,a.tools)).status,403);
    const usage = "/api/lemo/agent/usage";
    const turn = {action:"consume",requestId:"req-shared-cabinet"};
    assert.equal((await here(usage,a.token,turn)).status,401);
    const consume = () => fetch(full.baseUrl + usage, {
      method:"POST", body:JSON.stringify(turn),
      headers:{Authorization:"Bearer " + a.token, "Content-Type":"application/json", "X-Lemo-Internal-Key":internal},
    });
    const first = await consume();
    assert.equal(first.status,200);
    assert.equal((await first.json()).duplicate,false);
    assert.equal((await (await consume()).json()).duplicate,true);
    const collectionId = (db, name) => db.prepare("SELECT id FROM _collections WHERE name=?").get(name).id;
    const writer = b.client;
    const shop = {ownerId:b.original,platform:"other",url:"https://example.invalid/shop-ok",label:"协议店"};
    assert.equal((await writer.tryCreate("shops",shop)).status,403);
    const store = await cn.superuser.create("shops",shop);
    assert.equal((await writer.tryUpdate("shops",store.id,{label:"修改"})).status,403);
    await writer.remove("shops",store.id);
    const shops = "/api/collections/shops/records";
    const createdShop = await here(shops,b.token,{...shop,ownerId:b.id});
    assert.equal(createdShop.status,200);
    assert.equal((await here(shops+"/"+createdShop.body.id,b.token,{label:"修改"},origin,"PATCH")).status,200);
    const interaction = {ownerId:b.original,postId:"legacy_sample"};
    const deniedLike = await writer.tryCreate("user_interactions",{...interaction,kind:"like"});
    assert.equal(deniedLike.status,403);
    assert.match(deniedLike.body.message,/工具站未开放帖子点赞/);
    const fav = await writer.create("user_interactions",{...interaction,kind:"fav"});
    assert.equal(cnDb.prepare("SELECT COUNT(*) AS n FROM user_interactions WHERE kind='like' AND ownerId=?").get(b.original).n,0);
    await writer.remove("user_interactions",fav.id);
    const candidate = {legacyId:"domestic_test",authorId:b.original,title:"测试投稿",board:"广场",kind:"text"};
    for (const status of ["published","draft","pending"]) {
      assert.equal((await writer.tryCreate("posts", {...candidate,status})).status,403);
    }
    assert.equal(cnDb.prepare("SELECT COUNT(*) AS n FROM posts WHERE legacyId=?").get(candidate.legacyId).n,0);
    assert.equal((await writer.tryCreate("follows", {ownerId:b.original,targetId:a.original})).status,403);
    for (const collection of ["mod_parts","upload_reservations","comment_reactions","mod_part_likes"]) {
      const rejected = await writer.tryCreate(collection, { ownerId:b.original, authorId:b.original });
      assert.notEqual(rejected.status,200,collection);
    }
    // 工具站隐藏旧社区内容，集合名和底层集合编号一致。保留管理入口和公开目录。
    for (const name of ["posts","comments","comment_reactions","follows"]) {
      for (const collection of [name,collectionId(cnDb,name)]) {
        const path = "/api/collections/"+collection+"/records";
        assert.equal((await writer.request("GET",path)).status,403,name);
        assert.equal((await there(path,null)).status,403,name);
      }
    }
    assert.equal((await a.client.request("GET","/api/collections/posts/records")).status,200);
    for (const key of ["author-posts","comment-engagement","my-follows"]) {
      assert.equal((await writer.request("GET","/api/lemo/"+key)).status,403,key);
    }
    assert.equal((await writer.request("POST","/api/lemo/posts/view",{legacyId:"legacy_sample"})).status,403);
    assert.equal((await writer.request("GET","/api/collections/mod_parts/records")).status,200);
    const youth = "/api/lemo/youth";
    assert.equal((await there(youth,a.tools,{action:"status",accountId:a.original})).status,200);
    assert.equal((await there(youth,a.tools,{action:"status",accountId:b.original})).status,403);
    assert.equal((await here(youth,a.token,{action:"status",accountId:a.id})).status,403);
    const email = "processor@example.invalid";
    const password = randomBytes(18).toString("hex");
    await full.superuser.create("processing_workers",{email,password,passwordConfirm:password});
    const processor = await full.api.signIn("processing_workers",email,password);
    const queued = await full.superuser.create("upload_jobs",{
      partId:"part_loop",ownerId:"owner_loop",inputKey:"mod-parts/owner_loop/test.glb",
      stage:"download",status:"pending",attempts:0,retryBase:0,
    });
    const claim = { jobId:queued.id, workerId:"shared_worker",leaseMs:60000,maxAttempts:2 };
    const jobs = "/api/lemo/worker/jobs/";
    assert.equal((await here(jobs+"claim",a.token,claim)).status,403);
    assert.equal((await here("/api/collections/posts/records",processor.token)).status,403);
    const claimed = await here(jobs+"claim",processor.token,claim);
    assert.equal(claimed.status,200);
    assert.equal(claimed.body.job.id,queued.id);
    assert.equal((await here(jobs+"settle",processor.token,{
      jobId:queued.id,workerId:claim.workerId,leaseToken:claimed.body.job.leaseToken,
      status:"succeeded",outputKey:"out.glb",pieces:2,
    })).status,200);
    assert.equal((await full.superuser.get("upload_jobs",queued.id)).status,"succeeded");
    assert.notEqual(a.id,b.id);
    assert.notEqual(claims(a.token).toolSid,claims(b.tools).sid);
    for (const name of ["owned_models","owned_albums","owned_model_parts","collection_sets","kits"]) {
      for (const key of [name,collectionId(localDb,name)]) {
        assert.equal((await here("/api/collections/"+key+"/records",a.token)).status,403);
        assert.equal((await here("/api/files/"+key+"/abcdefghijklmnop/sample.png",a.token)).status,403);
      }
    }
    for (const name of ["posts","comments","private_messages","mod_parts"]) {
      for (const key of [name,collectionId(cnDb,name)]) {
        assert.equal((await there("/api/collections/"+key+"/records",a.tools)).status,403);
        assert.equal((await there("/api/files/"+key+"/abcdefghijklmnop/sample.png",a.tools)).status,403);
      }
    }
    assert.equal((await here("/api/lemo/cabinet/journal",a.token)).status,403);
    assert.equal((await there("/api/lemo/messages/conversations",a.tools)).status,403);
    assert.equal((await there("/api/lemo/cabinet/journal",a.tools)).body.owner,a.original);
    const model = new FormData();
    model.set("name","回环模型");
    model.set("photo", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")], { type:"image/png" }), "sample.png");
    const kit = await cn.superuser.create("kits",model);
    for (const key of ["kits",kit.collectionId]) {
      const path = "/api/files/"+key+"/"+kit.id+"/"+kit.photo;
      const file = await fetch(cn.baseUrl+path,{headers:{ Origin:origin, Authorization:a.tools }, redirect:"error"});
      assert.equal(file.status,200);
      assert.equal(file.headers.get("content-type"),"image/png");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()),Buffer.from(await model.get("photo").arrayBuffer()));
      assert.equal((await here(path,a.token)).status,403);
    }
    assert.equal((await here(identity,a.token,{},"http://localhost:18000")).status,401);
    const profile = "/api/collections/users/records/" + a.id;
    // 仅向回环 PB 领取和回传合成结果，不启动审核进程或访问外部服务。
    const green = body => fetch(full.baseUrl + "/api/lemo/internal/green", {
      method:"POST", headers:{ "Content-Type":"application/json", "X-Lemo-Green":worker },
      body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(10000),
    });
    await verifySharedProfile({a,b,cn,cnDb,full,here,there,green,origin});
    const exhibit = await cn.superuser.create("owned_models",{
      isPublic:true,ownerId:a.original,legacyId:"local_exhibit",modelName:"仅保留在工具端",status:"display",
      addedAt:new Date().toISOString(),cover:{gradient:["#123456","#234567"]},
    });
    const special = await full.superuser.create("kits",{name:"站点专属",brand:"测试厂",siteCatalog:true});
    const similar = await full.superuser.create("kits",{name:"联验推荐",brand:"测试厂",siteCatalog:true});
    await full.superuser.create("kits",{name:"未授权档案",brand:"测试厂"});
    await cn.superuser.create("kits",{id:special.id,name:"国内同号",brand:"国内厂"});
    await verifyCabinetKit({cn,cnDb,a,b,special,similar,there,origin});
    const kitPath = "/api/lemo/site-kits?id=" + special.id;
    assert.equal((await here(kitPath,null)).status,401);
    assert.deepEqual((await here(kitPath,a.token)).body.items,[{ id:special.id,title:"站点专属" }]);
    const detailPath = kitPath + "&detail=1";
    assert.equal((await here(detailPath,null)).status,401);
    const detail = (await here(detailPath,a.token)).body;
    assert.equal(detail.items[0].brand,"测试厂");
    assert.deepEqual(detail.related,[{id:similar.id,title:"联验推荐"}]);
    localDb.prepare("UPDATE kits SET siteCatalog=0 WHERE id=?").run(special.id);
    assert.deepEqual((await here(detailPath,a.token)).body,{items:[],related:[],more:false});
    localDb.prepare("UPDATE kits SET siteCatalog=1 WHERE id=?").run(special.id);
    const linkPath = "/api/collections/owned_model_parts/records";
    const link = {ownedModelId:exhibit.id,siteRef:"kit:" + special.id};
    const rejected = await a.client.tryCreate("owned_model_parts",link);
    assert.equal(rejected.status,403,JSON.stringify(rejected.body));
    const created = await there(linkPath,a.tools,link);
    assert.equal(created.status,200,JSON.stringify(created.body));
    assert.notEqual((await there(linkPath,b.tools,link)).status,200);
    assert.equal((await there(linkPath,a.tools,{...link,note:"夹带内容"})).status,403);
    const rowPath = linkPath+"/"+created.body.id;
    assert.equal((await there(rowPath,a.tools)).body.siteRef,link.siteRef);
    assert.equal((await a.client.request("GET",rowPath)).body.siteRef,"kit:hidden");
    assert.equal((await there(rowPath,a.tools)).body.siteRef,link.siteRef);
    const scoped = "?filter="+encodeURIComponent('siteRef="'+link.siteRef+'"');
    assert.equal((await a.client.request("GET",linkPath+scoped)).status,403);
    assert.equal((await a.client.request("GET",linkPath+"?sort=-siteRef")).status,403);
    assert.equal((await a.client.request("GET","/api/collections/owned_models/records?filter="+
      encodeURIComponent('owned_model_parts_via_ownedModelId.siteRef?="'+link.siteRef+'"'))).status,403);
    assert.equal((await there(linkPath+scoped,a.tools)).body.items[0].id,created.body.id);
    const unlink = rowPath + "?unlink=" + created.body.id;
    assert.equal((await a.client.request("DELETE",rowPath)).status,403);
    assert.equal((await there(rowPath,a.tools,undefined,origin,"DELETE")).status,403);
    assert.equal((await there(rowPath+"?unlink=wrong",a.tools,undefined,origin,"DELETE")).status,403);
    assert.notEqual((await there(unlink,b.tools,undefined,origin,"DELETE")).status,204);
    assert.equal((await a.client.request("DELETE",unlink)).status,204);
    const again = await there(linkPath,a.tools,link);
    assert.equal(again.status,200);
    const second = linkPath + "/" + again.body.id + "?unlink=" + again.body.id;
    assert.equal((await a.client.request("GET",linkPath+"/"+again.body.id)).body.siteRef,"kit:hidden");
    assert.equal((await fetch(cn.baseUrl + second, {method:"DELETE",headers:{Origin:origin,Authorization:a.tools}})).status,204);
    assert.equal((await a.client.request("GET","/api/collections/owned_models/records/"+exhibit.id)).status,200);
    assert.equal((await there(linkPath+"/"+created.body.id,a.tools)).status,404);
    const comments = "/api/collections/comments/records";
    const leaveMessage = () => here(comments,b.token,{authorId:b.id,legacyId:randomBytes(10).toString("hex"),
      postId:exhibit.id,targetType:"owned",text:"做得真好",time:new Date().toISOString()});
    const message = await leaveMessage();
    assert.equal(message.status,200,message.body.message);
    assert.equal((await here(comments+"/"+message.body.id,b.token)).status,200);
    assert.equal(cnDb.prepare("SELECT COUNT(*) AS n FROM comments WHERE postId=?").get(exhibit.id).n,0);
    assert.equal(localDb.prepare("SELECT modelName FROM owned_models WHERE id=?").get(exhibit.id).modelName,"共享展品");
    cnDb.prepare("UPDATE owned_models SET commentsClosed=1 WHERE id=?").run(exhibit.id);
    assert.notEqual((await leaveMessage()).status,200);
    assert.notEqual((await here(comments+"/"+message.body.id,b.token)).status,200);
    assert.notEqual((await here(comments+'?filter='+encodeURIComponent('postId="'+exhibit.id+'"'),b.token)).status,200);
    cnDb.prepare("UPDATE owned_models SET commentsClosed=0,isPublic=0 WHERE id=?").run(exhibit.id);
    assert.notEqual((await leaveMessage()).status,200);
    localDb.prepare("UPDATE users SET accountClass='test',servicePaused=1,classRevision=classRevision+1 WHERE id=?").run(a.id);
    assert.equal((await here(identity,a.token,{})).status,401);
    localDb.prepare("UPDATE users SET accountClass='member',servicePaused=0,classRevision=classRevision+1 WHERE id=?").run(a.id);
    const follows = "/api/collections/follows/records";
    assert.equal((await here(follows,a.token,{ownerId:a.id,targetId:b.id})).status,200);
    assert.notEqual((await here(follows,a.token,{ownerId:b.id,targetId:a.id})).status,200);
    assert.equal((await here("/api/lemo/my-follows",b.token)).body.followers[0].id,a.id);
    assert.equal(cnDb.prepare("SELECT count(*) AS n FROM follows").get().n,0);
    for (const path of ["/api/collections/users/auth-refresh","/api/collections/users/records",
      "/api/batch","/api/realtime","/api/lemo/sms/bind","/api/files/token",root+"account"])
      assert.equal((await here(path,a.token,{})).status,403);
    assert.equal((await here("/api/collections/users/records/"+a.id,a.token,{email:"x@example.invalid"},origin,"PATCH")).status,401);
    // 配对端仍走原站收发，重试不能产生重复私信，工具端不落内容。
    const mail = "/api/lemo/messages/";
    const payload = { recipientId:b.id, text:"合成模型配色讨论", clientToken:randomBytes(16).toString("hex") };
    const sent = await here(mail+"send",a.token,payload);
    assert.equal(sent.status,200,JSON.stringify(sent.body));
    const messageId = sent.body.message.id;
    assert.equal((await here(mail+"send",a.token,payload)).body.message.id,messageId);
    assert.equal((await here(mail+"read",b.token,{peerId:a.id})).body.marked,1);
    assert.equal((await here(mail+"hide",b.token,{messageId})).status,200);
    assert.equal((await writer.request("POST",mail+"send",{recipientId:a.original,text:"工具端不可发送"})).status,403);
    assert.equal(cnDb.prepare("SELECT count(*) AS n FROM private_messages").get().n,0);
    const patrol = "/api/lemo/patrol";
    const manage = body => here(patrol,b.token,body);
    assert.equal((await here(patrol,a.token,{})).status,403);
    assert.equal((await manage({})).status,403);
    localDb.prepare("UPDATE users SET isAdmin=1 WHERE id=?").run(b.id);
    const {verifyConfirmation} = await import("./paired-confirmation.integration.mjs");
    await verifyConfirmation({here,there,origin,a,b,cn,cnDb,localDb});
    await verifySiteCatalog({here,there,origin,a,b,cn,full,localDb});
    const initial = await manage({});
    assert.equal(initial.status,200);
    const note = "合成数据审核";
    const settings = { ...initial.body.settings, mode:"away" };
    assert.equal((await manage({ action:"configure",settings,revision:0,note,confirmed:true })).status,200);
    const posts = "/api/collections/posts/records";
    const submit = (legacyId,kitId=kit.id) => here(posts,a.token,{ legacyId,authorId:a.id,title:"回环投稿",kind:"text",status:"published",kitId });
    const missing = "missing00000001";
    assert.equal((await submit("bad_kit",missing)).status,400);
    assert.equal(localDb.prepare("SELECT COUNT(*) AS n FROM posts WHERE legacyId='bad_kit'").get().n,0);
    assert.equal(localDb.prepare("SELECT COUNT(*) AS n FROM kits WHERE id=?").get(missing).n,0);
    const existing = await cn.superuser.create("kits",{ name:"工具端另一型号" });
    await full.superuser.create("kits",{ id:existing.id,name:"原有档案" });
    const reference = await here(posts,a.token,{ legacyId:"existing_kit",authorId:a.id,title:"原有型号",kind:"text",status:"draft",kitId:existing.id });
    assert.equal(reference.status,200,JSON.stringify(reference.body));
    assert.equal(localDb.prepare("SELECT name FROM kits WHERE id=?").get(existing.id).name,"原有档案");
    await cn.superuser.remove("kits",existing.id);
    const edit = await here(posts+"/"+reference.body.id,a.token,{title:"更新说明"},origin,"PATCH");
    assert.equal(edit.status,200);
    assert.equal(edit.body.kitId,existing.id);
    assert.equal((await here(posts+"/"+reference.body.id,a.token,{kitId:missing},origin,"PATCH")).status,400);
    const pending = await submit("shared_post_a");
    assert.equal(pending.status,200,pending.body.message);
    assert.equal(pending.body.status,"pending");
    assert.equal(pending.body.kitId,kit.id);
    const linked = localDb.prepare("SELECT name,brand,photo FROM kits WHERE id=?").get(kit.id);
    assert.equal(linked.name,"共享型号 " + kit.id);
    assert.equal(linked.brand,"");
    assert.ok(!linked.photo || linked.photo === "[]");
    const approve = () => manage({ action:"approve",id:pending.body.id,kind:"posts",checked:true,note,updated:pending.body.updated });
    cnDb.prepare("UPDATE users SET smsReceipt='' WHERE id=?").run(a.original);
    assert.equal((await approve()).status,403);
    assert.equal(localDb.prepare("SELECT status FROM posts WHERE id=?").get(pending.body.id).status,"pending");
    assert.equal((await here(identity,a.token,{})).status,401);
    cnDb.prepare("UPDATE users SET smsReceipt=? WHERE id=?").run("v1."+randomBytes(36).toString("hex"),a.original);
    assert.equal((await a.account("revoke")).status,200);
    assert.equal((await here(conversation,a.token)).status,401);
    assert.equal((await consume()).status,401);
    assert.equal((await here(detailPath,a.token)).status,401);
    assert.equal((await here(mail+"send",a.token,payload)).status,401);
    assert.equal((await approve()).status,403);
    assert.equal((await here(identity,a.token,{})).status,401);
    assert.equal((await there(identity,a.tools,{})).status,401);
    assert.equal((await here(identity,b.token,{})).body.record.id,b.id);
    const next = await here(web,null,{code:(await a.account("accept")).body.code});
    assert.equal(next.body.record.id,a.id);
    assert.equal(next.body.record.name,"更新昵称");
    assert.notEqual(claims(next.body.token).toolSid,claims(a.tools).sid);
    assert.equal((await here(identity,a.token,{})).status,401);
    // 作者已退出，审核仅凭当前有效授权，不能借管理员的手机号状态。
    assert.equal((await here(root+"logout",next.body.token,{})).status,200);
    const approved = await approve();
    assert.equal(approved.status,200,approved.body.message);
    assert.equal((await here(posts+"/"+pending.body.id,b.token)).body.status,"published");
    const liked = await here("/api/collections/user_interactions/records",b.token,{ownerId:b.id,postId:"shared_post_a",kind:"like"});
    assert.equal(liked.status,200,liked.body.message);
    assert.equal(liked.body.ownerId,b.id);
    const byKit = await here(posts+"?filter="+encodeURIComponent('kitId="'+kit.id+'" && status="published"'),b.token);
    assert.deepEqual(byKit.body.items.map(p=>p.legacyId),["shared_post_a"]);
    assert.equal((await here(posts+"?expand=kitId",b.token)).status,403);
    assert.equal((await there("/api/collections/kits/records/"+kit.id,b.tools)).body.name,"回环模型");
    assert.equal(cnDb.prepare("SELECT count(*) AS n FROM posts WHERE legacyId=?").get("shared_post_a").n,0);
    cnDb.prepare("INSERT INTO lemo_patrol_config(id,revision,settings) VALUES(1,1,?)")
      .run(JSON.stringify({...settings,mode:"stop"}));
    assert.equal((await here(posts+"/"+pending.body.id,b.token)).status,200);
    assert.equal((await here(follows,b.token,{ownerId:b.id,targetId:a.id})).status,403);
    const report = await here("/api/collections/reports/records",b.token,{reporterId:b.id,targetKind:"post",
      targetId:pending.body.id,postId:pending.body.id,reason:"abuse",status:"pending"});
    assert.equal(report.status,200,report.body.message);
    localDb.prepare("UPDATE users SET isAdmin=0 WHERE id=?").run(b.id);
    assert.equal((await here(root+"logout",b.token,{})).status,200);
    assert.equal((await here(identity,b.token,{})).status,401);
    assert.equal((await there(identity,b.tools,{})).status,401);
  } finally { localDb.close(); cnDb.close(); }
});
