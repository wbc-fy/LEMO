import { expect, it, vi } from "vitest";
import { scopedKits } from "@lemo/model-library/search";
import { siteKit } from "@lemo/cabinet/links";
import { selectionKeys,readSelection,siteTag } from "@/lib/siteTags";
import { postSchema } from "@/lib/schemas";

const id = "abcde1234567890";
const ref = "kit:" + id;
it("帖子沿用站内标签区分型号与改件，保留普通话题", () => {
  const selected = {brand:"",productLine:"",marketPartIds:[],modPartIds:[ref,id]};
  const keys = selectionKeys(selected);
  expect(keys).toEqual(["乐模 型号/"+ref,"乐模 改件/"+id]);
  expect(readSelection(keys)).toEqual(selected);
  expect(siteTag("kit","kit:bad")).toBeNull();
  expect(siteTag("part",ref)).toBeNull();
  const post = postSchema.parse({id:"draft",board:"广场",kind:"text",authorId:"owner",authorName:"用户",
    title:"模型",time:"",lastReplyTime:"",tags:[...keys,"制作"]});
  expect(post.tags).toEqual(["制作"]);
  expect(readSelection(post.siteTags)).toEqual(selected);
});
it("批量读取只把普通编号送往共享目录，同号不替用，撤回后仅保留共享资料",async()=>{
  const original = {id,name:"共享机体"}, current = {id:ref,name:"本站机体"};
  const common = vi.fn(async (_ids:string[])=>[original]);
  const local = vi.fn(async (_ids:string[])=>[current]);
  expect(await scopedKits([ref,id,id],siteKit,common,local)).toEqual([current,original]);
  expect(common).toHaveBeenCalledWith([id]);
  expect(local).toHaveBeenCalledWith([ref]);
  expect(await scopedKits([ref,id],siteKit,common,async()=>[])).toEqual([original]);
  common.mockClear();
  expect(await scopedKits([ref],siteKit,common)).toEqual([]);
  expect(common).not.toHaveBeenCalled();
});
