#!/usr/bin/env node
/**
 * P4 生产侧证据：隔离 PocketBase 夹具播种 + 只读取证（仅本机回环）
 *
 * 目的：在没有生产只读快照的前提下，用**隔离库**复现 P4 的两条可执行证据链：
 *   ① 站内 kits 行 ↔ P3 模型档案 canonicalId 的身份映射（喂给
 *      scripts/partfit-identity-audit.mjs 对账 docs/models/batch-*.json）；
 *   ② `POST /api/lemo/part-fits/query` 四态（confirmed/conditional/unverified/
 *      incompatible）与「好证据回落」的逐组取证。
 *
 * 硬约束（与本项目审计口径一致）：
 * - **只允许本机回环**：--pb-url 必须是 127.0.0.1 / ::1 / localhost，否则直接退出。
 *   写操作只发生在调用者自己起的一次性隔离库，绝不碰生产。
 * - **不内置、不伪造任何“真实数量”**：所有 id/统计/查询结果都从当次响应现算。
 * - **夹具身份取自 docs/models/batch-*.json 的真实字段**（canonicalId/itemNo/
 *   nameZh/nameEn/aliases），不是凭空编造的商品号；但 kits 行本身是**合成夹具**，
 *   审计结论里必须写明「隔离库夹具，非生产数据」。
 * - token 只进 Authorization 头，不写进 URL、输出或错误信息。
 *
 * 子命令：
 *   seed       建宿主用户 + 8 条 kits + 2 条 build_models + 3 个已发布改件 + 8 条适配行，
 *              并把 1 个改件改一次版本（制造“实测早于版本变更”的回落样本）
 *   dump-kits  导出 kits 身份快照（{kits:[...]}），供 partfit-identity-audit.mjs 对账
 *   query-fits 逐组调用 /api/lemo/part-fits/query 取证，输出 status/claim/test/conditions
 *
 * 用法见 --help。退出码：0 成功；2 参数/配置错误；3 请求失败。
 */

const REQUEST_TIMEOUT_MS = 15_000;

const HELP = `P4 隔离库证据夹具（仅本机回环）

用法：
  node scripts/p4-isolated-evidence.mjs <seed|dump-kits|query-fits> --pb-url <url> --token <token> [选项]

必填：
  --pb-url <url>       隔离 PocketBase 基址，**必须**是 127.0.0.1 / ::1 / localhost。
  --token <token>      该隔离库的超管 token（只进 Authorization 头）。

可选：
  --out <file>         把本子命令的 JSON 结果写入文件；默认只打印到 stdout。
  --json               打印紧凑机器可读 JSON（默认带缩进）。
  -h, --help           显示本帮助。

子命令：
  seed        播种夹具（会写库，仅限本机隔离实例）：
              1 个设计师用户、8 条 kits（6 可匹配 / 1 歧义 / 1 未匹配）、
              2 条 build_models（1 命中 / 1 未命中）、3 个已发布改件、8 条适配行。
              幂等：按 legacyId / title / (partId,kitId) 复用已有行。
  dump-kits   导出 kits + build_models 身份快照到 stdout 或 --out，形状
              {"kits":[...],"build_models":[...]}。
              task: 与 docs/models/batch-*.json 一起喂 scripts/partfit-identity-audit.mjs。
  query-fits  对 8 条适配行逐条调用 POST /api/lemo/part-fits/query 取证；
              另外按 partId 查一次含多行的改件，验证分页/多行形态。

统计口径：脚本只打印自身观测到的记录；「匹配/未匹配/歧义」的权威数字来自
scripts/partfit-identity-audit.mjs 的输出，不要把本脚本的 kits 计数当审计结论。
`;

/* ---------- 参数 ---------- */

function fail(message) {
  console.error(`[p4-isolated-evidence] ${message}`);
  process.exit(2);
}

