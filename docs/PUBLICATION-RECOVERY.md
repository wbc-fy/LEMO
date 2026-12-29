# 国际社区备份与离线恢复核验

国际社区 SQLite 必须整库备份。核验覆盖图文私有稿、附件和社区业务表。历史原站 PocketBase 的图文迁移另见[旧帖核对](EDITION-REHEARSAL.md)。

## 独立快照对账

1. 仅在受控环境中，准备同一时间点的两份独立离线快照。一份来自备份前的一致性快照，另一份由对应备份实际恢复。源端写入期间应使用 SQLite 在线备份接口取得一致性快照。只复制运行中的主文件可能丢失 WAL 事务。
2. 关闭两份快照的所有连接，确认已完成日志整合。遇到 WAL、SHM 或回滚日志请重新生成完整快照，禁止手动删除日志。不要传入生产库、正在变化的文件或来自不可信来源的文件。
3. 在仓库根目录使用 Node 22.16 以上执行下列命令。路径仅为示例，不在仓库保存真实快照。

```sh
node scripts/verify-publication-recovery.mjs /offline/source.db /restore/community.db
```

## 如何判断

- 退出码 0 表示两份快照通过 SQLite 完整性和外键检查，稿件记录、附件及社区表一致，且至少有一张图片参与比对。以账号和稿号共同定位记录，检查文字、授权、状态、时间、封面和顺序，并按收稿格式重算指纹。输出仅包含数量与通过状态。
- 退出码 1 表示记录、社区表或媒体不一致，或没有媒体可验证。纯文字库无法证明媒体恢复成功。
- 退出码 2 表示输入、结构、指纹或快照状态不符合核验要求。保留两份副本，按来源排查。相同文件及指向同一文件的硬链接不能证明独立恢复。
- 此检查不执行备份、解密、迁移、图片解码或公开审核。两份副本在取样之前同时丢掉整条稿件，或同时缺少未合入的日志时，需要借助独立的备份清单才能发现。

社区核验按主键比较成员、帖子、评论、私信、表情、屏蔽、举报、处置、图文审核与来源、展示授权、点赞、收藏、图文举报、通知已读位置，以及启用私有副本时的对象引用、目标和清理记录。检查版本、列名、列类型、主键、行内容及自增位置。收藏和举报等后来加入的表允许两边都缺失，单边缺表即使为空也失败。输出的 `community` 只含是否一致和双方行数，不含原文、用户标识或指纹。新业务表需追加到 `communityTables` 和对应回归测试中。

## 国际加密批次

[独立入口](../scripts/ops/international-backup.mjs)默认关闭，不读取环境里的业务凭证，不启用计划任务。国内模型库、展柜、PocketBase 备份和日志归档仍使用原有路径。国际传输机不解密、不制作备份，也不接收数据库、压缩明文、国内备份或日志清单。[离线封装入口](../scripts/ops/international-backup-seal.mjs)复用现有日志生成端的文件加密及外层签名实现，独立限定国际库结构、正文、恢复标签和密钥。旧日志包和国内业务压缩包不能导入。

### 启用前

1. 从国际专用、已关闭且无旁文件的一致性快照独立记录 SHA-256，保留离线参考副本。只信任国际上游的专用 Ed25519 公钥和独立保管的清单 SHA-256。上游应核实数据库来源后再加密签名。上传端无法从密文本身识别来源，禁止从待传清单自行提取两个可信摘要，禁止复用国内密钥。
2. 沿用[日志归档](LOG-VAULT.md)的加密算法和双层清单结构，独立命名空间为 `LEMO-international-community-v1`。发送目录下每批以清单小写十六进制摘要命名，未配置独立授权库时只允许 `manifest.json` 和 `0.bin` 两个普通文件。后者为 `community.db` 经 gzip 后用一次性 AES-256-GCM 密钥加密的密文，附加认证数据为 UTF-8 文件名，IV 12 字节，认证标签 16 字节。密钥用离线恢复公钥 RSA-OAEP-SHA256（3072 或 4096 位）封装，标签为上述命名空间。
3. 清单和正文均按以下字段顺序用 UTF-8 的 JSON.stringify 紧凑编码，不附换行。外层为 `{body,signature}`，分别存正文原始字节与这些字节的 Ed25519 签名，均用标准 Base64。正文为 `{version:1,audience,wrapped,files:[{name,size,iv,tag,digest,plaintext}]}`，audience 为上述命名空间，wrapped、iv、tag 为标准 Base64。name 固定为 `community.db`，size 为原库字节数，digest 与 plaintext 分别为密文、原库的小写十六进制 SHA-256。签名清单也须私有。
4. 独立 Cloudflare R2 桶须禁用公开访问、限制账号及路径权限、确认保留锁与并发覆盖保护已生效。客户端跳过同名对象并回读比对，不能代替服务端锁定。启用前逐批审核存储、读写、回读与恢复费用，取得明确授权。上述条件缺一项均不得执行传输。命令不会创建桶、设置权限或确认远端策略。
5. 使用受控机器、本地加密磁盘、私有绝对路径和互相隔离的发送、回读、离线恢复目录。工作目录权限 0700，配置与私钥 0600，Windows 需另核对 ACL。恢复私钥只留在离线端。预留整份密文及解压后的数据库空间，异常中断时隔离并检查临时目录，不把残留文件当作恢复结果。

