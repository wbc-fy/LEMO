// @vitest-environment happy-dom
import { createRef } from "react";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import PhysicalSection from "@/features/cabinet/PhysicalSection";
import type { CabinetDataApi } from "@/features/cabinet/useCabinetData";

vi.mock("@/features/cabinet/GalleryTile", () => ({
  default: ({ model }: { model: { id: string } }) => <article data-index={model.id} />,
}));
vi.mock("@/features/cabinet/TileActions", () => ({
  useTileActions: () => ({ bind: () => undefined, menu: null }),
}));

it("千件展柜切换列数只测量定位行和可见卡片，离开时不扫描列表", () => {
  const capture = createRef<() => void>();
  const data = {
    layout: "gallery", section: "physical", pinned: new Set(),
    filteredModels: Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })),
  } as unknown as CabinetDataApi;
  const view = render(<PhysicalSection data={data} captureLayout={capture} featured={[]}
    mode="own" onOpenDetail={vi.fn()} onOpenAdd={vi.fn()} />);
  const wall = view.container.querySelector<HTMLElement>("[data-layout]")!;
  Object.defineProperty(wall, "offsetWidth", { value: 390 });
  const reads: number[] = [];
  for (const tile of wall.querySelectorAll<HTMLElement>("article")) {
    const index = Number(tile.dataset.index);
    tile.getBoundingClientRect = () => {
      reads.push(index);
      return new DOMRect(0, (Math.floor(index / 2) - 400) * 200, 180, 200);
    };
  }
  capture.current!();
  expect(reads).toContain(800);
  expect(reads).toContain(801);
  expect(reads.length).toBeLessThan(32);
  reads.length = 0;
  view.unmount();
  expect(reads).toHaveLength(0);
});
