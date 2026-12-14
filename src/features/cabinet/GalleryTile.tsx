import type { ButtonHTMLAttributes } from "react";
import Cover from "@/components/ui/Cover";
import { IconArrowUp, IconGallery, IconPlus, IconStar } from "@/components/ui/Icons";
import { cabinetStatusMeta } from "@/lib/config";
import type { OwnedModel } from "@/lib/types";
import { coverSource } from "./featured";
import s from "./gallery.module.css";

interface Props {
  model: OwnedModel;
  featured: boolean;
  pinned: boolean;
  menuProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  onDetail: (model: OwnedModel) => void;
  onAddPhoto?: (model: OwnedModel) => void;
}

export default function GalleryTile({ model, featured, pinned, menuProps, onDetail, onAddPhoto }: Props) {
  const url = coverSource(model);
  const count = model.photos?.length ?? 0;
  // 只提取独立的比例词，避免误拆型号。详情与无障碍名称保留完整原名。
  const scalePattern = /(?:^|\s)(1[/:：]\d{1,4})(?=\s|$)/;
  const scale = model.modelName.match(scalePattern)?.[1];
  const title = model.modelName.replace(scalePattern, " ").trim();
  const date = model.addedAt?.slice(0, 7).replace("-", ".");
  return (
    <article className={s.tile}>
      <div className={s.frame} data-empty={!url}>
        {url ? (
          <Cover
            cover={{ ...model.cover, url }}
            ratio="1-1"
            artSize={50}
            fit={url === "/toolbox/lm01-preview.webp" ? "contain" : "cover"}
          />
        ) : (
          <IconGallery size={39} strokeWidth={1.7} />
        )}
        {featured && (
          <span className={s.pin} role="img" aria-label="镇柜之作" title="镇柜之作">
            <IconStar size={15} filled />
          </span>
        )}
        {pinned && (
          <span className={s.listPin} role="img" aria-label="已置顶" title="已置顶">
            <IconArrowUp size={14} strokeWidth={2.5} />
          </span>
        )}
        {count > 1 && (
          <span role="img" className={s.photoCount} aria-label={count + " 张照片"}>
            <IconGallery size={13} />
            {count}
          </span>
        )}
        {!url && onAddPhoto && (
          <button
            type="button"
            className={s.supply}
            {...menuProps}
            aria-label={"补充照片 " + model.modelName}
            onClick={() => onAddPhoto(model)}
          >
            <IconPlus size={15} />
            补充照片
          </button>
        )}
      </div>
      <button
        type="button"
        className={s.openTile}
        {...menuProps}
        aria-label={"藏品 " + model.modelName}
        onClick={() => onDetail(model)}
      />
      <strong className={s.title}>{title || model.modelName}</strong>
      <div className={s.meta}>
        {model.brand && <span>{model.brand}</span>}
        {scale && title && <span className={s.scale}>{scale}</span>}
      </div>
      <div className={s.info}>
        <span data-status={model.status}>{cabinetStatusMeta[model.status]?.label}</span>
        {model.boxes > 1 && <b>×{model.boxes}</b>}
        {date && <time dateTime={model.addedAt}>{date}</time>}
      </div>
    </article>
  );
}
