import "server-only";
import { focusedExcerpt } from "./appearance";
import { compact, type Kit } from "./public-index";

// 只重建已登记商品的固定厂商端点。模型、聊天和网页都不能指定 URL、请求头或重定向。
function endpoint(kit: Kit) {
  if(kit.pendingVerification)return;
  const raw = kit.sourceUrl;
  const bandai =
    /^https:\/\/www\.bandaispirits\.co\.jp\/products\/search\/detail\.php\?grp_id=(\d{1,8})&prd_id=(\d{10,20})$/.exec(
      raw,
    );
  if (bandai) {
    // 万代登记的商品页编号由同版 JAN 和三位后缀组成，串版或缺少可核对条码时不引用。
    if (
      kit.brand !== "万代" ||
      !kit.jan ||
      bandai[2].length !== 16 ||
      !bandai[2].startsWith(kit.jan)
    )
      return;
    return (
      "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=" +
      bandai[1] +
      "&prd_id=" +
      bandai[2]
    );
  }
  const k = /^https:\/\/kotobukiya-us\.com\/products\/(\d{8,16})$/.exec(raw);
  if (k) return "https://kotobukiya-us.com/products/" + k[1] + ".js";
}

export const hasOfficial = (kit: Kit) => !!endpoint(kit);
const plain = (s: string) =>
  s
    .replace(/<[^>]{0,512}>/g, " ")
    .replace(/&nbsp;|&amp;|[\x00-\x1f<>［］\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// 不转发提问和凭证，只取短事实摘录。读取上限按解压后的流计算。
export async function officialSummary(
  kit: Kit,
  signal: AbortSignal,
  terms: string[] = [],
) {
  const url = endpoint(kit);
  if (!url) return "";
  try {
    const body = await limitedText(url, signal, 400000);
    if (!body) return "";
    if (url.endsWith(".js")) {
      const product = JSON.parse(body);
      if (
        !url.endsWith("/" + product.handle + ".js") ||
        compact(product.title) !== compact(kit.name)
      )
        return "";
      const desc = plain(product.description)
        .replace(/^Preorders are limited.*?without notice\./i, "")
        .trim();
      return desc ? "寿屋美国商品页 " + focusedExcerpt(desc, terms, 310) : "";
    }
    const title = body.match(
      /<h1 class="l_productsTitle__title">([^<]{1,160})</,
    )?.[1];
    const desc = body
      .split(/\r?\n/)
      .find((s) => s.trim().startsWith("■") && s.includes("<br"));
    return title && desc
      ? "万代商品页 " +
          plain(title) +
          " " +
          focusedExcerpt(plain(desc), terms, 155)
      : "";
  } catch {
    return "";
  }
}

async function limitedText(url: string, signal: AbortSignal, limit: number) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(4200)]),
      redirect: "error",
      cache: "no-store",
    });
    if (!res.ok || !res.body) return "";
    const reader = res.body.getReader();
    let bytes = 0,
      body = "";
    const decoder = new TextDecoder();
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > limit) return "";
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      await reader.cancel();
    }
    return body;
  } catch {
    return "";
  }
}

// 固定页公开目录只作召回辅助。只存限长搜索文本，不能作为引用，实际比较时重新核对单品。
let feed:
  | { expires: number; pending: Promise<Map<string, string>> }
  | undefined;
export function seriesIndex() {
  if (feed && feed.expires > Date.now()) return feed.pending;
  const index = new Map<string, string>();
  const pending = Promise.all(
    [1, 2, 3, 4].map(async (page) => {
      try {
        const raw = await limitedText(
          "https://kotobukiya-us.com/products.json?limit=250&page=" + page,
          AbortSignal.timeout(4000),
          2600000,
        );
        if (!raw) return;
        const { products } = JSON.parse(raw);
        if (!Array.isArray(products)) return;
        for (const item of products.slice(0, 250)) {
          if (
            !/^\d{8,16}$/.test(item?.handle) ||
            typeof item.title !== "string" ||
            typeof item.body_html !== "string"
          )
            continue;
          const key =
            "https://kotobukiya-us.com/products/" +
            item.handle +
            "#" +
            compact(item.title);
          index.set(key, plain(item.body_html.slice(0, 16000)).slice(0, 8000));
        }
      } catch {
        /* 目录缺页不影响站内检索 */
      }
    }),
  ).then(() => index);
  feed = { expires: Date.now() + 3600000, pending };
  return pending;
}
