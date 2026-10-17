/**
 * 封面占位组件
 * 首版不依赖外部图片服务：以「渐变底色 + emoji」渲染封面，
 * 保证弱网/离线不破图（规范 §04.2 离线/弱网要求）。
 * 接入真实图片后：在 CoverStyle 增加 url 字段并优先渲染 <img> 即可。
 */
import type { CoverStyle } from "@/lib/types";
import { cn, gradientStyle } from "@/lib/utils";

type Ratio = "4-5" | "1-1" | "16-9" | "3-4";

interface CoverProps {
  cover?: CoverStyle | null;
  /** 宽高比：作品卡 4:5，藏品卡 1:1（规范 §04.1） */
  ratio?: Ratio;
  /** 自定义高度（如工作台内横幅），传入后忽略 ratio */
  height?: number | string;
  /** emoji 字号（px） */
  emojiSize?: number;
  className?: string;
  /** 圆角（默认不圆角，由外层卡片裁切） */
  rounded?: boolean;
}

export default function Cover({
  cover,
  ratio = "4-5",
  height,
  emojiSize = 40,
  className,
  rounded = false,
}: CoverProps) {
  return (
    <div
      className={cn("lm-cover", !height && `lm-cover--${ratio}`, rounded && "lm-card", className)}
      style={{
        background: gradientStyle(cover?.gradient),
        ...(height ? { height: typeof height === "number" ? `${height}px` : height } : null),
        borderRadius: rounded ? "var(--lemo-radius-card)" : undefined,
      }}
      role="img"
      aria-label={cover?.emoji ? `封面 ${cover.emoji}` : "封面占位图"}
    >
      {cover?.emoji ? (
        <span className="lm-cover__emoji" style={{ fontSize: emojiSize }} aria-hidden>
          {cover.emoji}
        </span>
      ) : null}
    </div>
  );
}
