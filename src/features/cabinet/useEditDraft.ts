"use client";

import { useEffect, useRef, useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { useToast } from "@/components/ui/Toast";
import { apiConfig } from "@/lib/config";
import type { AddItemFormValues } from "@/lib/formSchemas";
import type { OwnedModel } from "@/lib/types";
import { storageSet } from "@/lib/utils";
import { captureAlbum, editKeyFor, makeEditDraft, readEditDraft, writeEditDraft, type EditDraft } from "./editDraft";
import type { PhotoEditState } from "./usePhotoEditState";

type Options = Pick<UseFormReturn<AddItemFormValues>, "getValues" | "watch"> & {
  open: boolean;
  localOnly?: boolean;
  ownerId: string;
  editModel?: OwnedModel | null;
  photos: PhotoEditState;
  labels: string;
  tagsReady: boolean;
  isSubmitting: boolean;
  modelToForm: (item: OwnedModel) => AddItemFormValues;
};

export function useEditDraft({ open, localOnly, ownerId, editModel, photos, labels, tagsReady, isSubmitting, modelToForm, getValues, watch }: Options) {
  const { show } = useToast();
  const editKey = editKeyFor(ownerId, editModel?.id ?? "");
  const localEdit = !!editModel && ownerId === editModel.ownerId && apiConfig.backend !== "mock";
  const editSession = useRef<{ base?: string; id?: string; loaded?: boolean; source?: EditDraft }>({});
  const [failedEdit, setFailedEdit] = useState<EditDraft | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);

  const snapshot = (item: OwnedModel, values: AddItemFormValues) => {
    const source = localOnly && editSession.current.source;
    const draft = makeEditDraft(item, modelToForm(item), values, tagsReady, labels, captureAlbum(photos));
    if (source) {
      // 离线窗口不加载标签关系，也不能把旧版本或已确认的照片当作新输入。
      draft.tagsLoaded = source.tagsLoaded;
      draft.labels = source.labels;
      draft.base = source.base;
      draft.values = { ...values, modPartIds: source.values.modPartIds, modNote: source.values.modNote };
    }
    return draft;
  };

  useEffect(() => {
    const session: typeof editSession.current = { base: editModel?.baseUpdated };
    editSession.current = session;
    setFailedEdit(null);
    setOfflineSaved(false);
    setLoadingDraft(open && localEdit);
    if (open && localEdit) {
      void readEditDraft(editKey).then(saved => {
        if (editSession.current !== session) return;
        session.id = saved?.id;
        if (localOnly) session.source = saved ?? undefined;
        setFailedEdit(saved);
      }).catch(() => {
        if (editSession.current === session) show("无法读取本机草稿，请检查浏览器存储", "error");
      }).finally(() => {
        if (editSession.current === session) {
          session.loaded = true;
          setLoadingDraft(false);
        }
      });
    }
    return () => { editSession.current = {}; };
  }, [open, editModel, editKey, localEdit, localOnly, show]);

  // 断网可能早于点击保存。选图处理完再落盘，后续输入合并写入，不自动向云端重放。
  useEffect(() => {
    if (!open || !localEdit || !editModel || loadingDraft || failedEdit || photos.reading || isSubmitting) return;
    const session = editSession.current;
    if (!session.loaded || (localOnly && !session.source)) return;
    let timer: ReturnType<typeof setTimeout>;
    let pending: EditDraft | undefined;
    const flush = () => {
      clearTimeout(timer);
      const backup = pending;
      pending = undefined;
      if (!backup) return;
      void writeEditDraft(editKey, backup).then(() => {
        session.id = backup.id;
        if (editSession.current === session && !pending && !navigator.onLine) setOfflineSaved(true);
      }).catch(() => {
        if (editSession.current === session) {
          setOfflineSaved(false);
          show("无法保存本机草稿，请保留当前页面", "error");
        }
      });
    };
    const keep = () => {
      const draft = snapshot(editModel, getValues());
      if (!draft.album && !draft.changed.some(k => k !== "modPartIds" && k !== "modNote") && !session.id) return;
      pending = draft;
      flush();
    };
    const online = () => { flush(); setOfflineSaved(false); };
    window.addEventListener("online", online);
    window.addEventListener("offline", keep);
    window.addEventListener("pagehide", flush);
    if (!navigator.onLine) keep();
    const subscription = watch((_, event) => {
      if (navigator.onLine || !event.name) return;
      setOfflineSaved(false);
      clearTimeout(timer);
      pending = snapshot(editModel, getValues());
      timer = setTimeout(flush, 300);
    });
    return () => {
      flush();
      subscription.unsubscribe();
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", keep);
    };
  }, [open, localOnly, localEdit, editKey, editModel, loadingDraft, failedEdit, photos.entries, photos.coverKey,
    photos.reading, photos.touched, photos.originalOrder, tagsReady, labels, isSubmitting, watch, getValues, show, modelToForm]);

  async function backupBeforeSubmit(item: OwnedModel, data: AddItemFormValues) {
    const session = editSession.current;
    const draft = snapshot(item, data);
    try {
      await writeEditDraft(editKey, draft);
      session.id = draft.id;
      return draft;
    } catch {
      // 文件无法落盘时仍允许在线保存。纯文字稿沿用旧存储兜底。
      if (!draft.album && !session.id && storageSet(editKey, { ...draft, id: undefined })) return draft;
      return null;
    }
  }

  return { editKey, localEdit, editSession, failedEdit, setFailedEdit, loadingDraft, offlineSaved, backupBeforeSubmit };
}
