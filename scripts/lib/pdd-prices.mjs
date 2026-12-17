import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { matches, preorderPattern } from "./kit-market.mjs";

export function sign(params, secret) {
  const fields = Object.keys(params).sort().map(key => key + params[key]).join("");
  return createHash("md5").update(secret + fields + secret).digest("hex").toUpperCase();
}

export function pdd(env, request = fetch, pause = ms => sleep(ms)) {
  const id = env.PDD_CLIENT_ID?.trim();
  const secret = env.PDD_CLIENT_SECRET?.trim();
  const pid = env.PDD_PID?.trim();
  if (!id || !secret || !/^[1-9]\d*_[1-9]\d*$/.test(pid || "")) {
    throw new Error("请配置 PDD_CLIENT_ID、PDD_CLIENT_SECRET 和网站 PDD_PID");
  }
  const common = env.PDD_CUSTOM_PARAMETERS ? {custom_parameters:env.PDD_CUSTOM_PARAMETERS} : {};

  async function call(method, fields) {
    const params = {type:"pdd.ddk." + method, client_id:id, data_type:"JSON",
      timestamp:String(Math.floor(Date.now()/1000)), ...common, ...fields};
    const body = new URLSearchParams({...params, sign:sign(params, secret)});
    let data;
    try {
      const res = await request("https://gw-api.pinduoduo.com/api/router", {
        method:"POST", body, redirect:"error", signal:AbortSignal.timeout(12000),
      });
      if (!res.ok) throw Error();
      data = await res.json();
    } catch {
      throw new Error("拼多多请求失败");
    } finally {
      await pause(1000);
    }
    if (data?.error_response) {
      const err = data.error_response;
      const code = String(err.sub_code || err.error_code);
      throw new Error(code === "60001" ? "待授权备案" :
        "拼多多接口错误 " + (/^\d{1,8}$/.test(code) ? code : "未知"));
    }
    return data;
  }

  return {
    async ready() {
      const result = await call("member.authority.query", {pid});
      const bind = result?.authority_query_response?.bind;
      if (bind !== 0 && bind !== 1) throw new Error("备案状态未知");
      return bind === 1;
    },
    async authorize() {
      const result = await call("rp.prom.url.generate", {p_id_list:JSON.stringify([pid]), channel_type:"10"});
      const link = result?.rp_promotion_url_generate_response?.url_list?.[0]?.url;
      if (!/^https:\/\/(?:[\w-]+\.)*(?:pinduoduo|yangkeduo)\.com\//.test(link || "")) {
        throw new Error("未获得有效备案链接");
      }
      return link;
    },
    async collect(target) {
      const data = await call("goods.search", {pid, keyword:target.query, sort_type:"3", page:"1", page_size:"50"});
      const search = data?.goods_search_response;
      if (!Array.isArray(search?.goods_list)) throw new Error("商品搜索响应异常");
      const unique = new Map();
      for (const item of search.goods_list) {
        if (valid(target, item)) unique.set(item.goods_sign, item);
      }
      const rows = [];
      const items = [...unique.values()].sort((a,b)=>a.min_group_price-b.min_group_price);
      for (const item of items.slice(0,5)) {
        const fields = {pid, goods_sign:item.goods_sign};
        if (search.search_id) fields.search_id = search.search_id;
        let details;
        try {
          const result = await call("goods.detail", fields);
          details = result?.goods_detail_response?.goods_details;
        } catch (e) {
          if (e.message === "待授权备案") throw e;
          rows.push({reason:e.message});
          continue;
        }
        const d = details?.[0];
        if (!Array.isArray(details) || details.length !== 1 || !valid(target,d) ||
            d.goods_sign !== item.goods_sign || d.goods_name !== item.goods_name ||
            d.mall_id !== item.mall_id || d.min_group_price !== item.min_group_price) {
          rows.push({reason:"商品信息不一致或详情不可用"});
          continue;
        }
        rows.push({item:d.goods_sign, title:d.goods_name, shop:String(d.mall_id), cents:d.min_group_price});
      }
      return rows;
    },
  };
}

// 接口返回商品级最低拼团价，不能据此推断任意 SKU 价格，也不再扣个性化券。
function valid(target, item) {
  if (typeof item?.goods_sign !== "string" || !item.goods_sign.trim() ||
      typeof item.goods_name !== "string" || !matches(target,item.goods_name) ||
      !Number.isSafeInteger(item.mall_id) || item.mall_id < 1 ||
      !Number.isSafeInteger(item.min_group_price) || item.min_group_price <= 0 ||
      item.min_group_price > 99999999) return false;
  const text = (item.goods_name + " " + (item.goods_desc || "")).normalize("NFKC").replace(/\s/g,"");
  return !preorderPattern.test(text) &&
    !/无货|缺货|售罄|下架|已售完|多规格|混售|任选|起步价|补差|空盒|单卖|散件|不含本体|仅配件|订制/.test(text) &&
    (item.stock == null || Number(item.stock)>0) && (item.is_onsale == null || Number(item.is_onsale)===1);
}