专用 rclone 配置只含以下项目。第一行固定获准桶名，命令参数必须完全相同。桶名以 `lemo-intl-private-` 开头，后跟 2 至 45 个小写字母、数字或中间连字符。以下仅示意格式，禁止把真实配置放入仓库。

```ini
# private-bucket=lemo-intl-private-example
[intl-backup]
type = s3
provider = Cloudflare
endpoint = https://<国际专用账号标识>.r2.cloudflarestorage.com
region = auto
access_key_id = <专用凭证标识>
secret_access_key = <专用凭证>
```

### 离线封装

只在国际离线机操作已完成一致性备份的社区库，不传入活动库。核对来源、独立计算原库摘要后，用国际签名私钥和恢复公钥生成一批密文。发送目录与原库隔离，绝不把明文或私钥复制给传输机。命令不执行传输。

```sh
node scripts/ops/international-backup-seal.mjs "$SEND" "$REFERENCE" "$SOURCE_SHA256" "$SIGNING_PRIVATE" "$RECOVERY_PUBLIC" --confirm-offline
```

把输出的批次标识 `id`（清单 SHA-256）与核实的 `sourceDigest`（原库 SHA-256）保存到独立可信位置。保留对应验签公钥、离线恢复私钥及版本记录。原机和备份桶不能是这些资料的唯一存放位置。不要将摘要、密钥或真实路径写进工单。

### 独立授权证据库

配置图文授权的服务必须备份社区库和独立证据库。冻结两个写入方及后台审核任务，在同一业务时点取得两份一致性快照，关闭连接并核实无旁文件。独立保管两份原库摘要、批次标识与当时的四把公钥。不允许把新建的空证据库代替遗失的旧库。证据可能先于社区授权写入，也可能在撤稿后保留。只有外部可信记录能识别两份内容均合法但来自不同时点的旧副本。

传入离线配置副本，字段与图文运行配置一致，仅含 `mode`（read 或 discussion）、绝对路径 `evidencePath` 和 `keys`。keys 由 author、review、publication、receipt 四把不同的 Ed25519 SPKI DER 公钥组成，均为标准 Base64。离线脚本不读线上配置内容。环境已声明 `LEMO_PUBLICATION_CONFIG` 或库中有可信领取来源时，禁止省略离线配置。封装和双本恢复时 evidencePath 必须指向独立的离线授权快照。灾难恢复只取公钥，不访问已丢失的原路径。

双库用第 2 版正文，在 wrapped 后增加 keySet（按上述角色顺序对公钥字符串数组的紧凑 JSON 计算 SHA-256）。files 依次为 community.db 和 evidence.db，分别用独立 IV 和对应文件名认证，密文为 0.bin 和 1.bin。传输只带两份密文与清单。两库摘要、顺序和公钥组均受同一签名约束。单库第 1 版仍可用，不能以单库模式恢复双库批次。日志包、国内备份和未经本协议封装的历史文件均不兼容。

下列命令对应不同隔离环境，按需要选择最后两条之一。校验配置、证据库标识、每条证据签名、主体、票据、稿件指纹、可信领取来源和展示许可关联。撤权、过期和已撤稿的历史证据原样保存，恢复不签发许可。两库验证通过才会在 `<批次>.verified/paired/` 或 `<批次>.disaster/paired/` 同时交付 community.db 与 evidence.db。

```sh
node scripts/ops/international-backup-seal.mjs "$SEND" "$REFERENCE" "$SOURCE_SHA256" "$SIGNING_PRIVATE" "$RECOVERY_PUBLIC" "$AUTH_CONFIG" "$EVIDENCE_SHA256" --confirm-offline
node scripts/ops/international-backup.mjs publish "$SEND" "$ID" "$PUBLIC" "$CONFIG" "$BUCKET" "$SOURCE_SHA256" "$EVIDENCE_SHA256" --confirm-private-locked-r2
node scripts/ops/international-backup.mjs fetch "$RECEIVE" "$ID" "$PUBLIC" "$CONFIG" "$BUCKET" "$EVIDENCE_SHA256" --confirm-private-locked-r2
node scripts/ops/international-backup.mjs restore "$OFFLINE" "$ID" "$PUBLIC" "$PRIVATE" "$REFERENCE" "$AUTH_CONFIG" "$EVIDENCE_SHA256" --confirm-offline
node scripts/ops/international-backup.mjs disaster "$OFFLINE" "$ID" "$PUBLIC" "$PRIVATE" "$SOURCE_SHA256" "$AUTH_CONFIG" "$EVIDENCE_SHA256" --confirm-offline
```

