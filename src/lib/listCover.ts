/** 正式库使用同版本的 OSS 缩略图，原站尺寸参数仅限本机采集预览。 */
export function listCover(image: string) {
  if (image.startsWith("/api/kit-covers/")) return image.replace(/\.(jpg|png|webp)$/, "-thumb.webp");
  if (!image.startsWith("https://kotobukiya-us.com/cdn/shop/")) return image;
  return image.replace(/([?&]width=)460(?=&|$)/, (_, prefix: string) => prefix + "320");
}
