// 只依赖已核实档案与注入的词表规则，不读取站点或调用模型。
export function createCatalogRules(startsNewSelection: (question: string) => boolean,
  localizedName: (title: string) => string | undefined) {
  // 明确切回某一品番时，即使规划器误判为闲聊，也必须重新取证。
  function namedReturn(question: string) {
    const target = question
      .trim()
      .match(/^(?:回到|再查|改看|换回)\s*([^，,。！？?]{1,64})[，,。！？?]/)?.[1]
      ?.trim();
    return target &&
      /[a-z]+[- ]?[a-z]*\d+/i.test(target) &&
      !/和|与|对比|、|以及|还是/.test(target)
      ? target
      : undefined;
  }

  // 只绑定已经展示并可按 ID 复查的档案；点名新款、切换需求和模糊多选交回规划器。
  function referencedModels(
    previous: Map<string, string>,
    question: string,
  ) {
    const q = question.trim();
    const keys = [...previous].filter(([key]) => /^前款\d+$/.test(key));
    const refs = [...new Map(keys.map(([key, id]) => [id, key])).values()];
    if (
      !refs.length ||
      startsNewSelection(q) ||
      /换一|换个|新款|另找|别的|其他款|改看|再查|再加|加上|改成|再来|推荐一|对比一下别|[A-Za-z]{2}|[A-Za-z]-?\d|\d+\/\d+/.test(
        q,
      )
    )
      return [];
    if (
      /^(?:那|就|只看|还是|刚才|上面|前面|你说的|你推荐的|上轮|之前|再看|，|,|\s)*(?:这|那)?(?:两|2|二)(?:款|盒|只|台|个)/.test(
        q,
      ) &&
      !/(?:跟|和|与).{1,24}(?:比|哪款|相比)|三款|另外|别的/.test(q)
    )
      return refs.length <= 2 ? refs : [];
    if (
      /^(?:那|还是|就)?(?:这款|这个|这只|这台|这盒|刚才推荐的(?:那款)?|你推荐的(?:那款)?|上轮首选|刚才那款|它)(?:的|呢|要|有|能|值得|贵|预算|多少|价格|适合|[，,？?\s]|$)/.test(
        q,
      ) &&
      !/跟|和|与|区别|相比|还是选|对比/.test(q)
    ) {
      if (previous.has("上轮首选")) return ["上轮首选"];
      if (refs.length === 1) return refs;
    }
    if (
      refs.length === 1 &&
      /^(?:那|所以|具体|能确定|可以确定|到底|是|有没有|能不能|能否|请问|能确认|确定|再确认|想问|还有|要不要|需要|怎么|会不会|哪个|哪些|哪儿|哪里|[，,\s])*(?:膝|腰|肩|关节|卡榫|桩位|零件|掉件|掉漆|修桩|松紧|把玩|表面工艺|电镀|站姿|保持力|面雕|换脸|涂装|分色|组合度|拼装|装配|水口|售价|价格|比例|尺寸|材质|配件|缺点|优点|出处|来源|评测|评论|玩家反馈)/.test(
        q,
      ) &&
      !/换成|相比|对比|比起|比较|推荐|其他型号|教程|技巧|怎么做|什么是|什么意思|入门|通用|一般来说/.test(
        q,
      )
    )
      return refs;
    return [];
  }

  // 来源名取自有证据指纹的摘要，不把模型自行拼出的站名当作作者。
  function reviewWording(text: string, citations: { excerpt: string }[]) {
    const evidence = citations.flatMap((c) => [
      ...c.excerpt.matchAll(
        /玩家观察·([^·（）\n]{1,20}?)(?:公开摘要|视频标题或简介)（([^）]+)）〔评[a-f0-9]{12}〕/g,
      ),
    ]);
    if (!evidence.length) return text;
    const platforms = new Set(evidence.map((m) => m[1]));
    const labels = new Set(evidence.flatMap((m) => m[2].split("、")));
    const answer = text.replace(
      /(?:玩家|作者)?原(?:话|文)(?:写的|说的|写|说|提到)?(?:是|为|：)?[“「"]([^”」"\n]{1,45})[”」"]/g,
      (phrase, summary) =>
        labels.has(summary) ? "反馈摘要为" + summary : phrase,
    );
    if (platforms.size !== 1) return answer;
    const platform = evidence[0][1];
    if (!/^[A-Za-z]+$/.test(platform)) return answer;
    return answer.replace(
      /(?:(?:日本)?玩家\s*)?\b[A-Za-z]{4,20}\b(?=\s*(?:的)?公开摘要)/g,
      () => platform,
    );
  }

  // 型号称谓从当轮已核实档案渲染，避免追问时重新意译造成款式漂移。
  function renderKitNames(
    text: string,
    records: { marker: string; sourceId: string; title: string }[],
  ) {
    // 提供商偶尔将全角占位符转成 [款1]，统一后再按本轮白名单渲染。
    text = text.replace(/[【［\[]\s*款\s*[Ss]?(\d{1,2})\s*[】］\]]/g, "【款$1】");
    const rendered = new Set<string>();
    const key = (s: string) =>
      s
        .normalize("NFKC")
        .replace(/[\s()·]/g, "")
        .toLowerCase();
    const body = key(text);
    return text
      .replace(/【款(\d{1,2})】(?:\s*\[S\1\])?/g, (token, n, offset: number) => {
        const kit = records.find(
          (r) => r.marker === "S" + n && /^kits\/[a-z0-9]{15}$/.test(r.sourceId),
        );
        if (!kit) return "未核实型号";
        const title = localizedName(kit.title) || kit.title;
        const citation = "[" + kit.marker + "]";
        // 偶尔生成“全名+占位符”或“占位符+厂牌+全名”。只消除相邻的同款名称。
        const normalize = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ");
        const before = normalize(text.slice(0, offset)).trimEnd();
        const after = normalize(text.slice(offset + token.length)).trimStart();
        for (const name of new Set([normalize(title), normalize(kit.title)])) {
          if (!name) continue;
          if (before.endsWith(name + " " + citation)) return "";
          if (before.endsWith(name)) return " " + citation;
          const pos = after.indexOf(name);
          if (
            pos >= 0 &&
            pos <= 12 &&
            /^[\p{L}\d .-]*$/u.test(after.slice(0, pos))
          )
            return after
              .slice(pos + name.length)
              .trimStart()
              .startsWith(citation)
              ? ""
              : citation + " ";
        }
        // 模型也可能在句首写了全名，把占位符放到句末，或多次使用同一占位符。
        if (
          rendered.has(kit.sourceId) ||
          [title, kit.title].some(
            (s) => key(s).length >= 4 && body.includes(key(s)),
          )
        )
          return " " + citation;
        rendered.add(kit.sourceId);
        return " " + normalize(title) + " " + citation + " ";
      })
      .replace(/(\[S\d+\])(?:\s*\1)+/g, "$1")
      .replace(/ {2,}/g, " ")
      .replace(/ +([，。、；！？])/g, "$1")
      .trim();
  }
  return { namedReturn, referencedModels, reviewWording, renderKitNames };
}

