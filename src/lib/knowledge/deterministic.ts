import business from "../public-business.json";

const reportKeywords = business.privateMessages ? "帖子、评论、私信" : "帖子、评论";
const reportTargets = business.privateMessages ? "帖子、评论和私信" : "帖子和评论";

/**
 * P2 确定性回答（高频固定站内规则）。
 *
 * 设计边界（2026-12-14 整改令）：
 * - **只回答固定问法**：问题先做 NFKC，再去掉空白与标点/符号，做完整匹配；
 *   正则也必须首尾锚定，禁止宽泛子串命中。
 * - **必须有本轮真实证据**：命中的规则还要在本轮最终注入的 evidenceItems 里
 *   找到对应 `sourceId` 的切片；引用编号直接取该切片的 marker。
 *   没有证据就不回答，回落模型（不凭记忆补答案）。
 * - 每条规则最多 8 条；只保留高频、答案稳定、可从公开帮助文档逐字核对的事实。
 * - 本模块是纯函数，不读环境变量、不发网络请求、不调用模型。
 */

export type DeterministicEvidence = {
  /** 服务端生成的证据编号，例如 [S1] */
  marker: string;
  /** 服务端核验的来源，例如 docs/help/publish-note.md */
  sourceId: string;
  /** 段落名（切片 heading）；用于校验证据是否真的覆盖该事实，缺省视为不可用 */
  section?: string;
  /** 切片正文；用于校验事实内容，缺省视为不可用 */
  text?: string;
};

/**
 * 证据要求：只看 sourceId 不够，必须同时满足
 * - sections：段落名命中其一（归一后相等或互相包含）；
 * - facts：正文包含全部事实词（归一后包含）。
 * 两者都缺省时拒绝回答，避免"来源对但章节/内容不对"仍给出固定答案。
 */
export type DeterministicRequirement = {
  sections?: readonly string[];
  facts?: readonly string[];
};

export type DeterministicRule = {
  /** 稳定标识，用于测试与审计，不进入用户可见文本 */
  id: string;
  /** 主来源；只有本轮最终注入证据里存在该来源的切片才可能命中 */
  sourceId: string;
  /** 同一规则可由多篇授权文档支持（例如额度/通知都属于“无法代读本人数据”） */
  alternateSourceIds?: readonly string[];
  /** 必须命中的段落与事实，缺一不可（详见 DeterministicRequirement） */
  requires: DeterministicRequirement;
  /** 可选：命中该规则时用于检索的原文短语（不改变问题原文，只影响检索 query） */
  retrievalKeywords?: string;
  /** 完整问法；匹配前统一做 NFKC + 去空白标点规范化 */
  questions: readonly string[];
  /** 明确的固定问法正则；对规范化文本匹配，必须首尾锚定 */
  patterns?: readonly RegExp[];
  /** 用实际命中的证据标记生成答案；编号必须来自本轮真实注入 */
  answer: (evidence: DeterministicEvidence) => string;
};

export type DeterministicMatch = {
  ruleId: string;
  sourceId: string;
  marker: string;
  text: string;
};

/**
 * 问题规范化：NFKC 统一全/半角，去掉空白、标点、符号与零宽字符。
 * 只用于“固定问法”比对，不改变原始问题（模型仍拿到原文）。
 */
