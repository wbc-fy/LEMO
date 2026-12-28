import { deriveAvatarCover, isIntentionalMock, remoteBoot, rk, type Row } from "../core";
import { mockModParts } from "../../mock/modparts";
import { mockUsers } from "../../mock/users";
import { pb } from "../../pocketbase";
import { rankMatches } from "../../searchRank";
import type { ModPart } from "../../types";
import {
  mapPartRow, matchDesignerKeyword, pickRepresentative,
  type DesignerSort, type ModPartDesigner,
} from "./catalog";

/** 搜索页用户条目：身份 + 认证码 + 代表作 */
export interface UserEntry extends ModPartDesigner {
  codes: string[];
  lastWorkAt?: string;
  works: ModPart[];
}

export interface UserPage {
  users: UserEntry[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 服务端聚合返回的一行（usersearch.pb.js） */
interface UserQueryRow {
  id: string;
  worksCount: number;
  lastWorkAt: string;
  name: string;
  official: boolean;
  certified?: boolean;
  codes?: string[] | string;
  user: Row | null;
  works: Row[];
}

interface UserQueryResult {
  users: UserQueryRow[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 调用户搜索聚合路由（一次请求拿到计数/排序/分页 + 代表作 + 认证码） */
async function queryUsersServer(opts: {
  page: number;
  perPage: number;
  keyword: string;
  sort: DesignerSort;
}): Promise<UserQueryResult> {
  return pb().send<UserQueryResult>("/api/lemo/users/query", {
    method: "POST",
    body: { page: opts.page, perPage: opts.perPage, keyword: opts.keyword, sort: opts.sort },
    requestKey: rk(),
  });
}

/** 服务端行 → UserEntry（users 行 + codes；作品走 mapPartRow 统一映射） */
function toUserEntry(row: UserQueryRow): UserEntry {
  const user = row.user ?? undefined;
  const authorById = new Map<string, Row>(user ? [[String(user.id), user]] : []);
  const works = (row.works ?? [])
    .filter(raw => raw.status === "published" && raw.authorId === row.id)
    .map((raw) => mapPartRow(raw, new Map(), authorById))
    .filter((part): part is ModPart => Boolean(part?.id));
  const handle = String(user?.handle ?? "");
  const codes = Array.isArray(row.codes)
    ? row.codes.map(String)
    : String(row.codes ?? "")
        .split(",")
        .map((code) => code.trim())
        .filter(Boolean);
  /* certified 独立列是权威位；codes 里缺它时补上（防 group_concat 顺序/缺列退化） */
  if (row.certified && !codes.includes("certified")) codes.unshift("certified");
  return {
    id: String(row.id),
    handle,
    name: String(user?.name ?? "") || handle || "用户",
    bio: String(user?.bio ?? ""),
    avatar: user ? deriveAvatarCover(user) : undefined,
    official: Boolean(row.official),
    worksCount: Number(row.worksCount || 0),
    lastWorkAt: String(row.lastWorkAt || ""),
    works: pickRepresentative(works),
    codes,
  };
}

/** 纯函数：用户排序（推荐 = 认证优先；最新 = 最近作品；作品数 = 作品数） */
export function sortUsers<
  T extends { official?: boolean; codes?: string[]; worksCount: number; lastWorkAt?: string; name: string }
>(list: T[], sort: DesignerSort): T[] {
  const certified = (entry: T) => (entry.codes?.includes("certified") ? 1 : 0);
  const copy = [...list];
  if (sort === "latest") {
    return copy.sort(
      (a, b) =>
        (b.lastWorkAt ?? "").localeCompare(a.lastWorkAt ?? "") ||
        b.worksCount - a.worksCount ||
        a.name.localeCompare(b.name)
    );
  }
  if (sort === "works") {
    return copy.sort((a, b) => b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  return copy.sort(
    (a, b) =>
      certified(b) - certified(a) ||
      Number(Boolean(b.official)) - Number(Boolean(a.official)) ||
      b.worksCount - a.worksCount ||
      a.name.localeCompare(b.name)
  );
}

/**
 * 全局搜索「用户」分组：按 users 行搜索（昵称/乐模号），包含没有公开作品的账号；
 * 认证位来自 designer_grants，前端据此显示徽章。离线演示回落 mockUsers。
 * opts.strict = 远程失败时抛出（搜索页要区分失败与空结果）。
 */
export async function searchUsersPage(
  {
    page = 1,
    perPage = 20,
    keyword = "",
    sort = "recommend",
    strict = false,
  }: { page?: number; perPage?: number; keyword?: string; sort?: DesignerSort; strict?: boolean } = {}
): Promise<UserPage> {
  const empty: UserPage = { users: [], totalItems: 0, totalPages: 0, page, perPage };
  const kw = keyword.trim().slice(0, 64);
  if (!kw) return { ...empty, totalPages: 1 };
  const remote = await remoteBoot();

  if (!remote) {
    if (strict && !isIntentionalMock()) throw new Error("用户搜索暂不可达");
    // 内置演示种子早于 status 字段。远端行仍须明示 published。
    const published = mockModParts.filter(part => part.status === undefined || part.status === "published");
    const all: UserEntry[] = mockUsers
      .map((user) => {
        const works = published.filter(part => part.authorId === user.id)
          .sort((a, b) => String(b.created).localeCompare(String(a.created)));
        return {
          id: user.id,
          handle: user.handle,
          name: user.name || user.handle || "用户",
          bio: user.bio,
          avatar: user.avatar,
          official: user.official,
          codes: [],
          worksCount: works.length,
          lastWorkAt: works[0]?.created ?? "",
          works: pickRepresentative(works),
        };
      })
      .filter((entry) => matchDesignerKeyword(entry, kw));
    const ordered = sortUsers(all, sort);
    const sorted = sort === "recommend"
      ? rankMatches(ordered, kw, entry => ({ primary: [entry.name, entry.handle] }))
      : ordered;
    return {
      users: sorted.slice((page - 1) * perPage, page * perPage),
      totalItems: sorted.length,
      totalPages: Math.max(1, Math.ceil(sorted.length / perPage)),
      page,
      perPage,
    };
  }

  try {
    const res = await queryUsersServer({ page, perPage, keyword: kw, sort });
    if (!Array.isArray(res.users) || res.users.some(row => !row.id || row.user?.id !== row.id)) {
      throw new Error("用户搜索响应无效");
    }
    return {
      users: res.users.map(toUserEntry),
      totalItems: Number(res.totalItems || 0),
      totalPages: Math.max(1, Number(res.totalPages || 1)),
      page: Number(res.page || page),
      perPage: Number(res.perPage || perPage),
    };
  } catch (err) {
    if (strict) throw err;
    return empty;
  }
}