function parseArgs(argv) {
  const options = { command: "", pbUrl: "", token: "", out: "", json: false, help: false };
  const commands = new Set(["seed", "dump-kits", "query-fits"]);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--pb-url" || arg === "--token" || arg === "--out") {
      const value = argv[index + 1];
      if (!value) fail(`${arg} 需要一个值`);
      if (arg === "--pb-url") options.pbUrl = value;
      if (arg === "--token") options.token = value;
      if (arg === "--out") options.out = value;
      index += 1;
    } else if (arg.startsWith("--pb-url=")) options.pbUrl = arg.slice(9);
    else if (arg.startsWith("--token=")) options.token = arg.slice(8);
    else if (arg.startsWith("--out=")) options.out = arg.slice(6);
    else if (commands.has(arg) && !options.command) options.command = arg;
    else fail(`未知参数：${arg}（用 --help 查看用法）`);
  }
  return options;
}

/** 只允许回环：任何非本机地址都拒绝，避免脚本被误指向生产。 */
function assertLoopback(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    fail(`--pb-url 不是合法 URL：${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const loopback = host === "127.0.0.1" || host === "::1" || host === "localhost";
  if (!loopback) {
    fail(
      `拒绝执行：--pb-url 指向非本机地址（${host}）。本脚本只用于一次性隔离库；` +
        "生产只读快照请用 scripts/partfit-pb-snapshot.mjs。"
    );
  }
  if (parsed.search || parsed.hash) fail("--pb-url 不要带查询串或 #片段");
  return parsed.origin;
}

/* ---------- HTTP ---------- */

function headers(token) {
  return { Authorization: token, "Content-Type": "application/json" };
}

async function request(baseUrl, token, path, init = {}) {
  let response;
  /* FormData 由 fetch 自己带 multipart boundary，不能覆盖成 application/json。 */
  const baseHeaders = init.body instanceof FormData ? { Authorization: token } : headers(token);
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { ...baseHeaders, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`请求失败 ${path}：${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    const detail = typeof body === "object" && body ? JSON.stringify(body) : String(body ?? "");
    throw new Error(`HTTP ${response.status} ${path}：${detail.slice(0, 300)}`);
  }
  return body;
}

function escapeFilter(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findFirst(baseUrl, token, collection, filter) {
  const query = `?perPage=1&filter=${encodeURIComponent(filter)}`;
  const page = await request(baseUrl, token, `/api/collections/${collection}/records${query}`);
  return page && Array.isArray(page.items) && page.items.length > 0 ? page.items[0] : null;
}

/* ---------- 夹具定义 ---------- */

/**
 * 8 条 kits：身份值全部取自 docs/models/batch-*.json 的真实字段。
 * kind 说明该行想验证的口径（写进审计文档）：
 *   itemNo     legacyId 与档案 itemNo 同键 → canonicalId/itemNo 依据
 *   name       只有名称，与档案 nameZh/nameEn 精确相等
 *   alias      名称等于档案 aliases 里的**唯一**别名
 *   normalize  legacyId 用全角数字，靠 NFKC 归一后才同键
 *   ambiguous  名称等于跨 4 个档案共享的别名（元祖高达）→ 应进歧义
 *   unmatched  站内虚构机体，档案里不存在
 */
const KIT_FIXTURES = [
  {
    key: "k1",
    kind: "itemNo",
    name: "RX-78-2 高达",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "2101510",
    expect: { canonicalId: "bandai-rg-1-144-2101510", basis: "itemNo" },
  },
  {
    key: "k2",
    kind: "itemNo",
    name: "夏亚专用扎古",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "2111406",
    expect: { canonicalId: "bandai-rg-1-144-2111406", basis: "itemNo" },
  },
  {
    key: "k3",
    kind: "itemNo",
    name: "量产型扎古",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "2137102",
    expect: { canonicalId: "bandai-rg-1-144-2137102", basis: "itemNo" },
  },
  {
    key: "k4",
    kind: "alias",
    name: "红扎古",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "",
    expect: { canonicalId: "bandai-rg-1-144-2111406", basis: "name" },
  },
  {
    key: "k5",
    kind: "name",
    name: "Aile Strike Gundam",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "",
    expect: { canonicalId: "bandai-rg-1-144-2125946", basis: "name" },
  },
  {
    key: "k6",
    kind: "normalize",
    name: "RX-78-2 高达（全角编号）",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "２１０１５１０",
    expect: { canonicalId: "bandai-rg-1-144-2101510", basis: "itemNo" },
  },
  {
    key: "k7",
    kind: "ambiguous",
    name: "元祖高达",
    brand: "BANDAI",
    grade: "RG",
    scale: "1/144",
    legacyId: "",
    expect: { ambiguous: true },
  },
  {
    key: "k8",
    kind: "unmatched",
    name: "量产型吉姆（站点虚构夹具）",
    brand: "其他",
    grade: "HG",
    scale: "1/144",
    legacyId: "9999999",
    expect: { unmatched: true },
  },
];

/** build_models 只做参考核对：modelId ↔ kits.legacyId，不当作套件身份。 */
const BUILD_MODEL_FIXTURES = [
  { modelId: "2101510", name: "RX-78-2 高达（展示层夹具）", series: "RG", integrity: "beta" },
  { modelId: "unknown-display-0001", name: "无对应机体的展示层夹具", series: "", integrity: "beta" },
];

const PART_FIXTURES = [
  { key: "pA", title: "P4 证据夹具 · RG 肩甲延长件（运营实测样本）" },
  { key: "pB", title: "P4 证据夹具 · MG 背包挂点（作者自报样本）" },
  { key: "pC", title: "P4 证据夹具 · 过期实测样本" },
];

/**
 * 8 条适配行。字段直接写 mod_part_kits 的公开证据面：
 *   claim 作者自报 / conditions 安装条件 / evidence 证据出处 /
 *   testedStatus+testedEvidence+verifiedBy+verifiedOn 运营实测四件套。
 * expect 是**脚本预期的服务端派生结果**（来自 partfit.pb.js 的判定分支），
 * 用来证明“好证据才算 confirmed、自报与过期实测必须回落”。
 */
function fitFixtures(utcDate) {
  const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  return [
    {
      key: "f1",
      part: "pA",
      kit: "k1",
      note: "运营实测 + current + 无条件 → confirmed",
      fields: {
        claim: "confirmed",
        conditions: "",
        evidence: "https://example.com/evidence/f1",
        testedStatus: "confirmed",
        testedEvidence: "https://example.com/tested/f1",
        verifiedBy: "ops-p4",
        verifiedOn: utcDate,
      },
      expect: { status: "confirmed", test: true, claim: "confirmed" },
    },
    {
      key: "f2",
      part: "pA",
      kit: "k2",
      note: "实测 conditional + conditions → conditional",
      fields: {
        claim: "conditional",
        conditions: "需先打磨肩甲内侧接口 0.5mm",
        evidence: "https://example.com/evidence/f2",
        testedStatus: "conditional",
        testedEvidence: "https://example.com/tested/f2",
        verifiedBy: "ops-p4",
        verifiedOn: utcDate,
      },
      expect: { status: "conditional", test: true, claim: "conditional" },
    },
    {
      key: "f3",
      part: "pA",
      kit: "k3",
      note: "作者自报 confirmed 但无 evidence → 回落 unverified",
      fields: {
        claim: "confirmed",
        conditions: "",
        evidence: "",
        testedStatus: "",
        testedEvidence: "",
        verifiedBy: "",
        verifiedOn: "",
      },
      expect: { status: "unverified", test: false, claim: "unverified" },
    },
    {
      key: "f4",
      part: "pA",
      kit: "k4",
      note: "作者自报 incompatible + evidence → incompatible（反证需出处）",
      fields: {
        claim: "incompatible",
        conditions: "",
        evidence: "https://example.com/evidence/f4",
        testedStatus: "",
        testedEvidence: "",
        verifiedBy: "",
        verifiedOn: "",
      },
      expect: { status: "incompatible", test: false, claim: "incompatible" },
    },
    {
      key: "f5",
      part: "pC",
      kit: "k5",
      note: "实测四件套齐全，但改件在其后又改了一版 → 实测过期回落 unverified",
      fields: {
        claim: "confirmed",
        conditions: "",
        evidence: "https://example.com/evidence/f5",
        testedStatus: "confirmed",
        testedEvidence: "https://example.com/tested/f5",
        verifiedBy: "ops-p4",
        verifiedOn: utcDate,
      },
      expect: { status: "unverified", test: false, claim: "confirmed" },
    },
    {
      key: "f6",
      part: "pB",
      kit: "k6",
      note: "实测 confirmed 但同时带 conditions（自相矛盾）→ 不算实测，回落 unverified",
      fields: {
        claim: "confirmed",
        conditions: "需扩孔",
        evidence: "https://example.com/evidence/f6",
        testedStatus: "confirmed",
        testedEvidence: "https://example.com/tested/f6",
        verifiedBy: "ops-p4",
        verifiedOn: utcDate,
      },
      expect: { status: "unverified", test: false, claim: "confirmed" },
    },
    {
      key: "f7",
      part: "pB",
      kit: "k7",
      note: "自报 conditional 但没写 conditions → claim 也降为 unverified",
      fields: {
        claim: "conditional",
        conditions: "",
        evidence: "https://example.com/evidence/f7",
        testedStatus: "",
        testedEvidence: "",
        verifiedBy: "",
        verifiedOn: "",
      },
      expect: { status: "unverified", test: false, claim: "unverified" },
    },
    {
      key: "f8",
      part: "pB",
      kit: "k8",
      note: `实测日期在未来（${future}）→ 日期校验失败，回落 unverified`,
      fields: {
        claim: "confirmed",
        conditions: "",
        evidence: "https://example.com/evidence/f8",
        testedStatus: "confirmed",
        testedEvidence: "https://example.com/tested/f8",
        verifiedBy: "ops-p4",
        verifiedOn: future,
      },
      expect: { status: "unverified", test: false, claim: "confirmed" },
    },
  ];
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+2hkAAAAASUVORK5CYII=",
  "base64"
);

/* ---------- seed ---------- */

async function ensureUser(baseUrl, token) {
  const email = "p4-evidence-author@local.test";
  const existing = await findFirst(baseUrl, token, "users", `email = '${escapeFilter(email)}'`);
  if (existing) return existing;
  const password = `P4-evidence-${Date.now()}`;
  return request(baseUrl, token, "/api/collections/users/records", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      passwordConfirm: password,
      name: "P4 证据夹具设计师",
      verified: true,
    }),
  });
}

