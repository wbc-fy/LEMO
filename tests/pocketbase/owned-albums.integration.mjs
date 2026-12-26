import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomBytes} from "node:crypto";
import {startPocketBase} from "./instance.mjs";

test("藏品相册分批公开，私密照片与缩略图受保护，随藏品删除",async t=>{
  const {api,superuser,baseUrl}=await startPocketBase(t);
  async function account(handle){
    const password=randomBytes(20).toString("hex");
    await superuser.create("users",{handle,name:handle,password,passwordConfirm:password,verified:true});
    return api.signIn("users",handle,password);
  }
  const owner=await account("album_owner"), other=await account("album_viewer");
  const item=await owner.create("owned_models",{isPublic:true,ownerId:owner.user.id,legacyId:"om_album",modelName:"测试",status:"done",addedAt:new Date().toISOString(),cover:{gradient:["#112233","#223344"]}});
  const file=new Blob([await readFile("public/cabinet/gt.webp")],{type:"image/webp"});
  const post=(actor,pub,count=1)=>{
    const body=new FormData();
    body.set("title","制作随拍");body.set("lead","0:0,");body.set("ownerId",actor.user.id);body.set("model",item.id);body.set("published",String(pub));
    for(let i=0;i<count;i++)body.append("photo",file,"car"+i+".webp");
    return actor.request("POST","/api/collections/owned_albums/records",body);
  };
  assert.notEqual((await post(other,true)).status,200);
  assert.equal((await post(owner,true,10)).status,400);
  const hidden=await post(owner,false,9), open=await post(owner,true,2);
  assert.equal(hidden.status,200,JSON.stringify(hidden.body.data));
  assert.equal(open.status,200,JSON.stringify(open.body.data));
  assert.equal(hidden.body.photo.length,9);
  assert.equal((await owner.list("owned_albums","")).length,2);
  assert.deepEqual((await api.list("owned_albums","")).map(r=>r.id),[open.body.id]);
  assert.equal((await other.list("owned_albums","")).length,1);
  const lead=(actor,picks)=>actor.request("POST","/api/lemo/cabinet/album-lead",{model:item.id,picks});
  const a=hidden.body.id+":2", b=open.body.id+":1";
  assert.equal(open.body.lead,"");
  assert.equal((await lead(other,[b])).status,403);
  assert.equal((await lead(owner,[a,b])).status,200);
  assert.equal((await api.get("owned_albums",open.body.id)).lead,"1:1,");
  assert.equal((await lead(owner,[a,a])).status,400);
  assert.equal((await lead(owner,[open.body.id+":7"])).status,400);
  assert.equal((await lead(owner,[...Array.from({length:9},(_,i)=>hidden.body.id+":"+i),b])).status,400);
  assert.equal((await lead(owner,[])).status,200);
  assert.equal((await api.get("owned_albums",open.body.id)).lead,"");
  const append = async (actor,album,count,extra={}) => {
    const body=new FormData();
    for (const [key,value] of Object.entries(extra)) body.set(key,value);
    for(let i=0;i<count;i++) body.append("photo",file,"extra"+i+".webp");
    return actor.request("PATCH","/api/collections/owned_albums/records/"+album.id,body);
  };
  const main=await owner.request("POST","/api/lemo/cabinet/album-lead",{model:item.id,picks:[open.body.id+":0",b],whole:open.body.id});
  assert.equal(main.status,200);
  assert.notEqual((await append(other,open.body,1)).status,200);
  assert.notEqual((await append(owner,hidden.body,1)).status,200);
  assert.notEqual((await append(owner,open.body,1,{published:"false"})).status,200);
  const extra=await append(owner,open.body,3);
  assert.equal(extra.status,200,JSON.stringify(extra.body));
  assert.equal(extra.body.photo.length,5);
  assert.deepEqual(extra.body.photo.slice(0,2),open.body.photo);
  assert.equal(extra.body.published,true);
  assert.equal(extra.body.lead,"all");
  assert.equal((await append(owner,open.body,5)).status,400);
  assert.equal((await lead(owner,[b,a])).status,200);
  const full=await append(owner,open.body,4);
  assert.equal(full.status,200);
  assert.equal(full.body.photo.length,9);
  assert.equal(full.body.lead,"1:0,");
  assert.equal((await append(owner,open.body,1)).status,400);
  const usage=await superuser.list("media_usage",'ownerId="'+owner.user.id+'"');
  assert.equal(usage[0].files,18);
  assert.equal(usage[0].bytes,18*file.size);
  const url=r=>baseUrl+"/api/files/owned_albums/"+r.id+"/"+r.photo[0];
  assert.equal((await fetch(url(open.body))).status,200);
  for(const suffix of ["","?thumb=320x320"])assert.equal((await fetch(url(hidden.body)+suffix)).status,404);
  const token=async a=>(await a.request("POST","/api/files/token",{})).body.token;
  assert.equal((await fetch(url(hidden.body)+"?token="+await token(owner))).status,200);
  assert.equal((await fetch(url(hidden.body)+"?token="+await token(other))).status,404);
  assert.notEqual((await other.request("DELETE","/api/collections/owned_albums/records/"+open.body.id)).status,204);
  const edit = (actor,album,photoOrder)=>actor.request("PATCH","/api/collections/owned_albums/records/"+album.id,{basePhotos:album.photo,photoOrder});
  const before=full.body;
  const reversed=before.photo.slice().reverse();
  assert.equal((await edit(other,before,reversed)).status,404);
  assert.equal((await edit(owner,before,[hidden.body.photo[0],...reversed.slice(1)])).status,400);
  assert.equal((await edit(owner,before,[reversed[1],...reversed.slice(1)])).status,400);
  assert.equal((await edit(owner,before,reversed.slice(2))).status,400);
  const sorted=await edit(owner,before,reversed);
  assert.equal(sorted.status,200,JSON.stringify(sorted.body));
  assert.deepEqual(sorted.body.photo,reversed);
  assert.equal(sorted.body.lead,"7:0,");
  assert.equal((await edit(owner,before,reversed.slice(1))).status,400);
  const after=await edit(owner,sorted.body,reversed.slice(1));
  assert.equal(after.status,200);
  assert.deepEqual(after.body.photo,reversed.slice(1));
  assert.equal(after.body.lead,"6:0,");
  assert.equal((await fetch(url(sorted.body))).status,404);
  assert.equal((await fetch(url(after.body))).status,200);
  const quota=(await superuser.list("media_usage",'ownerId="'+owner.user.id+'"'))[0];
  assert.equal(quota.files,17);
  assert.equal(quota.bytes,17*file.size);
  const unpick=await edit(owner,after.body,after.body.photo.filter((_,i)=>i!==6));
  assert.equal(unpick.body.lead,"");
  const last=(await post(owner,false)).body;
  const empty=await edit(owner,last,[]);
  assert.equal(empty.status,200);
  assert.deepEqual(empty.body.photo,[]);
  assert.equal((await append(owner,empty.body,1)).status,200);
  assert.equal((await owner.request("DELETE","/api/collections/owned_models/records/"+item.id)).status,204);
  assert.equal((await owner.list("owned_albums","")).length,0);
});

