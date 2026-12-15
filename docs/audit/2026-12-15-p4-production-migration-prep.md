# P4 生产迁移准备（2026-12-15）

> **状态：准备方案，未执行任何生产写操作。** 工作树 `E:\LEMO-rc`，分支 `release/v1.0-rc`，HEAD `16928ab`。
> 本文**不改 schema、不导数据、不连生产、不 push**；只写"迁移怎么做、怎么算做完、还缺谁给什么"。
> 每个数字都标了出处；本文没有的实测数据一律标 **待核实**，不补默认值。
> 边界同 `2026-12-15-prod-readonly-result.md`：**匿名可见 0 行 ≠ 生产真的 0 行**，本批不搬这个结论。

## 0. 一页结论

| 问题 | 结论 | 依据 |
| --- | --- | --- |
| P4 生产层是否就绪 | **未就绪**，三个硬阻塞：身份字段未落库、真实资料未导入、适配记录 0 条（无法判 confirmed 零错误） | §1、§2、§4 |
| 隔离层做到哪了 | 身份映射脚本 8/8 条与预期一致；四态 E2E 4/4；回滚 L1/L2/L3 已演练 | `2026-12-15-p4-identity-mapping.md` §4、`2026-12-15-p4-fit-evidence-sampling.md`、`2026-12-14-v1-rollback-runbook.md` §8.8 |
| 迁移最小改动 | `kits` / `build_models` 各加 3 列（`canonicalId` / `itemNo` / `aliases`）+ 1 个唯一索引；**消费端已就绪，加列即生效，无需改代码** | §1.4（`partfit.ts` 已读三字段） |
| 导入前最大的坑 | 105 档案里有 **4 组跨系列同名（8 条）**，会撞 `kits` 现有的 **`idx_kits_name` UNIQUE** | §1.3、§3.2（实测） |
| confirmed 零错误能不能判 | **不能。** 生产 0 条 → 分母为 0；且服务端对"无实测证据的 confirmed"一律回落 `unverified` | §4 |
| 还缺什么 | 所有者 4 项输入：生产只读/写授权、迁移窗口、真实适配记录来源、商用条款 | §6 |

## 1. 事实基线（全部有出处，不推断）

### 1.1 生产只读核验（2026-12-15，匿名 GET，零写）

| 集合 | 匿名可见条数 | 口径 / 含义 |
| --- | ---: | --- |
| `kits` | **0** | 未加过滤的公开 list |
| `build_models` | **3** | 未加过滤的公开 list；字段 `id/modelId/name/series/category/integrity/updated` 全部 `present=true`、`nonEmpty=3` |
| `mod_parts` | **1** | 脚本显式 `filter=status="published"` 后；标题「菲尼克斯头部改件(用于验证)」、`license=original` |
| `mod_part_kits` | **0** | 公开 list；"父改件已发布 + kit 存在"二次过滤后仍 0 |

- 执行口径：5 次 GET、退出码 0、两次数据摘要 `sha256 4a7b1af2a9918480fd1db04dd3cabd50649ab0bb06142b52c40e6c7a1ae9662e` 完全一致（可复算）。
- **两条不可逾越的证据边界**：
  1. `GET /api/collections`、`GET /api/collections/kits` → **401**，所以**生产 schema 未直读**；"生产没有 `canonicalId/itemNo/aliases`"这一结论来自**仓库侧交叉证据**（§1.2），两者一致但互相不替代。
  2. 本部署对受限集合返回 **200-空**（`reports`/`private_messages`/`user_blocks` 同为 200/0，不存在的集合为 404），所以 `kits=0` 只能是"**匿名可见 0**"，**真实行数待核实**。
- 出处：`2026-12-15-prod-readonly-result.md` §2.1、§2.4、§3。

### 1.2 RC 侧 schema 现状（仓库 = 迁移唯一真相源）

`backend/pb_migrations/` 共 **108** 个迁移，与本任务相关的三张表实际列如下（读迁移文件原文，非记忆）：

