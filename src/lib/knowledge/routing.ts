import "server-only";

/**
 * R6：任务路由的**保守**短路。
 *
 * 只对"看起来就是纯计算"的请求跳过检索：比例换算、涂料稀释、颜色换算。
 * 判定规则窄、误差方向是"仍然检索"（宁可多一次检索，也不误伤知识问题）：
 * - 必须出现计算意图词（比例/缩比/稀释/换算/多少毫米…）；
 * - 必须出现数字（否则无法计算）；
 * - 不得出现站内/规则/帮助/账号等知识意图词。
 *
 * 不引入新的意图模型，也不发额外 LLM 规划请求。
 */

const CALC_INTENT = /(比例|缩比|缩放|换算|稀释|调稀|配比|多少毫米|多长|多高|多大|尺寸)/;
const HAS_NUMBER = /[0-9０-９]/;
const KNOWLEDGE_INTENT =
  /(帮助|文档|规则|政策|入口|在哪|怎么设置|怎么改|额度|通知|私信|举报|拉黑|草稿|收藏|展柜|账号|登录|注册|备案|版本|教程)/;

export function looksLikePureCalculation(query: string): boolean {
  const text = (query ?? "").trim();
  if (!text) return false;
  if (!CALC_INTENT.test(text)) return false;
  if (!HAS_NUMBER.test(text)) return false;
  if (KNOWLEDGE_INTENT.test(text)) return false;
  // 明显的比较/咨询句式（"哪个""能不能"）不做短路
  if (/(哪个|哪种|能不能|可不可以|适配|通用|兼容)/.test(text)) return false;
  return true;
}
