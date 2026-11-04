"use client";

/**
 * 设计师上传改件（路由 /publish/mod-part，M1-e）
 *
 * 流程（顺序即失败代价，见 src/lib/api/modparts.ts 写路径头注）：
 *   选文件 → 索取直传票据 → 浏览器直传 OSS → 建 mod_parts 草稿 → 效果图 → 适配机体链接
 *
 * 三件刻意的设计：
 * 1. **提交落 draft，不落 published**——设计师要能在「我的投稿」里看见"传了没发"这件事
 *    （PLAN §6 的「上传→发布转化率」分母就来自这里），也给了失败后回来补救的落点。
 * 2. **权属声明 + 被盗风险三句必须显式勾选**（决策 4）。默认不勾，勾了才能提交。
 * 3. **授权三档默认「仅在线体验」**（D1），且把"别人能拿到什么"写在标签下面——
 *    选到原始档等于把文件交给公众下载，措辞不能含糊。
 *
 * 样式只用既有 lm- 词表（守则 §六.4 不新增第三种范式）；本页没有自造类名。
 * 效果图 v1 = 一次选满 ≤6 张的原生多选（与迁移 1793600000 的 maxSelect=6 两处同步）；
 * 展柜同款 MultiPhotoPicker 的编辑期增删要配 usePhotoEditState 的封面语义，而改件没有
 * "封面"概念——那套状态机留到「我的投稿」改造时一起接，不在这里铺半套。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import {
  attachModPartPhotos,
  createModPartDraft,
  listKitsForPicker,
  putGlbToOss,
  requestGlbTicket,
} from "@/lib/api/modparts";
import { buildConfig, modGlbConfig, modPartLicenseMeta } from "@/lib/config";
import type { ModPartLicense } from "@/lib/types";
import { cn } from "@/lib/utils";

/** 与迁移 1793600000 的 effectPhotos.maxSelect=6 两处同步（抬上限=追加新迁移 + 这里） */
const MAX_EFFECT_PHOTOS = 6;
const MB = 1024 * 1024;

const LICENSE_ITEMS = (Object.keys(modPartLicenseMeta) as ModPartLicense[]).map((k) => ({
  key: k,
  label: modPartLicenseMeta[k].label,
}));

/** buildConfig.categories 里含「全部」（预拼装筛选行的语义），投稿表单不要它——
 *  这里"不选"就是"不打品类"，出现两枚同义 chip 会让人以为「全部」是某个具体门类。 */
const CATEGORY_ITEMS = [
  { key: "", label: "不选" },
  ...buildConfig.categories.filter((c) => c !== "全部").map((c) => ({ key: c, label: c })),
];

