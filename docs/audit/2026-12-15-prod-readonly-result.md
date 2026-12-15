# 生产公开数据只读核验结果（2026-12-15）

> **状态：已执行（匿名只读）**。工作树 `E:\LEMO-rc`，分支 `release/v1.0-rc`，基线 `7243046`。
> **只发 GET、无 token、未写任何生产数据、未 push**。本文只记录当次**实际观测到的**公开面，
> 不把空结果写成"零数据"——空的原因分三类（真无行 / 规则过滤 / 无凭据），逐项标明。

## 1. 执行现场

| 项 | 值 |
| --- | --- |
| 执行时间（UTC） | 2026-12-15T05:36:21.044Z（首跑）／2026-12-15T05:37:25.575Z（复跑） |
| 执行时间（本地 +08） | 2026-12-15 13:36:21 ／ 13:37:25 |
| 目标地址 | `https://api.lemo67.com`（https，未加 `--allow-http`） |
| 脚本 | `scripts/prod-readonly-audit.mjs`（工作树内，基线 `7243046`） |
| 只读方式 | 纯匿名 GET；`--token` 未给；脚本唯一网络出口硬编码 `HTTP_METHOD="GET"`，无 method 参数 |
| 超时 | 15s/请求（脚本内置 `AbortSignal.timeout(15_000)`） |
| 请求数 | 5 次 GET（health + 4 集合各 1 页） |
| 退出码 | **0**（两次均为 0） |
| 原始产物 | `%TEMP%\lemo-audit-20261215\audit\{audit.json, audit-rerun.json, run-clean.log}`（临时目录，未入库） |

**只读执行痕迹**（`run-clean.log` 全文，5 行全部是 GET）：

```
[GET] https://api.lemo67.com/api/health page=-
[GET] https://api.lemo67.com/api/collections/kits/records page=1
[GET] https://api.lemo67.com/api/collections/build_models/records page=1
[GET] https://api.lemo67.com/api/collections/mod_parts/records page=1
[GET] https://api.lemo67.com/api/collections/mod_part_kits/records page=1
```

首跑用了 PowerShell 的 `2>` 重定向，node 的 stderr 被包成 `NativeCommandError` 噪声混进日志
（GET 行本身完整）；复跑改 `cmd /c ... 2>` 拿到上面这份干净日志。**没有因此多打请求类方式**，
只是同一脚本再跑一次（合计对外 2×5 次 GET，低频、无并发）。

## 2. 拿到了什么（当次实测）

健康检查：`GET /api/health` → **200**，`{"message":"API is healthy.","code":200,"data":{}}`。

### 2.1 条数（匿名公开面）

| 集合 | 匿名可见条数 | 口径 / 含义 |
| --- | --- | --- |
| `kits` | **0** | 未加过滤的公开 list |
| `build_models` | **3** | 未加过滤的公开 list |
| `mod_parts` | **1** | 脚本显式 `filter=status="published"` 后 |
| `mod_part_kits` | **0** | 公开 list；再按"父改件已发布 + kit 存在"二次过滤后仍 0 |

制品内其它计数：`mod_part_kits_visible=0`、`excluded_non_public_links=0`、`orphan_links=0`。

### 2.2 字段就绪度（`fields.*.present` / `nonEmpty`）

| 集合 | 观测结果 | 判读 |
| --- | --- | --- |
| `kits` | 全部 `present=false` | **不是"缺列证据"**：0 行时任何字段都无法观测（脚本自身 caveat 已写明）。见 §2.4 的仓库证据 |
| `build_models` | `id` / `modelId` / `name` / `series` / `category` / `integrity` / `updated` 全部 `present=true`，`nonEmpty=3` | 字段就绪，3 行全非空 |
| `mod_parts` | `id` / `title` / `status` / `license` / `updated` 全部 `present=true`，`nonEmpty=1` | 字段就绪 |
| `mod_part_kits` | 全部 `present=false` | 0 行，未观测到（不等于 schema 无列） |

