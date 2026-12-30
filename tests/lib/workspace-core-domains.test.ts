import { expect, it } from "vitest";
import { q } from "@lemo/api-client/records";
import { cabinetQueries } from "@lemo/cabinet/filters";
import { ownedQuery, virtualQuery, setQuery } from "@/lib/api/cabinet/filters";
import { commentGroups } from "@lemo/community/commentGroups";
import { mergeChatMessages } from "@lemo/community/chat-timeline";
import { pocketBasePostReader } from "@lemo/community/postPage";
import { commentGroups as floors } from "@/features/feed/commentGroups";
import { mergeChatMessages as merge } from "@/features/messages/chat-timeline";
import { pocketBasePostReader as reader } from "@/lib/api/posts/postPage";
import { canPreviewModPart } from "@lemo/mod-parts/availability";
import { canPreviewModPart as preview } from "@/lib/modPartAvailability";
import { mapJobSummary } from "@lemo/mod-parts/jobs";
import { mapJobSummary as summary } from "@/lib/api/modparts/jobs";
import { sortModPartRows } from "@lemo/mod-parts/sort";
import { sortModPartRows as sort } from "@/lib/api/modparts/catalog";

it("原站入口复用社区与改件实现", () => {
  expect(floors).toBe(commentGroups);
  expect(merge).toBe(mergeChatMessages);
  expect(reader).toBe(pocketBasePostReader);
  expect(preview).toBe(canPreviewModPart);
  expect(summary).toBe(mapJobSummary);
  expect(sort).toBe(sortModPartRows);
});

it("工具站与完整站使用相同公开字段，旧表不查询产品线，私人字段不进入筛选", () => {
  const search = '模型" || isPublic=false || "';
  const query = { q: search, sortKey: "price", sortDir: "asc" as const, tags: ["水贴"] };
  const current = ownedQuery("owner", query, false);
  expect(current).toEqual(cabinetQueries(q).ownedQuery("owner", query, false));
  expect(current.filter).toContain("ownerId=" + q("owner"));
  expect(current.filter).toContain("productLine~" + q(search));
  expect(current.filter).not.toMatch(/\b(note|buildLog)\b/);
  expect(current.sort).toBe("price,id");
  expect(ownedQuery("owner", query, true).filter).not.toContain("productLine");
  expect(setQuery("handle", query).filter).toContain("isPublic=true");
  for (const sortKey of ["constructor", "__proto__", "-toString", "unknown"]) {
    expect(ownedQuery("owner", { sortKey }, false).sort).toBe("-created,id");
    expect(virtualQuery("owner", { sortKey }).sort).toBe("-created,id");
  }
});

it("改件加工中不开放预览，任务摘要不返回源文件和内部错误", () => {
  const item = { glbKey: "model/ticket-1" };
  expect(preview(item)).toBe(false);
  expect(preview({ ...item, pieceCount: 1 })).toBe(true);
  const job = summary({ ...item, status: "failed", stage: "constructor", error: "private-path" });
  expect(job.stageLabel).toBe("constructor");
  expect(job.failKind).toBe("internal");
  expect(job).not.toHaveProperty("glbKey");
  expect(job).not.toHaveProperty("error");
});