### 单库传输与恢复

以下为参数顺序示意。执行前按上文独立核对每个值。仅在传输机执行前两条，远端固定为专用桶的 `international/community/v1/<清单摘要>/`。上传使用目录形式的 `rclone copy`，限制文件名且不覆盖。只有 `check --download` 成功才算上传完成。回读必须使用新的工作目录，再验签和核验密文，不能回落到发送端副本。

```sh
node scripts/ops/international-backup.mjs publish "$SEND" "$ID" "$PUBLIC" "$CONFIG" "$BUCKET" "$SOURCE_SHA256" --confirm-private-locked-r2
node scripts/ops/international-backup.mjs fetch "$RECEIVE" "$ID" "$PUBLIC" "$CONFIG" "$BUCKET" --confirm-private-locked-r2
```

将回读得到的 `<清单摘要>/verified/` 目录原样转入离线机的独立工作目录。离线机无需 rclone。常规双本对账需要同一时点的独立参考快照。禁止指向正在运行的库。

```sh
node scripts/ops/international-backup.mjs restore "$OFFLINE" "$ID" "$PUBLIC" "$PRIVATE" "$REFERENCE" --confirm-offline
```

仅当密文校验、解密认证、整库长度与摘要、国际社区第 2 版结构、完整性、外键和社区业务对账全部通过，才在离线目录生成新的 `<清单摘要>.verified.db`，文件系统需支持硬链接。成功输出 `sourceCompared=true`。不覆盖已有文件，不写回业务库。失败时保留原件与回读材料并排查，不删除远端对象、不以本地拷贝冒充回读。停用时撤销专用传输授权即可，无需回滚国内服务。

### 原机丢失后的灾难恢复

在独立机器上用外部保管的批次标识执行上述 fetch，转移该次真实回读的密文目录到离线机。禁止把发送目录或参考库复制成回读材料。取出独立保存的原库摘要、对应验签公钥与恢复私钥，显式选择灾难恢复。普通恢复失败时不会自动改用此命令。

```sh
node scripts/ops/international-backup.mjs disaster "$OFFLINE" "$ID" "$PUBLIC" "$PRIVATE" "$SOURCE_SHA256" --confirm-offline
```

此模式无需原库。验签、解密、整库摘要与外部摘要一致后，还要通过社区表范围、数据库完整性、外键、审核与生效授权关系、稿件状态、附件顺序、数量和指纹检查。只生成独立的 `<清单摘要>.disaster.db`，输出 `sourceCompared=false` 和数量。**无法与原库逐行对账**，不能证明封装前没有缺失、远端副本仍可读或未归档的后续写入已恢复。零附件时不代表已验证图片恢复。该命令不会访问对象存储、恢复外部对象、启动业务或接管生产。重新接入前须独立核查存储目标、待清理记录和授权状态。

### 回读与恢复后的隔离

- 纯文字论坛、私信等记录在双本一致且双方均无附件时可以通过社区恢复，输出 `embeddedMediaChecked=false`。图文专项命令仍须匹配至少一张图片。存在图片时对 SQLite 内嵌原件重算指纹，不代表对象存储中的副本可用。
- 归档桶的 `check --download` 和 fetch 只证明指定备份材料的传输结果。独立留存受控传输机的批次、目标、操作时间、命令结果和回读记录。离线机只核对签名与摘要，无法从文件本身证明获取渠道。演练中使用的本地替身不能作为云端回读证据。
- 恢复输出始终为 `remoteObjectsChecked=false`。禁止自动启动服务或清理任务。另获授权后，按 publication_bucket 的原目标对每个非空 remote_key 从业务私有桶单独回读，核对长度和 SHA-256，记录总量、缺失、损坏和失败数。任何缺件或目标不符均保持隔离。不得以内嵌原件替代云端回读。
- 切换前另核对快照之后的撤权、封禁与删除记录，使用恢复后的证据库和原公钥组重新验证运行配置与许可有效性。对照当前库、尚在进行的上传和后续写入审查 publication_cleanup 的 key、due、pending 及引用关系。旧队列可能指向后来已成功绑定的对象。确认队列无误、无并行写入、具有删除授权并完成独立复核后才可启用清理。离线恢复不执行删除。

### 离线演练

在仓库根目录运行下列测试。仅使用合成 SQLite、一次性测试密钥和内存替身，无需云账号或真实配置。

```sh
node --test scripts/ops/log-vault.test.mjs
node node_modules/vitest/vitest.mjs run tests/scripts/international-backup-evidence.test.ts tests/scripts/international-backup.test.ts tests/scripts/community-recovery.test.ts tests/scripts/publication-recovery.test.ts
```
