// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useKitCover, warmKitCovers } from "@/features/kits/KitCovers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("列表预热成功后初次渲染直接使用图片，保留型号核验和到期重取", async () => {
  const kit = { id: "warm", name: "模型", brand: "厂商", productNo: "1" };
  const image = "/test.webp";
  const now = vi.spyOn(Date, "now").mockReturnValue(100);
  const fetch = vi.fn(async () => Response.json({ warm: { image, identity: kit } }));
  vi.stubGlobal("fetch", fetch);
  warmKitCovers(["warm"]);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const values: (string | undefined)[] = [];
  function Card({ name = kit.name }: { name?: string }) {
    const url = useKitCover({ ...kit, name }, true)?.image;
    values.push(url);
    return <span>{url}</span>;
  }
  const view = render(<Card />);
  expect(values).toEqual([image]);
  view.rerender(<Card name="不同款" />);
  expect(screen.queryByText(image)).toBeNull();
  view.unmount();
  now.mockReturnValue(30200);
  render(<Card />);
  await screen.findByText(image);
  expect(fetch).toHaveBeenCalledTimes(2);
});
