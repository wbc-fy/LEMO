// @vitest-environment node
import type PocketBase from "pocketbase";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { expect, it, vi } from "vitest";
import { createKitRequests } from "@lemo/model-library/requests";
import { createKitText } from "@lemo/model-library/kitText";
import { createPartColors } from "@lemo/viewer-3d/partColors";
import { collectParts } from "@lemo/viewer-3d/parts";
import { createAgentProgress } from "@lemo/mascot/progress";
import { levelInfo } from "@lemo/mascot/level";
import { checkAdmin } from "@/lib/api/admin/overview";
import { checkAdmin as adminProbe } from "../../apps/admin/api/overview";
import { providerCallStats } from "@/lib/agent/provider-stats";
import { providerCallStats as serviceStats } from "../../services/ai/provider-stats";
import { useWorkbenchView } from "@/features/build/workbenchStore";
import { useWorkbenchView as viewport } from "@lemo/viewer-3d/workbenchStore";

it("后台准入、模型用量与视口状态各自只有一个实现", () => {
  expect(checkAdmin).toBe(adminProbe);
  expect(providerCallStats).toBe(serviceStats);
  expect(useWorkbenchView).toBe(viewport);
});

it("不同站点的词表不会串用，换号后按当前工具账号提交补录", async () => {
  const zh = createKitText({ A: "甲" }, { A: ["甲"] });
  const other = createKitText({ A: "乙" }, { A: ["乙"] });
  expect([zh.kitTitle("A"), other.kitTitle("A")]).toEqual(["甲", "乙"]);
  const makeClient = () => {
    const create = vi.fn();
    const client = { collection: (name: string) => {
      expect(name).toBe("kit_requests");
      return { create };
    } } as unknown as PocketBase;
    return { client, create };
  };
  const first = makeClient(), second = makeClient();
  let current = first;
  const api = createKitRequests(() => current.client, id => "tool-" + id);
  await api.submitKitRequest("a", "甲");
  current = second;
  await api.submitKitRequest("b", "乙");
  expect(first.create.mock.calls).toEqual([[{ ownerId: "tool-a", title: "甲", status: "pending" }]]);
  expect(second.create.mock.calls).toEqual([[{ ownerId: "tool-b", title: "乙", status: "pending" }]]);
});

it("分件方向使用模型局部坐标，改色从原键恢复且不会跨型号", () => {
  const root = new Group();
  root.position.x = 20;
  const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
  const part = new Mesh(geometry, material);
  part.position.x = -3;
  const next = part.clone();
  next.position.x = 3;
  root.add(part, new Group(), next);
  expect(collectParts(root).map(p => [p.base.x, p.dir.x])).toEqual([[-3, -1], [3, 1]]);
  geometry.dispose();
  material.dispose();

  const saved = new Map<string, unknown>();
  const open = () => createPartColors({ buildPartColors: "colors", buildColorSchemes: "schemes" },
    <T>(key: string, fallback: T) => saved.has(key) ? saved.get(key) as T : fallback,
    (key, value) => { saved.set(key, value); return true; });
  const store = open();
  store.getState().hydrate("first");
  store.getState().setColor("p1", "#abcdef");
  expect(saved.get("colors")).toEqual({ first: { p1: "#abcdef" } });
  const reopened = open();
  reopened.getState().hydrate("second");
  expect(reopened.getState().colorById).toEqual({});
  reopened.getState().hydrate("first");
  expect(reopened.getState().colorById).toEqual({ p1: "#abcdef" });
});

it("小乐进度回包不能写给后登录的账号", async () => {
  const authStore = { isValid: true, record: { id: "a" } };
  const pb = () => ({ authStore }) as unknown as PocketBase;
  const progress = createAgentProgress(pb, path => path, async () => ({
    total: 5000, day: "2026-12-31", today: 1,
  }));
  const pending = progress.rewardTap();
  authStore.record = { id: "b" };
  await pending;
  expect(progress.tapLevel()).toBe(levelInfo(0).level);
  await progress.rewardTap();
  expect(progress.tapLevel()).toBe(levelInfo(5000).level);
});
