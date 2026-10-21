/**
 * ============================================================
 * LEMO 生产闸门 REST 探针骨架（模板——每批发版复制此文件改断言区）
 * ============================================================
 * 用法（凭据只走环境变量，跑完关终端；仓库绝不入生产 IP/超管凭据）：
 *   LEMO_BASE=http://<生产IP>:8090 LEMO_SU_EMAIL=<超管邮箱> LEMO_SU_PASS=<超管密码> \
 *     node scripts/gate/probe-skeleton.mjs
 *   exit 0 = 全过；exit 1 = 有 FAIL（逐项打印 PASS/FAIL/SKIP + 汇总）
 *
 * ── 避坑清单（全部是生产实证的坑，改断言时别破坏这些教义）──
 * ① 用 node fetch 不用 curl：Windows argv GBK 损坏非 ASCII body → PB 静默 400 零日志（§八.24）
 * ② 迁移证据 = 集合 schema 元数据断言：`/api/collections/_migrations/records` 超管也 404
 *    「Missing collection context」（v0.40 不开放 REST，§八.29/§八.40①）——迁移落库效果即 schema 本身
 * ③ date 字段回读被 PB 归一化补 `.000Z`（写 "2099-01-01 00:00:00" 读回带毫秒+Z）——
 *    date 断言禁严格相等，用 startsWith/解析比较（§八.40②）
 * ④ 服务端文案匹配一律 includes 不用 ===：PB 给 BadRequestError message 自动补尾点（§八.36）
 * ⑤ 造数动态补必填 fillRequired：跳过 primaryKey/autodate/file/id/created/updated；
 *    select 合法值平铺在 `f.values`（非 options.values，§八.35③）取 values[0]；
 *    users.id 是 required text min15 服务端自动生成——塞值必 400 级联假阴性（§八.35①）
 * ⑥ 匿名 list 被 listRule 拒绝 = 200-空 非 403（§八.2）；规则探针断言按「200 且 items 不含」写
 * ⑦ API 改密码必须 password+passwordConfirm 配对，超管不豁免（§八.38）
 * ⑧ 探针账号流程：注册 → 超管 PATCH verified=true → 登录取 token（users authRule 要求 verified）
 * ⑨ SMTP 闭环多步断言必须同一邮箱变量贯穿——PB 对不存在邮箱也回 204（防枚举），拼写不一致=空证（§八.35②）
 * ⑩ 收尾必清零：删全部探针行 → 复查 residue=0 → 打印 ZERO_RESIDUE
 */
const BASE = process.env.LEMO_BASE || "http://127.0.0.1:8090";
const SU_EMAIL = process.env.LEMO_SU_EMAIL || "";
const SU_PASS = process.env.LEMO_SU_PASS || "";
const PW = "Probe12345678x"; // 探针账号统一密码（临时账号，非机密）
const R = Math.random().toString(36).slice(2, 8); // 随机后缀防 handle/email 撞唯一约束