| 集合 | 建表迁移 | 现有列 | 现有索引 |
| --- | --- | --- | --- |
| `kits` | `1793600000_create_kits_modparts_shops.js`（读规则 `listRule=""` 公开；写规则在 `1796400000_kits_admin_write.js` 收紧为 `isAdmin`） | `id / legacyId / name(required) / brand / grade(select: HG,MG,RG,PG,MGEX,other) / scale / intro / created / updated` | `idx_kits_name` **UNIQUE**(`name`) `WHERE name != ''`；`idx_kits_legacyId` |
| `build_models` | `1796400001_create_build_models.js` | `id / modelId(required) / name(required) / series / category / difficulty / integrity(select: verified,beta) / estQuickMinutes / partsCount / stepsCount / sourceNote / cover(json) / layout(json) / photo(file) / created / updated` | `idx_build_models_modelId` **UNIQUE**(`modelId`) `WHERE modelId != ''` |
| `mod_part_kits` | `1793600000_*` + 证据列 `1799000001_kit_evidence.js` | `id / partId(required) / kitId(required) / claim / conditions / evidence / verifiedBy / verifiedOn / testedEvidence / testedStatus / created / updated` | `idx_mod_part_kits_part_kit` **UNIQUE**(`partId`,`kitId`)；`idx_mod_part_kits_kitId` |

**`canonicalId` / `itemNo` / `aliases` 在本工作树 `backend/` 下零命中**（对 `backend/` 全目录检索三个词，0 匹配），
与 `2026-12-15-p4-identity-mapping.md` §2 的记载一致：**P3 的三个身份字段尚未落库**。
因此"生产缺这三列"是 **RC 迁移的事实**，而不仅是本次没观测到。

### 1.3 105 档案实数（可复算，来自 `docs/models/batch-*.json`）

| 项 | 值 |
| --- | --- |
| 档案总数 | **105**（batch-1 20 / batch-2 30 / batch-3 50 / batch-4 5） |
| 系列 / 比例 | RG 24、MG 26、HG 50、PG 5；1/144 74、1/100 26、1/60 5 |
| `canonicalId` | 归一后 **105 个互不相同，重复 0** |
| `itemNo` | 归一后 **105 个互不相同，重复 0** |
| `aliases` | 去重后 **306 个别名**；其中 **38 个别名跨 ≥2 个型号共享** |
| `nameZh` | 去重后 **101 个** → **4 组同名、共 8 条**（见 §3.2，这是导入硬阻塞） |
| `publication` / `rights` / `brand` | 全部 `pending` / 全部 `facts-only` / 全部 `BANDAI` |
| 档案侧唯一性兜底 | `src/lib/models/catalog.ts` 在装配时校验 canonicalId 形状、系列/比例一致、`PROFILE_BY_ID` 重复即 `fail` |

> 复算口径：`normalize = NFKC + 小写 + 去空白/标点/符号`，与本仓 `scripts/partfit-identity-audit.mjs` 一致。

### 1.4 消费端已就绪（这点决定了迁移成本，必须写清）

| 位置 | 现状 | 对迁移的含义 |
| --- | --- | --- |
| `src/lib/agent/tools/partfit.ts` | `PartFitKitRow` 已声明 `canonicalId? / itemNo? / aliases`；`parseKit()` 已读 `row.canonicalId`、`row.itemNo`、`row.aliases` 以及 `alias/nameZh/nameEn/nameJa` 兼容键，去重后取前 **12** 个 | **加列即生效，不改代码** |
| `src/lib/agent/tools/partfitPb.ts` | 注释明确"不投影 fields，P3 以后补 canonicalId/aliases 时无需改这里" | 同上 |
| `partfit.ts` 的 `stringList()` | 接受**数组**，或按 `[,，;；、\n]` 切分的**字符串** | `aliases` 若不用 json，用 text + 换行/顿号分隔也能被现有消费端解析（回退方案可行） |
| `src/app/models/[slug]/page.tsx` | 档案页按 `canonicalId` 做 slug | `kits.canonicalId` 与档案对齐后，站内机体可直接链到档案页 |
| `src/lib/schemas.ts` 的 `kitSchema` | **不含**三字段（只有 id/name/brand/grade/scale/intro） | zod 默认 strip：**新列不会自动出现在前端类型里**，要消费必须同步改 `kitSchema` |
| `src/lib/api/admin/content.ts` 的 `KitInput` / `saveKit` | **不含**三字段；`src/features/admin/ContentPanel.tsx` 用的就是它 | **后台「内容」页签当前无法录入/编辑这三个字段**（要可编辑就得改 UI + API，属代码改动） |

