import { afterEach, expect, it, vi } from "vitest";
import { privatePictureBlob } from "@/lib/api/privatePictures";
import { derivePhotoList } from "@/lib/api/core/media";

const stores = vi.hoisted(() => ({site:"https://site.invalid", tools:"https://tools.invalid"}));
vi.mock("@/lib/api/core/site-routing",async () => ({
  ...await import("@lemo/api-client/site-routing"), sharedAccount:true,
}));
vi.mock("@/lib/pocketbase",async () => {
  const {default:Client,BaseAuthStore} = await import("pocketbase");
  const site = new Client(stores.site,new BaseAuthStore()), tools = new Client(stores.tools,new BaseAuthStore());
  site.authStore.save("full");
  tools.authStore.save("tool");
  return {pb:()=>site,pbPublic:()=>site,toolPb:()=>tools,toolPublic:()=>tools};
});
afterEach(() => vi.unstubAllGlobals());
it("同号图片按目录区分服务器和凭据，拒绝被篡改的地址与换号后返回的图片",async () => {
  vi.stubGlobal("window",{location:{href:stores.site}});
  const {pb} = await import("@/lib/pocketbase");
  const row = {id:"abcd12345678901",collectionName:"kits",photo:["model.png"]};
  const photo = derivePhotoList({...row,siteCatalog:true})[0], shared = derivePhotoList(row)[0];
  expect(photo.urlFull).toContain(stores.site+"/api/files/kits/"+row.id+"/model.png?siteCatalog=1#lemo-review");
  expect(shared.urlFull).toBe(stores.tools+"/api/files/kits/"+row.id+"/model.png");
  const request = vi.fn().mockImplementation(async () => new Response("test",{headers:{"Content-Type":"image/png"}}));
  vi.stubGlobal("fetch",request);
  const signal = new AbortController().signal;
  await privatePictureBlob(photo.url,signal);
  expect(request.mock.calls[0][1]).toMatchObject({headers:{Authorization:"full"},cache:"no-store",credentials:"omit",redirect:"error"});
  await expect(privatePictureBlob(photo.urlFull.replace(stores.site,stores.tools),signal)).rejects.toThrow();
  await expect(privatePictureBlob(photo.urlFull.replace("kits","users"),signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  const pending = privatePictureBlob(photo.urlFull,signal);
  pb().authStore.save("new");
  await expect(pending).rejects.toThrow("账号已切换");
});
