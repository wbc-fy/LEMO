import { fitLabel, kitFitScopes, megami, scopeTargets } from "@/lib/modPartFits";
import type { Kit } from "@/lib/types";
import { taobaoParts, type StudioBody } from "./taobaoParts";
import { jdParts } from "./jdParts";
import { sourceLabels as labels, type PartSource } from "./partSource";
import { taobaoItemIds } from "./taobaoItemIds";
import MarketLink from "./MarketLink";

const productLinks = {
  xianyu: (id: string) => `https://www.goofish.com/item?id=${id}&categoryId=126860318`,
  taobao: (id: string) => `https://item.taobao.com/item.htm?id=${id}`,
  jd: (id: string) => `https://item.jd.com/${id}.html`,
};

type Listing = {
  title: string;
  id: string;
  width: number;
  height: number;
  image: string;
} & (
  | { platform: "xianyu" | "taobao"; price: string }
  | { platform: "jd"; price?: never }
);

// 2026-12-16 人工选品。闲鱼为详情标价，淘宝为同款参考价，京东未展示公开价格。
// 淘宝链接按 MADWORKS 发布顺序，图片和价格来自模型工具店 S56 / S57。
// 2026-12-19 外链修正：淘宝「中转」条目的虎窝淘编号已解析成淘宝数字商品编号
// （taobaoItemIds.ts），卡片一律直达 item.taobao.com 商品页；手机端先尝试唤起
// 淘宝/闲鱼/京东 App 的商品页（MarketLink），没装 App 再回落平台网页。
// 解析不出数字编号的条目不再进入目录（宁可不展示，也不把导购页当商品页）。
// https://www.bilibili.com/opus/872251026815582227
// https://tao.hooos.com/goods_NnYaKqVf5tG6mJ4emRTxxgiRtB-mOZQQNu7x8044RqSN.html
// https://tao.hooos.com/goods_nMzkODMiMt3jkQVdabTkmwi0tP-2RmPPyFMe0vPbY5cv.html
// https://www.jd.com/brand/6233c8c15235d34c985c.html
const parts: Listing[] = [
  {
    platform: "xianyu",
    id: "815651516492",
    title: "非凡自由背包机翼抬升件",
    price: "25–30",
    width: 450,
    height: 507,
    image: "https://img.alicdn.com/bao/uploaded/i1/O1CN01qX3AEN1p5ZgceAISu_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "taobao",
    id: "749470497278",
    title: "吉乌魔灵蚀刻片＋荧光水贴 HG 1/144 · S56",
    price: "85",
    width: 333,
    height: 500,
    image: "https://img.alicdn.com/bao/uploaded/i4/755542637/O1CN01CDVHLb1VLnKDSAMTH_!!755542637.jpg_500x500q90",
  },
  {
    platform: "xianyu",
    id: "1014491268491",
    title: "强袭自由头部替换件 ZGMF-X20A",
    price: "69–72",
    width: 450,
    height: 552,
    image: "https://img.alicdn.com/bao/uploaded/i1/2217821251475/O1CN011Fq7wb1MlbKhnaI3f_!!4611686018427381651-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "jd",
    id: "10232108924443",
    title: "海牛 HWS 配件包 EW RG",
    width: 220,
    height: 220,
    image: "https://img30.360buyimg.com/n7/jfs/t1/494108/29/9336/126440/6a7ac1e8Fc0e19f28/0083320320b5784b.jpg",
  },
  {
    platform: "xianyu",
    id: "1098547042071",
    title: "风灵高达金属蚀刻片 FM 1/100 MXR001",
    price: "18",
    width: 450,
    height: 600,
    image: "https://img.alicdn.com/bao/uploaded/i2/2705562283/O1CN01uewOCzQelfJ2vHAO_!!4611686018427386539-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "xianyu",
    id: "802370801962",
    title: "全装甲高达改件 EG 1/144 FA-78-1",
    price: "60",
    width: 393,
    height: 592,
    image: "https://img.alicdn.com/bao/uploaded/i2/O1CN01R3Qhl02FwrlniWsiB_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "jd",
    id: "10232108924444",
    title: "红色异端飞行背包 EW MG",
    width: 220,
    height: 220,
    image: "https://img30.360buyimg.com/n7/jfs/t1/501411/10/4008/110229/6a7ac1eaF6e269b8e/0083320320c0e8ad.jpg",
  },
  {
    platform: "xianyu",
    id: "1088346602407",
    title: "高跟鞋一双 百万式 / 新生百式",
    price: "26",
    width: 450,
    height: 600,
    image: "https://img.alicdn.com/bao/uploaded/i3/55602181/O1CN01eDaLlSbn0GB2vHAO_!!4611686018427382789-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "taobao",
    id: "751075649518",
    title: "创制强袭银河蚀刻片＋水贴 EG 1/144 · S57",
    price: "78",
    width: 375,
    height: 500,
    image: "https://img.alicdn.com/bao/uploaded/i2/755542637/O1CN01841aja1VLnK9tRZ92_!!755542637.jpg_500x500q90",
  },
  {
    platform: "xianyu",
    id: "1100876308966",
    title: "KMR 脉冲 内构填充改件",
    price: "28–50",
    width: 450,
    height: 450,
    image: "https://img.alicdn.com/bao/uploaded/i4/2870345160/O1CN01DuaqWpOlnZI3thOC_!!4611686018427387336-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "xianyu",
    id: "762471252753",
    title: "摩动核威远式 辫发改件",
    price: "15",
    width: 450,
    height: 800,
    image: "https://img.alicdn.com/bao/uploaded/i1/O1CN01eUYqgS1aLrTkkZVC2_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    platform: "jd",
    id: "10232108924441",
    title: "德天使爆甲支架 EW MG",
    width: 220,
    height: 220,
    image: "https://img30.360buyimg.com/n7/jfs/t1/485437/37/16328/74004/6a7ac1e5F058a2968/0083320320857ab0.jpg",
  },
  {
    platform: "xianyu",
    id: "731356168638",
    title: "GK 外挂燃料罐 海牛 / 卡沙 / 夜莺",
    price: "50–200",
    width: 450,
    height: 600,
    image: "https://img.alicdn.com/bao/uploaded/i3/O1CN01A5vvMI2GQB87TDdmE_!!53-fleamarket.heic_450x10000Q90.jpg_.webp",
  },
  {
    platform: "xianyu",
    id: "1108626821569",
    title: "MG 卡牛头部改件 GK 风格 · 已拼装",
    price: "22",
    width: 450,
    height: 338,
    image: "https://img.alicdn.com/bao/uploaded/i2/432574383/O1CN01xQxfSMmCRzE3thGS_!!4611686018427383727-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
];

export const MARKET_BATCH = 24;

/** via = 只有虎窝淘编号的淘宝条目：编号只用于目录/图片/价格溯源，不是淘宝商品 ID。 */
export type Product = Listing & { category: string; via?: { shop: string }; studioBody?: StudioBody };

export function marketHref(product: Product) {
  if (product.via) {
    const id = taobaoItemIds[product.id];
    return productLinks.taobao(id || product.id);
  }
  return productLinks[product.platform](product.id);
}

/** 手机网页回落：京东走 m 站（未登录也能看商品），淘宝走 H5 详情壳，闲鱼同网页。 */
export function marketMobileHref(product: Product) {
  const id = product.via ? taobaoItemIds[product.id] || product.id : product.id;
  if (product.platform === "taobao") return `https://h5.m.taobao.com/awp/core/detail.htm?id=${id}`;
  if (product.platform === "jd") return `https://item.m.jd.com/product/${id}.html`;
  return productLinks.xianyu(id);
}

/** App 商品页 scheme：手机装了对应 App 就直接唤起商品页，没装则回落 marketMobileHref。 */
export function marketAppHref(product: Product) {
  const id = product.via ? taobaoItemIds[product.id] : product.id;
  if (!id) return undefined;
  if (product.platform === "taobao") return `taobao://item.taobao.com/item.htm?id=${id}`;
  if (product.platform === "xianyu") return `fleamarket://item?id=${id}`;
  if (product.platform === "jd") {
    const params = JSON.stringify({ category: "jump", des: "productDetail", skuId: id });
    return "openapp.jdmobile://virtual?params=" + encodeURIComponent(params);
  }
  return undefined;
}
function catalog(): Product[] {
  const rows = parts.map(part => ({ ...part, category: "高达/机甲" }));
  // 同品类错开出现，按原始顺序稳定排列。分页和返回时不重新洗牌。
  const intervals: Record<string, number> = { "高达/机甲": 1, "机娘": 3, "汽车": 8, "手办/雕像": 12 };
  const added = Object.entries(jdParts).flatMap(([category, entries]) =>
    entries.map(([id, title, path], index) => ({
      rank: index * (intervals[category] ?? 10) + (category === "机娘" ? 0 : intervals[category] ?? 10),
      product: {
        platform: "jd" as const, id, title, category, width: 220, height: 220,
        image: "https://img30.360buyimg.com/n7/jfs/" + path,
      },
    }))
  );
  const feed: Product[] = rows.slice(0, 2);
  added.sort((a, b) => a.rank - b.rank).forEach(({ product }, index) => {
    feed.push(product);
    if (index % 2 === 0 && rows[2 + index / 2]) feed.push(rows[2 + index / 2]);
  });
  feed.push(...rows.slice(2 + Math.ceil(added.length / 2)));

  // 保留前三个直达入口。每两件淘宝中转商品穿插一件直达商品。
  const offers = Object.entries(taobaoParts).flatMap(([category, items]) =>
    items.map(([id, title, path, price, shop, studioBody], index) => ({
      rank: index * (intervals[category] ?? 10) + (category === "机娘" ? 0 : intervals[category] ?? 10),
      product: {
        platform: "taobao" as const, id, title, price, category, studioBody, via: { shop },
        width: 500, height: 500, image: "https://img.alicdn.com/bao/uploaded/" + path,
      },
    }))
  ).filter(({ product }) => Boolean(taobaoItemIds[product.id]));
  const combined = feed.slice(0, 3);
  let next = combined.length;
  offers.sort((a, b) => a.rank - b.rank).forEach(({ product }, index) => {
    combined.push(product);
    if (index % 2 && next < feed.length) combined.push(feed[next++]);
  });
  return combined.concat(feed.slice(next));
}

const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/m\.s\.g\.?/g, "msg").replace(/[\s\-·]/g, "");

