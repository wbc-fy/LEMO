"use client";

import { useState } from "react";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import PhotoOriginalAction from "@/components/ui/PhotoOriginalAction";
import type { CoverStyle, ModelPhoto } from "@/lib/types";

export default function PublicModelGallery({ cover, photos = [], name }: {
  cover: CoverStyle;
  photos?: ModelPhoto[];
  name: string;
}) {
  const [index, setIndex] = useState(() => Math.max(0, photos.findIndex((photo) => photo.filename === cover.photo)));
  const [open, setOpen] = useState(false);
  const current = photos[index];

  return (
    <div className="lm-v31-model-gallery">
      <div className="lm-photo-frame">
        <Cover cover={current ? { ...cover, url: current.urlLg } : cover} ratio="1-1" artSize={44} eager />
        {current ? <PhotoOriginalAction onOpen={() => setOpen(true)} /> : null}
      </div>
      {photos.length > 1 ? (
        <div className="lm-v31-model-gallery__thumbs" role="group" aria-label="藏品图片">
          {photos.map((photo, i) => (
            <button key={photo.filename} type="button" aria-label={`查看第 ${i + 1} 张图`} aria-pressed={i === index} onClick={() => setIndex(i)}>
              <Cover cover={{ ...cover, url: photo.url }} ratio="1-1" artSize={22} />
            </button>
          ))}
        </div>
      ) : null}
      {current ? (
        <Lightbox open={open} onClose={() => setOpen(false)} images={photos.map((photo) => photo.urlFull)}
          index={index} onIndexChange={setIndex} alt={`${name}藏品原图`} />
      ) : null}
    </div>
  );
}
