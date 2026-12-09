import "server-only";

/**
 * R6：任务路由的**保守**短路。
 *
 * 只对"看起来就是纯计算"的请求跳过检索：比例换算、涂料稀释、颜色换算。
 * 判定规则窄、误差方向是"仍然检索"（宁可多一次检索，也不误伤知识问题）：
 * - 必须出现计算意图词（比例/缩比/稀释/换算/多少毫米…）；
 * - 必须出现数字（否则无法计算）；
 * - 不得出现站内/规则/帮助/账号等知识意图词；
 * - 不得是"计算 + 另一个请求"的混合句：出现分句标点或并列/追加连接词时一律正常检索。
 *   这是结构判定，不靠扩充知识词表，也不引入意图模型。
 */

const CALC_INTENT = /(比例|缩比|缩放|换算|稀释|调稀|配比|多少毫米|多长|多高|多大|尺寸)/;
const HAS_NUMBER = /[0-9０-９]/;
const KNOWLEDGE_INTENT =
  /(帮助|文档|规则|政策|入口|在哪|怎么设置|怎么改|额度|通知|私信|举报|拉黑|草稿|收藏|展柜|账号|登录|注册|备案|版本|教程)/;
// 混合问题的结构信号：分句标点、追加请求。命中即无法确定是"纯计算"。
const MULTI_CLAUSE = /[，,。；;！!？?]|(?:另外|还有|顺便|同时|以及|并且|而且|再问|再帮)/;
// 同一句里出现两个以上疑问点，通常是在算完之后又问站内规则；不做短路（无法确定就检索）。
const QUESTION_PART = /(多少|多长|多高|多大|几张|几个|怎么|如何|为什么|哪个|哪种|哪|吗|呢|是否)/g;

export function looksLikePureCalculation(query: string): boolean {
  const text = (query ?? "").trim();
  if (!text) return false;
  if (!CALC_INTENT.test(text)) return false;
  if (!HAS_NUMBER.test(text)) return false;
  if (KNOWLEDGE_INTENT.test(text)) return false;
  // 明显的比较/咨询句式（"哪个""能不能"）不做短路
  if (/(哪个|哪种|能不能|可不可以|适配|通用|兼容)/.test(text)) return false;
  // 先算一个数再问站内规则/操作：结构上是混合问题，正常检索，避免漏掉知识部分。
  if (MULTI_CLAUSE.test(text)) return false;
  if ((text.match(QUESTION_PART) ?? []).length > 1) return false;
  return true;
}