`p3Identity`：`ready=false`，`missing=[canonicalId, itemNo, aliases]`。
**该结论按"未观测到"记录**，不按"生产缺列"记录——本项已由另一条独立证据支撑（见 §2.4），
两者一致但来源不同，不互相替代。

### 2.3 四态分布（confirmed / conditional / unverified / incompatible）

**未派生**（`derivation.enabled=false`，`states` 全 0，`raw.claim={}`，`raw.testedStatus={}`）。原因两条，均为硬限制：

1. `mod_part_kits` 公开面 0 行 → 没有可派生的关联行；
2. 脚本无法调用四态端点 `/api/lemo/part-fits/query`（**POST**，本次授权只允许 GET），
   设计上只做"服务端同口径本地复刻"。

→ **四态分布本次无数据，不得写成"全为 unverified"或"分布为零"**。要拿到它需要：可读的关联行 +
允许 POST 的隔离环境复算（隔离演练可做，生产不行）。

### 2.4 仓库侧交叉证据（只读代码，未用于替代观测）

- `backend/pb_migrations/1793600000_create_kits_modparts_shops.js`：kits 建表 `listRule:""`（公开读），
  实际列 = `legacyId / name / brand / grade / scale / intro + created/updated`。
- `backend/pb_migrations/1796400000_kits_admin_write.js`：只改 create/update/delete 为 isAdmin，**读规则不动**。
- 全仓 `pb_migrations`、`pb_hooks`、`src` 中**没有 `canonicalId` / `itemNo` / `aliases`** 的落库或消费代码；
  `docs/audit/2026-12-15-p4-identity-mapping.md` 亦记载"没有 canonicalId、itemNo、aliases——P3 的三个字段尚未落库"。
  → P3 身份字段**未就绪**是 RC 迁移的事实，而不仅是本次没看到。

## 3. 没拿到什么（无 token 的边界，逐项标明）

| 拿不到的东西 | 证据 | 影响 |
| --- | --- | --- |
| 集合 schema（字段、规则） | `GET /api/collections` → **401** `The request requires valid record authorization token.`；`GET /api/collections/kits` → **401**（同一响应） | 无法直接读生产 listRule，因此**无法证实/证伪**生产规则与仓库迁移一致 |
| 真实总行数（含规则过滤掉的） | 本部署对受限集合返回 **200-空**（见下） | `totalItems` 只反映"过规则后可见数"，不是真实行数 |
| `hidden` 改件、他人草稿、作者/文件键 | 故意不抓（脚本脱敏口径） | 公开面之外的私密数据零接触 |
| 四态分布 | 需 POST 端点 | 见 §2.3 |
| kits 是否真的 0 行 | 需要只读凭据或管理员核对 | 见 §4 关键限定 |

**关键限定——本部署的 200-空不能当"零数据"**。实测对照（同一站点、同一匿名身份、均 GET）：

| 集合 | 匿名结果 | 说明 |
| --- | --- | --- |
| `kits` | 200 / totalItems=0 | 本次目标集合 |
| `mod_part_kits` | 200 / totalItems=0 | 本次目标集合 |
| `reports` | 200 / totalItems=0 | 规则要求本人/管理员 → 明显是"规则过滤成空" |
| `private_messages` | 200 / totalItems=0 | 同上 |
| `user_blocks` | 200 / totalItems=0 | 同上 |
| `no_such_collection_xyz` | **404** | 证明"集合存在性"可区分：目标四集合**确实存在** |

即：`kits=0` 有两种可能——(a) 生产真的没有 kits 行；(b) 生产 kits 读规则被改成需鉴权，匿名被过滤成空。
仓库迁移倾向 (a)（读规则公开且从未收紧），但**无凭据就不能把 (a) 写成事实**。
本节结论：**匿名可见 kits=0；真实行数未确认，标"需只读凭据"**。

## 4. 数据是否看起来是生产真实数据

