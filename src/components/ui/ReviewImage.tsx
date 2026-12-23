"use client";
import { useEffect, useState, useRef, type ImgHTMLAttributes } from "react";

// 只为当前用户可见的待审图片走带会话的读取路径。公开图片仍由浏览器直接加载。
export default function ReviewImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  const { src } = props;
  if (typeof src !== "string" || !src.endsWith("#lemo-review")) return <img {...props} />;
  return <Private key={src} {...props} source={src} />;
}
function Private({ source, ...props }: ImgHTMLAttributes<HTMLImageElement> & { source: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [image, set] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    let started = false;
    async function load() {
      if (started) return;
      started = true;
      try {
        const { resolvePicture } = await import("@/lib/api/privatePictures");
        const url = await resolvePicture(source, controller.signal);
        if (!controller.signal.aborted) set(url);
      } catch {
        if (!controller.signal.aborted) set("data:,");
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) void load();
      },
      { rootMargin: "200px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [source]);
  return <img {...props} ref={ref} referrerPolicy="no-referrer" src={image} />;
}
