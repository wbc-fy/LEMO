# P4 身份映射：隔离库实测（2026-12-15）

> **数据来源：本机隔离 PocketBase（一次性临时数据目录），不是生产，也不是生产快照。**
> 本文的 matched / unmatched / ambiguous 全部是「8 条夹具 kits × 105 条 P3 档案」的对账结果，
> 只证明**映射口径与脚本行为可执行、可复现**，**不代表生产真实匹配数量**。
> 生产只读快照仍需所有者提供（见 §7）。

## 1. 这次到底证明了什么

| 问题 | 本次回答 | 依据 |
| --- | --- | --- |
| 审计脚本能在「真实结构」的 kits 行上跑通吗 | 能，8/8 条按预期归档（6 匹配 / 1 未匹配 / 1 歧义） | §4 逐条表 |
| 身份键优先级（canonicalId > itemNo/legacyId > 名称 > 别名）真的生效吗 | 生效：itemNo 依据 4 条、name 依据 2 条；全角编号靠 NFKC 归一才同键 | §4 k1/k6 |
| 别名跨型号共享会怎样 | 进「歧义」，4 个候选并列，不自动取第一个 | §4 k7 |
| 站内身份键重复会被发现吗 | 会，脚本单列「站内机体身份键重复」 | §5 |
| build_models.modelId 能被当成套件身份吗 | 不能，只在独立参考区核对；本次 1 条因归一后撞两个 kit 记歧义 | §6 |
| 生产真实匹配率是多少 | **不知道，本文不给** | §7 |

## 2. 环境与数据来源（非生产）

| 项 | 值 |
| --- | --- |
| PocketBase | `E:\LEMO\backend\pocketbase.exe` 0.40.5 |
| 数据库 | `%TEMP%\lemo-p4-evidence`（一次性临时目录，跑完可整目录删除） |
| 迁移 | 本工作树 `backend/pb_migrations`（RC 分支，含 `1799000001_kit_evidence`） |
| 钩子 | 本工作树 `backend/pb_hooks`（含 `partfit.pb.js` 的 `/api/lemo/part-fits/query`） |
| 监听 | `0.0.0.0:8090`（仅本次本机验证需要被容器访问；用完即停，数据目录里只有夹具） |
| kits 行数 | 8（合成夹具，身份值取自 `docs/models/batch-*.json` 的真实字段） |
| 档案行数 | 105（`batch-1` 20 / `batch-2` 30 / `batch-3` 50 / `batch-4` 5） |

**kits 表在 RC 迁移下的真实字段**（`GET /api/collections/kits` 实测）：
`id / legacyId / name / brand / grade(select: HG,MG,RG,PG,MGEX,other) / scale / intro / created / updated`。
**没有** `canonicalId`、`itemNo`、`aliases`——P3 的这三个字段尚未落库，
因此本次对账实际只用了 `legacyId`（→itemNo 依据）和 `name`（→name 依据）两类身份键。
这是审计结论的硬边界，不能写成「已完成 canonicalId 级对齐」。

## 3. 复现命令

```sh
# ① 起隔离库（一次性目录；用完删目录即可）
backend/pocketbase.exe superuser upsert p4audit@local.test '<本机临时口令>' --dir %TEMP%\lemo-p4-evidence
backend/pocketbase.exe serve --dir %TEMP%\lemo-p4-evidence \
  --migrationsDir backend/pb_migrations --hooksDir backend/pb_hooks --http 0.0.0.0:8090

# ② 取超管 token（只在命令行内传给脚本，不落盘）
curl -s -X POST http://127.0.0.1:8090/api/collections/_superusers/auth-with-password \
  -H 'Content-Type: application/json' \
  -d '{"identity":"p4audit@local.test","password":"<临时口令>"}'

# ③ 播种 8 条 kits + 2 条 build_models 夹具（脚本只允许回环地址，指生产会直接拒绝）
node scripts/p4-isolated-evidence.mjs seed --pb-url http://127.0.0.1:8090 --token <token>

# ④ 导出 kits/build_models 身份快照
node scripts/p4-isolated-evidence.mjs dump-kits --pb-url http://127.0.0.1:8090 --token <token> \
  --out %TEMP%\lemo-p4-kits.json

# ⑤ 对账（快照 + 四批档案一起喂给审计脚本）
node scripts/partfit-identity-audit.mjs \
  --snapshot %TEMP%\lemo-p4-kits.json \
  --snapshot docs/models/batch-1.json --snapshot docs/models/batch-2.json \
  --snapshot docs/models/batch-3.json --snapshot docs/models/batch-4.json --json
```

