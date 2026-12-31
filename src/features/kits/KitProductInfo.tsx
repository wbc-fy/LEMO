"use client";

import { useState } from "react";
import type { Kit } from "@/lib/types";
import { IconSearch } from "@/components/ui/Icons";
import { purchase } from "@/lib/kitProduct";
import { copyText } from "@/lib/utils";
import { kitArtSource } from "@/lib/kitArt";
import { kitLines } from "@/lib/kitLines";
import type { kitReference } from "@/lib/kitReferences";
import type { useKitCover } from "./KitCovers";

// 仅消费调用方已核准的这一版资料，不根据裸编号另查其它目录。
export function productInfo(kit: Kit, info?: NonNullable<ReturnType<typeof useKitCover>>["info"],
  reference?: ReturnType<typeof kitReference>) {
  const lines = kitLines(kit).filter(line=>line!=="其他系列").join(" · ");
  const scale = kit.scale || info?.scale;
  const sku = kit.productNo || info?.sku;
  const facts = [
    ["厂商",kit.brand], ["产品线",lines], ["作品系列", info?.series !== lines ? info?.series : ""], ["产品类型",kit.productType], ["比例",scale], ["成品尺寸",info?.size], ["材质",info?.material], ["制作规格",info?.finish], ["套装内容",info?.contents], ["原型师",info?.sculptor], ["适用年龄",info?.age], ["等级",kit.grade === "other" ? "" : kit.grade],
    ["机体编号", kit.machineCode], ["商品版本",kit.version], ["厂商品番",sku],
    ["包装条码", kit.jan], ["其他包装条码", kit.extraBarcodes], ["发售日", kit.releaseDate || info?.date], ["厂商标价", kit.priceJpy ? "" : info?.price],
    ["日本含税标价", kit.priceJpy ? Number(kit.priceJpy).toLocaleString("zh-CN") + " 日元" : ""],
    ["背景资料", reference && !reference.specific ? reference.text : ""],
    ["别名",kit.aliases],
  ].filter(([,v]) => v);
  const artPage = kitArtSource(kit)?.href;
  const sources = [["商品资料来源",kit.sourceUrl === artPage || kit.sourceUrl === reference?.url ? "" : kit.sourceUrl],["官方说明书",kit.manualUrl],["条码参考",kit.janUrl]];
  if (reference) sources.unshift([reference.label, reference.url]);
  return {facts,sources};
}

export function KitProductInfo({kit, facts, sources}: {kit: Kit} & ReturnType<typeof productInfo>) {
  const [copied,setCopied] = useState("");
  const buy = purchase(kit);
  return <>
      <section id="kit-buy" className="lm-library-buy" tabIndex={-1}>
        <div className="lm-library-head">
          <h2>购买渠道</h2>
          <button type="button" className="lm-product-link" onClick={async () => setCopied(await copyText(buy.keyword) ? "已复制" : "请手动复制")}>
            <span aria-live="polite">{copied || "复制搜索词"}</span>
          </button>
        </div>
        <p>{buy.keyword}</p>
        <a className="lm-btn lm-btn--secondary" href={buy.href} target="_blank" rel="noopener noreferrer">
          <IconSearch size={17} />{buy.direct ? "查看拼多多商品 ↗" : "去拼多多搜同款 ↗"}
        </a>
        <div className="lm-prices-tabs">
          <a href={"https://s.taobao.com/search?q="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">淘宝搜同款 ↗</a>
          <a href={"https://search.jd.com/Search?keyword="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">京东搜同款 ↗</a>
        </div>
        <span className="lm-meta">下单前请核对版本、配件和预售状态。</span>
      </section>
      {(facts.length > 0 || sources.some(([,url]) => url)) && <section id="kit-spec" className="lm-product-panel lm-product-spec">
        <h2>产品参数</h2>
        <dl className="lm-library-facts">
          {facts.map(([key,v]) => <div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}
        </dl>
        {kit.jan && <p className="lm-meta">再版包装的条码可能不同。{kit.priceJpy && "日本官网标价仅供参考。"}</p>}
        <div className="lm-library-sources">
          {sources.map(([label,url]) => url?.startsWith("https://") && <a key={label} href={url} rel="noopener noreferrer" target="_blank">{label} ↗</a>)}
        </div>
      </section>}
  </>;
}
