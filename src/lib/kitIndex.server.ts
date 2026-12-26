import { sameEdition } from "./knowledge/kit-specs";
import { category, accessory } from "./knowledge/appearanceKind";
import { displayKitTitle } from "./kitText";
import { lookFiles, thumb, type Appearance } from "./kitLooks.server";
import { derivePhotoList } from "./api/core/media";
import { readReviews, reviewed } from "./kitTags/review.server";
import { phoneticIndex } from "./kitPinyin.server";
import { playerTerms } from "./knowledge/player-terms";
import { batchTerms } from "./kitTags/batch";
import { catalogNote } from "./catalogNote.server";
import { usable, type KitTagSnapshot } from "./kitTags/model";
import { liveNotes } from "@/lib/liveNotes.server";
import { withKitTitle } from "@/lib/kitTitles";
import { setImmediate } from "node:timers/promises";
import { allCovers } from "@/lib/makerCovers";
import { fields, kitSearchText } from "@/lib/kitMatching";
import { kitSchema } from "@/lib/schemas";
import { hash, indexKit, pages, publicBase } from "@/lib/knowledge/public-index";
import { details } from "@/lib/knowledge/kit-detail";
import { extraIndex, flashEntry } from "@/lib/knowledge/kit-enrichment";
import {
  enrich,
  loadVisualRows,
  withSpecs,
} from "@/lib/knowledge/visual-index";

import type { Candidate, selectKits } from "./kitDiscovery";

// 仅用匿名公开档案。按型号和图片版本核对标签，不加载向量库、评论或聊天记录。
type Live = Awaited<ReturnType<typeof liveNotes>>;
type Snapshot = {
  looks: Map<string, Appearance>;
  photos: Map<string, string[]>;
  snapshots: Map<string, KitTagSnapshot>;
  reviewVersion: string;
  entries: Candidate[];
  live: Live;
  sources: object[];
  version: string;
  results: Map<string, ReturnType<typeof selectKits>>;
};

function version(rows: Record<string, string>[]) {
  return JSON.stringify(rows.map((row) => [row.id, row.updated]));
}

