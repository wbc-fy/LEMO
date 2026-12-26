// 只用请求上下文的可信来源。原 IP 不写归属地表，不访问外部服务。
const maxAge = 90 * 86400000;
const validCode = /^(?:[A-Z]{2}|CN-[A-Z]{2})$/;

function v4(s) {
  const parts = s.split(".");
  if (parts.length !== 4 || parts.some(x => !/^(0|[1-9]\d{0,2})$/.test(x) || Number(x) > 255)) return "";
  const [a, b, c] = parts.map(Number);
  if (!a || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)) return "";
  return parts.map(x => Number(x).toString(16).padStart(2, "0")).join("");
}

function normalize(value) {
  let s = String(value || "").toLowerCase();
  if (!s.includes(":")) return v4(s);
  if (s.length > 45) return "";
  if (s.includes(".")) {
    const tail = v4(s.slice(s.lastIndexOf(":") + 1));
    if (!tail) return "";
    s = s.slice(0, s.lastIndexOf(":") + 1) + tail.slice(0, 4) + ":" + tail.slice(4);
  }
  const halves = s.split("::");
  if (halves.length > 2) return "";
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const diff = 8 - left.length - right.length;
  if (halves.length === 1 ? diff !== 0 : diff < 1) return "";
  const words = left.concat(Array(diff).fill("0"), right);
  if (words.some(x => !/^[a-f0-9]{1,4}$/.test(x))) return "";
  const key = words.map(x => x.padStart(4, "0")).join("");
  if (key.startsWith("00000000000000000000ffff")) {
    return v4(key.slice(24).match(/../g).map(x => parseInt(x, 16)).join("."));
  }
  // 只接收全球单播，排除文档、转换和特殊用途前缀。
  if (!/^[23]/.test(key) || /^(20010db8|200100[01]|2002|3fff0)/.test(key)) return "";
  return key;
}

function floor(rows, key, column) {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((column ? rows[mid][0] : rows[mid]) <= key) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// 每次只取一级索引和至多 1024 段。目录挂到不可变版本，不能跨版本混读。
function lookup(ip, read, now) {
  const key = normalize(ip);
  if (!key) return "";
  const family = key.length === 8 ? "4" : "6";
  const index = read(family + ".json");
  const released = Date.parse(index.month + "T00:00:00Z");
  if (!(released <= now && now - released < maxAge)) return "";
  const page = floor(index.keys, key, false);
  if (page < 0) return "";
  const rows = read(family + "-" + page + ".json");
  const row = rows[floor(rows, key, true)];
  return row && row[0] <= key && key <= row[1] && validCode.test(row[2]) ? row[2] : "";
}

function remember(e) {
  try {
    const dir = $os.getenv("LEMO_IP_REGION_DIR");
    if (!dir || $os.getenv("TRUSTED_PROXY_HEADERS").toLowerCase() !== "x-forwarded-for") return;
    const user = e.auth, rec = e.record, name = e.collection.name;
    if (!user || user.isSuperuser() || user.collection().name !== "users" || user.getString("youthBand") !== "adult" ||
        user.getBool("servicePaused") || ["sample", "test"].includes(user.getString("accountClass")) ||
        !rec || rec.getString("authorId") !== user.id) return;
    if (name !== "comments" && (!["posts", "mod_parts"].includes(name) ||
        !["published", "pending"].includes(rec.getString("status")))) return;
    const now = Date.now();
    const code = lookup(e.realIP(), file => JSON.parse(toString($os.readFile(dir + "/" + file))), now);
    if (!code) return;
    e.app.db().newQuery(
      "INSERT INTO lemo_profile_regions(owner,code,at) " +
      "SELECT id,{:code},{:at} FROM users WHERE id={:owner} AND youthBand='adult' AND servicePaused=0 " +
      "AND accountClass NOT IN ('sample','test') ON CONFLICT(owner) DO UPDATE SET code=excluded.code,at=excluded.at " +
      "WHERE excluded.at>=lemo_profile_regions.at",
    ).bind({ owner: user.id, code, at: now }).execute();
  } catch (_) {
    // 写入已经成功，不能因可选数据源不可用而让用户重复投稿。禁止记录原地址或异常正文。
    console.log("[ip-region] 归属地暂不可用");
  }
}

function current(e) {
  e.response.header().set("Cache-Control", "no-store");
  const id = e.request.pathValue("id");
  let code = "";
  if (/^[a-zA-Z0-9]{15}$/.test(id) && $os.getenv("LEMO_IP_REGION_DIR")) {
    const row = new DynamicModel({ code: "" });
    e.app.db().newQuery(
      "SELECT COALESCE((SELECT r.code FROM lemo_profile_regions r JOIN users u ON u.id=r.owner " +
      "WHERE r.owner={:id} AND r.at>{:after} AND u.youthBand='adult' AND u.servicePaused=0 " +
      "AND u.accountClass NOT IN ('sample','test')), '') AS code",
    ).bind({ id, after: Date.now() - maxAge }).one(row);
    if (validCode.test(row.code)) code = row.code;
  }
  return e.json(200, { code });
}
module.exports = { normalize, lookup, remember, current };