> 结论：**"让工具/检索用上新字段"零代码改动；"让后台可维护新字段"需要一次代码改动**（走 §四 11 站 checklist 的 1/3/8/9 站 + 后台表单），
> 后者请与本迁移拆开授权——迁移先上、后台后补，不阻塞 P4 判定。

## 2. 身份字段迁移准备

### 2.1 字段定义（两表同构）

| 集合 | 字段 | 类型 | 约束 / 索引 | 说明 |
| --- | --- | --- | --- | --- |
| `kits`、`build_models` | `canonicalId` | `text`（max 100） | **UNIQUE** `WHERE canonicalId != ''` | 与 105 档案 `canonicalId` 逐字对齐；现存最长 23 字符（`bandai-rg-1-144-2101510`），留余量 |
| 同上 | `itemNo` | `text`（max 40） | 普通索引（**不建唯一**） | 必须是 text：档案 `itemNo` 是 7 位数字字符串，且已有全角先例（隔离库夹具 `２１０１５１０`），靠 NFKC 归一判同键 |
| 同上 | `aliases` | `json`（字符串数组）**首选**；回退 `text` + `\n` 分隔 | **不建索引**（38 个别名跨型号共享，唯一索引必炸） | 回退方案已被现有消费端 `stringList()` 支持（§1.4） |

### 2.2 迁移文件命名与顺序

- 命名规则：`<unix 秒时间戳>_<snake_case>.js`，PocketBase 按文件名顺序应用。现有最大值是 `1799000001_kit_evidence.js`。
- 本批建议两个文件（拆开便于单独回滚、单独验证）：
  - `1799100000_kits_identity_fields.js`
  - `1799100001_build_models_identity_fields.js`
- 两条**必须遵守的 PB 事实**（本仓已踩过，`docs/LESSONS.md` §四）：
  1. **已应用过的迁移改文件不会重跑**（记录在 `_migrations` 表；0.40 无接口改它）。所以模板必须是**幂等 ensure**：`findCollectionByNameOrId` try/catch → `fields.getByName(name)` 判存在 → 才 `fields.add(...)` → `app.save(col)`。
  2. **`collection.indexes.push(...)` 静默无效**：必须 `const list = [...]` 整体赋回 `col.indexes = list` 再 `app.save()`；判据是 `GET /api/collections/<name>` 的 `indexes` 原文，不是迁移文件里写了什么。
- 字段类名以运行时 `backend/pb_data/types.d.ts` 为准；`json` 字段类名是 **`JSONField`（全大写）**，不是 `JsonField`。
  ⚠ **本工作树没有 `backend/pb_data/types.d.ts`**（`pb_data` 被忽略且未生成）→ **待核实**：落地前先在隔离库起一次 `serve` 生成类型文件再核对类名。
- 部署形态：PB 镜像把 `pb_migrations/` **烤进镜像**（不是 bind mount）。新迁移只 `restart` 容器 = **永不应用、字段静默不存在**；
  必须 `docker compose build pocketbase && docker compose up -d pocketbase`，并用 `docker compose exec pocketbase ls /pb/pb_migrations` 确认文件在镜像里。

### 2.3 回填脚本口径（脚本尚未编写，属后续代码改动）

| 步 | 动作 | 判据 / 约束 |
| ---: | --- | --- |
| 1 | 取生产 **只读快照**（kits / build_models 全量匿名公开行 + 必要鉴权行） | 用 `scripts/partfit-pb-snapshot.mjs`（默认不连任何后端，必须显式给 `--pb-url/--token`）；快照落 `snapshots/`，记录 sha256 |
| 2 | 归一化两侧身份键 | `NFKC + 小写 + 去空白/标点/符号`，与 `scripts/partfit-identity-audit.mjs` 同口径 |
| 3 | 按优先级匹配 | `canonicalId`(100) > `itemNo`(80) > `legacyId`(70) > `name/nameZh/nameEn/nameJa`(40/38/36/34) > `aliases`(30)；**只做确定性精确相等**，不做子串/拼音/模糊 |
| 4 | 只回填"唯一命中" | 最高分唯一才写；**最高分并列 >1 记歧义，一律不写**；无命中不写 |
| 5 | 默认 **dry-run** | 输出 `written / skipped-unmatched / skipped-ambiguous / conflict` 四类清单 + 计数 + sha256；`--apply` 必须显式给出 |
| 6 | 写库前置 | **先备份 `pb_data`**（删列不可逆，见 2.4）；逐条 PATCH；**每条写后回读断言**（PB 对不存在字段静默丢弃，不读回等于没验） |
| 7 | 权重口径提醒 | 工具路径的匹配权重是另一套（`partfit.ts` `kitKeys()` 原文：`canonicalId` 40、PB `id` 40、`itemNo`/`legacyId` 30、`name` 20、`name+grade(+scale)` 23–24、`alias` 15），**回填只按审计脚本口径，不要去改工具权重** |