function bodyKeywords({ category, title, studioBody }: Product) {
  if (studioBody) return [studioBody, "第三方改件", "工作室", "身体改件", "身体配件", "素体"].join("|");
  if (category !== "机娘" || !title.includes("寿屋")) return "";
  const tags = [];
  if (/上身|躯干/.test(title)) tags.push("上身", "上半身", "躯干");
  if (/下身/.test(title)) tags.push("下身", "下半身");
  if (/肩部/.test(title)) tags.push("肩膀", "肩关节");
  if (/关节补件/.test(title)) tags.push("关节");
  if (/素体|身体改件/.test(title)) tags.push("素体");
  return tags.length ? ["身体改件", "身体配件", ...tags].join("|") : "";
}

const indexed = catalog().map(product => ({
  product,
  text: normalize([
    bodyKeywords(product), product.category, labels[product.platform], product.title,
    product.via?.shop, product.via ? "" : product.id,
    /女神装置|女神裝置|朱罗|皇巫|PUNI\s*MOFU|BUSTER\s*DOLL|MEGAMI\s*DEVICE/i.test(product.title)
      ? "女神装置|女神裝置|Megami Device" : "",
    product.category === "汽车" ? "车模" : "", product.title.includes("LED") ? "灯组" : "",
  ].join("|")),
}));