async function ensureKit(baseUrl, token, fixture) {
  const filter = fixture.legacyId
    ? `legacyId = '${escapeFilter(fixture.legacyId)}'`
    : `name = '${escapeFilter(fixture.name)}' && legacyId = ''`;
  const existing = await findFirst(baseUrl, token, "kits", filter);
  if (existing) return existing;
  return request(baseUrl, token, "/api/collections/kits/records", {
    method: "POST",
    body: JSON.stringify({
      name: fixture.name,
      brand: fixture.brand,
      grade: fixture.grade,
      scale: fixture.scale,
      legacyId: fixture.legacyId,
      intro: `P4 隔离库夹具（${fixture.kind}），非生产数据`,
    }),
  });
}

async function ensureBuildModel(baseUrl, token, fixture) {
  const existing = await findFirst(
    baseUrl,
    token,
    "build_models",
    `modelId = '${escapeFilter(fixture.modelId)}'`
  );
  if (existing) return existing;
  return request(baseUrl, token, "/api/collections/build_models/records", {
    method: "POST",
    body: JSON.stringify({
      modelId: fixture.modelId,
      name: fixture.name,
      series: fixture.series,
      integrity: fixture.integrity,
      sourceNote: "P4 隔离库夹具，非生产数据",
    }),
  });
}

