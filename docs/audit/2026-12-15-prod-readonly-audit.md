# 生产公开数据只读核验：执行清单与脚本说明（2026-12-15）

> **状态：脚本已交付，尚未执行。** 本工作树 `E:\LEMO-rc`（分支 `release/v1.0-rc`，基线 `06c7de4`）
> 没有任何生产凭据，也没有连接过生产；本文是**执行清单**，不是核验结果。
> 在所有者批准的窗口内由指定执行人跑完后，把真实输出回填到 §8，才算有证据。
>
> **与既有脚本的关系**：`scripts/partfit-pb-snapshot.mjs` 只拉 kits/mod_parts 最小投影做身份快照；
> `scripts/p4-isolated-evidence.mjs` 只允许本机回环、会写一次性隔离库。
> 本文的 `scripts/prod-readonly-audit.mjs` 面向**生产公开数据**，只发 GET、不写任何东西，
> 覆盖 kits / build_models / mod_parts / mod_part_kits 四类公开事实与四态分布。

## 1. 目标与范围

| 要回答的问题 | 本脚本的输出 |
| --- | --- |
| kits / build_models 各多少条？`canonicalId` / `itemNo` / `aliases` 字段到底有没有？ | `counts`、`fields.*.present/nonEmpty`、`p3Identity.ready/missing` |
| 公开改件（`status="published"`）多少条？ | `counts.mod_parts_public` |
| 适配行四态（confirmed / conditional / unverified / incompatible）分布如何？ | `derivation.states`（按服务端口径本地复刻）；schema 缺字段时退回 `raw.claim` / `raw.testedStatus` 原值并标注 |
| 本次抓取可否复算、是否可归档？ | `sha256`（规范化 JSON）+ 脱敏样本 + 每次 GET 的 stderr 痕迹 |
| 是否泄露作者/联系方式？ | 样本只含 id 与公开事实字段；文本统一掩码邮箱/手机号/URL/凭据样式 |

**不做**：不写库、不改配置、不执行 SQL、不调用迁移、不抓 users/作者、不拉文件键与私人内容、
不调用生成模型、不调用需要 POST 的 `/api/lemo/part-fits/query` 端点。四态因此是**同口径复刻**，
不是端点直读（原因见 §6.2）。

## 2. 只读保证（代码层可核对）

| 保证 | 实现位置（`scripts/prod-readonly-audit.mjs`） |
| --- | --- |
| 只发 GET | `HTTP_METHOD = "GET"`；唯一网络出口 `requestJson()` **没有 method 参数**，方法写死；文件头另有断言 |
| 默认不连后端 | 必须显式 `--pb-url`（或 `PROD_AUDIT_PB_URL`），缺失直接退出码 2，绝不回落 localhost/生产默认 |
| https 强制 | `http:` 必须显式 `--allow-http`（仅隔离/回环）；生产执行**禁止**加这个开关 |
| 15s 超时 | `AbortSignal.timeout(15_000)`；慢请求失败而不是挂死 |
| 凭据不落盘 | token 只进 `Authorization` 头；不写 URL、不写输出、不进错误信息（错误只打印 `origin+pathname`） |
| 公开口径 | `mod_parts` 显式 `filter=status="published"`；`mod_part_kits` 再按公开父改件 id 过滤，hidden 行不计入 |
| 可复算 | `sha256` = `sha256(canonicalJson(data))`，data 只含公开行且键排序，不含 `capturedAt` |

> 执行后自证：**stderr 里每一行都必须是 `[GET] …`**。出现任何其他方法行即视为脚本被改动，停止并上报。

## 3. 谁执行、需要哪些权限

| 角色 | 职责 | 本次占位 |
| --- | --- | --- |
| 所有者 | 批准执行窗口；确认“公开数据核验”范围；签收结果 | （待填） |
| 执行人 | 在目标窗口运行脚本、保存原始日志、填 §8 | （待填，建议值班主任/运维） |
| 复核人 | 独立重跑或复算 `sha256` 与条数，确认日志只有 GET | （待填，不得与执行人同一人） |
| 网络/运维 | 保证执行机到站点 HTTPS 可达（DNS/代理/证书） | （待填） |

**需要的只读权限（最小集）**：

1. **匿名公开读**：`kits`、`build_models` 公开 list；`mod_parts` 只读 `status="published"`；
   `mod_part_kits` 公开可见行（服务端规则已限定为公开改件下的关联）。
