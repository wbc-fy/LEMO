"use client";

/**
 * 我的店铺（路由 /me/shops）—— 设计师自建外链的写入口。
 *
 * 背景：读端（公开主页「设计师店铺」卡片、改件详情「去哪买」）早已存在，
 * 但全站一直没有创建入口，`shops` 表长期为 0 → 整个功能不可见。本页补上写端：
 * 新增 / 编辑 / 删除自己的店铺外链，发布页的「关联设计师店铺」从这里产出的行里勾选。
 *
 * 口径：
 * - 新增或改链 → 服务端 shopsguard 标 needsReview=true，运营核准前展示为「待复核」；
 * - 停用/恢复是运营职能，店主不可自行恢复（shopsguard 收权）；
 * - 写路径没有 mock 回落：离线演示如实提示，不演"保存成功"。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { confirmAction } from "@/components/ui/ActionDialog";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { IconShop } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { createShop, deleteShop, listMyShops, updateShop } from "@/lib/api/modparts";
import { shopPlatformMeta } from "@/lib/config";
import { normalizeShopInput, SHOP_LABEL_MAX, SHOP_URL_MAX } from "@/lib/shopLinks";
import type { ShopDraft } from "@/lib/shopLinks";
import type { DesignerShop, ShopPlatform } from "@/lib/types";

const PLATFORM_OPTIONS = (Object.keys(shopPlatformMeta) as ShopPlatform[]).map((value) => ({
  value,
  label: shopPlatformMeta[value].label,
}));

const EMPTY_DRAFT: ShopDraft = { platform: "xianyu", url: "", label: "" };

function shopStatus(shop: DesignerShop): { label: string; tone: "success" | "neutral" } {
  if (shop.status === "disabled") return { label: "已停用", tone: "neutral" };
  if (shop.needsReview) return { label: "待复核", tone: "neutral" };
  return { label: "展示中", tone: "success" };
}

export default function MyShopsPage() {
  const { user, loggedOut, ready, isRemote, refresh } = useAuth();
  const { show: toast } = useToast();
  const [shops, setShops] = useState<DesignerShop[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<DesignerShop | "new" | null>(null);
  const [draft, setDraft] = useState<ShopDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /* 换号/重试时作废旧请求，避免上一个账号的店铺写到当前屏上 */
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const ownerId = user?.id;
    if (!ownerId) return;
    const seq = ++loadSeq.current;
    setError("");
    try {
      const list = await listMyShops(ownerId);
      if (seq === loadSeq.current) setShops(list);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(err instanceof Error ? err.message : "店铺列表加载失败");
      setShops(null);
    }
  }, [user?.id]);

  /* 换号/登出：作废旧请求，关掉表单并清掉上一个账号的店铺，避免留在屏上。
     本 effect 必须排在取数 effect 之前——否则首次挂载会把刚发出的请求判成旧请求。 */
  const lastOwner = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (lastOwner.current === user?.id) return;
    lastOwner.current = user?.id;
    loadSeq.current += 1;
    setEditing(null);
    setFormError("");
    setShops(null);
  }, [user?.id]);

  useEffect(() => {
    if (!ready || !user?.id || !isRemote) return;
    void load();
  }, [ready, user?.id, isRemote, load]);

  function openNew() {
    setDraft(EMPTY_DRAFT);
    setFormError("");
    setEditing("new");
  }

  function openEdit(shop: DesignerShop) {
    setDraft({ platform: shop.platform, url: shop.url, label: shop.label ?? "" });
    setFormError("");
    setEditing(shop);
  }

  function close() {
    if (saving) return;
    setEditing(null);
    setFormError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !editing || saving) return;
    const check = normalizeShopInput(draft);
    if (!check.ok) {
      setFormError(check.error);
      return;
    }
    const target = editing;
    setSaving(true);
    setFormError("");
    const res = target === "new"
      ? await createShop(user.id, check.value)
      : await updateShop(target.id, check.value);
    setSaving(false);
    const saved = res.data;
    if (!res.ok || !saved) {
      setFormError(res.error || "保存失败，请稍后重试");
      return;
    }
    setShops((list) => target === "new"
      ? [saved, ...(list ?? [])]
      : (list ?? []).map((shop) => (shop.id === saved.id ? saved : shop)));
    setEditing(null);
    toast(target === "new" ? "已添加。运营核准前会显示「待复核」" : "已保存。链接有改动时需重新核准", "success");
  }

  async function remove(shop: DesignerShop) {
    if (busyId) return;
    const name = shop.label || shopPlatformMeta[shop.platform].label;
    const confirmed = await confirmAction(
      "删除店铺",
      `确定删除「${name}」？删除后公开主页和作品详情不再展示这条外链，已选它的作品会自动解除关联，且无法恢复。`,
    );
    if (!confirmed) return;
    setBusyId(shop.id);
    const res = await deleteShop(shop.id);
    setBusyId(null);
    if (!res.ok) {
      toast(res.error || "删除失败，请稍后重试", "error");
      return;
    }
    setShops((list) => (list ?? []).filter((item) => item.id !== shop.id));
    toast("已删除", "success");
  }

  return (
    <>
      <TopBar title="我的店铺" showBack backHref="/me">
        {ready && user && isRemote ? (
          <Button id="me-shops-add" type="button" onClick={openNew}>新增</Button>
        ) : null}
      </TopBar>
      <div className="lm-page lm-me-shops">
        {loggedOut ? (
          <LoginPrompt title="登录后管理店铺" />
        ) : !ready ? (
          <SkeletonRows count={3} />
        ) : !user ? (
          <ErrorBox desc="个人资料加载失败，请检查网络后重试。" onRetry={() => void refresh()} />
        ) : !isRemote ? (
          <ErrorBox
            title="本地演示暂不支持"
            desc="店铺外链需要真实后端。登录线上账号后即可新增和管理自己的店铺。"
          />
        ) : (
          <>
            <p className="lm-me-shops__intro">
              你自营的小店会出现在你的<b>公开主页</b>和<b>关联作品详情</b>的「设计师店铺」里。
              新增或修改链接后，需运营核准才会对外可点击；核准前显示「待复核」。
            </p>

            {!shops && !error ? (
              <SkeletonRows count={2} />
            ) : error ? (
              <ErrorBox title="店铺列表加载失败" desc={error} onRetry={() => void load()} />
            ) : !shops?.length ? (
              <EmptyState
                icon={<IconShop size={40} strokeWidth={1.5} />}
                text="还没有店铺外链。添加后，你的主页和作品会多一个「去哪买」入口。"
                action={<Button type="button" onClick={openNew}>添加第一个店铺</Button>}
              />
            ) : (
              <ul className="lm-me-shops__list">
                {shops.map((shop) => {
                  const status = shopStatus(shop);
                  return (
                    <li key={shop.id} className="lm-me-shops__row">
                      <span className="lm-me-shops__main">
                        <span className="lm-me-shops__title">
                          <span className="lm-badge lm-badge--neutral">
                            {shopPlatformMeta[shop.platform].label}
                          </span>
                          <b className="lm-ellipsis-1">
                            {shop.label || shopPlatformMeta[shop.platform].label}
                          </b>
                          <span className={`lm-badge lm-badge--${status.tone}`}>{status.label}</span>
                        </span>
                        <span className="lm-me-shops__url lm-ellipsis-1">{shop.url}</span>
                      </span>
                      <span className="lm-me-shops__side">
                        <Button size="sm" variant="soft" onClick={() => openEdit(shop)}>编辑</Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyId === shop.id}
                          disabled={busyId !== null && busyId !== shop.id}
                          onClick={() => void remove(shop)}
                        >
                          删除
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="lm-meta">
              被停用的店铺仍可编辑资料，但不会对外展示；恢复展示由运营处理。
              每条作品可在发布页勾选要展示的店铺。
            </p>
          </>
        )}
      </div>

      <Sheet open={editing !== null} onClose={close} title={editing === "new" ? "添加店铺" : "编辑店铺"}
        returnFocus={() => document.getElementById("me-shops-add")?.focus()}>
        {editing !== null ? (
          <form className="lm-me-shops__form" onSubmit={save} noValidate>
            <label className="lm-field__label" htmlFor="shop-platform">平台</label>
            <ChoiceMenu
              id="shop-platform"
              label="平台"
              value={draft.platform}
              options={PLATFORM_OPTIONS}
              onChange={(platform) => setDraft((current) => ({ ...current, platform: platform as ShopPlatform }))}
            />

            <label className="lm-field__label" htmlFor="shop-url">店铺链接</label>
            <input
              id="shop-url"
              className="lm-input"
              inputMode="url"
              autoComplete="off"
              placeholder="https://shop.example.com"
              maxLength={SHOP_URL_MAX}
              value={draft.url}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? "shop-form-error" : "shop-url-hint"}
              onChange={(event) => setDraft((current) => ({ ...current, url: event.target.value }))}
            />
            <span id="shop-url-hint" className="lm-meta">只支持 https://；只写域名会自动补全。</span>

            <label className="lm-field__label" htmlFor="shop-label">备注（选填）</label>
            <input
              id="shop-label"
              className="lm-input"
              maxLength={SHOP_LABEL_MAX}
              placeholder="如：朱雀流的小店"
              value={draft.label}
              onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))}
            />

            {formError ? (
              <p id="shop-form-error" className="lm-field__error" role="alert">{formError}</p>
            ) : null}
            <p className="lm-meta">
              保存后由运营核准。核准前外链显示「待复核」不可点击；改动链接会重新进入待复核。
            </p>

            <div className="lm-me-shops__form-actions">
              <Button type="button" variant="secondary" onClick={close} disabled={saving}>取消</Button>
              <Button type="submit" loading={saving}>保存</Button>
            </div>
          </form>
        ) : null}
      </Sheet>
    </>
  );
}
