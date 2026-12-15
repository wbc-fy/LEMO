# P4 身份映射审计（2026-12-14）

> 状态：审计脚本已就绪并完成离线自测；**真实快照尚未取得，本文不包含任何真实匹配数量**。
> 本文只记录用法、字段口径、当前不能运行真实快照的原因，以及拿到快照后必须逐项核对的清单。
>
> **2026-12-15 补充**：已在隔离库上用 8 条真实结构的 kits 行跑通对账（6 匹配 / 1 未匹配 / 1 歧义，
> 另有 1 条站内身份键重复），见 [隔离库实测](2026-12-15-p4-identity-mapping.md)。
> 该结果证明口径可执行，**不是生产匹配率**。

## 1. 目的与边界

P4 改件适配依赖两类身份对齐：

1. 站内 `kits`（公开机体目录）里的某一行，对应 P3 模型档案（`models`）里的哪一款产品；
2. 站内 `build_models`（3D 预拼装展示层 CMS）的 `modelId` 只是**展示层资源键**，可用于参考核对，
   **不能当成套件 ID**（见 `docs/audit/2026-12-13-p4-part-fits.md`「审计与边界」）。

脚本只做**确定性身份归一**：canonicalId → itemNo/legacyId → 名称 → 别名，按 NFKC + 小写 +
去空白/标点后的精确相等匹配。不做拼音、不做模糊同义词、不猜、不引入模型判断。
同分多候选一律进「歧义」组，交给人工复核。

**只读、离线**：不连接任何后端、不访问网络、不写库、不写文件；只读 `--snapshot` 指定的本地 JSON。

## 2. 脚本与用法

脚本：`scripts/partfit-identity-audit.mjs`

```sh
# 查看用法
node scripts/partfit-identity-audit.mjs --help

# 默认读取（P3 档案合入后应存在）
node scripts/partfit-identity-audit.mjs
# 等价于依次读 docs/models/batch-1.json … batch-4.json

# 指定一个或多个本地快照（可重复 --snapshot）
node scripts/partfit-identity-audit.mjs \
  --snapshot ./snapshots/kits-build_models.json \
  --snapshot ./snapshots/models-batch-1.json \
  --snapshot ./snapshots/models-batch-2.json

# 机器可读输出（便于归档与二次比对）
node scripts/partfit-identity-audit.mjs --snapshot ./snapshots/p4-identity.json --json > p4-identity-audit.json
```

退出码：`0` 成功完成对账；`2` 参数/文件/JSON 错误（包括默认快照不存在）。
默认快照不存在时脚本**明确报错退出**，不会伪造空结果或零匹配。

## 2.1 真实 PB 只读快照（scripts/partfit-pb-snapshot.mjs）

身份对账与证据抽验都需要一份**可归档、可复算**的生产公开数据快照。快照脚本：`scripts/partfit-pb-snapshot.mjs`。

```sh
# 生产只读快照（必须显式给 --pb-url；默认不连接任何后端）
node scripts/partfit-pb-snapshot.mjs \
  --pb-url "$PARTFIT_PB_URL" \
  --token "$PARTFIT_PB_TOKEN" \
  --out snapshots/p4-pb-20261214.json

# 机器可读 JSON 直接到 stdout（不写文件）
node scripts/partfit-pb-snapshot.mjs --pb-url "$PARTFIT_PB_URL" > p4-pb-20261214.json
```

- **默认不连接**：缺 `--pb-url`（或环境 `PARTFIT_PB_URL`）立即退出码 `2`，不会回落到 localhost 或任何内置地址。
- **只读**：源码只用 `GET`，不写库、不执行 SQL、不发写请求。
- **字段口径**：`kits` 取 `id/name/grade/scale/brand/legacyId/canonicalId/itemNo/aliases`；`mod_parts` 取 `id/title/status`。`kits` 的 P3 字段尚未落库时按空值输出（不请求不存在的列，避免 400）。
- **发布范围**：默认 `--parts published` 只拉已发布改件；`--parts all` 需要 token 具备读权限，快照会记录 `source.partStatusFilter`。
- **凭据不落盘**：token 只进 `Authorization` 头，不写入 URL、快照或错误信息；输出只记录 `tokenUsed: true/false`。
- **sha256**：`sha256 = sha256(JSON.stringify(data))`（UTF-8），`data` 为 `{kits, mod_parts}`；重跑同一数据可复算。

输出形状：

```json
{
  "schema": "lemo.partfit.pb-snapshot/1",
  "capturedAt": "2026-12-14T...Z",
  "source": { "pbUrl": "https://pb.example.com", "tokenUsed": true, "partStatusFilter": "published" },
  "counts": { "kits": 0, "mod_parts": 0 },
  "sha256": "<64 hex>",
  "data": { "kits": [], "mod_parts": [] }
}
```

