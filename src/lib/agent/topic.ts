/** 只拦截明确的站外任务。模型制作、站内操作及混合问法留给正常问答。 */
export function outsideTopicReply(question: string): string | null {
  const q = question.normalize("NFKC").replace(/\s+/gu, "");
  const site = /乐模|站内|发帖|笔记|私信|账号|投稿|审核|主页|展柜|改件/u;
  const hobby = /胶佬|模型|高达|拼装|机体|涂装|喷涂|水贴|板件|说明书|色号|稀释|比例尺|零件|漆面|口钳|砂纸|胶水|gunpla|bandai|(?:HG|RG|MG|PG)(?:[^a-z]|$)/iu;
  if (site.test(q) || hobby.test(q)) return null;
  const translation = /翻译|译成|翻成|怎么译/u.test(q);
  const entertainment = /电影|影片|电视剧|剧集|美剧|韩剧|综艺/u.test(q) && /推荐|安利|好看|看什么/u.test(q);
  const cooking = /菜谱|食谱|做菜|下厨|炒饭|炒蛋|炒鸡蛋|红烧|炖肉|煲汤|烘焙|糖醋|煎蛋/u.test(q)
    && /做法|怎么|如何|教我|步骤|推荐|食谱|菜谱/u.test(q);
  return translation || entertainment || cooking
    ? "这个问题超出了我的服务范围，我无法提供这方面的帮助。可以问我模型拼装、涂装、改件适配或乐模站内操作。"
    : null;
}

/** 投稿与审核不查询适配目录。保留明确适配问法和一般追问。 */
export function allowPartFit(question: string): boolean {
  if (/适配|兼容|通用|能装|装得上|能用|能搭|能配|匹配|适用|装在|装到/u.test(question)) return true;
  return !/投稿|能投|可以投|审核|过审|发布|上传|草稿|退稿|驳回/u.test(question);
}