export function normalizeDeterministicQuestion(question: string): string {
  return String(question ?? "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .toLowerCase();
}

/** 证据 marker 只接受服务端格式 [S1]…[S10]，避免把伪造编号带进固定答案。 */
function isServiceMarker(marker: string): boolean {
  return /^\[S(?:[1-9]|10)\]$/.test(marker);
}

function acceptedSourceIds(rule: DeterministicRule): readonly string[] {
  return rule.alternateSourceIds ? [rule.sourceId, ...rule.alternateSourceIds] : [rule.sourceId];
}

/** 证据是否真正覆盖规则要求：来源 + 段落 + 事实词，三者都过才算成立。 */
export function evidenceSupportsRule(
  rule: DeterministicRule,
  evidence: DeterministicEvidence,
): boolean {
  if (!acceptedSourceIds(rule).includes(evidence.sourceId)) return false;
  if (!isServiceMarker(evidence.marker)) return false;
  const section = normalizeDeterministicQuestion(evidence.section ?? "");
  const text = normalizeDeterministicQuestion(evidence.text ?? "");
  const sections = rule.requires.sections ?? [];
  const facts = rule.requires.facts ?? [];
  if (sections.length === 0 && facts.length === 0) return false;
  if (sections.length > 0) {
    const hit = sections.some((item) => {
      const wanted = normalizeDeterministicQuestion(item);
      return wanted.length > 0 && (section === wanted || section.includes(wanted) || wanted.includes(section));
    });
    if (!hit) return false;
  }
  if (facts.length > 0) {
    if (!text) return false;
    for (const fact of facts) {
      const wanted = normalizeDeterministicQuestion(fact);
      if (!wanted || !text.includes(wanted)) return false;
    }
  }
  return true;
}

function matchesQuestion(rule: DeterministicRule, normalized: string): boolean {
  for (const question of rule.questions) {
    if (normalizeDeterministicQuestion(question) === normalized) return true;
  }
  for (const pattern of rule.patterns ?? []) {
    if (pattern.test(normalized)) return true;
  }
  return false;
}

export const DETERMINISTIC_RULES: readonly DeterministicRule[] = [
  {
    id: "publish-note-images",
    sourceId: "docs/help/publish-note.md",
    requires: { sections: ["图片数量"], facts: [`${business.maxPhotos} 张图片`] },
    questions: [
      "发布笔记最多几张图",
      "发布笔记最多能放几张图",
      "发布笔记最多可以放几张图",
      "发布笔记最多能放几张图片",
      "发布笔记最多可以放几张图片",
      "发布笔记能放几张图",
      "发布笔记能放几张图片",
      "发布笔记图片最多几张",
      "发布笔记最多几张图片",
      "笔记最多几张图",
      "发笔记最多几张图",
      "发笔记最多能放几张图片",
      "单帖最多几张图",
      "单帖最多能放几张图片",
    ],
    patterns: [
      /^(发布笔记|发笔记|笔记|单帖|帖子)(最多|最多能|最多可以|能|可以|允许)?(放|发|上传|传|加)?(几|多少)张(图|图片|照片)$/u,
    ],
    answer: (evidence) =>
      `发布笔记单帖最多 ${business.maxPhotos} 张图片。${evidence.marker}`,
  },
  {
    id: "publish-note-size",
    sourceId: "docs/help/publish-note.md",
    requires: { sections: ["单张大小"], facts: [`${business.photoMB}MB`] },
    questions: [
      "发布笔记单张图片多大",
      "发布笔记单张图片上限",
      "发布笔记单张图片大小上限",
      "发布笔记图片大小上限",
      "发布笔记图片大小上限是多少",
      "发布笔记图片上限是多少",
      "发布笔记一张图最大多少",
      "发布笔记图片最大多少",
    ],
    patterns: [
      /^(发布笔记|笔记|单帖|帖子)(的)?(单张)?(图片|图|照片)(多大|大小|体积|上限|最大)(是|为)?(多少|多大|几mb|多少mb)?$/u,
      /^(发布笔记|笔记|单帖|帖子)(单张)?(图片|图|照片)(最大|上限)(是|为)?(多少|多大|几mb|多少mb)$/u,
    ],
    answer: (evidence) =>
      `单张图片上限 ${business.photoMB}MB。${evidence.marker}`,
  },
  {
    id: "agent-concurrency",
    sourceId: "docs/help/agent-limits.md",
    requires: { sections: ["并发"], facts: ["全站最多 2 个"] },
    /* 命中该规则时用证据原文做检索词：比"问题+关键词拼接"更稳地拿到「并发」切片。 */
    retrievalKeywords: "全站最多 2 个 忙的时候会提示稍等",
    questions: [
      "上一个问题还没答完我现在再点一次发送会怎么样",
      "上一条还没答完又点发送会怎样",
      "小乐能同时问几个问题",
      "小乐可以同时问几个问题",
      "小乐同一时间能回答几个问题",
      "小乐同一时间可以回答几个问题",
      "小乐能同时回答几个问题",
      "小乐同时能回答几个问题",
      "小乐可以同时回答几个问题",
      "小乐同时回答几个",
      "小乐并发是多少",
      "小乐并发限制",
      "小乐并发限制是多少",
      "小乐单账号并发是多少",
      "小乐单账号并发限制",
      "小乐全站并发是多少",
      "小乐全站最多几个",
      "小乐全站最多同时几个",
      "小乐最多同时几个",
      "小乐最多几个人同时用",
      "同一账号同一时间能问几个问题",
      "同一账号同一时间可以问几个问题",
      "一个账号能同时问几个问题",
      "小乐同一时间只能回答一个吗",
    ],
    patterns: [
      /^(小乐)?(能|可以|最多)?(同时|同一时间)(能|可以|最多)?(问|回答|处理)?(几|多少)个(问题)?$/u,
      /^(小乐)?(单账号|全站|一个人|一个账号)?(并发)(限制|上限)?(是|为)?(多少|几)?$/u,
      /^(小乐)?(最多)?(几个人|几个账号)(同时)?(用|问|回答)?$/u,
    ],
    /* 文案与服务端真实行为对齐（2026-12-15 复核）：
       - 同一账号 in-flight 再发 → 429「小乐正在忙，稍等一下再问」（route.ts perUser>=1）；
       - 全站并发上限默认 2 → 同样 429（LEMO_AI_MAX_CONCURRENT）。
       不写"自动排队"等语义：服务端直接拒绝，不排队。 */
    answer: (evidence) =>
      `同一账号同一时间只能有 1 个问题在回答，全站最多 2 个；` +
        `上一个问题还没答完就再点发送，系统会直接拦下来，并提示「小乐正在忙，稍等一下再问」。` +
        `以上是站内默认配置，运营可能按负载调整，以页面实际提示为准。${evidence.marker}`,
  },
  {
    id: "agent-timeout",
    sourceId: "docs/help/agent-limits.md",
    requires: { sections: ["超时"], facts: ["60 秒"] },
    retrievalKeywords: "单轮回答最多等 60 秒 超时会停止 可以重试",
    questions: [
      "小乐回答超时是多少",
      "小乐回答超时时间",
      "小乐回答超时时间是多少",
      "小乐多久不回就超时",
      "小乐一轮回答最多等多久",
      "小乐一轮回答最多等多少秒",
      "小乐单轮回答最多等多久",
      "小乐单轮回答最多等多少秒",
      "小乐回答最多等多久",
      "小乐回答最多等多少秒",
      "小乐回答超时了怎么办",
      "小乐回答超时能重试吗",
      "小乐回答超时可以重试吗",
      "小乐超时后可以重试吗",
      "小乐超时了可以重试吗",
      "小乐多久没回复算超时",
      "小乐回答太久会怎么样",
      "回答太久会怎么样",
      "回答很久会怎样",
      "等太久会怎么样",
      "小乐半天不回是不是卡住了",
      "小乐60秒没回复怎么办",
      "小乐回答最多多长时间",
      "小乐回复最多等多久",
      "小乐回复超时怎么办",
    ],
    patterns: [
      /^(小乐)?(回答|回复|一轮回答|单轮回答)(最多)?(等|要等)?(多久|多少秒|多长时间|几分钟)(算超时)?$/u,
      /^(小乐)?(回答|回复|一轮回答|单轮回答)(超时)(了)?(怎么办|能重试吗|可以重试吗|多久|时间是多少|是多少|时间)$/u,
      /^(小乐)?(多久没回复|多久不回)(算|就)?(超时|算超时)$/u,
    ],
    answer: (evidence) =>
      `单轮回答最多等 60 秒，超时会停止，可以重试；` +
      `以上是站内默认配置，运营可能按负载调整，以实际提示为准。${evidence.marker}`,
  },
  {
    id: "agent-daily-quota",
    sourceId: "docs/help/agent-limits.md",
    requires: { sections: ["每日额度"], facts: ["每人每天 20 次", "全站每天 100 次"] },
    retrievalKeywords: "每人每天 20 次提问 全站每天 100 次",
    questions: [
      "今天提问次数用光了第21次会怎样明天什么时候恢复",
      "额度用完了第21次会怎样",
      "小乐每天能用几次",
      "小乐每天可以用几次",
      "小乐每天能用多少次",
      "小乐每天可以问几次",
      "小乐每天能问几次",
      "小乐一天能问几次",
      "小乐一天能用几次",
      "小乐每日额度是多少",
      "小乐每日额度",
      "小乐每天额度是多少",
      "小乐每天最多问几个问题",
      "小乐每天最多问几次",
      "小乐一天最多问几次",
      "小乐每日提问上限",
      "小乐每日提问上限是多少",
      "小乐全站每天多少次",
      "小乐全站每天上限多少",
      "小乐每天能用20次吗",
      "小乐额度什么时候刷新",
      "小乐额度几点刷新",
      "小乐额度按什么时间切日",
      "小乐额度什么时候重置",
      "小乐每天额度什么时候重置",
      "小乐每日额度按北京时间切日吗",
    ],
    patterns: [
      /^(小乐)?(每天|每日|一天)(能|可以|最多)?(用|问|提问|使用)?(几|多少)(次|个问题)$/u,
      /^(小乐)?(每天|每日|一天)(的)?(额度|提问上限|使用上限)(是|为)?(多少|几次|多少次)?$/u,
      /^(小乐)?(全站)(每天|每日|一天)(上限|最多)?(是|为)?(多少|几次|多少次)?$/u,
      /^(小乐)?(每天|每日|一天)?(的)?(额度|提问次数|提问上限)?(什么时候|几点|何时)(刷新|重置|切日)$/u,
      /^(小乐)?(每日|每天)?(额度)?(按)?(北京时间|零点)(切日|刷新|重置)(吗)?$/u,
    ],
    /* 文案与服务端真实行为对齐（2026-12-15 复核）：
       - 个人日额度默认 20（LEMO_AI_DAILY_LIMIT）、全站默认 100（LEMO_AI_GLOBAL_DAILY_LIMIT）；
       - 日切按北京时间（UTC+8）零点；额度用光后 PB 返回 400，
         个人提示「今日提问额度已用完，明天再来找小乐」，全站提示「今日全站额度已用完，明天再来」。
       答案只用默认口径，并保留"运营可调、以页面提示为准"，不写死为用户一定被拒。 */
    answer: (evidence) =>
      `每人每天 20 次提问，全站每天 100 次，按北京时间零点切日；额度用光后再提问会被拒绝，` +
      `并提示「今日提问额度已用完，明天再来找小乐」，到北京时间零点就恢复。` +
      `以上是站内默认配置，运营可能按负载调整，以页面实际提示为准。${evidence.marker}`,
  },
  {
    id: "cabinet-states",
    sourceId: "docs/help/cabinet.md",
    requires: { sections: ["展柜状态", "展柜与收藏"], facts: ["三种状态"] },
    questions: [
      "展柜有哪几种状态",
      "展柜状态有几种",
      "展柜有几种状态",
      "展柜的三种状态是什么",
      "展柜三种状态是什么",
      "展柜状态有哪些",
      "展柜可以设置哪些状态",
      "展柜状态怎么切换",
      "展柜和收藏有什么区别",
      "展柜和收藏一样吗",
      "展柜是收藏吗",
      "展柜跟收藏有什么区别",
      "展柜和收藏是同一个地方吗",
      "展柜与收藏的区别",
      "展柜和喜欢有什么区别",
    ],
    patterns: [
      /^展柜(有|支持|可以设置)?(哪几种|几种|哪些)状态(是什么|有哪些)?$/u,
      /^展柜(的)?(三种)?状态(是|有)?(什么|哪几种|哪些|几种)?$/u,
      /^展柜(和|跟|与)(收藏|喜欢)(有)?(什么)?(区别|不同|一样吗|是同一个地方吗)$/u,
    ],
    answer: (evidence) =>
      `展柜按「堆积 / 制作中 / 完成」三种状态管理，状态可以随时切换；展柜是作品管理，收藏和喜欢是内容标记，两者不是同一个地方。${evidence.marker}`,
  },
  {
    id: "mod-part-glb",
    sourceId: "docs/help/publish-mod-part.md",
    requires: { sections: ["文件上限"], facts: [`${business.glbMB}mb`] },
    questions: [
      "改件GLB最大多少",
      "改件GLB上限是多少",
      "改件GLB文件单件上限",
      "改件GLB文件单件上限是多少",
      "改件模型文件上限是多少",
      "改件模型文件最大是多少",
      "改件模型文件最大多少",
      `改件GLB超过${business.glbMB}MB怎么办`,
      `改件模型文件超过${business.glbMB}MB怎么办`,
      "GLB文件最大多少",
      "改件文件上限是多少",
    ],
    patterns: [
      /^(改件)?(的)?(glb|模型文件|模型)(文件)?(单件)?(上限|最大|大小)(是|为)?(多少|多大|几mb|多少mb)?$/u,
      new RegExp(`^(改件)?(的)?(glb|模型文件|模型)(文件)?(超过|大于)${business.glbMB}mb?(怎么办|怎么处理|会怎样)?$`, "u"),
    ],
    answer: (evidence) =>
      `改件的 GLB 文件单件上限 ${business.glbMB}MB，超过会被拦下来。${evidence.marker}`,
  },
  {
    id: "mod-part-optional",
    sourceId: "docs/help/publish-mod-part.md",
    requires: { sections: ["无文件改件"], facts: ["模型文件可以为空", "图文内容展示"] },
    questions: [
      "改件没有模型文件能展示吗",
      "改件没有模型文件怎么展示",
      "改件没有模型文件可以吗",
      "改件不传模型文件可以吗",
      "改件模型文件可以留空吗",
      "改件模型文件可以为空吗",
      "没有模型文件的改件能展示吗",
      "没有模型文件的改件怎么展示",
    ],
    patterns: [
      /^(改件)?(没有|不传|不提供|可以没有|可以留空)(模型)?文件(吗|可以吗|能展示吗|怎么展示|可以展示吗)?$/u,
      /^没有模型文件的改件(能|可以)?(展示|显示|预览)(出来吗)?$/u,
    ],
    answer: (evidence) =>
      `模型文件可以为空，没有模型文件的改件按图文内容展示，不要求下载模型。${evidence.marker}`,
  },
  {
    id: "block-visibility",
    sourceId: "docs/help/messages.md",
    requires: { sections: ["拉黑"], facts: ["私信断开"] },
    retrievalKeywords: "拉黑后双方私信断开 对方不能再给你发消息",
    questions: [
      "拉黑对方后还能私信吗",
      "拉黑后对方还能给我发消息吗",
      "拉黑后还能收到对方私信吗",
      "拉黑之后还能互相发消息吗",
      "被拉黑后还能发消息吗",
    ],
    patterns: [
      /^拉黑(后|之后|以后)?(对方|他|她)?(还)?(能|可以)?(给我)?(发消息|发私信|私信)(吗|么)$/u,
      /^被拉黑(后|之后)?(还)?(能|可以)?(发消息|发私信)(吗|么)$/u,
    ],
    answer: (evidence) =>
      `拉黑后双方私信会断开，对方不能再给你发消息。${evidence.marker}`,
  },
  {
    /* 2026-12-15 整改：黑名单"能否解除"独立成规则，答案只取「黑名单」切片里的事实。 */
    id: "block-manage",
    sourceId: "docs/help/messages.md",
    requires: { sections: ["黑名单"], facts: ["随时解除"] },
    retrievalKeywords: `拉黑名单在「${business.blocks.label}」里管理 可以随时解除`,
    questions: [
      "拉黑后怎么解除",
      "拉黑后在哪里解除",
      "黑名单在哪里看",
      "黑名单在哪里管理",
      "拉黑能取消吗",
      "怎么把对方移出黑名单",
    ],
    patterns: [
      /^(拉黑)?(之后|以后)?(怎么|如何|在哪)(解除|取消|移出)(拉黑|黑名单)$/u,
      /^黑名单(在)?(哪里|哪)(看|管理|找)$/u,
    ],
    answer: (evidence) =>
      `拉黑名单在「${business.blocks.label}」里管理，可以随时解除。${evidence.marker}`,
  },
  {
    /* 反枚举单独成规则：只回答文档写明的"查不到是谁"和"不单独通知"。 */
    id: "block-reverse-enumeration",
    sourceId: "docs/help/messages.md",
    requires: { sections: ["反枚举"], facts: ["无法查到"] },
    retrievalKeywords: "被拉黑的人无法查到是谁拉黑了自己 也不会收到单独的通知",
    questions: [
      "被拉黑的人能知道是谁拉黑的吗",
      "拉黑对方会收到通知吗",
      "被拉黑了对方能查到我吗",
    ],
    patterns: [
      /^(被拉黑)(的)?(人|用户)?(能|可以)?(知道|看到|查到)(是)?(谁)?(拉黑)?(自己)?(吗|么)$/u,
    ],
    answer: (evidence) =>
      `被拉黑的人无法查到是谁拉黑了自己，也不会收到单独的通知。${evidence.marker}`,
  },
  {
    id: "agent-private-quota",
    sourceId: "docs/help/agent-limits.md",
    requires: { sections: ["每日额度"], facts: ["每人每天 20 次"] },
    questions: [
      "我现在还剩多少次额度",
      "我的额度还剩多少",
      "我今天的额度还剩多少",
      "我今天还能问几次",
      "我还有几次提问机会",
      "我今天的额度用完了吗",
      "我的剩余额度是多少",
      "我还能问小乐几次",
      "你能看到我的额度吗",
      "你能查我的额度吗",
      "你能读我的额度吗",
    ],
    patterns: [
      /^(我|本人)(现在|今天|当前)?(还|剩余)?(有|剩)?(几|多少)(次|条)?(额度|提问机会|提问次数)$/u,
      /^(我|本人)(今天|现在|当前)?(的)?(额度|剩余额度)(还)?(剩|有)?(多少|几次)$/u,
      /^(你|小乐)(能|可以)?(看到|查到|读到|查看|帮我看看|帮我看)(我|本人)?(的)?(额度|剩余额度)$/u,
    ],
    answer: (evidence) =>
      `你本人的额度余量属于私人数据，小乐读不到，需要你自己在页面上查看；` +
      `额度规则是每人每天 20 次、全站每天 100 次，按北京时间零点切日。` +
      `以上是站内默认配置，运营可能按负载调整，以页面实际提示为准。${evidence.marker}`,
  },
  {
    id: "agent-private-notifications",
    sourceId: "docs/help/notifications.md",
    requires: { sections: ["通知入口"], facts: ["通知中心"] },
    questions: [
      "我有几条未读通知",
      "我有多少条未读通知",
      "我的未读通知有多少",
      "谁给我点赞了",
      "谁关注了我",
      "通知里都有什么",
      "你能帮我看通知吗",
      "你能读我的通知吗",
      "你能看到我的未读通知吗",
      "你能查到我的未读消息吗",
      "我有几条未读消息",
      "我的未读消息有多少",
    ],
    patterns: [
      /^(你|小乐)(能|可以)?(看到|查到|读到|查看|帮我看看|帮我看)(我|本人)?(的)?(未读通知|未读消息|通知)$/u,
      /^(我|本人)(有|收到)?(几|多少)(条)?(未读)?(通知|消息)$/u,
      /^谁(给我)?(点赞|点过赞|关注了我|关注我)(了)?$/u,
      /^通知(里|中)?(都)?(有|是)(什么|哪些)$/u,
    ],
    answer: (evidence) =>
      `你本人的未读通知、以及具体是谁点的赞，小乐读不到，需要你自己点顶栏通知入口去「通知中心」查看；` +
      `公开资料只说明点赞、评论、关注等互动提醒都在通知中心。${evidence.marker}`,
  },  {
    /* 2026-12-15 整改：关注/点赞/评论等互动提醒的位置，答案只取「通知入口」切片。 */
    id: "notification-entry",
    sourceId: "docs/help/notifications.md",
    requires: { sections: ["通知入口"], facts: ["通知中心"] },
    retrievalKeywords: "点赞、评论、关注等互动提醒都在「通知中心」查看 点顶栏的通知入口进入",
    questions: [
      "别人关注我我能收到提醒吗",
      "别人给我点赞我能看到吗",
      "互动提醒在哪里看",
      "评论提醒在哪里看",
      "关注提醒在哪里看",
      "点赞评论关注在哪里看提醒",
    ],
    patterns: [
      /^(别人|有人)(关注我|给我点赞|评论我)(我)?(能|会)?(收到|看到)?(提醒|通知)?(吗|么)$/u,
      /^(互动|评论|关注|点赞)(提醒)?(在)?(哪里|哪)(看|查看)$/u,
    ],
    answer: (evidence) =>
      `点赞、评论、关注等互动提醒都在「通知中心」查看，点顶栏的通知入口进入。${evidence.marker}`,
  },
  {
    /* 2026-12-15 整改：举报提交入口，答案只取「举报入口」切片的事实。 */
    id: "report-entry",
    sourceId: "docs/help/reports.md",
    requires: { sections: ["举报入口"], facts: ["右上角"] },
    retrievalKeywords: `${reportKeywords}右上角都有举报入口 选择原因并提交即可`,
    questions: [
      "举报入口在哪里",
      "在哪里提交举报",
      "怎么举报",
      "举报按钮在哪",
      "怎么举报违规内容",
    ],
    patterns: [
      /^(举报)(入口|按钮)?(在)?(哪里|哪)$/u,
      /^(在哪里|在哪)(提交|发起|写)?(举报)$/u,
      /^(怎么|如何)(举报|提交举报)$/u,
    ],
    answer: (evidence) =>
      `${reportTargets}的右上角都有举报入口，选择原因并提交即可。${evidence.marker}`,
  },
];

/**
 * 命中确定性回答：问题必须命中固定问法，且本轮最终注入证据里存在**同时满足来源、段落与事实**的切片。
 * 返回 null 表示没有命中/证据不成立，调用方必须回落模型。
 */
export function matchDeterministicAnswer(
  question: string,
  evidenceItems: readonly DeterministicEvidence[],
): DeterministicMatch | null {
  const normalized = normalizeDeterministicQuestion(question);
  if (!normalized) return null;
  for (const rule of DETERMINISTIC_RULES) {
    if (!business.privateMessages && rule.sourceId === "docs/help/messages.md") continue;
    if (!matchesQuestion(rule, normalized)) continue;
    const evidence = evidenceItems.find((item) => evidenceSupportsRule(rule, item));
    if (!evidence) continue;
    return {
      ruleId: rule.id,
      sourceId: evidence.sourceId,
      marker: evidence.marker,
      text: rule.answer(evidence),
    };
  }
  return null;
}

/**
 * 自然语言检索扩展：只对高频固定规则意图追加**同文档内的事实关键词**，
 * 不改变问题原文、不改变索引与阈值；用于补齐口语化问法与 FTS/向量术语的差距。
 */
const RETRIEVAL_EXPANSIONS: readonly { test: RegExp; keywords: string }[] = [
  { test: /(额度|次数|每天|每日).*(多少|几次|上限|限制)|(每日|每天).*(额度|次数)/u, keywords: "每人每天 20 次提问 全站每天 100 次" },
  /* 复验 rev-002：额度用光/第 N 次/次日恢复属于每日额度意图。 */
  { test: /(次数|额度|提问).*(用光|用完|耗尽|第\s*\d+\s*次)|第\s*\d+\s*次.*(会怎样|怎么办)/u, keywords: "每人每天 20 次提问 全站每天 100 次" },
  { test: /(超时|卡住|回答一半|回复一半|没反应)/u, keywords: "超时 60 秒 停止 可以重试" },
  { test: /(同时|并发).*(几个|多少|问题)|并发/u, keywords: "全站最多 2 个 忙的时候会提示稍等" },
  /* 复验 rev-001：重发/重复点击属于并发限制意图。 */
  { test: /(还没答完|没答完|上一个问题|上一条).*(再点|重新点|再发|重复)/u, keywords: "全站最多 2 个 忙的时候会提示稍等" },
  { test: /(展柜).*(状态|收藏|切换)/u, keywords: "展柜 堆积 制作中 完成 状态可以随时切换 收藏 喜欢 内容标记" },
  { test: /(glb|模型文件|图文展示)/iu, keywords: `GLB 单件 ${business.glbMB}MB 无模型文件 图文展示` },
  { test: /(拉黑|黑名单).*(私信|可见|解除|查看)/u, keywords: "拉黑 双方私信断开 黑名单 仅本人可见" },
  { test: /(图片|配图|照片).*(几张|多少张|大小|上限)|(发布笔记|笔记).*(几张|多少张).*(图|图片|照片)/iu, keywords: `发布笔记 单帖最多 ${business.maxPhotos} 张图片 单张不超过 ${business.photoMB}MB` },
  { test: /(通知|未读|额度余量).*(看|读|查|多少)/u, keywords: "额度余量 未读通知 本人页面查看 Agent 无法代读" },
  /* 2026-12-15 整改：五类失败问法的检索扩展（用证据原文，不改索引与阈值）。 */
  { test: /(回答|回复|等)(太久|很久|半天|好久)|等太久/u, keywords: "单轮回答最多等 60 秒 超时会停止 可以重试" },
  { test: /(关注|点赞|评论).*(提醒|通知)|互动提醒/u, keywords: "点赞、评论、关注等互动提醒都在「通知中心」查看 点顶栏的通知入口进入" },
  { test: /(举报).*(入口|哪里|怎么|按钮)|怎么举报/u, keywords: `${reportKeywords}右上角都有举报入口 选择原因并提交即可` },
  { test: /(笔记|草稿).*(存|保存|继续|编辑|接着写)|没写完/u, keywords: `写到一半可以先存草稿 之后在「${business.drafts.label}」里继续编辑 不会自动发布` },
  { test: /(不想收到|别再|拉黑|黑名单)/u, keywords: `拉黑 双方私信断开 拉黑名单在「${business.blocks.label}」里管理 可以随时解除` },
];

export function expandQueryForRetrieval(question: string): string {
  const normalized = normalizeDeterministicQuestion(question);
  if (!normalized) return question;
  // 保留原问中的否定、权限和多意图信号，只追加主题词，不拼入答案。
  const topics: string[] = [];
  if (/(对话|会话|聊天记录|小乐历史)/u.test(normalized) && /删|回收站|找回|恢复|撤销/u.test(normalized))
    topics.push("小乐 对话历史 删除 恢复");
  if (/页面|网页|站内|网站/u.test(normalized) && /出错|报错|异常|故障|反馈|错误/u.test(normalized))
    topics.push("页面异常 反馈 操作步骤 提示");
  if (/个人简介|个人资料|头像|昵称|我的简介/u.test(normalized) && /改|换|保存|更新|显示|生效|查看/u.test(normalized))
    topics.push(`修改个人简介 ${business.account} ${business.profile.label} 个人主页`);
  for (const item of RETRIEVAL_EXPANSIONS) {
    if (item.test.test(normalized)) {
      topics.push(item.keywords);
      break;
    }
  }
  return [question, ...topics].join(" ");
}

/**
 * 命中确定性规则时，用规则自带的证据原文作为检索 query。
 * 只影响检索文本，不改变问题原文、不改变评分；未命中规则返回 null。
 */
export function deterministicRetrievalQuery(question: string): string | null {
  const normalized = normalizeDeterministicQuestion(question);
  if (!normalized) return null;
  for (const rule of DETERMINISTIC_RULES) {
    if (!business.privateMessages && rule.sourceId === "docs/help/messages.md") continue;
    if (!matchesQuestion(rule, normalized)) continue;
    return rule.retrievalKeywords ?? null;
  }
  return null;
}