### 2.4 回滚 = 停用 / 删列（两条路，优先停用）

| 方案 | 做法 | 代价 | 何时用 |
| --- | --- | --- | --- |
| **停用（首选）** | 不回填、或回填后把消费端切回旧字段（`partfit.ts` 对缺列 `undefined` 自动退回 `legacyId`/名称匹配 = **加列前行为**） | 零数据损失 | 试运行期、指标不对 |
| 删列（真回滚） | 迁移 `down()` 里 `fields.removeByName(...)` | **PB 删字段会掉列、存量数据不可恢复** | 只在确认废弃时用；**必须先备份 `pb_data` + 导出快照**，并在隔离库演练一次 |
| 索引回滚 | 同一次 `down()` 里把 `indexes` 读成数组、去掉新增唯一索引后整体赋回 | 中 | 与删列同批 |

> 分步顺序建议：**①只加列（不回填）→ ②隔离库验证 → ③生产加列 → ④回填 dry-run → ⑤回填 apply → ⑥抽验**。
> 任何一步不对就停在第 ①/③ 步——**空列本身不影响任何既有行为**，这是最便宜的止损位。

### 2.5 验收判据（每一条都要有数，不许写"已完成"）
| # | 判据 | 通过标准 | 取证方式 |
| ---: | --- | --- | --- |
| A1 | **字段就绪率** | `kits` 行 `canonicalId` 非空率 = **100%**（对"来自 105 档案的 kits"这一子集）；`build_models` 的 3 行允许为空（展示层 ROM，不必然对应档案），但**每行必须有明确标注**（`canonicalId` 为空 = 展示层专属） | 快照统计 + 计数表 |
| A2 | **与档案匹配率** | 凡由档案导入的行，`canonicalId` 精确命中档案 = **100%**；非档案来源的历史行单列"未匹配"清单，**不设百分比门槛**（不许用历史行拉低导入行） | 对账报告（复用 `partfit-identity-audit.mjs` 输出） |
| A3 | **唯一性** | 站内重复身份键 = **0**（`canonicalId` 唯一索引生效；NFKC 归一后 `itemNo` 重复 = 0） | `GET /api/collections/kits` 的 `indexes` 原文 + 对账报告"重复身份键"分支 |
| A4 | **歧义样本清单** | 每条含 `kits.id`、命中候选 `canonicalId` 列表、冲突字段、候选数；**允许数量 >0，但必须逐条裁决后才可继续** | 对账报告"歧义"分支 |
| A5 | **回滚可用性** | 隔离库实测 `down()` 删列成功、`indexes` 回到加列前、消费端不崩（`partfit` 退回旧匹配） | 隔离库一次完整往返 + 截图/JSON |
| A6 | **消费端回归** | `find_part_fits` 在加列前后对同一 `kitId` 返回**同样的四态与证据**（加列不应改变结论）；带 `canonicalId` 的查询能命中 | 隔离库 E2E 复跑（`scripts/p4-isolated-evidence.mjs`） |

### 2.6 迁移骨架（**示意，未运行、未落地**）

> 只是把 §2.2 的三条纪律落成形状，落地前必须：① 用 `backend/pb_data/types.d.ts` 核对字段类名与构造参数；
> ② 在一次性隔离库跑 up→down→up 往返；③ 读回 `GET /api/collections/kits` 断言字段与 `indexes`。

