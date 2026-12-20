// 仅隔离临时库与本机回环地址，供应商和人机验证均为本地替身。
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
const dir = mkdtempSync(join(tmpdir(), "lemo-sms-"));
const secret = randomBytes(32).toString("hex");
let sends = 0;
const mock = createServer(async (req,res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const valid = req.headers["x-lemo-internal-key"] === secret;
  let result = { ok: false };
  if (valid && req.url === "/api/turnstile/verify" && body.token === "local") result = { ok:true, verified:true };
  if (valid && req.url === "/api/internal/sms") {
    if (body.action === "send") { sends++; result = { ok:true }; }
    if (body.action === "check" && body.verifyCode === "123456") result = { ok:true, receipt:"v1." + "x".repeat(80) };
  }
  res.setHeader("content-type","application/json");
  res.end(JSON.stringify(result));
});
mock.listen(0,"127.0.0.1");
await once(mock,"listening");
const port = createServer().listen(0,"127.0.0.1");
await once(port, "listening");
const addr = "127.0.0.1:" + port.address().port;
await new Promise(r=>port.close(r));
const rootPassword = randomBytes(20).toString("hex");
const init = spawnSync(resolve(process.argv[2] || "backend/pocketbase.exe"),
 ["superuser","upsert","root@example.org",rootPassword,"--dir="+dir,"--hooksDir="+resolve("backend/pb_hooks"),"--migrationsDir="+resolve("backend/pb_migrations")],
 {windowsHide:true,encoding:"utf8"});
if (init.status !== 0) { mock.close(); rmSync(dir,{recursive:true,force:true}); throw Error("临时库初始化失败"); }
const child = spawn(resolve(process.argv[2] || "backend/pocketbase.exe"),
  ["serve","--http="+addr,"--dir="+dir,"--hooksDir="+resolve("backend/pb_hooks"),"--migrationsDir="+resolve("backend/pb_migrations"),"--hooksWatch=false"], {
    windowsHide:true, env: { PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, TEMP:tmpdir(),
      LEMO_SMS_ENABLED:"1", LEMO_INTERNAL_SECRET:secret, TURNSTILE_SECRET:"test", LEMO_SMS_DAILY_LIMIT:"2",
      LEMO_VERIFY_URL:"http://127.0.0.1:"+mock.address().port+"/api/turnstile/verify" }
  });
let logs="";
for (const stream of [child.stdout,child.stderr]) stream.on("data",d=>{ logs=(logs+d).slice(-3500); });
const base = "http://"+addr+"/api/";
async function post(path,body,expected=200,token="") {
  const res = await fetch(base+path,{method:"POST",headers:{"Content-type":"application/json",Authorization:token},body:JSON.stringify(body)});
  const data = await res.json();
  assert.equal(res.status,expected,path+" "+JSON.stringify(data).slice(0,250));
  return data;
}
try {
  for(let i=0;i<120;i++) {
    if(await fetch(base+"health").then(r=>r.ok).catch(()=>false)) break;
    if(child.exitCode!==null) throw Error("启动失败");
    await sleep(200);
  }
  const user={handle:"player1",password:"testpass1390",passwordConfirm:"testpass1390",name:"test",turnstileToken:"local",smsPhone:"13800000000",smsCode:"123456"};
  const users="collections/users/";
  await post(users+"records",{...user,smsReceipt:"fake"},400);
  await post("lemo/sms/send",{smsPhone:user.smsPhone,turnstileToken:"no"},400);
  await post("lemo/sms/send",{smsPhone:user.smsPhone,turnstileToken:"local"});
  await post("lemo/sms/send",{smsPhone:user.smsPhone,turnstileToken:"local"},429);
  await post(users+"records",{...user,smsCode:"000000"},400);
  const rec=await post(users+"records",{...user,isAdmin:true});
  assert.ok(!rec.smsReceipt && !rec.isAdmin);
  await post(users+"records",{...user,handle:"player2"},400);
  const {token}=await post(users+"auth-with-password",{identity:user.handle,password:user.password});
  const status=await fetch(base+"lemo/sms/status",{headers:{Authorization:token}}).then(r=>r.json());
  assert.equal(status.bound,true);
  assert.equal(sends,1);
  const {ticket}=await post("lemo/safety",{detail:"公开展柜图片举报测试"});
  assert.equal((await post("lemo/safety",{ticket})).reply,"已受理，等待处理");
  await post("lemo/safety/review",{},403,token);
  const root = await post("collections/_superusers/auth-with-password",{identity:"root@example.org",password:rootPassword});
  const legacy = { handle:"legacy1",name:"legacy",password:user.password,passwordConfirm:user.password };
  await post(users+"records",legacy,200,root.token);
  const old = await post(users+"auth-with-password",{identity:legacy.handle,password:user.password});
  const bind = { smsPhone:"13900000000", smsCode:"123456",bindAccount:true,turnstileToken:"local" };
  await post("lemo/sms/send",bind,200,old.token);
  await post("lemo/sms/bind",bind,200,old.token);
  await post("lemo/sms/bind",bind,400,old.token);
  await post("lemo/sms/send",{smsPhone:"13700000000",turnstileToken:"local"},429);
  const admin = { ...legacy, handle:"reviewer1", isAdmin:true };
  await post(users+"records",admin,200,root.token);
  const operator = await post(users+"auth-with-password",{identity:admin.handle,password:user.password});
  const queue = await post("lemo/safety/review",{},200,operator.token);
  assert.equal(queue.items.length,1);
  const resolution = {id:queue.items[0].id,reply:"已处理"};
  await post("lemo/safety/review",resolution,200,operator.token);
  await post("lemo/safety/review",resolution,409,operator.token);
  assert.equal((await post("lemo/safety",{ticket})).reply,"已处理");
  console.log("隔离库验证通过");
} catch(err) { console.error(logs); throw err; }
finally {
  if(child.exitCode===null && child.pid) { child.kill(); await once(child,"exit"); }
  mock.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:4});
}
