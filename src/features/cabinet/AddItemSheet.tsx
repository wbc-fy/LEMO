"use client";

/**
 * 添加藏品抽屉（规范 §05.3 / §07.3 最短任务流）—— M4：react-hook-form + zod
 * 流程：拍照/选择照片 → 名称 → 状态 → 保存（其他属性折叠为选填）
 * 鲁棒性要求（与首版一致，改由 RHF 承接）：
 * - 草稿自动保留（storageKeys.addItemDraft）：watch 订阅即写；打开时 reset 恢复
 * - 保存失败：错误 Toast + 重试入口，且不清空表单
 * - 名称必填校验：错误文案紧贴字段下方（zod 契约 + reValidateMode=onChange）
 *
 * 2026-10 模块化重构拆分导览：
 * - CoverPicker.tsx        —— ① 封面选择区（照片预览 / 相册 / 预设 8 列网格）
 * - collectionPresets.ts   —— PRESET_COVERS 等四组预设（与收藏集域归拢）
 * - @/lib/useDraftForm.ts  —— 草稿生命周期共享 hook（watch 即写/skip 吞写/读与清）
 * 本文件保留：useForm + 草稿接入 + cover 派生 + 照片读取 + 提交 + ②③与选填区。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useRef } from "react";
import { useForm } from "react-hook-form";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { useToast } from "@/components/ui/Toast";
import { addOwnedModel } from "@/lib/api";
import { cabinetStatusFilters, storageKeys } from "@/lib/config";
import { ADD_ITEM_DEFAULT, addItemFormSchema, type AddItemFormValues } from "@/lib/formSchemas";
import { normalizeCabinetStatus } from "@/lib/schemas";
import type { CabinetStatus, CoverStyle, OwnedModel } from "@/lib/types";
import useDraftForm from "@/lib/useDraftForm";
import { clamp, uid } from "@/lib/utils";
import CoverPicker from "./CoverPicker";
import { PRESET_COVERS } from "./collectionPresets";

/* 表单契约见 @/lib/formSchemas（zod 单一来源：校验文案 + 类型 + 草稿结构） */

interface AddItemSheetProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  /** 保存成功后回调（父组件把新藏品插入列表，模拟后端返回） */
  onAdded: (model: OwnedModel) => void;
}