```js
/// <reference path="../pb_data/types.d.ts" />
// 幂等 ensure：已应用过的迁移改文件不会重跑，所以按"缺什么补什么"写。
migrate((app) => {
  const col = app.findCollectionByNameOrId("kits");
  const ensureText = (name, max) => {
    if (!col.fields.getByName(name)) col.fields.add(new TextField({ name, max }));
  };
  ensureText("canonicalId", 100);
  ensureText("itemNo", 40);
  // aliases 首选 json 数组；若 JSONField 不可用，退化为 TextField({ name:"aliases", max: 2000 })
  if (!col.fields.getByName("aliases")) col.fields.add(new JSONField({ name: "aliases" }));

  // ⚠ indexes 必须整体赋回（push 静默无效）
  const list = [];
  for (let i = 0; i < col.indexes.length; i++) list.push(String(col.indexes[i]));
  const want = "CREATE UNIQUE INDEX `idx_kits_canonicalId` ON `kits` (`canonicalId`) WHERE `canonicalId` != ''";
  if (!list.some((s) => s.indexOf("idx_kits_canonicalId") >= 0)) list.push(want);
  if (!list.some((s) => s.indexOf("idx_kits_itemNo") >= 0)) {
    list.push("CREATE INDEX `idx_kits_itemNo` ON `kits` (`itemNo`)");
  }
  col.indexes = list;
  app.save(col);
}, (app) => {
  // 回滚=删列（不可逆，先备份 pb_data）；索引同批回退
  const col = app.findCollectionByNameOrId("kits");
  for (const name of ["canonicalId", "itemNo", "aliases"]) col.fields.removeByName(name);
  const list = [];
  for (let i = 0; i < col.indexes.length; i++) {
    const s = String(col.indexes[i]);
    if (s.indexOf("idx_kits_canonicalId") < 0 && s.indexOf("idx_kits_itemNo") < 0) list.push(s);
  }
  col.indexes = list;
  app.save(col);
});
```

`build_models` 同构（字段名一致，集合名与唯一索引名换成 `idx_build_models_canonicalId`）。

## 3. 真实资料导入准备（105 档案 → `kits`）

### 3.1 映射规则（精确优先，名称仅候选）

| 优先级 | 依据键 | 处理方式 | 是否自动写 |
| ---: | --- | --- | --- |
| 1 | `canonicalId` 精确相等（归一后） | 直接命中，`confidence=exact` | ✅ 自动（dry-run 列清单） |
| 2 | `itemNo` 归一后精确相等 | 命中 → 若同时有多个候选则降级为歧义 | ⚠ 唯一命中才自动 |
| 3 | `legacyId` 归一后相等 | 同上（历史行才有） | ⚠ 唯一命中才自动 |
| 4 | `name` / `nameZh` / `nameEn` / `nameJa` | **只作候选**，必须人工确认 | ❌ 不自动写 |
| 5 | `aliases` | **只作候选**；38 个别名跨 ≥2 型号共享（实测） | ❌ 不自动写 |
| — | `build_models.modelId` | **不作套件身份**，只在独立参考区核对（隔离库实测：1 条因归一撞两个 kit 记歧义） | ❌ 永不 |

### 3.2 导入前校验（清单 + 已实测数据）

| # | 校验项 | 现状（实测） | 结论 |
| ---: | --- | --- | --- |
| B1 | 档案侧重复 `canonicalId` | **0 重复 / 105** | 通过 |
| B2 | 档案侧重复 `itemNo` | **0 重复 / 105** | 通过 |
| B3 | **跨系列同名** | **4 组 / 8 条**：`RX-78-2 高达`（RG `bandai-rg-1-144-2101510` vs PG `bandai-pg-1-60-2530615`）、`独角兽高达`（RG `…-2370362` vs PG `…-2266770`）、`飞翼高达`（RG `…-2558575` vs MG `…-2091971`）、`巴巴托斯高达`（MG `…-2489670` vs HG `…-2314532`） | **硬阻塞（DB 层）**：`kits` 现有 `idx_kits_name` 是 **UNIQUE(name)**，同一 `nameZh` 两条必有一条插入失败。**必须先裁决 name 口径**（带系列/比例后缀，例如「RX-78-2 高达 (RG 1/144)」）或调整索引——**本方案不擅自改口径**。补充：工具侧本身已有 `name+grade(+scale)` 组合键（23–24 权重）可区分同名机体，所以冲突是**数据库唯一索引**问题，不是检索能力问题 |
| B4 | 别名跨型号共享 | **38 个别名**跨 ≥2 型号（如 `元祖高达` 4 个候选、`rx782` 4 个候选） | 别名只作候选，**不建唯一索引**；这也是"只靠简称永远进歧义"的根因（`2026-12-15-p4-identity-mapping.md` §5.3） |
| B5 | 与生产既有 `kits` 行冲突 | **待核实**：匿名可见 0 行，真实行数需只读 token | 拿到快照后重算；若确有历史行，按 §2.3 优先级对账，未命中进 `proposed` 待审 |
| B6 | 字段映射完备性 | 档案字段 → `KitInput`（name/brand/grade/scale/intro）可直接映射；`grade` 需 `SERIES` → `HG/MG/RG/PG` 映射，`scale` 需 `1/144 → 1/144` 字符串 | 需一张显式映射表（`SERIES_SCALE`，档案侧已有 `RG=1/144, MG=1/100, HG=1/144, PG=1/60` 单一映射，**导入侧必须复用同一张表**，不许另写一份） |

