/**
 * 设计师店铺写路径（/me/shops）：店主自建 / 自改 / 自删自己的外链。
 *
 * 与读路径分开：写路径**没有 mock 回落**（同 authoring 教义）——离线演示一律诚实报错，
 * 不演一场"保存成功"的戏。
 *
 * 权限面：
 * - createRule/updateRule 已开放本人（迁移 1796100000）；
 * - deleteRule 由迁移 1800011900 开放本人（此前 null=仅超管，加错了店铺无法自己删）；
 * - 钩子 shopsguard 负责 https 白名单、改链回「待复核」、禁止改归属/展示态。
 */
import { listRows, q, remoteBoot, rk } from "../core";
import type { Row } from "../core";
import { pb } from "../../pocketbase";
import { parseRow, parseRows, shopSchema } from "../../schemas";
import type { DesignerShop } from "../../types";
import type { ShopInputValue } from "../../shopLinks";

export interface ShopResult {
  ok: boolean;
  error?: string;
  data?: DesignerShop;
}

const fail = (error: string): ShopResult => ({ ok: false, error });

/** PB 拒绝形状三类（400 create / 404 update·delete / 403 规则）：按 statusCode 给中文。
 *  钩子的中文拒绝会经 response.message 透传（PB 校验自带英文文案不吐给用户）。 */
function pbErrorText(e: unknown, fallback: string): string {
  const err = e as { status?: number; statusCode?: number; response?: { message?: string } };
  switch (err?.status ?? err?.statusCode) {
    case 401:
      return "登录状态已失效，请重新登录";
    case 403:
      return "没有权限操作这条店铺外链";
    case 404:
      return "这条店铺外链不存在，或已经不在你名下（可能已删除）";
    case 400: {
      const msg = err?.response?.message;
      if (msg && /[一-龥]/.test(msg)) return msg;
      return "链接没通过校验：需要以 https:// 开头的完整网址";
    }
    default:
      return fallback;
  }
}

/** 本人店铺（含运营停用的行——管理页要如实显示状态，消费端另有过滤）。 */
export async function listMyShops(ownerId: string): Promise<DesignerShop[]> {
  if (!(await remoteBoot())) return [];
  const rows = await listRows("shops", `ownerId=${q(ownerId)}`, "-created");
  return parseRows(shopSchema, rows);
}

export async function createShop(ownerId: string, input: ShopInputValue): Promise<ShopResult> {
  if (!(await remoteBoot())) return fail("未连接后端服务，店铺管理暂不可用");
  if (!pb().authStore.token) return fail("请先登录后再添加店铺");
  try {
    const row = await pb().collection("shops").create<Row>(
      { ownerId, platform: input.platform, url: input.url, label: input.label },
      { requestKey: rk() },
    );
    const data = parseRow(shopSchema, row);
    return data ? { ok: true, data } : fail("店铺已保存，但返回数据无法识别，请刷新查看");
  } catch (e) {
    return fail(pbErrorText(e, "店铺添加失败，请稍后重试"));
  }
}

export async function updateShop(id: string, input: ShopInputValue): Promise<ShopResult> {
  if (!(await remoteBoot())) return fail("未连接后端服务，店铺管理暂不可用");
  if (!pb().authStore.token) return fail("请先登录后再编辑店铺");
  try {
    const row = await pb().collection("shops").update<Row>(
      id,
      { platform: input.platform, url: input.url, label: input.label },
      { requestKey: rk() },
    );
    const data = parseRow(shopSchema, row);
    return data ? { ok: true, data } : fail("店铺已保存，但返回数据无法识别，请刷新查看");
  } catch (e) {
    return fail(pbErrorText(e, "店铺保存失败，请稍后重试"));
  }
}

export async function deleteShop(id: string): Promise<ShopResult> {
  if (!(await remoteBoot())) return fail("未连接后端服务，店铺管理暂不可用");
  if (!pb().authStore.token) return fail("请先登录后再删除店铺");
  try {
    await pb().collection("shops").delete(id, { requestKey: rk() });
    return { ok: true };
  } catch (e) {
    return fail(pbErrorText(e, "店铺删除失败，请稍后重试"));
  }
}