export default function ModPartUploadPage() {
  const router = useRouter();
  const { show: toast } = useToast();

  const [glb, setGlb] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [category, setCategory] = useState("");
  const [license, setLicense] = useState<ModPartLicense>("online");
  const [kits, setKits] = useState<Array<{ id: string; name: string }>>([]);
  const [kitIds, setKitIds] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    listKitsForPicker().then(setKits);
  }, []);

  const pickGlb = (f: File | null) => {
    if (!f) return setGlb(null);
    if (!/\.glb$/i.test(f.name)) {
      toast("只接受 .glb 单文件（贴图要烘进文件里）");
      return setGlb(null);
    }
    if (f.size > modGlbConfig.maxBytes) {
      toast(`文件 ${Math.round(f.size / MB)}MB 超过 ${Math.round(modGlbConfig.maxBytes / MB)}MB 上限`);
      return setGlb(null);
    }
    setGlb(f);
  };

  const toggleKit = (id: string) =>
    setKitIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    if (!glb) return toast("先选一个 .glb 文件");
    if (!title.trim()) return toast("标题必填");
    if (!confirmed) return toast("请先勾选权属声明");
    setBusy("上传模型文件");
    try {
      const ticket = await requestGlbTicket(glb);
      if (!ticket.ok || !ticket.data) {
        setBusy("");
        return toast(ticket.error || "签发失败");
      }
      const put = await putGlbToOss(ticket.data, glb);
      if (!put.ok) {
        setBusy("");
        return toast(put.error || "上传中断");
      }
      setBusy("建立草稿");
      const draft = await createModPartDraft({
        title: title.trim(),
        intro: intro.trim() || undefined,
        category: category || undefined,
        license,
        glbKey: ticket.data.key,
        kitIds,
      });
      if (!draft.ok || !draft.data?.id) {
        setBusy("");
        return toast(draft.error || "草稿没建起来");
      }
      setBusy("上传效果图");
      const ph = await attachModPartPhotos(draft.data.id, photos);
      setBusy("");
      // 效果图或机体链接失败都**不回滚改件**：文件已经传上去了，缺的部分回「我的投稿」补
      if (!ph.ok) toast(ph.error || "效果图没传上，改件已存为草稿");
      else if (draft.error) toast(draft.error);
      else toast(photos.length ? `已存为草稿（${photos.length} 张效果图）` : "已存为草稿");
      router.push("/build");
    } catch (e) {
      setBusy("");
      toast((e as Error)?.message || "提交中断");
    }
  };

  return (
    <div className="lm-page lm-col">
      <TopBar title="上传改件" showBack>
        <Button size="sm" loading={!!busy} disabled={!confirmed || !glb || !title.trim()} onClick={submit}>
          存为草稿
        </Button>
      </TopBar>

      <div className="lm-col">
        <span className="lm-field__label">模型文件（.glb，最大 {Math.round(modGlbConfig.maxBytes / MB)}MB）</span>
        <input
          type="file"
          accept=".glb,model/gltf-binary"
          className="lm-input"
          onChange={(e) => pickGlb(e.target.files?.[0] ?? null)}
        />
        <p className="lm-meta">
          {glb ? `已选：${glb.name} · ${Math.round(glb.size / MB)}MB` : "单个 .glb，贴图请烘进文件里——带外部引用的 .gltf 在平台上放不出来。"}
        </p>
      </div>

      <div className="lm-col">
        <span className="lm-field__label">权属与风险</span>
        <p className="lm-meta">
          1. 你必须是这个文件的作者，或已拿到作者的书面授权。
          <br />
          2. 文件一旦上传就存在被盗用的风险：任何人拿到它都可以自行加工。
          <br />
          3. 平台不会替你维权，但会在你要求时下架、删除并封禁盗用者。
        </p>
        <label className="lm-field">
          <span>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> 我已读过上面三句，确认由我自己承担上传决定
          </span>
        </label>
      </div>

      <div className="lm-col">
        <span className="lm-field__label">授权方式</span>
        <ChipRow items={LICENSE_ITEMS} activeKey={license} onChange={(k) => setLicense(k as ModPartLicense)} ariaLabel="授权方式" />
        <p className="lm-meta">{modPartLicenseMeta[license].desc}</p>
      </div>

      <div className="lm-col">
        <span className="lm-field__label">改件名称</span>
        <input className="lm-input" placeholder="必填" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        <span className="lm-field__label">简介</span>
        <textarea
          className="lm-textarea"
          placeholder="一两句说清楚它解决了什么（选填）"
          value={intro}
          maxLength={500}
          onChange={(e) => setIntro(e.target.value)}
        />
      </div>

      <div className="lm-col">
        <span className="lm-field__label">品类</span>
        <ChipRow items={CATEGORY_ITEMS} activeKey={category} onChange={setCategory} ariaLabel="品类" />
      </div>

      <div className="lm-col">
        <span className="lm-field__label">适配机体（可多选）</span>
        {kits.length === 0 ? (
          <p className="lm-meta">机体库还没有可选条目，可以先提交，之后再补。</p>
        ) : (
          <div className="lm-chip-row" role="group" aria-label="适配机体">
            {kits.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={kitIds.includes(k.id)}
                className={cn("lm-chip", kitIds.includes(k.id) && "lm-chip--active")}
                onClick={() => toggleKit(k.id)}
              >
                {k.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="lm-col">
        <span className="lm-field__label">实装效果图（最多 {MAX_EFFECT_PHOTOS} 张）</span>
        <input
          type="file"
          accept="image/*"
          multiple
          className="lm-input"
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            if (fs.length > MAX_EFFECT_PHOTOS) toast(`最多 ${MAX_EFFECT_PHOTOS} 张，已取前 ${MAX_EFFECT_PHOTOS} 张`);
            setPhotos(fs.slice(0, MAX_EFFECT_PHOTOS));
          }}
        />
        <p className="lm-meta">
          {photos.length ? `已选 ${photos.length} 张` : "单张 ≤5MB。请用自己的实装照片——店铺宣传图有版权风险，不收。"}
        </p>
      </div>
    </div>
  );
}
