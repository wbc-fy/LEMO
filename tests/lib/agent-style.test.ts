import { describe, expect, it } from "vitest";

import { KAOMOJI_LIST, moodFace, replyExpression } from "@/lib/agent/kaomoji";
import { createReplyStyler, stripEmoji } from "../../services/ai/style";

function styleReply(text: string): string {
  const styler = createReplyStyler();
  return styler.push(text) + styler.finish(true);
}

describe("小乐回复风格兜底", () => {
  it("仅用回复末尾的已知颜文字切换对话表情", () => {
    for (const [name, sprite] of Object.entries({
      困惑: "puzzled", 生气: "angry", 害怕: "scared", 嫌弃: "disgusted",
      得意: "proud", 偷瞄: "wink", 期待: "wow", 害羞: "shy",
    })) {
      const face = moodFace(name);
      expect(replyExpression(styleReply("看这里" + face))).toBe(sprite);
      expect(replyExpression(face + " 是一种表情")).toBeUndefined();
    }
    expect(replyExpression("生气、害怕、嫌弃 (MG)")).toBeUndefined();
  });

  it("清掉彩色 emoji，保留正文和颜文字", () => {
    expect(stripEmoji("你好呀😊 (＾▽＾)")).toBe("你好呀 (＾▽＾)");
    expect(stripEmoji("谢谢❤️")).toBe("谢谢");
    expect(stripEmoji("好的👍")).toBe("好的");
  });

  it("完整清掉键帽和组合表情，保留技术符号、型号及尺寸", () => {
    expect(stripEmoji("0️⃣#️⃣*️⃣👩🏽‍🔧🇨🇳　RX-78-2［A1→B2］✓，φ3.0±0.1 × 2"))
      .toBe("　RX-78-2［A1→B2］✓，φ3.0±0.1 × 2");
  });

  it("保留普通括号、计算结果和零件编号，不自动追加颜文字", () => {
    expect(styleReply("(18 × 1000) / 144 = 125 mm（RX-78-2）"))
      .toBe("(18 × 1000) / 144 = 125 mm（RX-78-2）");
    expect(styleReply("公式 f(x) = √(x²)；零件 (A-12)、螺丝 M2×6"))
      .toBe("公式 f(x) = √(x²)；零件 (A-12)、螺丝 M2×6");
  });

  it("保留跨分片的步骤、空行、列表与引用，安全提醒不补笑脸", () => {
    const styler = createReplyStyler();
    const chunks = ["先核对。\n\n1", ". 看型号 [S", "1]\n2. 看接口\n", "• 刀口朝外。"];
    expect(chunks.map(styler.push).join("") + styler.finish(true)).toBe(chunks.join(""));
  });

  it("在回复最后只保留模型给出的最后一个颜文字", () => {
    expect(styleReply("好的 (＾▽＾)")).toBe("好的 (＾▽＾)");
    expect(styleReply("(＾▽＾)长度为 125 毫米。(*^▽^*)比例为 1/144。（・ω・）"))
      .toBe("长度为 125 毫米。比例为 1/144。（・ω・）");
  });

  it("保留容易误认成颜文字的公式和型号", () => {
    expect(styleReply("令 (T-T)=0，零件 T_T 与 (T_T) 共用。(*^▽^*)"))
      .toBe("令 (T-T)=0，零件 T_T 与 (T_T) 共用。(*^▽^*)");
  });

  it("持续发送正文并处理跨分片的组合 emoji、颜文字和公式", () => {
    const styler = createReplyStyler();
    const first = styler.push("RX-78-2 #");
    expect(first).toBe("RX-78-2 ");
    const rest = ["️", "⃣", "👩🏽‍", "🔧，(", "・ω", "・)长", "度(12", "5mm)"].map(styler.push).join("");
    expect(first + rest + styler.finish(true)).toBe("RX-78-2 ，长度(125mm)(・ω・)");
  });

  it("拆开肤色修饰符的代理对也不会漏出手势", () => {
    const styler = createReplyStyler();
    expect(styler.push("按 ✓ 确认✌\uD83C") + styler.push("\uDFFD。") + styler.finish(true))
      .toBe("按 ✓ 确认。");
  });

  it("中断时发完已收到的技术文本，不补颜文字", () => {
    const styler = createReplyStyler();
    expect(styler.push("长度（125") + styler.finish(false)).toBe("长度（125");
  });

  it("pending 只读窥视缓冲内容，不改变后续输出", () => {
    const styler = createReplyStyler();
    expect(styler.push("好")).toBe("");
    expect(styler.pending()).toBe("好");
    /* 再取一次结果一致，不破坏缓冲区。 */
    expect(styler.pending()).toBe("好");
    expect(styler.finish(true)).toBe("好");
  });

  it("空白回复不补颜文字", () => {
    const styler = createReplyStyler();
    expect(styler.push("")).toBe("");
    expect(styler.finish(true)).toBe("");
    expect(styler.pending()).toBe("");
  });
});

describe("小乐随会话变化的颜文字", () => {
  it("复杂颜文字即使逐字符到达也只保留一次，不影响型号和引用", () => {
    expect(new Set(KAOMOJI_LIST).size).toBe(KAOMOJI_LIST.length);
    for (const face of KAOMOJI_LIST) {
      const styler = createReplyStyler();
      const text = "RX-78-2 [S1]" + face;
      expect([...text].map(styler.push).join("") + styler.finish(true)).toBe(text);
    }
  });

  it("仅在模型给出已知情绪时选表情，普通聊天和非法标签保持纯文字", () => {
    for (const mood of [undefined, null, "constructor", "其他", ["偷瞄"]]) {
      expect(moodFace(mood)).toBe("");
    }
    expect(["", ...Object.values(KAOMOJI_LIST)]).toContain(moodFace("无奈"));
  });

  it("不再限制出现频率，只避免连着两条用同一款", () => {
    const assistant = (content: string) => ({ role: "assistant", content });
    const history = [
      assistant("嗯（≧艸≦*）"),
      { role: "user", content: "(つ≧▽≦)" },
    ];
    const reply = (text: string) => {
      const styler = createReplyStyler(history);
      return styler.push(text) + styler.finish(true);
    };
    // 上一条有脸，这一条照样可以带脸（不再强制留白）；同款才换。
    expect(reply("好(✧ω✧)")).toBe("好(✧ω✧)");
    history.push(assistant("刚刚组完 (A-12)"));
    expect(reply("诶(눈_눈)")).toBe("诶(눈_눈)");
    history.push(assistant("嗯(≧艸≦*)"));
    expect(reply("嗯(≧艸≦*)")).toBe("嗯(๑´ლ`๑)");
    expect(reply("好")).toBe("好");
    expect(styleReply("好(≧艸≦*)")).toBe("好(≧艸≦*)");
    const stopped = createReplyStyler(history);
    expect(stopped.push("诶(눈_눈)") + stopped.finish(false)).toBe("诶");
  });
});