### 3.3 导入步骤（离线 → 隔离 → 生产，逐级放行）

| 阶段 | 动作 | 放行条件 |
| ---: | --- | --- |
| S1 离线 | 105 档案 → 建议导入清单（四类分桶：exact / 候选 / 歧义 / 未匹配）+ sha256 | 四类计数与 §3.2 的实测一致 |
| S2 隔离 | 在一次性隔离库跑 §2.2 迁移 + S1 清单导入 + A1–A6 判据 | A1–A6 全绿，且 `p4-isolated-evidence.mjs` E2E 仍 4/4 |
| S3 生产加列 | 只执行迁移（不回填），验证字段与索引就绪 | A5 隔离往返已过；生产 `pb_data` 已备份 |
| S4 生产回填 | dry-run → 人工看四类清单 → `--apply` | 所有者书面授权写操作 + 窗口 |
| S5 生产抽验 | 见 §3.4 | 抽验全对；否则回滚到"停用"（§2.4） |

### 3.4 导入后抽验

| 项 | 口径 |
| --- | --- |
| 抽样量 | 导入行数的 **10% 且 ≥10 条**（105 → 建议 **11 条**），外加 §3.2 B3 的 **8 条同名行全查**（不抽样） |
| 逐条核对 | `canonicalId` / `itemNo` / `name` / `brand` / `grade` / `scale` 与档案**逐字一致**；`aliases` 数组条数一致；`kits.id` 未复用 |
| 行为验证 | 对抽验行各查一次 `/api/lemo/part-fits/query`，返回不得因加列而改变结论（A6） |
| 读规则验证 | 匿名 list 仍可读（读规则未被本次迁移改动）；`build_models` 同理 |
| 留档 | 抽验表 + 快照 sha256 + 执行人/复核人（**复核人 ≠ 执行人**） |

## 4. 适配数据来源说明（**零条记录 ≠ 零错误验收通过**）

### 4.1 事实

- 生产 `mod_part_kits` 匿名可见 **0 行**；且本部署对受限集合返回 200-空，所以连"生产是不是真的没有适配记录"都**待核实**（需只读凭据）。
- RC 迁移 `1799000001_kit_evidence.js` 已把证据列（`claim/conditions/evidence/verifiedBy/verifiedOn/testedEvidence/testedStatus`）落库，
  四态派生在服务端 `backend/pb_hooks/partfit.pb.js` 里，关键一行原文：

  ```js
  // 作者自报肯定适配仍只作为线索。条件与反证必须附出处。
  const status = tested ? r.testedStatus : claim === "confirmed" ? "unverified" : claim;
  ```

  其中 `tested` 需同时满足：`updated` 不早于父改件与机体版本、`testedEvidence` 非空、`verifiedBy` 非空、
  `verifiedOn` 是合法日期且不晚于今天、且不早于 `partUpdated`/`kitUpdated`、且 `testedStatus` 与 `claim` 不冲突。
- 前端 `src/lib/agent/tools/partfit.ts` 同步有"仅线索不得当作兼容"的口径（`unverified` 文案：「仅线索，不得当作兼容」）。

### 4.2 结论（可直接引用）