2. **可选：只读账号 token**（仅当所有者要求带鉴权取证）。该账号必须是**普通用户/只读角色，不能是超管**；
   脚本虽会剔除 hidden 行，但超管 token 会扩大可见面，不符合“公开数据核验”的最小权限原则。
3. **需要**：一台能访问 `https://<站点>` 的执行机（或经批准的跳板），Node.js ≥ 20。
4. **不需要**：PB 超管、数据库/SQL、SSH、Docker、后台管理权限、任何写权限。

> 禁止事项：把 token 贴进聊天/工单/PR；把带查询串或凭据的 URL 存进文档；在生产上使用 `--allow-http`；
> 用超管 token 跑“公开数据”核验。

## 4. 执行前检查（全部打勾才开跑）

- [ ] 所有者已批准本次只读执行窗口，且窗口内**没有发版/迁移/批量运营操作**（避免条数漂移）。
- [ ] 已记录目标站点、执行机、执行人、开始时间；确认 `--pb-url` 是 **https** 且不带查询串/账号密码。
- [ ] 已确认本次**不需要**写权限；若用 token，确认它不是超管。
- [ ] 已在执行机拉取到本工作树同一提交（记录 `git rev-parse HEAD` 与 `git status --short`）。
- [ ] `node scripts/prod-readonly-audit.mjs --help` 能正常输出（脚本可执行）。
- [ ] 结果目录已建好（§7），且**不会**把任何原始凭据/用户隐私写进去。

## 5. 执行命令

```powershell
# 工作目录：仓库根（执行机上为同一提交）
# ① 记录现场
git rev-parse HEAD | Tee-Object -FilePath <结果目录>\head.txt
git status --short | Tee-Object -FilePath <结果目录>\status.txt

# ② 只读核验（生产必须 https；不要加 --allow-http）
node scripts/prod-readonly-audit.mjs `
  --pb-url https://api.lemo67.com `
  --out <结果目录>\audit.json `
  2> <结果目录>\run.log

# ③ 记录退出码与文件指纹
$LASTEXITCODE | Tee-Object -FilePath <结果目录>\exit-code.txt
Get-FileHash <结果目录>\audit.json -Algorithm SHA256 |
  Format-List | Out-File <结果目录>\audit.json.sha256.txt
```

```sh
# bash 等价（Linux/macOS 执行机）
node scripts/prod-readonly-audit.mjs \
  --pb-url https://api.lemo67.com \
  --out <结果目录>/audit.json \
  2> <结果目录>/run.log
echo "exit=$?" | tee <结果目录>/exit-code.txt
sha256sum <结果目录>/audit.json | tee <结果目录>/audit.json.sha256.txt
```

**可选只读 token**（仅所有者要求时；不要把值写进 shell 历史/文档）：

```powershell
$env:PROD_AUDIT_PB_TOKEN = (Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText)
node scripts/prod-readonly-audit.mjs --pb-url https://api.lemo67.com --out <结果目录>\audit.json 2> <结果目录>\run.log
Remove-Item Env:\PROD_AUDIT_PB_TOKEN
```

| 退出码 | 含义 | 处理 |
| --- | --- | --- |
| 0 | 成功，已产出 JSON 与 sha256 | 继续 §6/§8 |
| 2 | 参数/配置错误（缺 `--pb-url`、http 未加开关、URL 带凭据等） | 修正后重跑，不算核验失败 |
| 3 | 抓取失败（网络/HTTP/响应形状/超时） | 记录错误行，停止；不要在失败时手写数字 |

> `2> run.log` 会把每条 GET 与错误写进日志；**不要**把 stderr 丢掉，它是“只读”的执行痕迹。

## 6. 结果怎么读（回填时逐项核对）

### 6.1 条数与字段可用性

- `counts.kits` / `counts.build_models`：当次公开集合条数；必须与 `audit.json` 里 `data` 的实际行数一致。
- `counts.mod_parts_public`：只算 `status="published"`；`mod_parts` 的 hidden 行即使被 token 看见也被剔除。
- `counts.mod_part_kits_visible` vs `mod_part_kits_public`：
  - `visible` = 服务端返回的可见关联行；
  - `public` = 再按公开父改件 + 存在 kit 过滤后的行；
  - `excluded_non_public_links` / `orphan_links` 是差集，报告里要写清为什么排除。
