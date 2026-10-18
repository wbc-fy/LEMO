"use client";

/**
 * ============================================================
 * 草稿表单生命周期（AddItemSheet / CollectionEditor 共用）
 * ============================================================
 * 为什么存在：
 *   两个 cabinet 表单各自实现了完整的草稿生命周期（打开恢复 →
 *   watch 订阅即写 → skipDraftSave 防误写 → 成功清草稿），约 70 行
 *   同构代码。本 hook 只上收同构的三件事，逐字节等价优先。
 * 职责：watch 订阅即写 + skipDraftSave 防误写 + 草稿读取/清除。
 * 不管什么：打开时的初始化编排（reset 时机、UI 状态重置、编辑态分支）
 *   留给调用方——两个表单的打开语义不同，强行统一会改变行为。
 *   存储走 utils 防御三件套（storageGet/Set/Remove），失败静默不打断填写。
 * 注：publish 页无草稿需求（仅 busyRef 防重提交），勿接入。
 *
 * 三条等价性保证（相对原内联实现）：
 * 1. watch 回调判断顺序 = 先消费 skip 标志、再判 autoSave、最后 storageSet
 *    ——与 CollectionEditor 原实现逐字一致（skip 标志在禁用态下也会被
 *    消费，此语义不得"顺手优化"）；autoSave 变化时重订阅，与原
 *    deps 含 editingSet 的重订阅时机等价。
 * 2. readDraft 默认校验 = saved && typeof saved === "object"（AddItemSheet
 *    原实现）；CollectionEditor 传 (s) => Array.isArray(s.blocks) 补齐原校验。
 * 3. readDraft 不自动 skip——AddItemSheet 原实现恢复草稿后 reset 会触发
 *    一次写回（合并后完整对象写入存储），此行为保留；CollectionEditor 在
 *    open effect 显式 skipNextSave()，差异由调用方编排承接。
 */
import { useEffect, useRef } from "react";
import type { FieldValues, UseFormWatch } from "react-hook-form";
import { storageGet, storageRemove, storageSet } from "@/lib/utils";

interface UseDraftFormOptions<T extends FieldValues> {
  /** 草稿存储键（取自 config.storageKeys；键名是存储契约，改动 = 用户草稿丢失） */
  key: string;
  /** useForm 返回的 watch（订阅即写的数据源） */
  watch: UseFormWatch<T>;
  /** 自动保存开关：编辑已发布内容时传 false（不打扰原稿，现 CollectionEditor 行为） */
  autoSave?: boolean; // 默认 true
}

interface UseDraftFormReturn<T extends FieldValues> {
  /** 读草稿并做结构校验；无草稿/不合法返回 null（与 defaults 合并、reset、toast 由调用方负责） */
  readDraft: (isValid?: (saved: Partial<T>) => boolean) => Partial<T> | null;
  /** 吞掉下一次 watch 写入（打开初始化的 reset 前调用，程序性重置不算用户编辑） */
  skipNextSave: () => void;
  /** 提交成功后调用：移除草稿 + 吞掉随后 reset 触发的一次写入 */
  clearDraft: () => void;
}

export default function useDraftForm<T extends FieldValues>({
  key,
  watch,
  autoSave = true,
}: UseDraftFormOptions<T>): UseDraftFormReturn<T> {
  const skipRef = useRef(false); // 程序性 reset 时跳过一次草稿写入

  /* 草稿自动保存：任意字段变化即写入本地存储（失败静默，不打断填写） */
  useEffect(() => {
    const sub = watch((values) => {
      if (skipRef.current) {
        skipRef.current = false;
        return;
      }
      if (!autoSave) return;
      storageSet(key, values);
    });
    return () => sub.unsubscribe();
  }, [watch, key, autoSave]);

  const readDraft = (isValid?: (saved: Partial<T>) => boolean): Partial<T> | null => {
    const saved = storageGet<Partial<T> | null>(key, null);
    if (!(saved && typeof saved === "object")) return null;
    if (isValid && !isValid(saved)) return null;
    return saved;
  };

  const skipNextSave = () => {
    skipRef.current = true;
  };

  const clearDraft = () => {
    storageRemove(key);
    skipRef.current = true; // 吞掉随后 reset 触发的一次写入
  };

  return { readDraft, skipNextSave, clearDraft };
}
