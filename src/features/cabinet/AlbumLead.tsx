"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { ModelPhoto } from "@/lib/types";

// 让相册和详情页的主图共用一次读取，私密照片不写入藏品公开字段。
const AlbumLead = createContext<{ photos: ModelPhoto[]; replace: (photos: ModelPhoto[]) => void } | null>(null);
export function AlbumLeadProvider({ children }: {children: ReactNode}) {
  const [photos, replace] = useState<ModelPhoto[]>([]);
  return <AlbumLead.Provider value={{ photos, replace }}>{children}</AlbumLead.Provider>;
}
export function useAlbumLead() { return useContext(AlbumLead); }