// 单品逐项核对，只把明确标注女神装置泛用的水贴归到全系。通用素体不参与。
const productFits = new Map([
  ["a29dZwVIotMJnOaNdrcQzDSjty-p3j775c2WeyZKKxHq", megami],
  ["j40XaMZI0tJ72eQOWQsBB6iJte-0Rakk7FBXjNDyjBtw", megami],
  ["PK3pzWAt3t6a0WP2zpHvVAcPt6-Gn755MIq6pnYQmeHP", megami],
  ["10240411821525", megami + " · BUSTER DOLL"],
  ["10240411821523", megami + " · PUNI☆MOFU"],
  ["m97dOvjfktJ7od884YFzAXcot3-4RDrrQF8VZD3DYZh2", megami + " · 皇巫"],
]);

export function familyOffers(matches: (scope: string) => boolean) {
  return indexed.flatMap(({ product }) => {
    const scope = productFits.get(product.id);
    return scope && matches(scope) ? [product] : [];
  });
}

export function marketKey(product: Product) {
  return product.platform + ":" + product.id;
}

export function marketByIds(ids: readonly string[]) {
  const keys = new Set(ids);
  return indexed.filter(({ product }) => keys.has(marketKey(product))).map(row => row.product);
}

export function filterMarket(keyword: string, categories: readonly string[], target?: Kit | string, source: PartSource = "all"): Product[] {
  if (source === "local") return [];
  const scopes = typeof target === "string" ? scopeTargets(target) : target && kitFitScopes(target);
  const query = normalize(keyword);
  const dedicated = /女神装置|女神裝置|megamidevice/.test(query) &&
    /第三方|工作室|专用/.test(query) && /身体|素体|躯干|上身|下身/.test(query);
  const terms = keyword.normalize("NFKC")
    .replace(/(宸玑研造|宸玑|86toys|龙山金属|d[ -]?house|龙魔改件|龙魔|通用|包胶|王权)/gi, " $1 ")
    .replace(/(第三方|工作室|专用)\s*(?:改件)?/g, " $1 ")
    .replace(/寿屋|壽屋|kotobukiya/gi, " 寿屋 ")
    .replace(/寿屋\s*素体改件/g, "寿屋 身体改件")
    .replace(/(上半身|下半身|上身|下身|躯干|肩部|肩膀|关节|素体|身体)\s*(?:配件|改件)?/g, " $1 ")
    .replace(/(女神装置|女神裝置|机娘|30ms|高达|车模)\s*(?:改件)?/gi, " $1 ")
    .trim().split(/\s+/).map(normalize)
    .filter(Boolean);
  return indexed.filter(({ product, text }) =>
    (source === "all" || source === "external" || product.platform === source) &&
    (!scopes || scopes.includes(productFits.get(product.id) ?? "")) &&
    (!dedicated || product.studioBody === "女神装置专用") &&
    (!categories.length || categories.includes(product.category)) &&
    terms.every(term => text.includes(term))
  ).map(row => row.product);
}

