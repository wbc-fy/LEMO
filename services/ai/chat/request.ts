import { NextResponse } from "next/server";
import { z } from "zod";
import { imageLimit, PHOTO_MARK, CABINET_MARK } from "@lemo/mascot/memory";
import PocketBase from "pocketbase";
import type { PageContext } from "../context";

// 与图片一样，展柜摘要仅作不可信的当轮用户输入，不用于鉴权、工具调用或写库。
const count = z.number().int().nonnegative();
const name = z.string().max(64);
const summary = z.object({ total: count, truncated: z.boolean() }).strict();
const keyword = z.string().trim().max(40);
/**
 * 页面上下文只认白名单路由：客户端上报的值只用来查表，本身绝不进提示词。
 * 资源名（模型/改件标题）一律按 id 由服务端重查，走用户 token 的 PB 行级权限——
 * 未发布或无权访问的对象自然查不到，也就不会出现在上下文里。
 */
const PAGE_LABELS: Record<string, string> = {
  "/": "首页",
  "/build": "3D 预拼装",
  "/cabinet": "我的展柜",
  "/me": "个人中心",
  "/me/likes": "我的喜欢",
  "/me/favorites": "我的收藏",
  "/me/follows": "关注与粉丝",
  "/me/posts": "我的笔记",
  "/notifications": "通知中心",
  "/messages": "私信",
  "/posts": "帖子详情",
  "/mod-parts": "改件详情",
  "/publish": "发布",
  "/tools": "工具箱",
  "/u": "用户主页",
};

const RESOURCE_COLLECTIONS: Record<string, { collection: string; field: string }> = {
  "/build": { collection: "build_models", field: "name" },
  "/mod-parts": { collection: "mod_parts", field: "title" },
};

const PB_ID = /^[a-zA-Z0-9]{15}$/;

// 由原站装配配对状态与共享资源地址，服务本身不读取前端配置。
export function createChatRequest(sharedAccount:boolean, toolAddress:()=>string | undefined) {
  const cabinetInput = sharedAccount ? z.object({
    keyword,
    physical: summary.extend({ items: z.array(z.object({ name, brand: name, status: name }).strict()).max(40) }),
    virtual: summary.extend({ items: z.array(z.object({ name }).strict()).max(20) }),
  }).strict() : z.object({ keyword }).strict().transform(({ keyword }) => ({ keyword, physical: undefined }));

  const bodySchema = z.object({
    conversationId: z.string().regex(/^[a-zA-Z0-9]{15}$/).nullable().optional(),
    requestId: z.string().min(8).max(64),
    message: z.string().trim().min(1).max(2000),
    image: z.string().min(1).max(imageLimit).optional(),
    cabinet: cabinetInput.optional(),
    /** 重新生成：不重复写 user 消息；成功后替换上一条 assistant */
    regenerate: z.boolean().optional(),
    context: z.object({ page: z.string().max(40).optional(), modelId: z.string().max(40).optional() }).optional(),
  });

  /** 必须在校验身份和限流之后调用。分块和定长请求使用相同的大小上限。 */
  async function readChatRequest(req: Request) {
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > imageLimit + 32000) {
          await reader.cancel();
          return NextResponse.json({ ok:false, error:"图片过大，请缩小后再发" }, { status:413 });
        }
        chunks.push(value);
      }
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = null; }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ ok: false, error: "请求参数不对" }, { status: 400 });
    const { conversationId, regenerate, image, cabinet } = parsed.data;
    const privateTurn = !!(image || cabinet);
    const label = (image ? PHOTO_MARK : "") + (cabinet ? CABINET_MARK : "");
    if (privateTurn && regenerate) return NextResponse.json({ ok:false, error:"请重新附上资料后发送" }, {status:400});
    if (image && (process.env.LEMO_AI_PROVIDER?.trim().toLowerCase() !== "deepseek" ||
        (process.env.LEMO_AI_MODEL?.trim() || "deepseek-flash") !== "deepseek-flash")) {
      return NextResponse.json({ ok:false, error:"当前通道不支持识图，请切换到 DeepSeek Flash" }, {status:422});
    }
    /* 重新生成只在已有会话上成立：没有会话 id 时按普通发送补 user 行 */
    const isRegen = Boolean(regenerate && conversationId);
    return { data: parsed.data, privateTurn, label, isRegen };
  }

  async function resolvePageContext(
    pb: PocketBase,
    raw?: { page?: string; modelId?: string },
  ): Promise<PageContext | undefined> {
    const page = raw?.page && Object.hasOwn(PAGE_LABELS, raw.page) ? raw.page : "";
    if (!page) return undefined;
    const ctx: PageContext = { page: PAGE_LABELS[page] };
    const target = RESOURCE_COLLECTIONS[page];
    const id = raw?.modelId ?? "";
    if (!target || !PB_ID.test(id)) return ctx;
    try {
      const tools = target.collection === "build_models" && toolAddress();
      const client = tools ? new PocketBase(tools) : pb;
      const row = await client.collection(target.collection).getOne(id);
      const name = String(row[target.field] ?? "").trim();
      if (name) ctx.resourceName = name.slice(0, 60);
    } catch {
      /* 查不到或无权访问：只保留页面名，不把错误推给对话 */
    }
    return ctx;
  }
  return {readChatRequest, resolvePageContext};
}
