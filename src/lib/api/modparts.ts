/**
 * 改件索引域（M0-a，PLAN v2 §5）—— kits / mod_parts / mod_part_kits / shops
 * 四集合的读路径（迁移 1793600000）。orgs.ts 同款模式：远程优先、mock 离线回落
 * （demoLocal 门控，生产查询失败给空目录诚实展示）。前端零写入（写规则仅超管，
 * M0 数据由运营手工灌入；上传与录入界面在 M1）。
 *
 * 为什么一次拉全目录（getModPartCatalog）而不是按筛选条件打服务端 filter：
 *   M0 量级 = 几十改件 × 几十机体，全量读端 join 一次搞定；引入 filter `in` 语法
 *   面要为「批量 OR 存在性查询单独验语法」付闸门成本（LESSONS §四），不划算。
 * 为什么 mod_parts 不做 withId（legacyId→id 映射）：
 *   mod_part_kits 以 **PB id** 为连接键——改写 id 会断 join。M0 数据是真实灌入行、
 *   无 mock 历史债，教义豁免（头注留痕，mock 的 mp1/k1 与 PB id 天然不撞）。
 * hidden 位由服务端 list 规则拦（游客拿不到），读路径不再二次过滤。
 */
import { mockKits, mockModParts, mockShops } from "../mock";
import { kitSchema, modPartRowSchema, parseRow, parseRows, shopSchema } from "../schemas";
import type { DesignerShop, Kit, ModPart } from "../types";
import { demoLocal, derivePhotoList, listRows, mockReturn, remoteBoot, result } from "./core";
import type { Row } from "./core";

export interface ModPartCatalog {
  kits: Kit[];
  parts: ModPart[];
  shops: DesignerShop[];
}

const EMPTY_CATALOG: ModPartCatalog = { kits: [], parts: [], shops: [] };

export async function getModPartCatalog(): Promise<ModPartCatalog> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const [kitRows, partRows, linkRows, shopRows, userRows] = await Promise.all([
        listRows("kits", "", "created"),
        // 显式只要已发布行：M1-b 起 mod_parts 多了 draft（设计师本人草稿）与
        // 放宽后的 listRule（authorId = @request.auth.id 分支）。RSC 侧 pb() 是匿名
        // 客户端、规则本就会拦，但读路径写死口径 = 不依赖"谁在问"，浏览器端带会话
        // 的调用也不会把草稿混进预拼装改件库。
        listRows("mod_parts", 'status="published"', "-created"),
        listRows("mod_part_kits", "", "created"),
        listRows("shops", "", "created"),
        // 作者富化（name/handle/official）：users 公开面游客可读（§八.27 探针口径）
        listRows("users", "", "created"),
      ]);
      const kits = parseRows(kitSchema, kitRows);
      const shops = parseRows(shopSchema, shopRows);

      const kitIdsByPart = new Map<string, string[]>();
      for (const r of linkRows) {
        const partId = typeof r.partId === "string" ? r.partId : "";
        const kitId = typeof r.kitId === "string" ? r.kitId : "";
        if (!partId || !kitId) continue;
        const arr = kitIdsByPart.get(partId);
        if (arr) arr.push(kitId);
        else kitIdsByPart.set(partId, [kitId]);
      }
      const authorById = new Map<string, Row>();
      for (const u of userRows) authorById.set(String(u.id), u);

      const parts: ModPart[] = [];
      for (const raw of partRows) {
        const p = parseRow(modPartRowSchema, raw);
        if (!p) continue;
        const author = authorById.get(p.authorId);
        parts.push({
          id: String(raw.id),
          authorId: p.authorId,
          title: p.title,
          intro: p.intro,
          category: p.category,
          license: p.license,
          status: p.status,
          glbKey: p.glbKey,
          created: p.created,
          kitIds: kitIdsByPart.get(String(raw.id)) ?? [],
          // 效果图三档从原始行派生（getURL 要 collectionId/id，zod 后拿不到）；
          // 列表卡吃 url、详情大图 urlLg、灯箱 urlFull（三档口径同 posts）
          effectPhotos: derivePhotoList(raw, "effectPhotos"),
          authorName: author ? String(author.name ?? "") : undefined,
          authorHandle: author ? String(author.handle ?? "") : undefined,
          authorOfficial: author ? Boolean(author.official) : undefined,
        });
      }
      return result({ kits, parts, shops }, remote);
    } catch {
      // 批次8 教义：生产查询失败 → 空目录（诚实）；本地演示落到 mock 回落
      if (!demoLocal()) return EMPTY_CATALOG;
    }
  }
  return mockReturn({ kits: mockKits, parts: mockModParts, shops: mockShops });
}