let pass = 0, fail = 0, skip = 0;
const t = (name, ok, extra = "") => {
  if (ok === "SKIP") { skip++; console.log(`SKIP | ${name} | ${extra}`); return; }
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${extra ? " | " + extra : ""}`);
};

/** 统一请求助手：返回 {status, json}，永不 throw（断言按 status 写） */
async function api(path, { method = "GET", token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = token;
  let payload;
  if (form !== undefined) { payload = form; } // FormData 不手动设 Content-Type
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(BASE + path, { method, headers, body: payload }); }
  catch (e) { return { status: 0, json: null, err: String(e?.message || e) }; }
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

/** 动态补必填（教义⑤）：按集合 schema 给非豁免必填字段填合法默认值 */
function fillRequired(collMeta, preset = {}) {
  const out = { ...preset };
  for (const f of collMeta.fields || []) {
    if (!f.required || f.name in out) continue;
    if (["id", "created", "updated"].includes(f.name)) continue;           // autogenerate/autodate
    if (f.primaryKey || f.autogeneratePattern) continue;                    // users.id min15 服务端生成（§八.35①）
    if (["file", "files", "date", "autodate", "relation"].includes(f.type) && f.type !== "date") continue; // 文件/关系按需手动给
    if (f.type === "select") { out[f.name] = (f.values || [])[0] ?? ""; continue; } // v0.40 平铺（§八.35③）
    if (f.type === "number") { out[f.name] = 1; continue; }
    if (f.type === "bool") { out[f.name] = false; continue; }
    if (f.type === "date") { out[f.name] = new Date().toISOString().slice(0, 19).replace("T", " "); continue; }
    if (f.type === "json") { out[f.name] = {}; continue; }
    out[f.name] = `探针${f.name}${R}`;                                      // text/editor/url/email 兜底
  }
  return out;
}

/** 迁移证据助手（教义②）：断言集合 schema 元数据 = 迁移落库效果 */
async function collMeta(name, SUT) {
  const r = await api(`/api/collections/${name}`, { token: SUT });
  return r.json || {};
}
const fldOf = (meta, n) => (meta.fields || []).find((f) => f.name === n);

/** date 断言助手（教义③） */
const dateOK = (v, prefix) => String(v || "").startsWith(prefix);
/** 文案断言助手（教义④） */
const msgHas = (json, frag) => String(json?.message || "").includes(frag);

const cleanup = { users: [], posts: [], comments: [], messages: [], blocks: [], reports: [], misc: [] };

async function main() {
  console.log(`=== 批次<NN> 生产闸门探针 R=${R} BASE=${BASE.replace(/http:\/\//, "").replace(/:\d+$/, ":*")} ===`);

  /* ---- 0. health + 超管外部登录（§7.3.1/§7.3.2/§八.25）---- */
  const h = await api("/api/health");
  t("§7.3.1 health 外部 200", h.status === 200, `status=${h.status}`);
  if (!SU_EMAIL || !SU_PASS) { console.error("缺 LEMO_SU_EMAIL/LEMO_SU_PASS 环境变量"); process.exit(1); }
  const su = await api("/api/collections/_superusers/auth-with-password", { method: "POST", body: { identity: SU_EMAIL, password: SU_PASS } });
  const SUT = su.json?.token || "";
  t("§7.3.2 超管外部登录 200", su.status === 200 && !!SUT, `status=${su.status}`);
  if (!SUT) { console.log("超管登录失败，探针中止"); return; }

  /* ---- 1. 迁移证据（schema 元数据断言，按批次迁移逐个填）---- */
  // 示例（批次13）：
  // const om = await collMeta("owned_models", SUT);
  // t("迁移已应用 1793046401_photo_multiselect", fldOf(om, "photo")?.maxSelect === 9);

  /* ---- 2. 探针账号（教义⑧）---- */
  const mkEmail = (p) => `${p}_${R}@lemoprobe.dev`;
  async function mkProbe(prefix, name) {
    const reg = await api("/api/collections/users/records", { method: "POST", body: { email: mkEmail(prefix), password: PW, passwordConfirm: PW, handle: `${prefix}${R}`, name } });
    const u = reg.json || {};
    if (u.id) cleanup.users.push(u.id);
    if (u.id) await api(`/api/collections/users/records/${u.id}`, { method: "PATCH", token: SUT, body: { verified: true } });
    const lg = await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: mkEmail(prefix), password: PW } });
    return { id: u.id || "", token: lg.json?.token || "", row: u };
  }
  // const A = await mkProbe("pba", "探针甲"); const B = await mkProbe("pbb", "探针乙");
  // t("探针账号验证后登录 200", !!A.token && !!B.token);

  /* ---- 3. 批次断言区（每批填充：守卫/钩子文案/规则形状/分页/SMTP 闭环…）---- */
  // 提权六连、封禁双层、敏感词、realtime 形状等按本批改动面填；
  // SMTP 闭环四步模板（教义⑨，同一 email 变量贯穿）：
  // const em = mkEmail("smtp"); 注册 200 → request-verification 204 → 未验证登录 403 → 计入 cleanup

  /* ---- 4. 清零 + ZERO_RESIDUE（教义⑩）---- */
  for (const id of cleanup.misc) await api(`/api/collections/_/records/${id}`, { method: "DELETE", token: SUT }).catch(() => {});
  const delFrom = async (coll, ids) => { for (const id of ids) await api(`/api/collections/${coll}/records/${id}`, { method: "DELETE", token: SUT }); };
  await delFrom("reports", cleanup.reports); await delFrom("user_blocks", cleanup.blocks);
  await delFrom("private_messages", cleanup.messages); await delFrom("comments", cleanup.comments);
  await delFrom("posts", cleanup.posts); await delFrom("users", cleanup.users);
  const residue = await api(`/api/collections/users/records?filter=${encodeURIComponent('email~"lemoprobe.dev"')}&perPage=50`, { token: SUT });
  const n = residue.json?.totalItems ?? -1;
  t("清零 ZERO_RESIDUE", n === 0, `residue=${n}`);

  console.log(`\n=== 生产 REST 探针汇总: PASS=${pass} FAIL=${fail} SKIP=${skip} ===`);
  process.exitCode = fail ? 1 : 0;
}

main().catch((e) => { console.error("探针异常:", e); process.exit(1); });
