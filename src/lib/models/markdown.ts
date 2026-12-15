/**
 * 极简 Markdown → 文本块解析（不新增依赖、不解析行内 HTML）。
 *
 * 只识别标题、段落与引用三件事；所有内容都交给 React 以文本节点渲染，
 * 因此 `<script>` 之类的原始 HTML 只会作为可见字符出现，不会被注入执行。
 */

export type GuideBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; text: string };

function cleanLine(line: string): string {
  return line.replace(/\s+$/, "");
}

export function parseGuideMarkdown(markdown: string): GuideBlock[] {
  const blocks: GuideBlock[] = [];
  const lines = String(markdown ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");

  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join(" ").trim();
    if (text) blocks.push({ kind: "paragraph", text });
    paragraph = [];
  };

  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length as 1 | 2 | 3;
      blocks.push({ kind: "heading", level, text: heading[2].trim() });
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      const text = quote[1].trim();
      if (text) blocks.push({ kind: "quote", text });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}