async function buildIndex(live: Live, previous?: Snapshot): Promise<Snapshot> {
  const reviews = await readReviews();
  const sources = await Promise.all([
    allCovers(),
    loadVisualRows(),
    extraIndex("public-covers/flash-v2.json"),
    details(),
    extraIndex("public-covers/kit-search-tags.json"),
  ]);
  const [covers, legacy, flash, specs, sidecar] = sources;
  const read = (columns: string) =>
    pages(publicBase(), "kits", columns, "", AbortSignal.timeout(10000));
  // 没有新资料时仅核对公开 ID 和更新时间，避免每分钟重新解析全库标签。
  if (
    previous &&
    previous.reviewVersion === reviews.version &&
    sources.every(
      (source, i) =>
        source === previous.sources[i] ||
        (!Object.keys(source).length &&
          !Object.keys(previous.sources[i]).length),
    )
  ) {
    const revisions = await read("id,updated");
    if (
      revisions.every((row) => row.updated) &&
      previous.version === version(revisions)
    )
      return previous;
  }
  const rows = await read(
    [
      "id",
      "updated",
      "sourceUrl",
      "releaseDate",
      "photo",
      "photoCredit",
      "collectionId",
      "collectionName",
      ...fields,
    ].join(","),
  );
  const looks = new Map<string, Appearance>();
  const photos = new Map<string, string[]>();
  const snapshots = new Map<string, KitTagSnapshot>();
  const entries: Candidate[] = [];
  const phonetics = phoneticIndex();
  for (const [i, row] of rows.entries()) {
    // 刷新期间让出事件循环，不阻塞现有快照的查询。
    if (i && i % 64 === 0) await setImmediate();
    const parsed = kitSchema.safeParse(row);
    if (!parsed.success) continue;
    const kit = withKitTitle(parsed.data, live);
    if (row.photo?.length)
      photos.set(
        kit.id,
        derivePhotoList(row).map((p) => p.urlLg || p.url),
      );
    const cover = covers[kit.id];
    const tags: string[] = [];
    if (kit.name.trim() && kit.brand?.trim()) {
      const record = withSpecs(indexKit(row), covers, specs);
      if (!record.pendingVerification) {
        const current = cover && flashEntry(record, cover, flash);
        const { result, snapshot: effective } = reviewed(
          record,
          enrich(record, covers, current ? { [kit.id]: current } : legacy),
          reviews,
        );
        snapshots.set(kit.id, effective);
        if (
          !accessory.test(record.name) &&
          (!record.productType || ["拼装", "成品"].includes(record.productType))
        ) {
          const approved = cover && sameEdition(record, cover.identity);
          const files = approved
            ? lookFiles(kit.id, [cover.image, ...(cover.gallery || [])])
            : [];
          const kind = category(record, row.intro || "");
          looks.set(kit.id, {
            id: kit.id,
            brand: record.brand,
            name: displayKitTitle(kit),
            kind: kind === "其他" ? "" : kind,
            files,
            key: hash(JSON.stringify([effective.revision, files, kind])).slice(
              0,
              16,
            ),
            tags: effective,
            image: thumb(files) || photos.get(kit.id)?.[0],
            credit: files.length ? cover.site : row.photoCredit,
          });
        }
        tags.push(...playerTerms(kit.name));
        tags.push(...batchTerms(kit, sidecar[kit.id], effective));
        // 来源简介可补充检索线索，不作为图片投票或人工核验结果。
        const note = live[kit.id] ?? catalogNote(kit.id);
        if (note && note.name === kit.name && note.brand === kit.brand &&
            (!note.sourceUrl || note.sourceUrl === kit.sourceUrl)) {
          const excluded = effective.tags.filter(t => !usable(t)).map(t => t.label);
          const clues = [...(note.keywords ?? []), ...note.text.split(/[，。；！？]/)];
          for (const clue of clues) {
            if (!excluded.some(label => clue.includes(label))) tags.push(clue);
          }
        }
        if (result.visual) tags.push(result.visual);
        if (result.zh) tags.push(result.zh);
      }
    }
    entries.push({ kit, text: kitSearchText(kit, tags), phonetic: phonetics(kit) });
  }
  entries.sort(
    (a, b) =>
      a.kit.name.localeCompare(b.kit.name) || a.kit.id.localeCompare(b.kit.id),
  );
  return {
    looks,
    photos,
    snapshots,
    reviewVersion: reviews.version,
    entries,
    live,
    sources,
    version: version(rows),
    results: new Map<string, ReturnType<typeof selectKits>>(),
  };
}

// 预热和路由可能来自不同的 Next 模块包，整个进程共用同一个读取器及资料版本。
function reader() {
  let current: Snapshot | undefined;
  let pending: { live: Live; task: Promise<Snapshot> } | undefined;
  let expires = 0;
  let retryAt = 0;
  return async (fresh = false) => {
    const live = await liveNotes();
    const now = Date.now();
    const usable = current?.live === live ? current : undefined;
    if (
      !fresh &&
      usable &&
      (now < expires || (now < retryAt && now < expires + 120_000))
    )
      return usable;
    if (pending?.live !== live) {
      const task = buildIndex(live, usable);
      pending = { live, task };
      task.then(
        (next) => {
          if (pending?.task !== task) return;
          current = next;
          expires = Date.now() + 60_000;
          pending = undefined;
        },
        () => {
          if (pending?.task !== task) return;
          retryAt = Date.now() + 5000;
          pending = undefined;
        },
      );
    }
    // 普通过期在后台替换。中文资料换批后禁止复用旧译名，失败时允许重试。
    return !fresh && usable && now < expires + 120_000 ? usable : pending.task;
  };
}

const shared = globalThis as typeof globalThis & {
  lemoKitIndex?: ReturnType<typeof reader>;
};
export const kitIndex = (shared.lemoKitIndex ??= reader());
