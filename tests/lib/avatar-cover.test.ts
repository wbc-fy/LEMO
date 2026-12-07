/**
 * R-21：第三方头像 URL 不得从客户端可写列进入 <img src>。
 *
 * 契约：`deriveAvatarCover` 只采纳 `users.avatar` 文件字段派生的直链；
 * `avatarStyle.url` 是客户端可写 JSON 列的历史遗留键，读取时必须剥离。
 * 头像是双轨制（真图 url + 预设渐变/emoji），剥离 url 后预设必须原样保留。
 */
import { describe, expect, it } from "vitest";
import { deriveAvatarCover } from "../../src/lib/api/core/media";
import type { Row } from "../../src/lib/api/core/records";

const EVIL = "https://evil.example/avatar.png";

function row(extra: Row = {}): Row {
  return {
    id: "u1",
    collectionId: "col_users",
    avatarStyle: { gradient: ["#101820", "#f2aa4c"], emoji: "🦅", url: EVIL },
    ...extra,
  };
}

describe("R-21：avatarStyle.url 不采纳", () => {
  it("无真实头像时只保留渐变/emoji，url 必须为空", () => {
    const style = deriveAvatarCover(row());
    expect(style.url).toBeUndefined();
    expect(style.gradient).toEqual(["#101820", "#f2aa4c"]);
    expect(style.emoji).toBe("🦅");
    expect(JSON.stringify(style)).not.toContain("evil.example");
  });

  it("有真实头像文件时 url 由 avatar 文件派生，而不是 avatarStyle.url", () => {
    const style = deriveAvatarCover(row({ avatar: "avatar.png" }));
    expect(style.url).toContain("/api/files/");
    expect(style.url).not.toContain("evil.example");
  });

  it("avatarStyle 缺失/非法时仍回落默认头像（零回归）", () => {
    const style = deriveAvatarCover({ id: "u2", collectionId: "col_users" });
    expect(style.url).toBeUndefined();
    expect(style.gradient).toHaveLength(2);
    expect(style.emoji).toBeTruthy();
  });
});
