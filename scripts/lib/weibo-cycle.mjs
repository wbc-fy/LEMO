import accounts from "../../src/lib/weiboAccounts.json" with {type:"json"};
import {reviewed,postUrl,discover,inspectPost} from "./weibo-posts.mjs";
import {rowId,buildGallery} from "./catalog-prepare.mjs";

export async function weiboCycle({db,get,now,hour,records,hashes,saveFor,summary,batch,kits}){
  db.exec("CREATE TABLE IF NOT EXISTS social(id TEXT PRIMARY KEY,uid TEXT,preview TEXT,priority INTEGER,reason TEXT,next INTEGER,seen INTEGER)");
  const add=db.prepare("INSERT INTO social VALUES(?,?,?,?,'',0,?) ON CONFLICT(id) DO UPDATE SET "+
    "next=CASE WHEN preview=excluded.preview OR reason='已收录' THEN next ELSE 0 END,"+
    "preview=excluded.preview,priority=excluded.priority,seen=excluded.seen WHERE uid=excluded.uid AND excluded.priority>=priority");
  for(const [id,entry] of Object.entries(reviewed))add.run(id,entry[0],JSON.stringify(entry),4,now);
  const cursor=db.prepare("INSERT OR REPLACE INTO cursor VALUES(?,0,?,?)");
  const blocked=err=>/HTTP (401|403|429)/.test(err.message);
  const started=batch.length,checked=summary.checked;
  const cooldown=db.prepare("SELECT next FROM cursor WHERE k='weibo'").get()?.next??0;
  let paused=cooldown>now;
  for(const [uid,[brand]] of Object.entries(accounts)){
    const key="wb"+uid;
    if(paused||Date.now()-now>90000)break;
    if(db.prepare("SELECT head FROM cursor WHERE k=?").get(key)?.head>now)continue;
    try{
      const rows=discover(uid,(await get("https://www.sina.cn/media/"+uid)).toString());
      for(const row of rows)add.run(row.id,uid,row.preview,row.priority,now);
      summary.sources[brand]={candidates:rows.length};
      cursor.run(key,0,now+6*hour);
    }catch(error){
      summary.sources[brand]=error.message.slice(0,80);
      paused=blocked(error);
      cursor.run(key,0,now+hour);
    }
  }
  const queue=db.prepare("SELECT id,uid FROM social WHERE next<=? AND seen>? ORDER BY priority DESC,id DESC").all(now,now-30*24*hour);
  const update=db.prepare("UPDATE social SET reason=?,next=? WHERE id=?");
  const known=new Set(records.map(r=>r.sourceUrl));
  for(const {id,uid} of queue){
    if(paused||batch.length>=summary.batchLimit||summary.checked-checked>=10||Date.now()-now>145000)break;
    if(known.has(postUrl(id))){update.run("已收录",now+24*hour,id);continue;}
    summary.checked++;
    try{
      const r=inspectPost(uid,id,(await get(postUrl(id))).toString());
      if(kits.has(r)){update.run("已有同款",now+24*hour,id);continue;}
      const photos=await buildGallery(rowId(r),r.photos,get,saveFor(r),true,["5354615157034063","5120566597520311"].includes(id));
      if(!reviewed[id]&&r.photos.length===9&&photos.every(p=>Math.abs(p.width/p.height-1)<0.02))
        throw Error("疑似九宫格切片");
      const images=photos.flatMap(p=>[p.sha,p.thumb]);
      if(images.some(h=>hashes.has(h))||new Set(images).size!==images.length)throw Error("图片重复");
      const kit={id:rowId(r),name:r.name,brand:r.brand,sourceUrl:r.page,productType:r.productType,grade:"other"};
      if(r.info.scale)kit.scale=r.info.scale;
      batch.push({kit,site:r.site,uid,info:r.info,photos,proof:"official",evidence:"page",checkedAt:new Date().toISOString()});
      kits.add(kit);records.push(kit);
      for(const h of images)hashes.add(h);
      update.run("等待发布",now+600000,id);
    }catch(error){
      paused=blocked(error);
      update.run(error.message.slice(0,80),now+(/HTTP|fetch|timeout/i.test(error.message)?hour:7*24*hour),id);
    }
  }
  if(paused&&cooldown<=now)cursor.run("weibo",now+6*hour,0);
  db.prepare("DELETE FROM social WHERE seen<?").run(now-90*24*hour);
  summary.weibo={ready:batch.length-started,checked:summary.checked-checked,paused,
    queue:db.prepare("SELECT reason,count(*) AS n FROM social GROUP BY reason ORDER BY n DESC LIMIT 12").all()};
}