export function createTargetMatcher(
  compact: (text: string) => string, localizedName: (text: string) => string,
  sameBrand: (a: string, b: string) => boolean,
) {
  function editionName(v: string) {
    // 只移除版本名外围的标点，保留品番尾码与版本词本身。
    return compact(v)
      .replace(/\(([\p{Script=Han}]{1,10}版)\)$/u, "$1")
      .replace(/(?:ver\.?|版)(?=\d+\.\d+)/g, "")
      .replace(/普通版$/, "")
      .replace(/高达(?=\d+\.\d+|$)/, "");
  }

  // 规划器有时把品类放入型号。只允许去掉与档案一致的品类，保留完整版本和厂牌。
  function typedTargetMatches(
    target: string,
    kit: { name: string; brand: string; productType: string; productNo: string },
  ) {
    if (!["成品", "拼装"].includes(kit.productType)) return false;
    const full = compact(target);
    const match = full.match(/(?:这款|这盒)?(成品|拼装)(?:模型)?$/);
    if (!match || match[1] !== kit.productType) return false;
    const core = full.slice(0, -match[0].length);
    if (!core) return false;
    return [kit.name, localizedName(kit.name), kit.productNo]
      .filter(Boolean)
      .some((name) => {
        const key = compact(name);
        if (!key || !core.endsWith(key)) return false;
        const prefix = core.slice(0, core.length - key.length);
        return !prefix || sameBrand(prefix, kit.brand);
      });
  }
  return { editionName, typedTargetMatches };
}