> **生产 `mod_part_kits` 0 条记录 ≠ 零错误验收通过。**
> 服务端对没有实测四件套的 `confirmed` 一律回落 `unverified`，而 `mod_part_kits` 里**一条记录都没有**时，
> 四态里根本不会出现 `confirmed`——**"confirmed 零错误"门槛的分母为 0，在拿到 ≥1 条真实运营实测记录前无法判定。**
> 现有隔离库证据（8 组夹具四态各至少 1 组、4 条"好证据也会被回落"实证）证明的是**派生规则生效**，
> **不是**生产中确认条目的正确率（见 `2026-12-15-p4-fit-evidence-sampling.md` §1）。

### 4.3 "≥1 条真实运营实测记录"的最低要件

一条记录要被服务端认定为 `confirmed`，必须同时具备（缺一项即回落 `unverified`，等于没拿到证据）：

| 字段 | 要求 |
| --- | --- |
| `partId` / `kitId` | 15 位 PB text-ID，且父行 `mod_parts.status='published'`、`kits` 行存在 |
| `claim` | `confirmed`（或 `conditional` + 条件 / `incompatible` + 反证） |
| `evidence` | 非空（公开证据摘要） |
| `testedStatus` | `confirmed` / `conditional` / `incompatible` |
| `testedEvidence` | **非空**（实测说明，含测量/装配依据） |
| `verifiedBy` | **非空**（核验人） |
| `verifiedOn` | 必须是**严格 `YYYY-MM-DD`**（服务端会重序列化比对，`2026-1-5` 之类直接不认），**不晚于今天**，且 **≥ `part.updated` 与 `kit.updated` 的日期**（版本时序，过期实测会被回落） |
| `conditions` | 当 `claim=conditional` 或 `testedStatus=conditional` 时**必须非空** |

### 4.4 拿到记录后的判定口径

| 判据 | 标准 |
| --- | --- |
| 分母 | `confirmed` 条目数 **≥1**；0 条 → 判"未判定"，不判"通过" |
| 逐条核验 | 每条 `confirmed` 都要能追到实测证据（`testedEvidence` + `verifiedBy` + 日期），**不得以 `claim=confirmed` 冒充** |
| 错误数 | `confirmed` 中"实际不适配/证据不支撑"的条数 = **错误数**；错误数 > 0 → 不通过，逐条列出 |
| 抽样边界 | 条目少时**全查**；多时分层抽样并记录抽样框与置信口径 |

## 5. 复用既有回滚证据（不重做，只引用）

### 5.1 隔离环境已演练的实测耗时（`2026-12-14-v1-rollback-runbook.md` §8.8）

| 层 | 步骤 | 观测要点 | 耗时（隔离等价，**非生产**） |
| --- | --- | --- | ---: |
| **L1** 开关层 | `LEMO_AGENT_ENABLED=false` | `POST /api/agent/chat` → **503**；带伪造 Bearer 仍 503（闸门在鉴权之前）；知识侧 `mode=answer` 不受影响 | **1,854 ms** |
| L1 | `LEMO_KNOWLEDGE_MODE=off`（Agent 保持 true） | `mode=off / enabled=false`；`chat` → **401**（≠503，路由存活）；首页 200 | **2,638 ms** |
| L1 | 恢复 `mode=answer` | 回到 401；`index.reachable=true` | **2,392 ms** |
| L1-secondary | 双库 → 单库 help | `/healthz.secondary=null`；`domain=models` → **400 不静默回落**；主库 `index_version` 不变 | **2,758 ms** |
| **L2** 镜像回退 | `docker tag` 上一版 + 重建容器 | 容器 `.Image` == 上一版 `.Id`；`BUILD_ID` 回退；首页 200 | **3,953 ms** |
| **L3** 索引回滚 | 换挂载卷回上一版索引（不重建索引、不重跑 embedding） | `index_version` 回旧值、docs/chunks 回到 3/10；检索返回同一旧版本号 | **2,636 ms** |

> runbook §8.8.6 的汇总口径是"L1 单次 1.9–2.6 s、secondary 关闭 2.8 s、L2 4.0 s、L3 2.6 s"；
> 本文按 §8.8.3/§8.8.4 的**逐行实测毫秒值**引用（所以 L1 区间写 **1,854–2,758 ms**），两处不矛盾，取舍是"逐行优先"。

### 5.2 口径纪律（不许把隔离耗时当生产耗时）

