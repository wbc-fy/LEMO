import Image from "next/image";

/** 网站和应用共用同一份板件标志。 */
export default function BrandMark({ size }: { size: number }) {
  return <Image className="lm-brand-mark" src="/brand/lemo-m15.svg" alt="LEMO"
    width={size} height={size} unoptimized loading="eager" />;
}