export default function AddItemSheet({ open, onClose, ownerId, onAdded }: AddItemSheetProps) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddItemFormValues>({
    resolver: zodResolver(addItemFormSchema),
    defaultValues: ADD_ITEM_DEFAULT,
    reValidateMode: "onChange", // 首次提交报错后，边改边消错（首版"输入即清错"体验）
  });
  const busyRef = useRef(false); // 防重复提交（异步保存期间）

  /* 草稿生命周期：watch 即写 / skip 吞写 / 读与清（三件同构事收进共享 hook） */
  const draft = useDraftForm<AddItemFormValues>({ key: storageKeys.addItemDraft, watch });

  const coverIndex = watch("coverIndex");
  const customCoverDataUrl = watch("customCoverDataUrl");
  const status = watch("status");
  const showMore = watch("showMore");

  /* 打开时恢复草稿（若有）；关闭时不销毁草稿（容错保留） */
  useEffect(() => {
    if (!open) return;
    const saved = draft.readDraft();
    if (saved) {
      // 旧草稿可能携带已废除状态（building/sealed），恢复前归一为新四值
      reset({ ...ADD_ITEM_DEFAULT, ...saved, status: normalizeCabinetStatus(saved.status) });
      toast.show("已恢复上次未提交的草稿", "info");
    }
    // 仅在打开时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reset]);

  /* 提交用封面派生：自选照片 → 浅灰占底（照片本身即视觉主体）；否则预设循环取用 */
  const cover = useMemo<CoverStyle>(() => {
    if (customCoverDataUrl) {
      return { gradient: ["#e6eaf0", "#f2f5f8"], emoji: undefined };
    }
    return PRESET_COVERS[coverIndex % PRESET_COVERS.length];
  }, [customCoverDataUrl, coverIndex]);

  /** 模拟拍照/选择照片：读取本地文件为 dataURL 预览（限制 5MB，防内存暴涨） */
  const onPickPhoto = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.show("只支持图片文件", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.show("图片超过 5MB，正式版将自动压缩，演示版请选择小图", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setValue("customCoverDataUrl", String(reader.result ?? ""));
    reader.onerror = () => toast.show("图片读取失败，请重试或选择预设封面", "error");
    reader.readAsDataURL(file);
  };

  /** 提交：busyRef 防连点重复入库；成功 = 清草稿 + 重置 + 通知父组件更新列表；
   *  失败 = 保留填写内容并以可重试 toast 反馈（规范 §04.2 错误态约束） */
  const onSubmit = handleSubmit(async (data) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const newItem: OwnedModel = {
      id: uid("om"),
      ownerId,
      modelName: data.name,
      brand: data.brand || undefined, // zod 契约已 trim
      status: data.status,
      cover,
      addedAt: new Date().toISOString(),
      boxes: clamp(Math.round(data.boxes), 1, 99), // 99 = 展柜统计行显示位数上限
      // 入手价格（选填）：清空输入经 valueAsNumber 为 NaN，归一为未填
      price: typeof data.price === "number" && !Number.isNaN(data.price) ? data.price : undefined,
      note: data.note || undefined, // zod 契约已 trim
    };
    try {
      await addOwnedModel(newItem);
      // 成功：清草稿、重置表单、通知父组件
      draft.clearDraft();
      reset(ADD_ITEM_DEFAULT);
      toast.show("藏品已入库 🎉");
      onAdded(newItem);
      onClose();
    } catch (err) {
      // 失败：保留表单内容，提供重试（规范 §04.2）
      toast.show(err instanceof Error ? err.message : "保存失败，请重试", "error", () => {
        void onSubmit();
      });
    } finally {
      busyRef.current = false;
    }
  });

  /* 状态选项复用展柜筛选元数据，但剔除"全部"——表单选的是单件确定状态 */
  const statusChips = cabinetStatusFilters.filter((f) => f.key !== "all");

  return (
    <Sheet open={open} onClose={onClose} title="添加藏品">
      <div className="lm-col" style={{ gap: 20 }}>
        {/* ---- 第一步：拍照 / 选择照片（预览/相册/预设网格见 CoverPicker） ---- */}
        <CoverPicker
          coverIndex={coverIndex}
          customCoverDataUrl={customCoverDataUrl}
          presets={PRESET_COVERS}
          onSelectPreset={(i) => setValue("coverIndex", i)}
          onPickPhoto={onPickPhoto}
          onClearCustom={() => setValue("customCoverDataUrl", undefined)}
        />

        {/* ---- 第二步：名称（必填；maxLength 60 与 zod 上限双保险） ---- */}
        <section className="lm-field">
          <label className="lm-field__label" htmlFor="item-name">② 名称 *</label>
          <input
            id="item-name"
            className={`lm-input ${errors.name ? "lm-input--error" : ""}`}
            placeholder="如：星空侦察机甲 LM-01"
            maxLength={60}
            aria-invalid={Boolean(errors.name)}
            {...register("name")}
          />
          {errors.name ? <span className="lm-field__error">{errors.name.message}</span> : null}
        </section>

        {/* ---- 第三步：状态（四值枚举见 CabinetStatus 契约，收藏展示居首） ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">③ 状态</span>
          <ChipRow
            items={statusChips.map((s) => ({ key: s.key, label: s.label }))}
            activeKey={status}
            onChange={(key) => setValue("status", key as CabinetStatus)}
            ariaLabel="藏品状态"
          />
        </section>

        {/* ---- 选填属性（默认折叠，保持轻量流程） ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          {/* 折叠开关：aria-expanded 供读屏；默认收起让首屏只露必填三步 */}
          <button
            type="button"
            className="lm-btn lm-btn--soft lm-btn--sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => setValue("showMore", !showMore)}
            aria-expanded={showMore}
          >
            {showMore ? "收起选填项 ▲" : "更多属性（品牌 / 盒数 / 入手价格 / 备注）▼"}
          </button>
          {showMore ? (
            <div className="lm-col" style={{ gap: 12 }}>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-brand">品牌（选填）</label>
                <input
                  id="item-brand"
                  className={`lm-input ${errors.brand ? "lm-input--error" : ""}`}
                  placeholder="如：星河重工"
                  maxLength={30}
                  aria-invalid={Boolean(errors.brand)}
                  {...register("brand")}
                />
                {errors.brand ? <span className="lm-field__error">{errors.brand.message}</span> : null}
              </div>
              {/* 盒数 1-99 与提交侧 clamp 上限一致（§04.1：输入约束前后双保险） */}
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-boxes">同型号盒数（批量入库仍创建独立记录）</label>
                <input
                  id="item-boxes"
                  className={`lm-input ${errors.boxes ? "lm-input--error" : ""}`}
                  type="number"
                  min={1}
                  max={99}
                  aria-invalid={Boolean(errors.boxes)}
                  {...register("boxes", { valueAsNumber: true })}
                />
                {errors.boxes ? <span className="lm-field__error">{errors.boxes.message}</span> : null}
              </div>
              {/* 入手价格（选填）：用于展柜"按入手价格排序"与详情展示；清空 = 未填 */}
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-price">入手价格（元，选填）</label>
                <input
                  id="item-price"
                  className={`lm-input ${errors.price ? "lm-input--error" : ""}`}
                  type="number"
                  min={0}
                  max={9999999}
                  placeholder="如：299"
                  aria-invalid={Boolean(errors.price)}
                  {...register("price", { valueAsNumber: true })}
                />
                {errors.price ? <span className="lm-field__error">{errors.price.message}</span> : null}
              </div>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-note">备注（选填）</label>
                <textarea
                  id="item-note"
                  className={`lm-textarea ${errors.note ? "lm-input--error" : ""}`}
                  placeholder="制作心得、版本信息…"
                  maxLength={200}
                  aria-invalid={Boolean(errors.note)}
                  {...register("note")}
                />
                {errors.note ? <span className="lm-field__error">{errors.note.message}</span> : null}
              </div>
            </div>
          ) : null}
        </section>

        <Button block loading={isSubmitting} onClick={onSubmit}>
          {isSubmitting ? "保存中…" : "保存入库"}
        </Button>
        <p className="lm-meta" style={{ textAlign: "center" }}>
          草稿自动保留在本机，中断后可恢复；正式版将同步至账户云端
        </p>
      </div>
    </Sheet>
  );
}
