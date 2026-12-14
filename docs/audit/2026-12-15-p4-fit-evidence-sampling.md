# P4 适配证据抽验：隔离库实测（2026-12-15）

> **数据来源：本机隔离 PocketBase（一次性临时目录）里构造的 8 组适配行，不是生产数据、不是生产抽验。**
> 本文证明的是**服务端四态派生与「证据不足就回落」的规则在真实路由上确实生效**，
> 以及逐组取证的方法可复跑；**不能**作为「生产 confirmed 零错误」的验收结论。
> 生产抽验仍需所有者提供只读快照后按 `docs/audit/2026-12-14-p4-fit-evidence-sampling.md` §6 执行。

## 1. 这次证明了什么（与生产抽验的区别）

| 问题 | 本次回答 | 生产抽验 |
| --- | --- | --- |
| 四态能不能全部落到真实路由输出上 | 能，confirmed/conditional/unverified/incompatible 各至少 1 组 | 需按快照分层抽样 |
| 作者自报能不能冒充「已确认」 | 不能：无证据/无实测四件套一律回落 `unverified` | 同规则 |
| 过期实测会不会被继续展示成 confirmed | 不会：改件版本晚于实测即回落 | 同规则 |
| 生产里 confirmed 条目是否真的零错误 | **未验证**（无生产快照、无实测证据） | 逐条人工核验 |

## 2. 环境与复现命令

| 项 | 值 |
| --- | --- |
| PocketBase | 0.40.5，数据目录 `%TEMP%\lemo-p4-evidence`（一次性） |
| 路由 | `backend/pb_hooks/partfit.pb.js` → `POST /api/lemo/part-fits/query` |
| 钩子/迁移 | 本工作树 `backend/pb_hooks` + `backend/pb_migrations`（RC 分支） |
| 夹具 | 3 个已发布改件（带 1×1 PNG，满足「已发布作品必须有图」的 INSERT 触发器）+ 8 条 `mod_part_kits` 行 |
| 机体 | 复用 `docs/audit/2026-12-15-p4-identity-mapping.md` 的 8 条 kits 夹具 |

```sh
# 播种（含 8 条适配行；脚本只接受回环地址）
node scripts/p4-isolated-evidence.mjs seed --pb-url http://127.0.0.1:8090 --token <token>

# 逐组取证（脚本对每组调一次 /api/lemo/part-fits/query，并额外按 partId 查一次多行形态）
node scripts/p4-isolated-evidence.mjs query-fits --pb-url http://127.0.0.1:8090 --token <token> \
  --out %TEMP%\lemo-p4-fits.json

# 等价的单条手工请求
curl -s -X POST http://127.0.0.1:8090/api/lemo/part-fits/query \
  -H 'Content-Type: application/json' -d '{"kitId":"<15位机体id>"}'
```

本次实测汇总：**8 组全部与预期一致（8/8）**，四态分布
`confirmed 1 / conditional 1 / unverified 5 / incompatible 1`。

## 3. 逐组取证表（隔离库实测）

字段来源即路由返回的公开证据面：`status`（服务端派生，唯一真相源）、`claim`（作者自报）、
`test`（运营实测 `by/date/evidence`）、`conditions`。`evidence` 列是夹具里写的占位 URL，
**不是真实证据**，仅用于证明「有出处」这一分支会通过。

| # | 机体 | status | claim | test | conditions | 判定依据（`partfit.pb.js` 分支） |
| --- | --- | --- | --- | --- | --- | --- |
| f1 | RX-78-2 高达 | **confirmed** | confirmed | `ops-p4 / 2026-12-14 / …/tested/f1` | — | 实测四件套齐全 + 行版本不早于改动版本 + 无 conditions → `tested=true` |
| f2 | 夏亚专用扎古 | **conditional** | conditional | `ops-p4 / 2026-12-14 / …/tested/f2` | 需先打磨肩甲内侧接口 0.5mm | `testedStatus=conditional` 且 conditions 非空 → 实测成立，按条件展示 |
| f3 | 量产型扎古 | **unverified** | unverified | null | — | 作者自报 confirmed 但 `evidence` 为空 → claim 先降级为 unverified |
| f4 | 红扎古 | **incompatible** | incompatible | null | — | 作者自报 incompatible **且** 有 evidence → 反证成立 |
| f5 | Aile Strike Gundam | **unverified** | confirmed | null | — | 四件套原本齐全，但改件在实测之后又改了一版 → `current=false`，实测失效 |
| f6 | RX-78-2 高达（全角编号） | **unverified** | confirmed | null | 需扩孔 | 实测标 confirmed 却带 conditions（自相矛盾）→ 不算实测 |
| f7 | 元祖高达 | **unverified** | unverified | null | — | 自报 conditional 但没写 conditions → 条件分支不成立，claim 也降级 |
| f8 | 量产型吉姆（站点虚构夹具） | **unverified** | confirmed | null | — | 实测日期在未来（2026-12-17）→ 日期区间校验失败 |

