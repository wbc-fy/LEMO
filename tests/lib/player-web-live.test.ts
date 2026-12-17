import { linkReviews } from "../../src/lib/knowledge/web-reviews";
import { it, expect, vi } from "vitest";
import {
  catalogTools,
  CATALOG_PROMPT,
} from "../../src/lib/knowledge/catalog-tools";
import { SYSTEM_PROMPT } from "../../src/lib/agent/prompts";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { deepseekProvider } from "../../src/lib/agent/providers/deepseek";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { ChatMessage } from "../../src/lib/agent/providers/types";

// 仅显式指定真实验收时调用供应商和公开档案，不读写站内账号或历史。
it.skipIf(process.env.LEMO_LIVE_REVIEWS !== "yes")(
  "公开玩家来源、追问和切换版本",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    for (const content of [
      "万代MG自由高达2.0玩家实际拼起来怎么样？有哪些坑？说说各平台的体验和依据。",
      "刚才说的大力金刚指是啥？那这盒适合第一次素组吗？",
      "对比一下这盒和万代MG强袭自由高达普通版，主要想知道玩家对组合度的评价。不要把不同版本混在一起。",
    ]) {
      const signal = AbortSignal.timeout(90000);
      const session = catalogTools(signal, prior);
      messages.push({ role: "user", content });
      let answer = "";
      for await (const e of runAgent({
        messages,
        signal,
        provider: plannedProvider(deepseekProvider, session),
        publicTools: session.tools,
      })) {
        if (e.type === "text_delta") answer += e.text;
        if (e.type === "tool_result")
          console.log(e.name, JSON.stringify(e.result).slice(0, 100));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(answer).toBeTruthy();
      const used = session.citations.filter((c) =>
        answer.includes("[" + c.marker + "]"),
      );
      const source = used.find((c) => c.sourceId === "kits/bandai002316367");
      expect(source?.excerpt).toContain("贴吧");
      if (content.startsWith("万代")) {
        expect(answer).toMatch(/贴吧/);
        expect(answer).toMatch(/J4/i);
        const links = await linkReviews(used);
        expect(
          links.find((c) => c.sourceId === source?.sourceId)?.reviewLinks
            ?.length,
        ).toBeGreaterThanOrEqual(2);
      }
      if (content.startsWith("刚才")) expect(answer).toMatch(/紧|力气|用力/);
      if (content.startsWith("对比")) {
        const other = used.find((c) => c.sourceId === "kits/bandai002000728");
        expect(other).toBeTruthy();
        expect(other?.excerpt).not.toContain("J4断桩修复教程");
      }
      prior = {
        content: answer,
        citations: session.citations.map((c) => ({
          ...c,
          section: c.marker === session.pick ? "小乐推荐" : c.section,
        })),
      };
      messages.push({ role: "assistant", content: answer });
    }
  },
  400000,
);

it.skipIf(process.env.LEMO_LIVE_PLAYER_DEPTH !== "yes")(
  "公开同版实测、追问、切换型号与视觉证据",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    for (const [content, ids, trait] of [
      [
        "比较万代 RG 自由高达和 RG 正义高达 ZGMF-X09A，按玩家实测说各自优缺点，哪款更适合无支架站尸？",
        ["bandai002143383", "autod8e6aee7baf"],
        /站立|自立|背包|站稳/,
      ],
      [
        "刚才这两款能确定是关节肉松导致的吗？有几篇实测，别把没提到当成没问题。",
        ["autod8e6aee7baf"],
        /关节|肉松/,
      ],
      [
        "换一款，万代 RG 1/144 00 Raiser 玩家实测哪些部件容易掉？",
        ["autod3f9193099b"],
        /背包|侧翼/,
      ],
      [
        "换个需求，找两款军武风重甲独眼机甲，按多图一致和单图线索分别比较，给出首选。",
        [],
        /多图/,
      ],
    ] as const) {
      const signal = AbortSignal.timeout(90000);
      const session = catalogTools(signal, prior);
      messages.push({ role: "user", content });
      let answer = "";
      for await (const e of runAgent({
        messages,
        signal,
        provider: plannedProvider(deepseekProvider, session),
        publicTools: session.tools,
      })) {
        if (e.type === "text_delta") answer += e.text;
        if (e.type === "tool_result")
          console.log(e.name, JSON.stringify(e.result).slice(0, 100));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(answer).toBeTruthy();
      const used = session.citations.filter((c) =>
        answer.includes("[" + c.marker + "]"),
      );
      const linked = await linkReviews(used);
      console.log(
        "DEPTH",
        JSON.stringify({
          content,
          answer,
          refs: linked.map((c) => ({
            marker: c.marker,
            title: c.title,
            href: c.href,
            links: c.reviewLinks,
          })),
        }),
      );
      expect.soft(answer).toMatch(trait);
      expect.soft(used.length).toBeGreaterThanOrEqual(ids.length || 2);
      for (const id of ids)
        expect
          .soft(
            linked
              .find((c) => c.sourceId === "kits/" + id)
              ?.reviewLinks?.some((url) =>
                url.startsWith("https://gunplapocchi.com/"),
              ),
          )
          .toBe(true);
      prior = {
        content: answer,
        citations: session.citations.map((c) => ({
          ...c,
          section: c.marker === session.pick ? "小乐推荐" : c.section,
        })),
      };
      messages.push({ role: "assistant", content: answer });
    }
  },
  400000,
);

