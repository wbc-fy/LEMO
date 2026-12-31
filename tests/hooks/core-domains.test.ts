import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord, authOf } from "./_harness";

it("原注册文件只绑定事件，服务模块不重复注册路由和事件", () => {
  for (const file of ["messages", "cabinetphotos", "moderation", "modparts"]) {
    const source = readFileSync("backend/pb_hooks/" + file + ".pb.js", "utf8");
    const bindings = [...source.matchAll(/return require\(__hooks \+ "\/(_\w+\.js)"\)\.(\w+)\(/g)];
    expect(bindings.length, file).toEqual(({ messages: 4, cabinetphotos: 3, moderation: 2, modparts: 8 } as Record<string, number>)[file]);
    for (const [, module, method] of bindings) {
      const impl = readFileSync("backend/pb_hooks/" + module, "utf8");
      expect(impl).toContain("function " + method + "(");
      expect(impl).not.toMatch(/^\s*(?:onRecord\w+|routerAdd|cronAdd)\(/m);
    }
  }
});

it("同一改件模块连续处理不同用户时不得沿用上一次的票据归属", () => {
  const create = handlerOf(loadHook("modparts.pb.js"), "onRecordCreateRequest", "mod_parts");
  function request(id: string) {
    const record = new MockRecord({ collection: "mod_parts", data: {
      title: "合成改件", status: "draft", license: "online", glbKey: "mod-parts/first/ticket-123456789012345.glb",
    } });
    return makeRecordEvent({ app: makeApp(), record, auth: authOf({}, { id }) });
  }
  const first = request("first");
  create(first.e);
  expect(first.nextCount()).toBe(1);
  const second = request("second");
  expect(() => create(second.e)).toThrow("本人作品");
  expect(second.nextCount()).toBe(0);
});
