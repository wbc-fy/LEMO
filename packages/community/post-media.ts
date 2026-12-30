type Cover = { photo?: string };
export function createPostPhotoTask<ModelPhoto extends { filename: string }, C extends Cover,
  Post extends { covers: C[]; photos?: ModelPhoto[] }>(
  { capture, withPhotoSelection, clearCoverSelection, saveCover, rememberSavedPost }: {
    capture(post: Post): () => boolean;
    withPhotoSelection(post: Post, photos: ModelPhoto[], index: number): Post;
    clearCoverSelection(covers: C[]): C[];
    saveCover(rowId: string, covers: C[]): Promise<unknown>;
    rememberSavedPost(post: Post): void;
  },
) {
  /** 文件 PATCH 成功后才折算封面键。封面回写失败时只重试封面，避免重新上传已经落库的图片。 */
  function postPhotoTask(
    post: Post,
    rowId: string,
    coverIndex: number | null | undefined,
    upload: () => Promise<{ photos: ModelPhoto[]; cover?: string } | null>
  ): () => Promise<boolean> {
    const current = capture(post);
    let saved: Post | undefined;
    let storedCover: string | undefined;
    return async () => {
      try {
        if (!current()) return false;
        if (!saved) {
          const uploaded = await upload();
          if (!uploaded || !current()) return false;
          const { photos } = uploaded;
          storedCover = uploaded.cover;
          const previousKey = post.covers[0]?.photo;
          const index = coverIndex != null && coverIndex >= 0
            ? Math.min(coverIndex, photos.length - 1)
            : photos.findIndex((photo) => photo.filename === previousKey);
          saved = index >= 0
            ? withPhotoSelection(post, photos, index)
            : { ...post, photos: photos.length ? photos : undefined, covers: clearCoverSelection(post.covers) };
        }
        if (saved.covers[0]?.photo !== post.covers[0]?.photo && (!storedCover || saved.covers[0]?.photo !== storedCover)) {
          await saveCover(rowId, saved.covers);
        }
        if (!current()) return false;
        rememberSavedPost(saved);
        return true;
      } catch {
        return false;
      }
    };
  }
  return postPhotoTask;
}