- 演练用 `docker run` 等价替代生产 `docker compose up -d --no-build --force-recreate`，**不含编排、healthcheck 等待、依赖启动**（§8.7 口径纪律原文）。
- 事故记录/周报只能写「隔离环境机制已演练 + 生产耗时未测」，**不能**写「生产回滚 ≤4s」。

### 5.3 生产演练仍需窗口（未做就是未做）

| 未演练项 | 原因 | 何时补 |
| --- | --- | --- |
| 生产 compose 形态耗时 | 本机无生产 compose 工程 | 目标机发版窗口各测一次 |
| formal 索引（BGE ONNX + 冻结 20/59）回滚 | 本机无权重，formal 启动会拒绝无权重索引 | 目标机首次发版后 24h 内用真实卷快照演练 |
| PB 镜像回退 | 不在 §8 三层范围内 | 按 runbook §3.2 末段单独演练 |
| **schema 回滚（本次新增，删列）** | L1/L2/L3 都**不覆盖数据库 schema** | **本批新增待办**：隔离库先跑一次 §2.2 迁移的 up→down→up 往返（§2.5 A5） |

## 6. 待所有者提供（4 项，缺一项就卡在对应阶段）

| # | 需要的输入 | 用于 | 不给的后果 |
| ---: | --- | --- | --- |
| 1 | **生产只读授权**（窗口 + 普通只读账号 token，**非超管**；或由运维代为核对） | 确认 `kits` 真实行数、核对生产 schema 与迁移一致（补上 401 的缺口）、拿全量快照供 §2.3 对账 | `kits=0` 只能是"匿名可见 0"；§3.2 B5 无法完成；迁移只能盲跑 |
| 2 | **生产写授权 + 迁移窗口**（含备份与回滚责任人） | §3.3 S3/S4（加列、回填） | 迁移只能停在隔离层；P4 生产层永远"未就绪" |
| 3 | **真实适配记录来源**（≥1 条运营实测记录，谁在什么流程里产生、谁核验、存哪个私有位置） | §4 的 `confirmed` 零错误门槛 | 该门槛**无法判定**（分母为 0），P4 只能记"未判定" |
| 4 | **商用条款**（含生成模型 D-01；与 `2026-12-15-commercial-license-checklist.md` 同一口径） | 上线合规前置 | 即便数据层全绿也不得开放（合规优先） |

## 7. 本轮不做的事（硬边界）

1. **不写生产**：不加列、不回填、不改 schema、不导数据、不动 `pb_data`。
2. **不改代码**：迁移文件与回填脚本**本批只出方案，不落地**（落地需单独授权 + PR + CI）。
3. **不重建 RAG / 不换 Embedding / 不重跑索引**：`docs/models` 语料与 175/245 索引本批不碰。
4. **不改 `kits` 的 name 口径**：§3.2 B3 的同名冲突由所有者裁决，本文只报事实与选项。
5. **不把隔离夹具写成生产结论**：8 条 kits 夹具、8 组适配行、4/4 E2E 一律标注"隔离环境"。
6. **不 push、不发版**。

## 8. 待核实清单（汇总，含来源边界）

| # | 待核实项 | 为什么现在核不了 |
| ---: | --- | --- |
| 1 | 生产 `kits` / `mod_part_kits` **真实行数** | 匿名读受限集合返回 200-空；`/api/collections` 401 |
| 2 | 生产 schema 与 RC 迁移**是否一致** | 同上 401；"缺三列"来自仓库交叉证据，不是生产直读 |
| 3 | 生产既有 `kits` 行（若有）的身份键分布 | 需只读快照 |
| 4 | `JSONField` 在本机 PB 0.40.5 的可用性/构造参数 | 本工作树无 `backend/pb_data/types.d.ts`，需先起一次 serve 生成 |
| 5 | `aliases` 最终形态（json 数组 vs text 换行） | 取决于 #4；两种都被现有消费端兼容（§1.4），但迁移写法不同 |
| 6 | 生产 `pb_data` 备份策略与保留期 | 运维口径，需所有者/运维确认 |
| 7 | 真实适配记录的产生流程与责任人 | 需所有者指定 |
| 8 | 商用条款版本与付费凭证 | 需所有者（商务）提供 |

## 9. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-15 | 初版：身份字段迁移方案、105 档案导入准备（含 4 组同名硬阻塞实测）、适配数据来源判定、复用 §8 回滚证据、所有者待办 4 项 |
