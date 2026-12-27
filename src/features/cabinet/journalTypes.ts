import type { CabinetStatus } from "@/lib/types";

export type Entry = { id: string; type: string; date: string; text: string; image?: string; public: boolean };
export type Box = {
  status: CabinetStatus;
  price?: number;
  date: string;
  channel: string;
  memo: string;
  kind: string;
  stage: string;
  photo?: string;
  logs: Entry[];
};
export type Story = { text: string; images: string[]; public: boolean };
export type Plan = { rank: string; budget: string; pre: boolean };
export type Frame = { x: number; y: number; zoom: number };
export type Art = { banner?: string; mobile: Frame; wide: Frame };
export type Album = { id: string; title: string; intro: string; ids: string[]; published: boolean };
export type Journal = {
  tributes?: Record<string, { label: string; caption: string }>;
  whole?: string[];
  ownedKits?: string[];
  tags: Record<string, string[]>;
  name?: string;
  intro?: string;
  art: Record<string, Art>;
  albums: Album[];
  boxes: Record<string, Box[]>;
  favorites: string[];
  stories: Record<string, Story>;
  goals: Record<string, string[]>;
  plans: Record<string, Plan>;
  following: string[];
  virtual: string[];
};
