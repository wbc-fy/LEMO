import {expect,it} from "vitest";
import {authOf,handlerOf,loadHook,makeApp,makeRecordEvent,MockRecord} from "./_harness";

it.each([["modlikes","mod_part_likes","点赞"],["modfavorites","mod_part_favorites","收藏"]])(
  "%s 绑定本人并且仅允许已发布作品", (hook,collection,action)=>{
    const run = handlerOf(loadHook(hook+".pb.js"),"onRecordCreateRequest",collection);
    for (const published of [true,false]) {
      const record = new MockRecord({data:{ownerId:"other",partId:"part"}});
      const auth = authOf({});
      const app = makeApp({byFilter:(table,filter,_sort,_limit,_offset,params)=>{
        if(table!=="mod_parts") return [];
        expect(filter).toContain("status='published'");
        expect(params.p).toBe("part");
        return published ? [record] : [];
      }});
      const ev = makeRecordEvent({collection,record,auth,app});
      if(published) run(ev.e);
      else expect(()=>run(ev.e)).toThrow("不可"+action);
      expect(record.getString("ownerId")).toBe(auth.id);
      expect(ev.nextCount()).toBe(published ? 1 : 0);
    }
  });
