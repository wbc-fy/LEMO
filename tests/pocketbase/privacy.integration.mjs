import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {startPocketBase} from "./instance.mjs";

test("私人收藏与展柜仅限本人，公开和撤回同时覆盖文件及关联记录", async t=>{
 const {api,superuser,baseUrl}=await startPocketBase(t);
 const sign=async handle=>{
  const password=randomBytes(20).toString("hex");
  await superuser.create("users",{handle,name:handle,password,passwordConfirm:password});
  return api.signIn("users",handle,password);
 };
 const owner=await sign("privacyowner"), other=await sign("privacypeer");
 const ownerId=owner.user.id;
 const post=await other.create("posts",{authorId:other.user.id,legacyId:"privacy_post",title:"收藏实测",kind:"text",status:"published"});
 const fav=await owner.create("user_interactions",{ownerId,kind:"fav",postId:post.legacyId});
 const hidden=async (table,id)=>{
  for(const reader of [api,other]){
   assert.equal((await reader.tryGet(table,id)).status,404,table);
   assert.equal((await reader.list(table,'id="'+id+'"')).length,0,table);
  }
 };
 await hidden("user_interactions",fav.id);
 assert.equal((await owner.get("user_interactions",fav.id)).kind,"fav");
 assert.notEqual((await owner.tryUpdate("user_interactions",fav.id,{kind:"like"})).status,200);
 assert.equal((await superuser.list("notifications",'kind="favorite" && postId="privacy_post"')).length,0);
 const old=await superuser.create("notifications",{legacyId:"old_fav",kind:"favorite",actorId:ownerId,actorName:"原收藏人",text:"旧收藏通知",time:new Date().toISOString(),ownerId:other.user.id,postId:post.legacyId});
 await hidden("notifications",old.id);
 await owner.remove("user_interactions",fav.id);
 const set=await owner.create("collection_sets",{legacyId:"private_set",ownerId,title:"私人收藏集",updatedAt:new Date().toISOString()});
 await hidden("collection_sets",set.id);
 await owner.update("collection_sets",set.id,{isPublic:true});
 assert.equal((await api.get("collection_sets",set.id)).title,"私人收藏集");
 await owner.update("collection_sets",set.id,{isPublic:false});
 await hidden("collection_sets",set.id);
 const like=await owner.create("user_interactions",{ownerId,kind:"like",postId:post.legacyId});
 assert.equal((await api.get("user_interactions",like.id)).kind,"like");
 const form=new FormData();
 const file=new Blob([await readFile("public/cabinet/gt.webp")],{type:"image/webp"});
 form.set("ownerId",ownerId);form.set("modelName","私藏");form.set("legacyId","private001");form.set("status","done");form.set("addedAt",new Date().toISOString());form.set("photo",file,"test.webp");
 const row=await owner.create("owned_models",form);
 assert.equal(row.isPublic,false);
 const url=baseUrl+"/api/files/owned_models/"+row.id+"/"+row.photo[0];
 const checkFile=async()=>{
  for(const path of [url,url+"?thumb=640x0"]){
   assert.equal((await fetch(path)).status,404);
   assert.equal((await fetch(path,{headers:{Authorization:other.token}})).status,404);
   assert.equal((await fetch(path,{headers:{Authorization:owner.token}})).status,200);
  }
 };
 await hidden("owned_models",row.id);
 await checkFile();
 assert.notEqual((await other.tryUpdate("owned_models",row.id,{isPublic:true})).status,200);
 const album=new FormData();album.set("photo",file,"photo.webp");album.set("title","照片");album.set("model",row.id);album.set("ownerId",ownerId);album.set("published","true");
 assert.notEqual((await owner.tryCreate("owned_albums",album)).status,200);
 await owner.update("owned_models",row.id,{isPublic:true,note:"本人备注"});
 assert.equal((await api.get("owned_models",row.id)).note,undefined);
 assert.equal((await fetch(url)).status,200);
 const visible=await owner.create("owned_albums",album);
 assert.equal((await api.get("owned_albums",visible.id)).title,"照片");
 await owner.update("owned_models",row.id,{isPublic:false});
 await hidden("owned_albums",visible.id);
 await hidden("owned_models",row.id);
 await checkFile();
 assert.equal((await fetch(baseUrl+"/api/files/owned_albums/"+visible.id+"/"+visible.photo[0])).status,404);
 assert.equal((await owner.get("owned_models",row.id)).note,"本人备注");
 const v=await owner.create("virtual_collectibles",{ownerId,modelName:"模型",legacyId:"virt001",modelId:"testmodel",mode:"quick",completedAt:new Date().toISOString()});
 await hidden("virtual_collectibles",v.id);
});
