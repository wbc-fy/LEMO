import { noteArtCover } from "../../noteCovers";
import { validPostCover } from "../../postCoverPath";
import type { CoverStyle, ModelPhoto, Post } from "../../types";
import type { Row } from "../core";
import { derivePhotoList, withId } from "../core";
import { parseRow, postSchema } from "../../schemas";

/* ---------- photo 文件字段 → 图集 + 选中封面派生（批次5⑤ 单图 → 批次14 多图） ----------
   图片唯一真相源 = posts.photo 文件字段（coverSchema 刻意不含 url，序列化剥 url）；
   读取端从原始行派生三档图集 photos[]，并把**选中那一张**的 640x0 回填 covers[0].url
   ——与 owned_models 的 withPhotos 逐字同构（选中键命中→该图 / 缺省→photos[0] /
   无图→不设 url 落回预设渐变），卡片、详情页、展柜因此只有一套封面语义。 */

/** 照片挂载兜底渐变（covers 为空的纯文字帖传了图时造单元素数组承载 url） */
const PHOTO_GRADIENT: [string, string] = ["#e6eaf0", "#f2f5f8"];

/** covers json 列入库前剥派生 url（serializePost 内联同款规则；选中键 photo 必须留着入库） */
export function coversForStore(covers: CoverStyle[]): CoverStyle[] {
  return covers.map(({ url: _u, ...c }) => c);
}

/** 清掉首元素的封面选中键与派生 url（用户改回预设渐变 / 图全删光时的落点） */
export function clearCoverSelection(covers: CoverStyle[]): CoverStyle[] {
  return covers.map((c, i) => {
    if (i !== 0) return c;
    const { url: _u, photo: _p, focus: _focus, ...rest } = c;
    return noteArtCover(rest.noteArt) ?? rest;
  });
}

/**
 * 把「服务端最终图集 + 选中索引」折进 Post：covers[0] 的 photo(入库选中键)与
 * url(派生) 一并写；photoLg/photoFull 语义收窄为**选中那一张**（多图灯箱另吃 photos[]）。
 * coverIndex<0 / null 或图集为空 → 不写封面键（预设渐变封面：那是用户意图不是默认值）。
 */
export function withPhotoSelection(post: Post, photos: ModelPhoto[], coverIndex: number | null): Post {
  if (!photos.length) return post;
  const chosen =
    coverIndex != null && coverIndex >= 0 ? photos[Math.min(coverIndex, photos.length - 1)] : null;
  if (!chosen) return { ...post, photos };
  const base = post.covers.length ? post.covers : [{ gradient: PHOTO_GRADIENT }];
  return {
    ...post,
    photos,
    covers: base.map((c, i) => (i === 0 ? { ...c, photo: chosen.filename, url: chosen.url } : c)),
    photoFull: chosen.urlFull,
    photoLg: chosen.urlLg,
  };
}

export function withPostPhoto(row: Row, parsed: Post): Post {
  const photos = derivePhotoList(row);
  if (!photos.length) {
    const art = noteArtCover(parsed.covers?.[0]?.noteArt);
    return art ? { ...parsed, covers: [art] } : parsed;
  }
  // 选中键命中优先（covers[0].photo 是入库的用户意图）；未命中/缺省 → 首图
  const chosenName = typeof parsed.covers?.[0]?.photo === "string" ? parsed.covers[0].photo : "";
  const idx = photos.findIndex((p) => p.filename === chosenName);
  return withPhotoSelection(parsed, photos, idx >= 0 ? idx : 0);
}

/** 行批量解析 + photo 派生（getPosts/getPostsByAuthor/getPostsByIds/getPlazaFeed 共用） */
export function parsePostRows(rows: Row[]): Post[] {
  return rows
    .map((r) => {
      const parsed = parseRow(postSchema, withId(r));
      if (!parsed) return null;
      const post = withPostPhoto(r, parsed);
      const cover = post.covers[0];
      // 只替换批量查询的列表封面。图集、详情及编辑重传仍使用 PB 文件地址。
      if ((!r.status || r.status === "published") && typeof r.id === "string" && cover?.photo && post.photos?.some(p => p.filename === cover.photo)
          && validPostCover(r.id, cover.photo)) {
        cover.url = `/api/post-cover/${r.id}/${cover.photo}`;
      }
      return post;
    })
    .filter((p): p is Post => p !== null);
}
