import sharp from "sharp";

// 缩略图和查询图使用相同的采样、白底和色域。只用于图库未部署在线编码器时的近图比较。
export async function visualSignature(bytes) {
  const pixels = await sharp(bytes, { limitInputPixels: 4000000, failOn: "warning" })
    .rotate().flatten({ background: "white" }).resize(8, 8, { fit: "fill" })
    .toColourspace("srgb").removeAlpha().raw().toBuffer();
  return pixels.toString("base64");
}