本次实际快照哈希（`--json` 输出里的 `sha256_16`，可用于事后核对是不是同一份数据）：

| 快照 | sha256:16 |
| --- | --- |
| `%TEMP%\lemo-p4-kits.json` | `cb65ee9c09ffe252` |
| `docs/models/batch-1.json` | `208d6b000c938039` |
| `docs/models/batch-2.json` | `f24058e521eda400` |
| `docs/models/batch-3.json` | `fe5bad0cfd53ce07` |
| `docs/models/batch-4.json` | `26028fe8e12721c6` |

> 夹具快照的哈希会随 kits 行的 `id`（PB 随机 15 位）变化；重跑 `seed` 时若是新建库，
> 哈希会不同——比对时应以「同一份快照文件」为准，不要拿两次不同库的哈希对等。

## 4. 匹配口径与逐条结果

口径（与 `scripts/partfit-identity-audit.mjs` 一致，本文未放宽任何一条）：

- 两侧身份键：`canonicalId`(100) > `itemNo`(80) > `legacyId`(70) > `name`/`nameZh`/`nameEn`/`nameJa`(40/38/36/34) > `aliases`(30)；
- 键归一化 = NFKC + 小写 + 去掉空白/标点/符号；
- **只做确定性精确相等**，不做子串/拼音/模糊同义；
- 匹配分 = 两侧权重之和，最高分唯一才记「匹配」，最高分并列 >1 记「歧义」；
- **不把 `build_models.modelId` 当套件身份**。

| # | kits 行（隔离库夹具） | 身份键 | 预期 | 实际 | 与预期一致 |
| --- | --- | --- | --- | --- | --- |
| k1 | id `aokrqpcb907wudo` · RX-78-2 高达 · RG · 1/144 | legacyId `2101510` | `bandai-rg-1-144-2101510`（itemNo） | 同左 | ✅ |
| k2 | id `atfkllmedo68tat` · 夏亚专用扎古 · RG · 1/144 | legacyId `2111406` | `bandai-rg-1-144-2111406`（itemNo） | 同左 | ✅ |
| k3 | id `kfg8ygjd2bzzokr` · 量产型扎古 · RG · 1/144 | legacyId `2137102` | `bandai-rg-1-144-2137102`（itemNo） | 同左 | ✅ |
| k4 | id `bzw451ngx3tdkw9` · 红扎古 · RG · 1/144 | name = 档案唯一别名 | `bandai-rg-1-144-2111406`（name） | 同左 | ✅ |
| k5 | id `ushjr9961srynum` · Aile Strike Gundam · RG · 1/144 | name = `nameEn` | `bandai-rg-1-144-2125946`（name） | 同左 | ✅ |
| k6 | id `b1o6x5dp772wuxz` · RX-78-2 高达（全角编号） · RG · 1/144 | legacyId `２１０１５１０`（全角） | NFKC 归一后同 `2101510`（itemNo） | 同左 | ✅ |
| k7 | id `5cujby0zer98v6l` · 元祖高达 · RG · 1/144 | name = 4 个档案共享的别名 | 歧义（4 候选） | 歧义 4 候选 | ✅ |
| k8 | id `46qvn15zpcbaqjp` · 量产型吉姆（站点虚构夹具） · HG · 1/144 | legacyId `9999999` | 未匹配 | 未匹配 | ✅ |

**统计（脚本原始输出）：**

| 分组 | 数量 | 明细 |
| --- | --- | --- |
| 匹配 | **6** | 4 条依据 `itemNo`（含 k6 归一后同键）、2 条依据 `name` |
| 未匹配 kits | **1** | k8 虚构机体（刻意造的不存在项） |
| 未匹配 models | **98** | 105 − 7 个被指向的档案；见 §5 判读 |
| 歧义 | **2** | k7 多候选 1 条 + kits 身份键重复 1 条 |
| 重复身份键 | models **0** / kits **1** | kits 重复项 = `2101510` |
| build_models 参考区 | 命中 **0** / 未命中 **4** / 歧义 **1** | 见 §6 |

## 5. 怎么读这几个数字（别读成质量问题）

1. **未匹配 models 98 条不是档案缺陷**：抽样框只有 8 条 kits，档案有 105 条，
   绝大多数档案本来就没有对应的站内机体。这个数字反映的是**抽样框大小**，不是档案质量。
   审计脚本按设计把「没有站点机体指向的 model」和「站内机体找不到档案」分开计数，这里正是前者为主。
