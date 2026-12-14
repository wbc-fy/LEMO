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

export interface PartFitPbOptions {
  /** 测试注入：覆盖 PB 基址（默认 pbBase()）；注入时不复用全局单例。 */
  baseUrl?: string;
  /** 测试注入：覆盖 fetch（默认全局 fetch）；生产不传。 */
  fetch?: typeof fetch;
}

/** 内部客户端：无会话、每次请求 requestKey=null（不自动取消同键请求）。 */
function pbInternal(options: PartFitPbOptions = {}): PocketBase {
  /* 注入 fetch/baseUrl 时建临时客户端：不改全局单例，也不把测试配置带进默认路径。 */
  if (options.fetch || options.baseUrl) {
    const injected = new PocketBase(options.baseUrl ?? pbBase());
    injected.autoCancellation(false);
    return injected;
  }
  if (!client) {
    client = new PocketBase(pbBase());
    client.autoCancellation(false);
  }
  return client;
}

function signalWithTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
}

/** 只有注入时才带 fetch 键，生产请求保持 SDK 默认 fetch。 */
function fetchOption(options: PartFitPbOptions): { fetch: typeof fetch } | Record<string, never> {
  return options.fetch ? { fetch: options.fetch } : {};
}

export function createPartFitDeps(options: PartFitPbOptions = {}): PartFitDeps {
  return {
    async listKits(signal) {
      /* 机体是公开小目录；不投影 fields，P3 以后补 canonicalId/aliases 时无需改这里。 */
      return pbInternal(options).collection("kits").getFullList({
        sort: "name",
        requestKey: null,
        signal: signalWithTimeout(signal),
        ...fetchOption(options),
      });
    },

    async searchPublishedParts(query, signal) {
      /* 15 位 PB id 直接按 id 精确取；否则按标题/历史标题模糊搜。
         模型把「站内改件 id」原样丢进来时也能查，而不是必然 empty。 */
      const idLike = /^[a-z0-9]{15}$/.test(String(query).trim());
      const filter = pbInternal(options).filter(
        idLike
          ? 'status = "published" && id = {:q}'
          : 'status = "published" && (title ~ {:q} || titleHistory ~ {:q})',
        { q: query }
      );
      const page = await pbInternal(options).collection("mod_parts").getList(1, 20, {
        filter,
        sort: "-created",
        /* 只要判断/展示所需字段：作者、glbKey、效果图等一律不取，从源头避免私有数据进入工具结果 */
        fields: "id,title,status",
        requestKey: null,
        signal: signalWithTimeout(signal),
        ...fetchOption(options),
      });
      return page.items;
    },

    async queryFits(query, signal) {
      /* 走 PB SDK（仍是内部无会话客户端，不读用户 token），不手拼 URL。
         该路由的 SQL 恒带 `p.status='published'`，并返回已派生的四态 status。 */
      const body = await pbInternal(options).send<{ items?: unknown }>(PART_FITS_ROUTE, {
        method: "POST",
        body: query,
        requestKey: null,
        cache: "no-store",
        signal: signalWithTimeout(signal),
        ...fetchOption(options),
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
        const filter = pbInternal(options).filter(
          `status = "published" && (${clauses.join(" || ")})`,
          params
        );
        const rows = await pbInternal(options).collection("mod_parts").getFullList({
          filter,
          fields: "id",
          requestKey: null,
          signal: signalWithTimeout(signal),
          ...fetchOption(options),
        });
        for (const row of rows) found.push(String(row.id));
      }
      return found;
    },
  };
}
