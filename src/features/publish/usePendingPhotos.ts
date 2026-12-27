"use client";

import { useState, type RefObject } from "react";
import { useToast } from "@/components/ui/Toast";
import { postDraftOwnerId } from "@/lib/api/posts/drafts";

// 文字已保存。重试只使用本次接口返回的照片补传函数，不能再次提交帖子。
export function usePendingPhotos(ownerId: string, busyRef: RefObject<boolean>, finishTo: (href: string) => void) {
  const toast = useToast();
  const [submitError, setSubmitError] = useState("");
  const [pendingPhotos, setPendingPhotos] = useState<{
    retry: () => Promise<boolean>;
    successHref: string;
    savedHref: string;
    published: boolean;
    pending: boolean;
  } | null>(null);
  const [uploadStage, setUploadStage] = useState("");
  const [retryingPhotos, setRetryingPhotos] = useState(false);

  async function retryPhotos() {
    if (!pendingPhotos || busyRef.current) return;
    if (postDraftOwnerId() !== ownerId) {
      setSubmitError("账号已切换，请重新打开发布页。");
      return;
    }
    busyRef.current = true;
    setRetryingPhotos(true);
    setSubmitError("");
    try {
      if (!(await pendingPhotos.retry())) {
        setSubmitError("图片仍未保存，请检查网络后重试。");
        return;
      }
      if (postDraftOwnerId() !== ownerId) return;
      toast.show(pendingPhotos.pending ? "提交成功，审核通过后自动公开" : "图片已保存", "success");
      finishTo(pendingPhotos.successHref);
    } catch {
      setSubmitError("图片仍未保存，请检查网络后重试。");
    } finally {
      busyRef.current = false;
      setUploadStage("");
      setRetryingPhotos(false);
    }
  }

  return {
    submitError, setSubmitError, pendingPhotos, setPendingPhotos, uploadStage, setUploadStage,
    retryingPhotos, retryPhotos,
  };
}