- `fields.kits.canonicalId/itemNo/aliases`：集合非空时，`present=false` 表示**生产 schema 根本没这些列**
  （PB 不会返回未定义字段）；集合为 0 条时只能记“未观测到”，不能断定缺列（脚本会写进 caveats）。
  字段缺失时 `p3Identity.ready=false`，P4 身份映射必须先补迁移/回填，不能把“字段缺失”写成“数据为空”。
- `p3Identity.missing`：缺哪些字段一目了然；`nonEmpty` 只能说明“有值”，不代表值正确（正确性另由对账脚本判）。

### 6.2 四态分布

- `derivation.enabled=true` 时：`states` 是脚本按 `backend/pb_hooks/partfit.pb.js` 的公开查询分支
  **逐行同口径复刻**（claim/conditions/evidence/testedStatus/testedEvidence/verifiedBy/verifiedOn/
  父子 `updated` 与日期规则）。它是行级分布，不是改件级分布。
- **为什么是复刻而不是直读**：服务端四态只在 `POST /api/lemo/part-fits/query` 返回，本脚本的硬约束是**只发 GET**，
  所以不能调用该端点。复刻的差异来源已在 `derivation.caveats` 写明：抓取时点不同 / 窗口内新写入 /
  权限可见面不同。报告引用时必须保留这条 caveat，不能写成“服务端实测四态”。
- `derivation.enabled=false` 时：只给 `raw.claim` / `raw.testedStatus` 原值计数（`<empty>` 表示空串），
  并在 `missingFields` 列出缺的字段。此时**不得**推断四态分布。

### 6.3 脱敏与 SHA-256

- 样本（`samples.*`）：每个集合最多 `--sample-size` 条（默认 5）；只保留 id 与公开事实字段；
  `mod_parts.title` 等文本会掩码邮箱、手机号、URL、疑似凭据样式；不包含 `authorId`、作者昵称/handle、
  users 行、文件键或任何私人内容。
- `sha256`：对 `data`（kits / build_models / 公开 mod_parts / 公开 mod_part_kits 的规范化 JSON，键排序）
  取 SHA-256，**不含** `capturedAt`、`source`、`samples`。同一数据状态重跑应得到同一哈希；
  若两次不同，先查是否窗口内有写入（`updated` 变化也会改变哈希，这是预期）。
- `audit.json` 本身是可提交的脱敏证据；**不要**另行提交包含作者 id/联系方式的原始导出。

## 7. 留证格式与存放位置

建议目录（示例名，按实际执行日期替换）：

```
docs/audit/experiments/prod-readonly-audit-2026-12-15/
├── README.md            # 执行人/时间/目标站点/命令/退出码/结论（只写事实）
├── head.txt             # 执行时 git HEAD
├── status.txt           # 执行时 git status --short
├── audit.json           # 脚本输出（脱敏，可提交）
├── run.log              # stderr：每条 [GET] 与错误（可提交，确认无 token）
├── exit-code.txt
└── audit.json.sha256.txt
```

- 放仓库：`audit.json`、`run.log`、`exit-code.txt`、`audit.json.sha256.txt`、`README.md`。
- **不放仓库**：任何真实凭据、token、超管密码、含个人信息的原始导出、服务器 `.env` 片段。
- 若日后需要“未脱敏全量”，放所有者私有存储并登记访问人，不入 Git。

## 8. 结果登记（执行后回填；本工作树未执行）

| 字段 | 待填 |
| --- | --- |
| 执行时间（ISO 8601 带时区） | |
| 执行人 / 复核人 | |
| 目标站点（只写到域名） | |
| 执行时 git HEAD | |
| 退出码 | |
| `counts.kits` / `counts.build_models` | / |
| `counts.mod_parts_public` | |
| `counts.mod_part_kits_public` | |
| `derivation.enabled` | true / false |
| `derivation.states` | confirmed= / conditional= / unverified= / incompatible= |
| `raw.claim` / `raw.testedStatus` | |
| `p3Identity.ready` / `missing` | |
| `sha256` | |
| `run.log` 是否全部为 `[GET]` 行 | 是 / 否（否=停止并上报） |
| 结论（只写事实，不写“容量充足/验收通过”） | |

## 9. 签字

| 项 | 负责人 | 日期 | 结论 |
| --- | --- | --- | --- |
| 执行（§5） | | | |
| 复核（§6，含哈希/日志） | | | |
| 所有者签收 | | | |

