import { expect, it } from "vitest";
import { allowPartFit, outsideTopicReply } from "../../src/lib/agent/topic";
import { runAgent } from "../../src/lib/agent/orchestrator";
import { expandQueryForRetrieval } from "../../src/lib/knowledge/deterministic";

it.each([
  ["聊天记录误删了可以找回吗", "对话历史"],
  ["网页报错，如何向你们反馈", "页面异常"],
  ["个人资料更新后哪里查看", "个人主页"],
])("扩展主题词并保留原问 %s", (q, keyword) => {
  const query = expandQueryForRetrieval(q);
  expect(query.startsWith(q)).toBe(true);
  expect(query).toContain(keyword);
});

it("主题可组合，避免把其他删除操作当成历史恢复", () => {
  const q = expandQueryForRetrieval("保存个人简介时页面报错");
  expect(q).toContain("页面异常");
  expect(q).toContain("个人主页");
  expect(expandQueryForRetrieval("删除我的笔记")).toBe("删除我的笔记");
});

it.each(["翻译这份高达说明书", "电影里的模型怎么涂装", "推荐一个适合喷涂的气泵"])(
  "保留业务问题 %s", q => expect(outsideTopicReply(q)).toBeNull(),
);

it("投稿审核不提供适配工具，即使模型强行请求也不能执行", async () => {
  expect(allowPartFit("刚发布的改件适配哪些机体")).toBe(true);
  const q = "没有文件可以投稿吗？上次的改件过审了吗？";
  const events = [];
  let rounds = 0;
  for await (const event of runAgent({
    messages: [{ role: "user", content: q }],
    signal: new AbortController().signal,
    allowPartFit: allowPartFit(q),
    provider: {
      async *complete(req) {
        expect(req.tools.map(t => t.name)).not.toContain("find_part_fits");
        if (!rounds++) yield { kind: "tool", name: "find_part_fits", args: "{}", id: "call1" };
        else yield { kind: "text", text: "无法代查审核进度" };
      },
    },
  })) events.push(event);
  expect(rounds).toBe(2);
  expect(events.some(e => e.type === "tool_start" || e.type === "tool_result")).toBe(false);
  expect(events).toContainEqual({ type: "text_delta", text: "无法代查审核进度" });
});
