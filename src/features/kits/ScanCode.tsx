"use client";

import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { validBarcode } from "@/lib/kitProduct";

async function readBarcode(file: File) {
  const { EAN13Reader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource, DecodeHintType } = await import("@zxing/library");
  const photo = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1800 / Math.max(photo.width, photo.height));
    const w = Math.round(photo.width * scale), h = Math.round(photo.height * scale);
    for (const rotate of [false,true]) {
      canvas.width = rotate ? h : w;
      canvas.height = rotate ? w : h;
      const ctx = canvas.getContext("2d")!;
      if (rotate) ctx.setTransform(0,1,-1,0,h,0);
      ctx.drawImage(photo,0,0,w,h);
      const { data } = ctx.getImageData(0,0,canvas.width,canvas.height);
      const gray = new Uint8ClampedArray(w*h);
      for (let i=0; i<gray.length; i++) gray[i] = (data[i*4]+2*data[i*4+1]+data[i*4+2]) >> 2;
      const source = new RGBLuminanceSource(gray,canvas.width,canvas.height);
      const bitmap = new BinaryBitmap(new HybridBinarizer(source));
      try {
        const code = new EAN13Reader().decode(bitmap,new Map([[DecodeHintType.TRY_HARDER,true]])).getText();
        if (validBarcode(code)) return code;
      } catch { /* 再旋转一次，兼容竖向包装 */ }
    }
  } finally { photo.close(); }
  throw new Error("未找到有效条码");
}

export default function ScanCode({ found }: { found: (code: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function scan(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    try { found(await readBarcode(file)); }
    catch { setError("请拍清完整条码，或点右上角放大镜输入 13 位数字"); }
    finally { setBusy(false); }
  }
  return <div className="lm-kit-scan">
    <input ref={input} type="file" hidden accept="image/*" aria-label="选择条码照片"
      onChange={e => { void scan(e.target.files?.[0]); e.target.value = ""; }} />
    <Button type="button" size="sm" variant="soft" loading={busy} onClick={() => input.current?.click()}>扫条码</Button>
    {error && <span role="status" className="lm-meta">{error}</span>}
  </div>;
}
