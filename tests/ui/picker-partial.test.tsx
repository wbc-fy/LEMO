// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Picker } from "@/features/modparts/KitSelector";

const f = vi.hoisted(()=>({
  site: [1,2,3].map(i=>({id:"kit:sitefixture000"+i, name:"本站"+i, imageUrl:"/图片"+i+"#lemo-review"})),
  common:{id:"sitefixture0001",name:"共享"},
  hydrate:vi.fn(), index:vi.fn(),
}));
vi.mock("@/features/auth/useAuth",()=>({useAuth:()=>({user:{id:"tester"}})}));
vi.mock("@/lib/api/core/site-routing",async base=>({
  ...await base<typeof import("@/lib/api/core/site-routing")>(),sharedAccount:true,
}));
vi.mock("@/features/kits/useSiteCatalog",()=>({
  useCatalogState:()=>({value:f.site,failed:false,loading:false}),
}));
vi.mock("@/features/kits/KitCovers",()=>({useKitCover:()=>undefined}));
vi.mock("@/lib/api/cabinet/modTags",()=>({createSiteCatalogReader:()=>vi.fn()}));
vi.mock("@/lib/api/kits/search",()=>({
  combinedCandidates:f.index,kitsByIds:f.hydrate,KIT_PAGE_SIZE:2,
}));
afterEach(cleanup);

it("首屏缺共享明细后沿本站顺序继续翻页，重试重建整份索引，待审图不直连",async()=>{
  f.index.mockResolvedValue({facets:[f.common,...f.site]});
  f.hydrate.mockRejectedValueOnce(Error("暂不可用")).mockResolvedValue([f.common]);
  const view=render(<Picker library allowSiteKits owned={new Set()} value={[]} />);
  await screen.findByText("部分型号未加载，重试");
  expect(view.container.querySelector("img")?.getAttribute("src")).toBeNull();
  fireEvent.click(screen.getByText("加载更多"));
  await screen.findByText("本站3");
  expect(screen.getAllByText(/^本站\d$/).map(el=>el.textContent)).toEqual(["本站1","本站2","本站3"]);
  expect(f.index).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("部分型号未加载，重试"));
  await waitFor(()=>expect(screen.getByText("共享")).toBeTruthy());
  expect(screen.queryByText("本站2")).toBeNull();
  expect(screen.queryByText("部分型号未加载，重试")).toBeNull();
  expect(f.index).toHaveBeenCalledTimes(2);
});