async function ensurePart(baseUrl, token, fixture, authorId) {
  const existing = await findFirst(baseUrl, token, "mod_parts", `title = '${escapeFilter(fixture.title)}'`);
  if (existing) return existing;
  /* 已发布作品必须有图或 glbKey（迁移 1797700000 的 INSERT 触发器），带一张 1x1 PNG。 */
  const form = new FormData();
  form.append("title", fixture.title);
  form.append("status", "published");
  form.append("license", "original");
  form.append("authorId", authorId);
  form.append("intro", "P4 隔离库夹具，非生产数据");
  form.append("effectPhotos", new Blob([TINY_PNG], { type: "image/png" }), "p4-fixture.png");
  return request(baseUrl, token, "/api/collections/mod_parts/records", { method: "POST", body: form });
}

async function ensureFitRow(baseUrl, token, fixture, partId, kitId) {
  const existing = await findFirst(
    baseUrl,
    token,
    "mod_part_kits",
    `partId = '${escapeFilter(partId)}' && kitId = '${escapeFilter(kitId)}'`
  );
  if (existing) {
    /* 幂等：字段按夹具覆写（便于重复跑出同一组样本）。 */
    await request(baseUrl, token, `/api/collections/mod_part_kits/records/${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify(fixture.fields),
    });
    return { id: existing.id, created: false };
  }
  const row = await request(baseUrl, token, "/api/collections/mod_part_kits/records", {
    method: "POST",
    body: JSON.stringify({ partId, kitId, ...fixture.fields }),
  });
  return { id: row.id, created: true };
}

async function commandSeed(baseUrl, token) {
  const utcDate = new Date().toISOString().slice(0, 10);
  const author = await ensureUser(baseUrl, token);
  const kits = {};
  for (const fixture of KIT_FIXTURES) kits[fixture.key] = await ensureKit(baseUrl, token, fixture);
  const builds = [];
  for (const fixture of BUILD_MODEL_FIXTURES) {
    builds.push(await ensureBuildModel(baseUrl, token, fixture));
  }
  const parts = {};
  for (const fixture of PART_FIXTURES) parts[fixture.key] = await ensurePart(baseUrl, token, fixture, author.id);

  const fits = [];
  for (const fixture of fitFixtures(utcDate)) {
    const result = await ensureFitRow(baseUrl, token, fixture, parts[fixture.part].id, kits[fixture.kit].id);
    fits.push({ key: fixture.key, id: result.id, created: result.created, part: fixture.part, kit: fixture.kit });
  }

  /* 制造“实测早于版本变更”：行建好之后再改一次改件 → pC.updated > f5.updated。 */
  const pC = parts.pC;
  await request(baseUrl, token, `/api/collections/mod_parts/records/${pC.id}`, {
    method: "PATCH",
    body: JSON.stringify({ intro: `P4 隔离库夹具，非生产数据（版本改动 ${new Date().toISOString()}）` }),
  });

  return {
    command: "seed",
    pbUrl: baseUrl,
    utcDate,
    author: { id: author.id, email: author.email },
    kits: KIT_FIXTURES.map((fixture) => ({
      key: fixture.key,
      id: kits[fixture.key].id,
      kind: fixture.kind,
      name: fixture.name,
      legacyId: fixture.legacyId,
      expect: fixture.expect,
    })),
    buildModels: builds.map((row) => ({ id: row.id, modelId: row.modelId })),
    parts: Object.fromEntries(Object.entries(parts).map(([key, row]) => [key, { id: row.id, title: row.title }])),
    fits,
    note: "隔离库夹具，非生产数据；身份值取自 docs/models/batch-*.json 的真实字段。",
  };
}

/* ---------- dump-kits ---------- */

const KIT_FIELDS = ["id", "name", "brand", "grade", "scale", "legacyId"];
const BUILD_MODEL_FIELDS = ["id", "modelId", "name", "series"];

async function commandDumpKits(baseUrl, token) {
  const page = await request(baseUrl, token, "/api/collections/kits/records?perPage=500&sort=legacyId");
  const kits = (page.items ?? []).map((row) => {
    const projected = {};
    for (const field of KIT_FIELDS) projected[field] = row[field] ?? "";
    return projected;
  });
  /* build_models 只在审计脚本的「参考核对」区使用：modelId ↔ kits.legacyId。 */
  const buildPage = await request(baseUrl, token, "/api/collections/build_models/records?perPage=500");
  const buildModels = (buildPage.items ?? []).map((row) => {
    const projected = {};
    for (const field of BUILD_MODEL_FIELDS) projected[field] = row[field] ?? "";
    return projected;
  });
  return {
    command: "dump-kits",
    pbUrl: baseUrl,
    capturedAt: new Date().toISOString(),
    counts: { kits: kits.length, build_models: buildModels.length },
    kits,
    build_models: buildModels,
    note: "隔离库夹具快照，非生产数据。审计口径以 scripts/partfit-identity-audit.mjs 输出为准。",
  };
}

/* ---------- query-fits ---------- */

async function commandQueryFits(baseUrl, token) {
  const kits = {};
  for (const fixture of KIT_FIXTURES) {
    const row = await findFirst(
      baseUrl,
      token,
      "kits",
      fixture.legacyId
        ? `legacyId = '${escapeFilter(fixture.legacyId)}'`
        : `name = '${escapeFilter(fixture.name)}' && legacyId = ''`
    );
    if (!row) throw new Error(`隔离库里找不到夹具机体 ${fixture.key}（先跑 seed）`);
    kits[fixture.key] = row;
  }
  const parts = {};
  for (const fixture of PART_FIXTURES) {
    const row = await findFirst(baseUrl, token, "mod_parts", `title = '${escapeFilter(fixture.title)}'`);
    if (!row) throw new Error(`隔离库里找不到夹具改件 ${fixture.key}（先跑 seed）`);
    parts[fixture.key] = row;
  }

  const byKit = [];
  for (const fixture of fitFixtures(new Date().toISOString().slice(0, 10))) {
    const body = { kitId: kits[fixture.kit].id };
    const response = await request(baseUrl, token, "/api/lemo/part-fits/query", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const item = (response.items ?? [])[0] ?? null;
    byKit.push({
      key: fixture.key,
      kitKey: fixture.kit,
      kitId: kits[fixture.kit].id,
      kitName: kits[fixture.kit].name,
      partKey: fixture.part,
      note: fixture.note,
      expect: fixture.expect,
      observed: item
        ? {
            status: item.status,
            claim: item.claim,
            test: item.test ? { by: item.test.by, date: item.test.date, evidence: item.test.evidence } : null,
            conditions: item.conditions,
            evidence: item.evidence,
            partId: item.partId,
            title: item.title,
          }
        : null,
      matchesExpectation: Boolean(
        item &&
          item.status === fixture.expect.status &&
          Boolean(item.test) === fixture.expect.test &&
          item.claim === fixture.expect.claim
      ),
    });
  }

  /* 多行形态：同一个改件按 partId 查，应返回该件下全部适配行。 */
  const byPart = await request(baseUrl, token, "/api/lemo/part-fits/query", {
    method: "POST",
    body: JSON.stringify({ partId: parts.pA.id }),
  });

  return {
    command: "query-fits",
    pbUrl: baseUrl,
    queriedAt: new Date().toISOString(),
    byKit,
    byPart: {
      partKey: "pA",
      partId: parts.pA.id,
      count: (byPart.items ?? []).length,
      hasMore: Boolean(byPart.hasMore),
      items: (byPart.items ?? []).map((item) => ({
        kitId: item.kitId,
        name: item.name,
        status: item.status,
        claim: item.claim,
        test: item.test ? { by: item.test.by, date: item.test.date } : null,
        conditions: item.conditions,
      })),
    },
    summary: {
      total: byKit.length,
      matchesExpectation: byKit.filter((row) => row.matchesExpectation).length,
      statuses: byKit.reduce((acc, row) => {
        const key = row.observed?.status ?? "missing";
        acc[key] = (acc[key] ?? 0) + 1;
        return acc;
      }, {}),
    },
    note: "结果来自隔离库（本机回环），不是生产抽验结论。",
  };
}

/* ---------- 入口 ---------- */

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  if (!options.command) fail("缺少子命令（seed / dump-kits / query-fits）");
  if (!options.pbUrl) fail("缺少 --pb-url");
  if (!options.token) fail("缺少 --token（该隔离库的超管 token）");
  const baseUrl = assertLoopback(options.pbUrl);

  let result;
  try {
    if (options.command === "seed") result = await commandSeed(baseUrl, options.token);
    else if (options.command === "dump-kits") result = await commandDumpKits(baseUrl, options.token);
    else result = await commandQueryFits(baseUrl, options.token);
  } catch (error) {
    console.error(`[p4-isolated-evidence] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(3);
  }

  const text = JSON.stringify(result, null, options.json ? 0 : 2);
  if (options.out) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(options.out, `${text}\n`, "utf8");
    console.log(`已写入 ${options.out}`);
  } else {
    console.log(text);
  }
}

main();