与本文对账脚本衔接：对账脚本读顶层 `{kits, build_models, models}`，因此需先把 `data` 摊平后再喂给它（不伪造字段，`models` 缺失时脚本会显式警告）：

```sh
node -e "const s=require('./snapshots/p4-pb-20261214.json');require('fs').writeFileSync('./snapshots/p4-kits.json',JSON.stringify(s.data))"
node scripts/partfit-identity-audit.mjs --snapshot ./snapshots/p4-kits.json --json
```

> 快照只代表导出时的公开数据；不能替代生产抽验，也不得把夹具快照当真实数据写入审计结论。

## 3. 快照字段口径

快照顶层为对象（也接受只含 `models` 数组的裸数组）：

```json
{ "kits": [], "build_models": [], "models": [] }
```

| 数组 | 来源 | 本脚本使用的字段 | 说明 |
| --- | --- | --- | --- |
| `kits` | 站内 `kits` 集合导出 | `id`、`name`、`grade`、`scale`、`legacyId`；P3 迁移后可选 `canonicalId`、`itemNo`、`aliases` | 只做公开事实字段；当前仓库迁移尚未添加 `canonicalId`/`itemNo`/`aliases`，脚本对缺失字段天然兼容 |
| `build_models` | 站内 `build_models` 导出 | `modelId`、`name` | **仅参考核对**：`modelId` ↔ `kits.legacyId`，不参与套件身份匹配 |
| `models` | P3 模型档案数组（可选） | `canonicalId`、`itemNo`、`name`、`nameZh`、`nameEn`、`nameJa`、`aliases`（字符串数组或逗号/分号分隔字符串） | 缺失时所有 kits 都会记为「未匹配」，脚本会在输出里显式警告 |

导出边界：**不要**把草稿、下架、私人展柜、作者私有字段或 `users` 行放进快照。脚本只消费上述身份字段；
但仍建议在导出侧做最小投影，减少快照泄露面。

## 4. 归一与分组口径

### 4.1 身份键优先级（两侧一致）

| 权重 | 字段 | 归入的「依据」 |
| --- | --- | --- |
| 100 | `canonicalId` | `canonicalId` |
| 80 | `itemNo` | `itemNo` |
| 70 | `legacyId`（站内型号） | `itemNo` |
| 40/38/36/34 | `name` / `nameZh` / `nameEn` / `nameJa` | `name` |
| 30 | `aliases` / `alias` | `alias` |

键归一化：NFKC → 小写 → 删除空白、Unicode 标点与符号。例：`MG-UC-01`、`mg uc 01`、`ＭＧ－ＵＣ－０１`
落到同一个键。**不做**子串匹配，因此 `独角兽高达` 不会自动匹配 `独角兽高达 2号机`；这类近似关系
必须通过 `aliases` 显式登记，否则会进「未匹配」，由人工判断。

运行时工具 `find_part_fits`（`src/lib/agent/tools/partfit.ts`）与本脚本保持同一口径：`canonicalId/itemNo/legacyId`
只在归一后完全相等时命中；名称/别名的子串命中**只生成候选**（`ambiguous` + choices），即使唯一候选也不直接认定套件身份。
对账脚本这里只做确定性精确匹配，不会因为工具侧放宽而改变。

`canonicalId`、`itemNo` 只在 `models` 与 `kits` 两侧同键时才算命中；匹配分 = 两侧权重之和，
最高分唯一才记「匹配」，最高分并列 >1 记「歧义」。

### 4.2 三组定义

- **匹配**：一个 kit 唯一指向一个 model，输出命中的身份依据（canonicalId/itemNo/name/alias）。
- **未匹配**：kit 在档案里没有任何同键；或 model 没有被任何 kit 指向。两组分开计数。
  处于「歧义候选」中的 model **不**重复计入未匹配。
- **歧义**：kit 同分命中多个 model；`models` 内 `canonicalId`/`itemNo` 重复；`kits` 内
  `canonicalId`/`itemNo`/`legacyId` 重复。歧义**不得**用「取第一个/取最新」消解，必须进人工复核队列。

### 4.3 build_models 参考区（独立输出）

`build_models.modelId` 与 `kits.legacyId` 做同键参考核对，输出命中/未命中/歧义。
该结果只回答“这个展示层资源是否指向某个站内机体”，**不是套件身份**，不得回写到 `mod_part_kits`。

## 5. 输出样例（合成夹具，非真实数据）

以下输出来自本地临时合成夹具，仅用于说明格式；**不代表任何真实站点/档案数量**。

