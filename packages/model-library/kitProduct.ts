import type { Kit } from "@lemo/api-client/domain";

export function validBarcode(value: string) {
  return /^\d{13}$/.test(value) && !/^0+$/.test(value) &&
    [...value].reduce((sum,digit,i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

export function kitCodes(row: Pick<Kit,"jan" | "extraBarcodes">) {
  return [row.jan || "", ...(row.extraBarcodes || "").split(/\s+/)].filter(Boolean);
}

export function purchase(kit: Kit) {
  const keyword = [kit.brand, kit.name, kit.productType].filter(Boolean).join(" ");
  const direct = /^[1-9]\d{0,19}$/.test(kit.pddGoodsId || "");
  const path = direct ? "goods.html?goods_id=" + kit.pddGoodsId :
    "search_result.html?search_key=" + encodeURIComponent(keyword);
  return { keyword, direct, href:"https://mobile.yangkeduo.com/" + path };
}