> 判定依据全部取自 `backend/pb_hooks/partfit.pb.js` 现有的 `tested` / `status` 表达式，
> 本次没有为跑通夹具改动任何业务逻辑。

## 4. 四条「好证据也会被回落」的实证（本次最有价值的部分）

服务端不是「字段非空就算实测」，下面四条各自触发一条失败条件，且**都回落到了 `unverified`**：

| # | 触发条件 | 代码依据 | 输出 |
| --- | --- | --- | --- |
| f5 | 实测早于改件版本变更 | `current = l.updated >= p.updated && l.updated >= k.updated` | unverified（claim 仍显示 confirmed） |
| f6 | 实测标 confirmed 但带 conditions | `testedStatus === "confirmed" && !conditions` | unverified |
| f8 | 实测日期在未来 | `verifiedOn <= today` 且日期必须恰为 `YYYY-MM-DD` | unverified |
| f3/f7 | 自报缺 evidence / conditional 缺 conditions | `claim` 归一化分支 | unverified，且 claim 本身降级 |

这正是发布门槛要的行为：**`status` 只有一条路能到 `confirmed`，且必须同时满足
「有出处 + 有实测人 + 日期合法且不早于版本 + 无冲突条件」。**

## 5. 多行形态（按 partId 查）

对改件 `pA`（`4bszbf2ran4dc2j`）按 `partId` 查询，返回 4 行、`hasMore=false`：

| kitId | 机体 | status | claim | test |
| --- | --- | --- | --- | --- |
| `aokrqpcb907wudo` | RX-78-2 高达 | confirmed | confirmed | 有 |
| `atfkllmedo68tat` | 夏亚专用扎古 | conditional | conditional | 有 |
| `bzw451ngx3tdkw9` | 红扎古 | incompatible | incompatible | 无 |
| `kfg8ygjd2bzzokr` | 量产型扎古 | unverified | unverified | 无 |

顺序 = `ORDER BY l.partId,l.kitId`（稳定，可复算），与路由 SQL 一致；每页 50 条、
`hasMore` 由 `LIMIT 51` 判定。

## 6. 判读边界（别越读）

1. **这 8 组是刻意构造的覆盖样本，不是随机抽样**：本文没有抽样比例、没有覆盖率概念，
   不能写「confirmed 抽样 100% 通过」。
2. **夹具里的 evidence 是 `example.com` 占位**：证明的是「有出处就能过」，**不是**「证据真实」。
   真实证据是否成立必须人工核验，脚本不能代判。
3. **生产 confirmed 条目是否零错误 = 未验证**。这需要生产只读快照 + 运营实测记录 + 可公开查证的出处。
4. **不构成性能或数据规模证据**：8 行数据无法反映生产表规模下的分页/索引表现。

## 7. 生产侧待办（与 2026-12-14 文档的执行清单合并）

- [ ] 所有者提供生产只读快照（`scripts/partfit-pb-snapshot.mjs`）与最小权限凭据；记录站点 HEAD/镜像 tag、PB 迁移版本、导出时间。
- [ ] 对快照里每个 `mod_parts.id` 调 `/api/lemo/part-fits/query` 建立适配行抽样框（`partId:kitId` 去重、记录失败数）。
- [ ] 按 `docs/audit/2026-12-14-p4-fit-evidence-sampling.md` §2 分层：`confirmed` 全量、`conditional` 20%、`unverified` 10%、`incompatible` 建议全量。
- [ ] 每条记录「成立 / 不成立 / 无法核验」+ 复核人 + 时间；不成立项回查服务端派生逻辑。
- [ ] 特别复核本次已证实的四类回落边界在生产数据里是否被正确执行（版本变更后是否真有历史条目被降级）。
- [ ] 归档快照哈希与抽样列表；公开仓库只提交脱敏结论。

## 8. 本次结论（可直接引用的句子）

- 「P4 适配查询路由 `POST /api/lemo/part-fits/query` 已在隔离库上用 8 组夹具完成四态取证，
  8/8 与预期一致；四态覆盖 confirmed 1 / conditional 1 / unverified 5 / incompatible 1。」
- 「证据不足、实测早于版本变更、实测与条件自相矛盾、实测日期在未来这四类情况**都会被回落为 unverified**，
  作者自报无法冒充已确认。」
- 「以上是规则实证，**不是生产抽验**；生产 confirmed 零错误结论仍未取得，需所有者提供只读快照后执行。」