```text
P4 身份映射审计（只读、离线）
快照文件 1 个：
  - .audit-sample.json  sha256:0790edaab2c96560
来源行数：kits 5 / build_models 2 / models 6

统计：
  匹配：3
  未匹配：2（kits 1 / models 1）
  歧义：1

[匹配] 3
  - kit kit000000000001 独角兽高达 · MG · 1/100  ⇄  model bandai-mg-uc-01  （依据=canonicalId）
  ...
[未匹配] 2
  - kit kit000000000004 量产型吉姆 · HG · 1/144  （档案中无匹配身份）
  - model bandai-pg-zz-99  （没有站点机体指向它）
[歧义] 1
  - kit kit000000000005 独角兽高达 2号机 · MG · 1/100 → 候选：bandai-mg-uc-02a | bandai-mg-uc-02b（依据=name）
...
build_models 参考核对（展示层 modelId ↔ kits.legacyId，不当作套件身份）：
  命中：1 / 未命中：1 / 歧义：0
```

`--json` 输出包含 `snapshots[].sha256_16`、`counts`、`invalidRows`、`groups.{matched,unmatched,ambiguous}`、
`buildModels` 与 `duplicateIdentityKeys`，便于把审计结果与快照哈希一起归档。

## 6. 当前无法运行真实快照的原因

1. **本分支没有 P3 档案文件**：`docs/models/batch-1.json`、`docs/models/batch-2.json` 在本工作树不存在
   （`docs/models/` 目录未合入），默认运行会以退出码 2 明确报错。这是脚本的诚实失败，不是数据为零。
2. **没有生产只读快照/导出授权**：本次任务明确只改 `E:\LEMO-p4tool` 派生工作树，不接触生产库；
   仓库与环境中也没有可用于离线对账的 kits/build_models 导出。
3. **身份字段尚不完整**：`kits` 当前迁移（1793600000/1796400000）只有 `name/brand/grade/scale/legacyId`，
   P3 的 `canonicalId/itemNo/aliases` 尚无对应迁移；因此当前即使有快照，也只能以 `legacyId` + 名称 + 已有别名
   为主，不能假装已完成 canonicalId 级对齐。
4. 因此：**本次不产出、也不引用任何“真实匹配/未匹配数量”**；不把合成样例写进发布结论。

## 7. 拿到真实只读快照后必须核对的清单

- [ ] **来源与时间**：记录导出人、导出时间、对应站点 HEAD/镜像 tag、PB 迁移版本；导出范围仅公开数据。
- [ ] **哈希一致**：`--json` 输出里的每个 `sha256_16` 与归档文件一一对应；重跑结果可复现。
- [ ] **完整性**：`kits` 行数与后台机体库总数一致；`build_models` 与 CMS 列表一致；
      `models` 档案数与 P3 首批清单一致（首批目标 50–100 款）。
- [ ] **canonicalId 口径**：格式统一（brand + series + scale + 商品编号）；同物异名已归一到同一 canonicalId；
      无重复 canonicalId（脚本歧义组为零，或重复项已进人工复核）。
- [ ] **itemNo / legacyId 口径**：全半角、大小写、连字符/斜杠写法一致；历史遗留 `legacyId` 不与新 itemNo 冲突。
- [ ] **名称与别名**：中/英/日文名、常用简称、旧名都已进 `name*` 或 `aliases`；别名不含 `build_models.modelId`
      或其他展示层内部 ID。
- [ ] **匹配抽样**：从「匹配」组随机抽 20 条，人工核对品牌/系列/比例/商品编号是否确为同款；记录结论。
- [ ] **歧义清零或登记**：每条歧义确认是“同物多档案”还是“异物体同键”；不得直接取第一条合并。
- [ ] **未匹配 kits**：区分「档案未收录」与「站内 kits 过期/重名」；前者补档案，后者走内容维护。
- [ ] **未匹配 models**：区分「尚未录入站内机体」与「档案 ID 写错」；不得为凑匹配创建假机体。
- [ ] **build_models 参考区**：只确认展示层资源指向，不把 `modelId` 当成套件 ID、不回写 `mod_part_kits`。
- [ ] **快照保密**：导出文件若含未公开素材/内部备注，按仓库文档守则放私有存储；公开仓库只提交脱敏审计结论与脚本。
- [ ] **复跑归档**：修正后重跑脚本，把 `--json` 输出 + 快照哈希 + 人工抽样结论一起归档到审计记录。

## 8. 已知限制与风险

- **只做精确键匹配**：不会自动识别“同一款的不同写法”；别名未登记就会进未匹配，需内容侧补齐。
- **名称同键可能跨级别**（如不同比例同名机体）：会进歧义而非自动选一个；这是刻意保守。
- **P3 字段尚未落库**：`kits.canonicalId/itemNo/aliases` 需要 P3 迁移；在迁移完成前，审计结论只能覆盖
  `legacyId` + 名称 + 已有别名。
- **不替代人工抽检**：脚本只能发现“身份键冲突/缺失”，不能证明档案内容（品牌、系列、比例、发售信息）正确；
  P4 的「confirmed 零错误」门槛仍需按发布清单做人工抽样与证据复核。
- **build_models 不是套件身份**：脚本参考区与主匹配组严格分开，避免把展示层资源误当机体关联写入适配表。