export default function MarketParts({ listings }: { listings: Product[] }) {
  return listings.map(product => {
    const { category, platform, id, title, price, image, width, height, via } = product;
    const scope = productFits.get(id);
    const source = via ? "淘宝" : labels[platform];
    return (
      <MarketLink
        key={platform + id}
        data-market={platform}
        data-category={category}
        data-via={via ? "true" : undefined}
        className="lm-market-part"
        href={marketHref(product)}
        mobileHref={marketMobileHref(product)}
        appHref={marketAppHref(product)}
        title={via ? "直达淘宝商品页，手机优先唤起淘宝" : "手机优先唤起对应 App 的商品页"}
      >
        <span className="lm-market-photo" style={{ aspectRatio: `${width} / ${height}` }}>
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(event) => { event.currentTarget.hidden = true; }}
          />
          <span aria-hidden>{via ? "去淘宝看商品" : `去${labels[platform]}看商品`} ↗</span>
        </span>
        <span className="lm-note__body">
          <span className="lm-note__title">
            <span className="lm-part-label">{source} ↗</span>{title}
          </span>
          {scope && <span className="lm-market-shop lm-ellipsis-1">{fitLabel(scope)}</span>}
          {via && <span className="lm-market-shop lm-ellipsis-1">店铺 · {via.shop}</span>}
          <span className="lm-market-meta">
            {price ? (
              <>
                <span className="lm-market-price">¥<b>{price}</b></span>
                <time dateTime="2026-12-16">12/16 {platform === "taobao" ? "参考价" : "标价"}</time>
              </>
            ) : (
              <span className="lm-market-quote">去{labels[platform]}看价 ↗</span>
            )}
          </span>
        </span>
      </MarketLink>
    );
  });
}
