// 同源加载，避免生产环境的静态资源域名与 WebView 页面跨域。
// 每次只接收一张。缩略图和上传文件共用一次解码，GIF 只缩预览。
self.onmessage = async ({ data: { file, limit } }) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const encode = async (edge, quality) => {
      const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * ratio)),
        Math.max(1, Math.round(bitmap.height * ratio)));
      try {
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return await canvas.convertToBlob({ type: "image/webp", quality });
      } finally {
        canvas.width = canvas.height = 0;
      }
    };
    const thumb = await encode(320, 0.78);
    self.postMessage({ thumb });
    let upload = file;
    // 与 image.ts 的入柜压缩档位一致，避免小图被再次有损编码。
    if (file.type !== "image/gif" && file.size > 200 * 1024) {
      for (const [edge, quality] of [[2560, 0.85], [2048, 0.8], [1600, 0.76], [1280, 0.72]]) {
        const blob = await encode(edge, quality);
        if (blob.size > limit) continue;
        if (blob.size < file.size && ["image/webp", "image/png"].includes(blob.type)) {
          const ext = blob.type === "image/png" ? ".png" : ".webp";
          upload = new File([blob], file.name.replace(/\.[^.]+$/, "") + ext,
            { type: blob.type, lastModified: file.lastModified });
        }
        break;
      }
    }
    self.postMessage({ upload });
  } catch {
    self.postMessage({ fallback: true });
  } finally {
    bitmap?.close();
  }
};