**判断：是生产真实数据，但只是"小样本/验证期"数据，不是成型目录。**

支持证据（按强度排序）：

1. **公开 API 的记录直接驱动生产页面**：`https://lemo67.com/build` 的服务端 HTML 里直接渲染
   `进入工作台：机甲 LM-01` → `href="/build/lm01"`；`GET /build/lm01` → **200**。
   这正是 `build_models` 里 `modelId=lm01, name=机甲 LM-01` 那一行。夹具/占位数据不会同时长在真页面上。
2. **记录内容真实**：3 条 build_models 为 `lm01 机甲 LM-01 / 星空侦察系列 / 高达·机甲 / verified`、
   `lm02 沙漠巡航坦克 Type-7 / 军模复刻线 / 军事 / beta`、
   `lm03 深海侦察潜航 D-9 / 星空侦察系列 / 原创 / beta`；时间戳集中在 `2026-11-25`（真实建库时间）。
3. **域名与健康检查**：`api.lemo67.com` 与 `lemo67.com` 同域生产部署，health 200，页面 200/404 行为正常。
4. **集合存在性可区分**：目标集合 200、不存在集合 404（不是全站兜底 200）。
5. `mod_parts` 唯一一条已发布记录标题为 **"菲尼克斯头部改件(用于验证)"**、`license=original`
   —— 这是**验证用真实生产记录**，进一步说明生产库处于"小样本验证"阶段。

反向证据（不能吹的）：

- `kits` 匿名可见 0、`mod_part_kits` 0、`mod_parts` 仅 1 条 → **目录规模远未成型**；
  本次结果**不能**用于验收 P4 目录体量、四态分布或身份映射覆盖率。
- 生产 `/kits/*` 无根路由（仓库只有 `kits/[kitId]/fits`），与"生产暂无 kits 数据"自洽，但不是证明。

## 5. 可复算与归档

| 项 | 值 |
| --- | --- |
| 数据摘要 `sha256` | `4a7b1af2a9918480fd1db04dd3cabd50649ab0bb06142b52c40e6c7a1ae9662e` |
| 摘要口径 | `sha256(canonicalJson(public rows, keys sorted); UTF-8)`，**不含 capturedAt** |
| 复跑一致性 | 首跑/复跑 `sha256` **完全相同** → 两次抓取期间公开数据未变，摘要可复算 |
| 制品文件 sha256 | 首跑 `9682211545A3434248E674B587AE1581FBD402A8D825609664787B30A35DE080`；复跑 `36CEF3C085E1583071AE515D35E2DA8740B96BEC8644B752526AD9046C50AAA0`（差在 `capturedAt`，预期） |

脱敏：样本只含 id 与公开事实字段（name/modelId/series/category/integrity/title/status/license 等），
未抓 authorId、handle、users 行、文件键、手机号/邮箱。

## 6. 一句话结论

生产公开面本次**只读、匿名、5 次 GET、退出码 0**：`build_models=3`（字段齐全、可复算 sha 稳定、
驱动生产页面）、`mod_parts(已发布)=1`、`kits=0`、`mod_part_kits=0`；
四态分布**未派生**（无关联行 + 只允许 GET）；P3 身份字段（canonicalId/itemNo/aliases）
**按仓库迁移未落库 → 未就绪**；`kits=0` 只能是"匿名可见 0"，**真实行数需只读凭据确认**。

## 7. 未做成 / 需所有者补的

| 缺口 | 原因 | 需要什么 |
| --- | --- | --- |
| 生产真实行数与集合规则核对 | 匿名读 schema 401 | 一个**普通只读**账号 token（非超管），或由所有者/运维在后台核对 |
| 四态分布 | 只允许 GET，端点是 POST | 隔离环境同口径复算（不在生产做） |
| kits 0 的定性 | 200-空不可区分 | 同上只读 token |
| 资源水位 | 与数据核验无关 | 见 `2026-12-15-prod-availability-sample.md` §"未执行" |