test("图集与直传共用额度，短时频控不随删图重置",async t=>{
  const secret=randomBytes(24).toString("hex");
  const {api,superuser,baseUrl}=await startPocketBase(t,{PHOTO_INTERNAL_KEY:secret,LEMO_MEDIA_MAX_FILES:"3",LEMO_MEDIA_MAX_BYTES:"220000",LEMO_CABINET_UPLOAD_MINUTE:"3"});
  const file=new Blob([await readFile("public/cabinet/gt.webp")],{type:"image/webp"});
  async function fixture(handle){
    const password=randomBytes(18).toString("hex");
    await superuser.create("users",{handle,name:handle,password,passwordConfirm:password,verified:true});
    const actor=await api.signIn("users",handle,password);
    const item=await actor.create("owned_models",{isPublic:true,ownerId:actor.user.id,legacyId:"om_"+handle,modelName:"测试",status:"done",addedAt:new Date().toISOString(),cover:{gradient:["#112233","#223344"]}});
    return {
      add:async()=>{
        const body=new FormData();
        body.set("title","记录");body.set("ownerId",actor.user.id);body.set("model",item.id);
        body.append("photo",file,"car.webp");
        return actor.request("POST","/api/collections/owned_albums/records",body);
      },
      del:id=>actor.request("DELETE","/api/collections/owned_albums/records/"+id),
      reserve:items=>fetch(baseUrl+"/api/lemo/cabinet/photos",{method:"POST",headers:{"Content-Type":"application/json",Authorization:actor.token,"X-Photo-Key":secret},body:JSON.stringify({action:"reserve",items})})
    };
  }
  const a=await fixture("album_burst");
  // 避免测试恰好落在按分钟计数的两个窗口之间。
  const left = 60000 - Date.now() % 60000;
  if (left < 4000) await new Promise(resolve=>setTimeout(resolve,left+100));
  const first=await a.add();
  assert.equal(first.status,200);
  assert.equal((await a.del(first.body.id)).status,204);
  const burst=await Promise.all([a.add(),a.add(),a.add(),a.add()]);
  assert.deepEqual(burst.map(r=>r.status).sort(),[200,200,429,429]);
  const b=await fixture("album_files");
  assert.equal((await b.reserve([[10,20,30],[10,20,30]])).status,200);
  assert.equal((await b.add()).status,200);
  assert.equal((await b.add()).status,429);
  const c=await fixture("album_bytes");
  assert.equal((await c.add()).status,200);
  assert.equal((await c.reserve([[100,200,160000]])).status,429);
  assert.equal((await c.reserve([[100,200,150000]])).status,200);
  assert.equal((await c.add()).status,429);
});

