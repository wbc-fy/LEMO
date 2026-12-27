import { pb } from "@/lib/pocketbase";

export type Honor = "certified" | "original" | "engineering" | "painting" | "mentor" | "community";
export type Work = { id: string; title: string; rev: number; updated: string; approved: number };
export type Review = { codes: Honor[]; works: Work[]; more: boolean };
type Designer = { id: string; name: string; handle: string; avatar: string; codes: string };
export type Feed<T> = { designers: Designer[]; works: T[]; more: boolean };
type Entry = { id: string; owner: string; rev: number };

const adminPath = "/api/lemo/admin/honors";
const publicPath = "/api/lemo/designer-honors";

export function getPrimaryAdmin() {
  return pb().send<{ primary: boolean }>(adminPath, { method: "GET", requestKey: null });
}

export function getDesignerReview(owner: string, page: number, q: string) {
  return pb().send<Review>(adminPath, { method: "GET", query: { owner, page, q }, requestKey: null });
}

export function setDesignerHonor(owner: string, code: Honor | "work", on: boolean, work?: Work) {
  return pb().send(adminPath, {
    method: "POST", body: { owner, code, on, part: work?.id, rev: work?.rev, updated: work?.updated },
  });
}

export function getDesignerCodes(owner: string) {
  return pb().send<{ codes: string[] }>(publicPath, { method: "GET", query: { owner }, requestKey: null });
}

export function getCertifiedDesigners(q: string, page: number) {
  return pb().send<Feed<Entry>>(publicPath, { method: "GET", query: { q, page }, requestKey: null });
}
