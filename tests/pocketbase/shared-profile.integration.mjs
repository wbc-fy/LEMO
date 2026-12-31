import assert from "node:assert/strict";

// 沿用 shared-account.integration 的两台回环 PB，不启动额外服务。
export async function verifySharedProfile({ a,b,cn,cnDb,full,here,there,green,origin }) {
  const profile = "/api/collections/users/records/" + a.id;
  const read = async () => {
    const res = await here(profile,a.token);
    assert.equal(res.status,200);
    return res.body;
  };
  const original = await cn.superuser.get("users",a.original);
  const projected = await read();
  assert.equal(projected.handle,original.handle);
  assert.equal(projected.name,original.name);
  assert.equal(projected.bio,original.bio);
  assert.notEqual(projected.id,original.id);
  for (const token of [a.token,b.token])
    assert.equal((await here(profile,token,{name:"另设昵称"},origin,"PATCH")).status,403);

  const own = "/api/collections/users/records/" + a.original;
  for (const body of [{isAdmin:true},{handle:"impersonate"},{name:"禁止混写",verified:true},{email:"other@example.invalid"}])
    assert.ok([401,403].includes((await there(own,a.tools,body,origin,"PATCH")).status));
  assert.equal((await there(own,b.tools,{name:"冒名"},origin,"PATCH")).status,403);
  const saved = await there(own,a.tools,{name:"同步昵称",bio:"共享简介"},origin,"PATCH");
  assert.equal(saved.status,200,saved.body.message);
  assert.equal((await read()).name,"同步昵称");
  assert.equal((await read()).bio,"共享简介");

  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const avatar = new FormData();
  avatar.set("avatar",new Blob([bytes],{type:"image/png"}),"avatar.png");
  const response = await fetch(cn.baseUrl+own, { method:"PATCH", headers:{Authorization:a.tools,Origin:origin},
    body:avatar, redirect:"error",signal:AbortSignal.timeout(10000) });
  const uploaded = await response.json();
  assert.equal(response.status,200,uploaded.message);
  assert.ok(uploaded.avatar);
  const style = {gradient:["#112233","#778899"],emoji:"📷"};
  cnDb.prepare("UPDATE users SET name=?, bio=?, avatarStyle=? WHERE id=?").run(
    "更新昵称","原站简介",JSON.stringify({...style,url:"https://example.invalid/ignored"}),a.original);
  const fresh = await read();
  assert.equal(fresh.name,"更新昵称");
  assert.equal(fresh.bio,"原站简介");
  assert.deepEqual(fresh.avatarStyle,{...style,sourceAvatar:{id:a.original,file:uploaded.avatar}});
  assert.equal(fresh.handle,original.handle);
  assert.equal(fresh.id,a.id);
  assert.equal((await here("/api/collections/users/records/"+b.id,b.token)).body.name,"演练");

  // 用真实原站投稿路径代替独立编辑资料，以本地合成回执验证领取后撤权和恢复。
  const posts = "/api/collections/posts/records";
  const draft = await here(posts,a.token,{legacyId:"shared_review_photo",authorId:a.id,kind:"text",
    title:"撤权取图",covers:[style],status:"published",hasImages:true});
  assert.equal(draft.status,200,draft.body.message);
  const form = new FormData();
  form.set("photo",new Blob([bytes],{type:"image/png"}),"sample.png");
  const upload = await fetch(full.baseUrl+posts+"/"+draft.body.id+"?postCoverIndex=0", {
    method:"PATCH",headers:{Authorization:a.token,Origin:origin},redirect:"error",
    body:form,signal:AbortSignal.timeout(10000),
  });
  assert.equal(upload.status,200);
  const job = (await (await green({action:"claim"})).json()).result;
  assert.match(job.text,/撤权取图/);
  assert.equal(job.images,1);
  const proof = {ticket:job.ticket,nonce:job.nonce};
  const image = () => green({...proof,action:"image",index:0});
  const finish = () => green({...proof,action:"finish",results:["none","none"],error:false});
  assert.deepEqual(Buffer.from(await (await image()).arrayBuffer()),bytes);
  const consent = cnDb.prepare("UPDATE lemo_community_consent SET revoked=? WHERE owner=?");
  consent.run(Date.now(),a.original);
  assert.equal((await image()).status,409);
  assert.equal((await finish()).status,409);
  consent.run(0,a.original);
  cnDb.prepare("UPDATE users SET youthBand='pending' WHERE id=?").run(a.original);
  assert.equal((await image()).status,409);
  assert.equal((await finish()).status,409);
  cnDb.prepare("UPDATE users SET youthBand='adult' WHERE id=?").run(a.original);
  assert.equal((await finish()).status,200);
  assert.equal((await here(posts+"/"+draft.body.id,a.token)).body.status,"published");
}
