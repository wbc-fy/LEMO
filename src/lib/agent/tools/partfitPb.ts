import "server-only";

import PocketBase from "pocketbase";

import { pbBase } from "@/lib/agent/auth";
import type { PartFitDeps } from "./partfit";

/**
 * `find_part_fits` 的内部 PocketBase 依赖（只读）。
 *
 * 三条纪律：
 * 1. **不携带用户 token**：独立 `PocketBase` 实例、从不写 authStore；服务端自己查公开数据，
 *    不把对话者的行级权限带进工具结果（也不因此获得额外权限）。
 * 2. **显式过滤已发布**：改件查询恒带 `status="published"`；适配行走站内既有
 *    `/api/lemo/part-fits/query`（其 SQL 同时要求父改件已发布），再用
 *    `listPublishedPartIds` 复核一次（上游口径变化/注入数据都不能漏草稿）。
 * 3. **绝不写库**：只用 getFullList/getList/POST 查询路由。
 *
 * 四态不在这里重新判定：`queryFits` 直接消费服务端已经派生好的 `status`，避免出现
 * 第二套判定规则（P4「零错误肯定」门槛的唯一真相源在 partfit.pb.js）。
 */

const PART_FITS_ROUTE = "/api/lemo/part-fits/query";
/** 服务端查询自带的硬超时（与工具的 2s 总预算叠加，防单个请求挂死）。 */
const REQUEST_TIMEOUT_MS = 2000;

let client: PocketBase | null = null;

/** 内部客户端：无会话、每次请求 requestKey=null（不自动取消同键请求）。 */
function pbInternal(): PocketBase {
  if (!client) {
    client = new PocketBase(pbBase());
    client.autoCancellation(false);
  }
  return client;
}

function signalWithTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
}

export function createPartFitDeps(): PartFitDeps {
  return {
    async listKits(signal) {
      /* 机体是公开小目录；不投影 fields，P3 以后补 canonicalId/aliases 时无需改这里。 */
      return pbInternal().collection("kits").getFullList({
        sort: "name",
        requestKey: null,
        signal: signalWithTimeout(signal),
      });
    },

    async searchPublishedParts(query, signal) {
      const filter = pbInternal().filter(
        'status = "published" && (title ~ {:q} || titleHistory ~ {:q})',
        { q: query }
      );
      const page = await pbInternal().collection("mod_parts").getList(1, 20, {
        filter,
        sort: "-created",
        /* 只要判断/展示所需字段：作者、glbKey、效果图等一律不取，从源头避免私有数据进入工具结果 */
        fields: "id,title,status",
        requestKey: null,
        signal: signalWithTimeout(signal),
      });
      return page.items;
    },

    async queryFits(query, signal) {
      /* 走 PB SDK（仍是内部无会话客户端，不读用户 token），不手拼 URL。
         该路由的 SQL 恒带 `p.status='published'`，并返回已派生的四态 status。 */
      const body = await pbInternal().send<{ items?: unknown }>(PART_FITS_ROUTE, {
        method: "POST",
        body: query,
        requestKey: null,
        cache: "no-store",
        signal: signalWithTimeout(signal),
      });
      return Array.isArray(body?.items) ? body.items : [];
    },

    async listPublishedPartIds(ids, signal) {
      if (ids.length === 0) return [];
      const found: string[] = [];
      /* 分批 25 个拼接（PB filter 长度可控）；超过 25 个候选时不能只查第一批，
         否则后半段合法条目会被误判成“未发布”。 */
      for (let offset = 0; offset < ids.length; offset += 25) {
        const chunk = ids.slice(offset, offset + 25);
        const params: Record<string, string> = {};
        const clauses = chunk.map((id, index) => {
          params[`p${index}`] = id;
          return `id={:p${index}}`;
        });
        const filter = pbInternal().filter(
          `status = "published" && (${clauses.join(" || ")})`,
          params
        );
        const rows = await pbInternal().collection("mod_parts").getFullList({
          filter,
          fields: "id",
          requestKey: null,
          signal: signalWithTimeout(signal),
        });
        for (const row of rows) found.push(String(row.id));
      }
      return found;
    },
  };
}
