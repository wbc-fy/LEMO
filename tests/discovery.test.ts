import { expect, it } from "vitest";
import { addVisit, defaults, profile, visitKey, postFeatures, affinity } from "@/lib/discovery";
import { visualTieBreak } from "@/lib/discoveryTags";
import { rankSearchKits } from "@/lib/searchRank";
import { defaultTaste, explainBatch, rankBatch } from "@/features/feed/recommend";
import { plazaEligible } from "@/lib/api/posts/queries";
import type { Post } from "@/lib/types";

const posts = Array.from({ length: 20 }, (_, i) => ({
  id: String(i), title: "样本"+i, authorId: "a"+i, time: "2026-12-20",
  likes: i, tags: ["机甲"], status: "published",
} as Post));

it("未发布的帖子和未精选广告不可入池，普通公开帖可以", () => {
  expect(plazaEligible(posts[0])).toBe(true);
  expect(plazaEligible({ ...posts[0], status: "pending", featured: true })).toBe(false);
  expect(plazaEligible({ ...posts[0], isAd: true })).toBe(false);
  expect(plazaEligible({ ...posts[0], isAd: true, featured: true })).toBe(true);
});

it("视觉标签只对同级破平，负向与零权重无效", () => {
  const tag = { label: "蓝色", polarity: "present", weight: 1 };
  const tie = visualTieBreak({ snapshots: new Map([
    ["wrong", { tags: [{ ...tag, polarity:"absent" }, { ...tag, weight:0 }] }],
    ["weak", { tags: [tag] }],
  ]) }, "蓝色");
  expect(tie("wrong")).toBe(0);
  const rows = ["wrong", "weak", "code", "alias", "title"].map(id => ({
    id, name: id === "title" ? "蓝色" : "模型", productNo: id === "code" ? "蓝色" : "",
    aliases: id === "alias" ? "蓝色" : "",
  }));
  expect(rankSearchKits(rows, "蓝色", tie).map(k => k.id)).toEqual(["code","title","alias","weak","wrong"]);
});

it("浏览偏好隔离、去重、有上限，每十四天减半", () => {
  expect(visitKey(null)).not.toBe(visitKey("guest"));
  const v = { id: "k", keys: ["kit:1"], at: 0 };
  expect(addVisit([v],v)).toHaveLength(1);
  expect(addVisit(Array.from({length:100},(_,i)=>({...v,id:String(i)})),v)).toHaveLength(100);
  expect(profile([v],14*86400000).get("kit:1")).toBe(.5);
  expect(affinity(["topic:1","topic:2","topic:3"],new Map([["topic:1",5],["topic:2",5],["topic:3",5]]))).toBe(.2);
});

it("20 条保留 4 个新帖位与 2 个探索位，冻结种子，调参不影响最新", () => {
  const context = { seed: 54, weights: defaults, interests: profile([{id:"p", at:0, keys:postFeatures(posts[7])}],0),
    follows: new Set(["a7"]), favorites: new Set(["7"]) };
  const rows = explainBatch(posts, defaultTaste, undefined, undefined, context);
  expect(rows.filter(r => r.source === "新帖")).toHaveLength(4);
  expect(rows.filter(r => r.source === "探索")).toHaveLength(2);
  expect(rows[0].post.id).toBe("7");
  expect(new Set(rows.map(r => r.post.id)).size).toBe(20);
  expect(rankBatch(posts, defaultTaste, undefined, undefined, context)).toEqual(rows.map(r=>r.post));
  expect(rankBatch(posts, { mode:"最新", tag:"" }, undefined, undefined, context)).toEqual(posts);
  const off = explainBatch(posts,defaultTaste,undefined,undefined,{...context,weights:{...defaults,interest:0,explore:0}});
  expect(off.every(r=>r.interest===0 && r.source!=="探索")).toBe(true);
});