test("默认共用 2 GiB，追加照片只扣新增空间，超额不改变图集",async t=>{
  const secret=randomBytes(24).toString("hex");
  const {api,superuser,baseUrl}=await startPocketBase(t,{PHOTO_INTERNAL_KEY:secret,LEMO_MEDIA_MAX_FILES:"",LEMO_MEDIA_MAX_BYTES:""});
  const password=randomBytes(18).toString("hex");
  const handle="album_space";
  await superuser.create("users",{handle,name:handle,password,passwordConfirm:password,verified:true});
  const actor=await api.signIn("users",handle,password);
  const item=await actor.create("owned_models",{isPublic:true,ownerId:actor.user.id,legacyId:"om_space",modelName:"测试",status:"done",addedAt:new Date().toISOString(),cover:{gradient:["#112233","#223344"]}});
  const image=new Blob([await readFile("public/cabinet/gt.webp")],{type:"image/webp"});
  const form=new FormData();
  form.set("model",item.id);
  form.set("ownerId",actor.user.id);
  form.set("title","记录");
  form.set("photo",image,"start.webp");
  const path="/api/collections/owned_albums/records";
  const result=await actor.request("POST",path,form);
  assert.equal(result.status,200);
  // 仅在隔离库模拟已有的直传预留，不请求云服务、不生成大文件。
  const reserve=await fetch(baseUrl+"/api/lemo/cabinet/photos",{method:"POST",headers:{"Content-Type":"application/json",Authorization:actor.token,"X-Photo-Key":secret},
    body:JSON.stringify({action:"reserve",items:[[1,1,2**31-2*image.size-2]]})});
  assert.equal(reserve.status,200);
  const append=new FormData();
  append.set("photo",image,"next.webp");
  const target=path+"/"+result.body.id;
  assert.equal((await actor.request("PATCH",target,append)).status,200);
  assert.equal((await actor.request("PATCH",target,append)).status,429);
  const album=await actor.get("owned_albums",result.body.id);
  assert.equal(album.photo.length,2);
  assert.equal(album.photo[0],result.body.photo[0]);
});

test("公开图集送审后本人仍可查看所有照片，其他账号和游客不可见", async t => {
  const {api,superuser,baseUrl} = await startPocketBase(t);
  async function sign(handle, isAdmin = false) {
    const password = randomBytes(20).toString("hex");
    await superuser.create("users",{handle,name:handle,password,passwordConfirm:password,isAdmin});
    return api.signIn("users",handle,password);
  }
  const owner = await sign("album_self"), peer = await sign("album_peer"), admin = await sign("album_mod",true);
  const model = await owner.create("owned_models",{
    isPublic:true,ownerId:owner.user.id,legacyId:"album_pending",modelName:"外拍",status:"done",addedAt:new Date().toISOString(),
  });
  const patrol = body => admin.request("POST","/api/lemo/patrol",body);
  const initial = (await patrol({})).body;
  assert.equal((await patrol({action:"configure",settings:{...initial.settings,mode:"away"},
    revision:0,note:"验证图集权限",confirmed:true})).status,200);
  const form = new FormData();
  form.set("ownerId",owner.user.id);
  form.set("model",model.id);
  form.set("title","照片");
  form.set("published","true");
  for (const name of ["gt.webp","blue.webp"]) {
    form.append("photo",new Blob([await readFile("public/cabinet/"+name)],{type:"image/webp"}),name);
  }
  const row = await owner.create("owned_albums",form);
  assert.match(row.reviewKey,/^wait_/);
  assert.equal(row.photo.length,2);
  const ticket = async actor => (await actor.request("POST","/api/files/token",{})).body.token;
  const mine = await ticket(owner), theirs = await ticket(peer);
  for (const actor of [api,peer]) assert.equal((await actor.tryGet("owned_albums",row.id)).status,404);
  for (const name of row.photo) {
    for (const size of ["","&thumb=320x320"]) {
      const url = baseUrl+"/api/files/owned_albums/"+row.id+"/"+name+"?"+size;
      const get = (key,actor) => fetch(url+"&token="+key,{headers:actor ? {Authorization:actor.token} : {}});
      assert.equal((await fetch(url)).status,404);
      assert.equal((await get(mine)).status,404);
      assert.equal((await get(theirs,peer)).status,404);
      assert.equal((await get(mine,peer)).status,404);
      const res = await get(mine,owner);
      assert.equal(res.status,200);
      assert.ok((await res.arrayBuffer()).byteLength>0);
    }
  }
});
