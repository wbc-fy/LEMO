// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Forum from "@/features/feed/ForumFeedLoader";
import Community from "@/features/kits/KitCommunity";
import type { Post } from "@/lib/types";

const api = vi.hoisted(()=>({page:vi.fn(), posts:vi.fn()}));
vi.mock("@/lib/api/posts/queries",()=>({
  getPostsPaged:api.page, kitPosts:api.posts, matchCategory:()=>true,
  filterByKeyword:(rows:Post[])=>rows, sortPosts:(rows:Post[])=>rows,
}));
vi.mock("@/features/feed/PostItem",()=>({default:({post}:{post:Post})=><strong>{post.id}</strong>}));
vi.mock("@/components/ui/Button",()=>({default:({children,onClick}:{children:ReactNode;onClick:()=>void})=><button onClick={onClick}>{children}</button>}));
vi.mock("@/features/modparts/ModPartCard",()=>({modPartCover:vi.fn()}));
vi.mock("@/features/kitTags/KitTags",()=>({default:()=>null}));
vi.mock("@/lib/api/modparts/catalog",()=>({listModPartsPage:async()=>({totalItems:0,totalPages:0,parts:[]})}));
vi.mock("next/link",()=>({default:"a"}));
let div:HTMLDivElement, root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  div = document.createElement("div");
  root = createRoot(div);
});
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals();vi.resetAllMocks()});
const render = async (view:ReactNode)=>act(async()=>{root.render(view)});
const more = async()=>act(async()=>{Array.from(div.querySelectorAll("button")).find(b=>b.textContent?.includes("加载更多"))!.click()});
const titles = ()=>Array.from(div.querySelectorAll("strong"),n=>n.textContent);
const board = (name:string)=><Forum board={name} sort="lastReply" keyword="" localPosts={[]}/>;
const page = (id:string)=>({items:[{id}],totalItems:1,page:1,totalPages:1,paged:true});

it("切板后迟到首屏不能覆盖当前板块",async()=>{
  let done!:(data:unknown)=>void;
  api.page.mockImplementationOnce(()=>new Promise(resolve=>{done=resolve})).mockResolvedValueOnce(page("B"));
  await render(board("A"));
  await render(board("B"));
  await act(async()=>done(page("A")));
  expect(titles()).toEqual(["B"]);
});

it("本机副本不占远端页数，切板后旧续页不能回填",async()=>{
  let done!:(data:unknown)=>void;
  api.page.mockResolvedValueOnce({...page("A"),totalItems:2,totalPages:2})
    .mockImplementationOnce(()=>new Promise(resolve=>{done=resolve})).mockResolvedValueOnce(page("B"));
  await render(<Forum board="A" sort="lastReply" keyword="" localPosts={[{id:"local",board:"A"} as Post]}/>);
  await more();
  await render(board("B"));
  await act(async()=>done(page("A2")));
  expect(titles()).toEqual(["B"]);
});

it.each(["BCDE","FBCDE","BCDEF"])("重新核对同款可见前缀 %s",async current=>{
  let rows = "ABCDE";
  api.posts.mockImplementation(async (_id:string,tutorial:boolean,p:number,n:number)=>{
    const all = tutorial ? "" : rows;
    return {items:[...all.slice((p-1)*n,p*n)].map(id=>({id,title:id})),totalItems:all.length,totalPages:Math.ceil(all.length/n)};
  });
  await render(<Community kit={{id:"model",name:"模型"}}/>);
  expect(titles()).toEqual([..."ABCD"]);
  rows=current;
  await more();
  expect(titles()).toEqual([...current]);
});