2. **歧义里的第 2 条是刻意造的**：k1 与 k6 归一后同为 `2101510`，
   用来验证脚本的「站内机体身份键重复」分支确实会报出来。
   它同时说明一个真实风险：**同一商品编号若既有半角又有全角写法，站内会出现两个同键机体**，
   上线前应把这类重复清掉（或补 `canonicalId` 做唯一约束）。
3. **k7 的歧义是档案侧的真实结构问题**：`元祖高达` 这个别名同时登记在 4 个档案上
   （`bandai-rg-1-144-2101510`、`bandai-rg-1-144-2700762`、`bandai-mg-1-100-2210344`、`bandai-pg-1-60-2530615`）。
   只要站内机体只有这种简称、没有 itemNo/canonicalId，就永远无法唯一归一。
   **这是 P3 档案别名策略需要所有者裁决的点**，不是脚本能猜的。
4. **本次没有任何一条靠 `canonicalId` 命中**：kits 表还没有这一列。等 P3 迁移把
   `canonicalId/itemNo/aliases` 落库后，同样 8 条夹具的 `basis` 分布会变，必须重跑。

## 6. build_models 参考区（只做核对，不当套件身份）

隔离库 `build_models` 共 5 行（3 行来自 RC 迁移的演示种子 `lm01/lm02/lm03`，2 行是本次夹具）：

- 命中 0：夹具 `2101510` 归一后同时撞上 k1 与 k6 两个 kit → 记**歧义**（正确行为，不取第一个）；
- 未命中 4：`lm01/lm02/lm03` 与 `unknown-display-0001` 没有同键 kit；
- 结论：`modelId` 只能回答「这个展示层资源指向哪个站内机体」，不能回写 `mod_part_kits`。

## 7. 未覆盖项（必须由所有者补的）

| # | 未覆盖 | 为什么现在做不了 | 需要谁 |
| --- | --- | --- | --- |
| 1 | **生产只读快照** | 本次零费用、不连接生产；仓库与环境里没有生产 `PARTFIT_PB_URL` / 只读 token | 所有者提供只读凭据 |
| 2 | **生产真实匹配/未匹配数量** | 同 1；本文数字全部来自隔离库夹具，**不得**引用为生产结论 | 所有者 |
| 3 | `canonicalId/itemNo/aliases` 落库 | RC 的 kits 迁移还没有这三列 | P3 迁移负责人 |
| 4 | 档案侧别名冲突裁决（如 `元祖高达`） | 属档案口径决策，脚本不能代猜 | 档案所有者 |
| 5 | 生产 kits 规模与全量对账 | 需要生产快照；本次 8 条不构成规模证据 | 所有者 + 运维 |
| 6 | 归一后撞键的真实存量 | 需要全量 kits 才能统计 | 同上 |

拿到生产快照后的执行顺序（与 `docs/audit/2026-12-14-p4-identity-audit.md` §7 清单一致）：

```sh
# 生产只读快照（显式给地址；脚本默认不连任何后端）
node scripts/partfit-pb-snapshot.mjs --pb-url "$PARTFIT_PB_URL" --token "$PARTFIT_PB_TOKEN" \
  --out snapshots/p4-pb-<日期>.json
# 摊平 data 后与四批档案一起对账（不要伪造 models 字段；缺失时脚本会显式告警）
node -e "const s=require('./snapshots/p4-pb-<日期>.json');require('fs').writeFileSync('./snapshots/p4-kits.json',JSON.stringify(s.data))"
node scripts/partfit-identity-audit.mjs --snapshot ./snapshots/p4-kits.json \
  --snapshot docs/models/batch-1.json --snapshot docs/models/batch-2.json \
  --snapshot docs/models/batch-3.json --snapshot docs/models/batch-4.json
```

## 8. 本次结论（可直接引用的句子）

- 「P4 身份映射审计脚本已在隔离库上用 8 条真实结构的 kits 行跑通，命中/未命中/歧义三组输出与预期逐条一致；
  该结果证明口径可执行，**不是生产匹配率**。」
- 「RC 的 kits 表尚无 `canonicalId/itemNo/aliases`，当前最多只能做 `legacyId` + 名称级归一；
  canonicalId 级对齐要等 P3 迁移落库。」
- 「档案别名跨型号共享（`元祖高达` 4 个候选）会让仅有简称的站内机体永远进歧义，需要所有者裁决别名策略。」
- 「生产只读快照、真实匹配率、归一后撞键存量三项仍未覆盖，需所有者提供只读凭据后按 §7 执行。」
