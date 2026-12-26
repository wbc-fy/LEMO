import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "乐模 LEMO",
    short_name: "乐模",
    lang: "zh-CN",
    description: "查模型、找改件，用数字展柜记录收藏和制作进度。",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f5f5",
    theme_color: "#f5f5f5",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/pwa/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "我的展柜", url: "/cabinet" },
      { name: "添加藏品", url: "/cabinet#add" },
      { name: "模型库", url: "/kits" },
    ],
  };
}