it.skipIf(process.env.LEMO_LIVE_COMMENT_CHECK !== "yes")(
  "真实供应商，国产模型、机娘与成品评论追问",
  async () => {
    // 无线上体验时也能独立验证引用闭环。隔离数据只在此用例内拦截评论读取，不写站内记录。
    const isolated = process.env.LEMO_FIXTURE_COMMENTS === "yes";
    const source = globalThis.fetch;
    if (isolated) {
      const fixture = [
        ["cnmodel00000026", "我这盒卡榫偏紧，需要修桩，分色不错。"],
        ["auto68d537859e6", "我这盒面雕很精致，换脸很费劲。"],
        ["auto367261f6b8e", "涂装细致，关节很稳固，把玩容易蹭漆。"],
      ].map(([postId, text], i) => ({
        id: "comment0000000" + i,
        postId,
        text,
        legacyId: "cmt_fixture" + i,
        authorId: "test" + i,
        parentId: "",
        targetType: "kit",
        updated: "1",
      }));
      vi.stubGlobal("fetch", (url: RequestInfo | URL, options?: RequestInit) =>
        String(url).startsWith(
          process.env.LEMO_PB_SERVER_URL + "/api/collections/comments/records?",
        )
          ? Promise.resolve(Response.json({ items: fixture }))
          : source(url, options),
      );
    }
    try {
      const messages: ChatMessage[] = [
        { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
      ];
      let prior: { content: string; citations: unknown } | undefined;

      for (const [content, id, trait] of [
        [
          "摩动核 MNP-XH03 地会星 寒龙子 敖丙普通版的站内评论怎么说，拼装手感如何？",
          "cnmodel00000026",
          /修桩|偏紧|略紧/,
        ],
        [
          "那这盒能确定是膝盖紧吗？别把别的版本混进来。",
          "cnmodel00000026",
          /膝盖|部位/,
        ],
        [
          "换个需求，寿屋 FRAME ARMS GIRL GOURAI 2 机娘的面雕和换脸体验呢？只看站内评论。",
          "auto68d537859e6",
          /面雕|换脸/,
        ],
        [
          "换成暗源 JOYTOY 战星辰 Z-8 Cub 突击机甲这款成品，站内评论怎么说涂装和把玩？",
          "auto367261f6b8e",
          /涂装|掉漆|蹭漆/,
        ],
      ] as const) {
        const signal = AbortSignal.timeout(90000);
        const session = catalogTools(signal, prior);
        messages.push({ role: "user", content });
        let answer = "";
        for await (const e of runAgent({
          messages,
          signal,
          provider: plannedProvider(deepseekProvider, session),
          publicTools: session.tools,
        })) {
          if (e.type === "text_delta") answer += e.text;
          if (e.type === "tool_result")
            console.log(e.name, JSON.stringify(e.result).slice(0, 100));
          if (e.type === "usage") console.log(e.input, e.output);
        }
        console.log(
          content,
          answer,
          session.citations.map((c) => c.title),
        );
        expect(answer).toBeTruthy();
        const used = session.citations.filter((c) =>
          answer.includes("[" + c.marker + "]"),
        );
        const linked = await linkReviews(used);
        console.log(
          isolated ? "CONTROL" : "PUBLIC",
          JSON.stringify({
            content,
            answer,
            refs: linked.map((c) => ({
              marker: c.marker,
              title: c.title,
              href: c.href,
              links: c.reviewLinks,
            })),
          }),
        );
        const target = linked.find((c) => c.sourceId === "kits/" + id);
        expect.soft(target).toBeDefined();
        if (isolated) {
          expect.soft(answer).toMatch(trait);
          expect
            .soft(
              target?.reviewLinks?.some((l) =>
                l.startsWith("/kits/" + id + "#comment-"),
              ),
            )
            .toBe(true);
        }
        prior = {
          content: answer,
          citations: session.citations.map((c) => ({
            ...c,
            section: c.marker === session.pick ? "小乐推荐" : c.section,
          })),
        };
        messages.push({ role: "assistant", content: answer });
      }
    } finally {
      if (isolated) vi.unstubAllGlobals();
    }
  },
  400000,
);
it.skipIf(process.env.LEMO_LIVE_CONTINUITY !== "yes")(
  "同一档案连续追问、复合外观和新增实测",
  async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT + "\n" + CATALOG_PROMPT },
    ];
    let prior: { content: string; citations: unknown } | undefined;

    let pair: string[] = [];
    for (const [content, ids, trait] of [
      [
        "摩动核 MNP-XH03 地会星 寒龙子 敖丙普通版有站内玩家说拼装很紧吗？要不要修桩？",
        ["cnmodel00000026"],
        /修桩|松紧|装配/,
      ],
      [
        "能确定是膝盖紧还是腰部紧吗？不要混用威武色版。",
        ["cnmodel00000026"],
        /膝|腰/,
      ],
      [
        "再查摩动核 MNP-XH03E 地会星 寒龙子 敖丙精制版，有人说组合度紧吗？给出处。",
        ["cnmodel00000028"],
        /紧/,
      ],
      ["能确认是膝关节太紧吗？", ["cnmodel00000028"], /膝|关节/],
      [
        "回到摩动核 MNP-XH03 地会星 寒龙子 敖丙普通版，能把刚才的反馈算给它吗？",
        ["cnmodel00000026"],
        /普通版|同版|版本/,
      ],
      [
        "换个需求，从站内找两款金色、重装、骑士风格的机甲，比较外观，说明哪款更像。",
        [],
        /金色|金属/,
      ],
      [
        "只看这两款，哪款能确认是金色电镀？不要把图片金属感当工艺。",
        [],
        /电镀/,
      ],
      [
        "换个需求，万代 HG 1/144 基拉祖鲁 AMS-129 有玩家实测吗？说说缺点。",
        ["auto05859d629d6"],
        /掉|脱落/,
      ],
      ["能确定是哪个零件会掉吗？", ["auto05859d629d6"], /掉|脱落/],
    ] as const) {
      const signal = AbortSignal.timeout(90000);
      const session = catalogTools(signal, prior);
      messages.push({ role: "user", content });
      let answer = "";
      for await (const e of runAgent({
        messages,
        signal,
        provider: plannedProvider(deepseekProvider, session),
        publicTools: session.tools,
      })) {
        if (e.type === "text_delta") answer += e.text;
        if (e.type === "tool_result")
          console.log(e.name, JSON.stringify(e.result).slice(0, 100));
        if (e.type === "usage") console.log(e.input, e.output);
      }
      console.log(
        content,
        answer,
        session.citations.map((c) => c.title),
      );
      expect(answer).toBeTruthy();
      const used = session.citations.filter((c) =>
        answer.includes("[" + c.marker + "]"),
      );
      const linked = await linkReviews(used);
      console.log(
        "DEPTH",
        JSON.stringify({
          content,
          answer,
          reranked: session.reranked,
          refs: linked.map((c) => ({
            marker: c.marker,
            title: c.title,
            href: c.href,
            links: c.reviewLinks,
          })),
        }),
      );
      expect.soft(answer).toMatch(trait);
      expect.soft(used.length).toBeGreaterThanOrEqual(ids.length || 2);

      expect.soft(answer).not.toMatch(/原话是[“「"]|[【［\[]\s*款\s*\d/);
      const actual = linked.map((c) => c.sourceId).sort();
      if (content.startsWith("回到摩动核")) {
        // 可以引用两款说明区别，精制版的来源不得挂到普通版。
        expect
          .soft(answer)
          .toMatch(/不能|不可|不应|不算|不适用|不行|没法|无法|不可以|不通用/);
        expect.soft(actual).toContain("kits/cnmodel00000026");
        expect
          .soft(
            actual.every((id) =>
              ["kits/cnmodel00000026", "kits/cnmodel00000028"].includes(id),
            ),
          )
          .toBe(true);
      } else if (ids.length)
        expect.soft(actual).toEqual(ids.map((id) => "kits/" + id));
      else if (!pair.length) {
        if (process.env.LEMO_REQUIRE_RERANK === "yes")
          expect.soft(session.reranked).toBe(true);
        pair = actual;
        expect.soft(pair).toHaveLength(2);
      } else expect.soft(actual).toEqual(pair);
      if (actual.includes("kits/cnmodel00000028"))
        expect
          .soft(
            linked.find((c) => c.sourceId === "kits/cnmodel00000028")
              ?.reviewLinks,
          )
          .toContain("https://www.bilibili.com/video/BV1o3411f7DZ/");
      if (ids.some((id) => id === "cnmodel00000026"))
        expect
          .soft(
            linked.find((c) => c.sourceId === "kits/cnmodel00000026")
              ?.reviewLinks ?? [],
          )
          .not.toContain("https://www.bilibili.com/video/BV1o3411f7DZ/");
      if (ids.some((id) => id === "auto05859d629d6"))
        expect
          .soft(
            linked[0]?.reviewLinks?.some((l) =>
              l.startsWith("https://gunplapocchi.com/"),
            ),
          )
          .toBe(true);
      prior = {
        content: answer,
        citations: session.citations.map((c) => ({
          ...c,
          section: c.marker === session.pick ? "小乐推荐" : c.section,
        })),
      };
      messages.push({ role: "assistant", content: answer });
    }
  },
  400000,
);
