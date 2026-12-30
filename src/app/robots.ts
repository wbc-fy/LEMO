import { publicUrl } from "@/lib/config";
import type { MetadataRoute } from "next";

/**
 * robots（M0 SEO 收口）——公开抓取；后台/个人数据路径明确禁入：
 * /admin /me /_/ 与 PocketBase 文件路径不在本站域下（api 子域），无需 Disallow。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/me"] }],
    sitemap: publicUrl("/sitemap.xml"),
  };
}