## 10. 明确未覆盖

- 本工作树**未执行**本文任何一条生产命令；脚本只在本机 mock 服务上做过两路径自测（见附录 B）。
- 本核验只覆盖**公开读**；生产 `hidden` 改件、私有展柜、作者资料、支付/邮件/OSS 等不在范围。
- 四态是本地同口径复刻，不是服务端端点实测；两者若有差异，以服务端端点（另需授权、且它是 POST）为准。
- `sha256` 只证明“当次公开数据状态”，不证明数据正确性；身份映射正确性仍以
  `scripts/partfit-identity-audit.mjs` 对账 `docs/models/batch-*.json` 的结果为准。
- 执行窗口内的写入、CDN/反代缓存、PB 版本升级都可能改变可见面；报告必须记录时间与版本。

## 附录 A：输出形状（示例，非真实数据）

```json
{
  "schema": "lemo.prod.readonly-audit/1",
  "capturedAt": "<ISO8601>",
  "source": {
    "pbUrl": "https://<域名>",
    "tokenUsed": false,
    "httpAllowed": false,
    "timeoutMs": 15000,
    "methods": ["GET"],
    "requests": "<n>",
    "health": { "ok": true, "status": "ok", "body": { "code": 200, "message": "API is healthy." } }
  },
  "counts": {
    "kits": "<n>",
    "build_models": "<n>",
    "mod_parts_public": "<n>",
    "mod_part_kits_visible": "<n>",
    "mod_part_kits_public": "<n>",
    "excluded_non_public_links": "<n>",
    "orphan_links": "<n>"
  },
  "fields": {
    "kits": { "canonicalId": { "present": "<bool>", "nonEmpty": "<n>" } },
    "build_models": { "modelId": { "present": "<bool>", "nonEmpty": "<n>" } },
    "mod_parts": { "status": { "present": true, "nonEmpty": "<n>" } },
    "mod_part_kits": { "testedStatus": { "present": "<bool>", "nonEmpty": "<n>" } }
  },
  "p3Identity": { "ready": "<bool>", "missing": ["<字段>"], "note": "..." },
  "derivation": {
    "enabled": "<bool>",
    "basis": "backend/pb_hooks/partfit.pb.js 的公开查询分支（本地同口径复刻，非调用端点）",
    "states": { "confirmed": "<n>", "conditional": "<n>", "unverified": "<n>", "incompatible": "<n>" },
    "missingFields": [],
    "caveats": ["..."]
  },
  "raw": { "claim": { "<原值>": "<n>" }, "testedStatus": { "<原值>": "<n>" } },
  "samples": { "kits": [], "build_models": [], "mod_parts": [], "mod_part_kits": [] },
  "sha256": "<hex>",
  "sha256Basis": "canonical-json(public rows, keys sorted); UTF-8; 不含 capturedAt"
}
```

## 附录 B：本机自测记录（2026-12-15，不连生产）

用本机 `127.0.0.1` 的一次性 mock PocketBase 响应验证脚本行为，**零生产请求**：

| 用例 | 断言 | 结果 |
| --- | --- | --- |
| 正常 schema + 公开/隐藏混合 + 孤儿关联 | 公开条数 1、关联 visible 6 / public 4 / excluded 1 / orphan 1 | ✅ |
| 四态复刻 | confirmed / conditional / unverified / incompatible 各 1 | ✅ |
| 公开口径 | hidden 改件下的关联被剔除，不计入分布 | ✅ |
| 脱敏 | `mod_parts.title` 中邮箱、手机号被替换为 `<email>` / `<phone>`；作者字段不存在 | ✅ |
| 只读 | mock 服务未收到任何非 GET 请求（`NON_GET=0`）；stderr 全为 `[GET]` | ✅ |
| 旧 schema 回退 | 缺 claim 等字段时 `derivation.enabled=false`、列出 7 个缺失字段、只输出 raw 原值 | ✅ |
| P3 字段缺失 | `canonicalId/itemNo/aliases` 均 absent 时 `p3Identity.ready=false` 并给出 missing 列表 | ✅ |
| http 防护 | `http://` 未加 `--allow-http` → 退出码 2，不发请求 | ✅ |

> 自测只证明脚本逻辑；**不能**替代生产核验，也**不能**用 mock 数字回填 §8。
