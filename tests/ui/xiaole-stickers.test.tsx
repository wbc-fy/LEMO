// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { StickerText, stickerToken, xiaoleStickers } from "@/components/ui/XiaoleSticker";
import MessageInput from "@/features/messages/MessageInput";

afterEach(cleanup);

it("小乐表情的标记、立绘一一对应，每个标记能独立回显", () => {
  expect(new Set(xiaoleStickers.map(stickerToken)).size).toBe(16);
  expect(new Set(xiaoleStickers.map(item => item[1])).size).toBe(16);
  for (const item of xiaoleStickers) {
    const { container, unmount } = render(<StickerText text={stickerToken(item)} />);
    const src = container.querySelector("[data-solo] img")?.getAttribute("src");
    expect(src).toBe("/mascot/" + item[1] + ".webp");
    expect(existsSync("public" + src)).toBe(true);
    unmount();
  }
});

it("保留换行、重复表情、普通文字和未知标记，图片加载失败只回退该项", () => {
  const raw = "🙂\n[小乐·../路径][S1]<img src=x>[小乐·好耶][小乐·好耶][小乐·";
  const { container } = render(<StickerText text={raw} />);
  expect(container.querySelector("[data-solo]")).toBeNull();
  const images = container.querySelectorAll("img");
  expect(images).toHaveLength(2);
  fireEvent.error(images[0]);
  expect(container.querySelectorAll("img")).toHaveLength(1);
  fireEvent.error(images[1]);
  expect(container.textContent).toBe(raw);
});

it("私信禁发状态不能选表情，超限不截断，替换选区后发送失败仍保留草稿", async () => {
  const props = { blockBusy: false, onUnblock: () => {}, onSubmit: async () => "请重试" };
  const { rerender } = render(<MessageInput {...props} unavailable="" blocked />);
  const button = () => screen.queryByRole("button", { name: "表情" }) as HTMLButtonElement;
  expect(button()).toBeNull();
  rerender(<MessageInput {...props} unavailable="离线" blocked={false} />);
  expect(button().disabled).toBe(true);
  rerender(<MessageInput {...props} unavailable="" blocked={false} />);
  const field = screen.getByLabelText("私信输入框") as HTMLTextAreaElement;
  const before = "哈".repeat(500);
  fireEvent.change(field, { target: { value: before } });
  fireEvent.click(button());
  const pick = () => fireEvent.click(screen.getByRole("button", { name: "小乐·好耶" }));
  field.setSelectionRange(500, 500);
  pick();
  expect(field.value).toBe(before);
  field.setSelectionRange(2, 499);
  pick();
  expect(field.value).toBe("哈哈[小乐·好耶]哈");
  expect(field.selectionStart).toBe(field.value.length - 1);
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await screen.findByText("请重试");
  expect(field.value).toBe("哈哈[小乐·好耶]哈");
});

it("PB 评论回应只接受与小乐清单完全相同的贴图标记", () => {
  const hook = readFileSync("backend/pb_hooks/commentreactions.pb.js", "utf8");
  expect(hook.match(/\[小乐·[^\]]+\]/g)).toEqual(xiaoleStickers.map(stickerToken));
});
