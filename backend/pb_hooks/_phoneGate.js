// e.auth 是 PB 从数据库加载的当前身份。绑定凭据隐藏且由 users 守卫保护。
// 不使用客户端传的手机号、verified、作者 ID 或绑定状态。
function bound(auth) {
  return !!auth && auth.collection().name === "users" &&
    /^v1\.[\w-]{60,240}$/.test(auth.getString("smsReceipt"));
}

function check(auth) {
  // 登录停用只允许用于这两类，数据库约束保证；封禁仍由各入口返回原有的错误提示。
  if (auth && ["sample", "test"].includes(auth.getString("accountClass")))
    throw new ApiError(403, "示例和测试账号不开放互动");
  require(__hooks+"/_youth.js").social(auth);
  if (($os.getenv("LEMO_SMS_ENABLED") !== "1" && $os.getenv("LEMO_SECURITY_STRICT") !== "1") || (auth && auth.isSuperuser())) return;
  if (!bound(auth)) throw new ApiError(403, "请先绑定手机号再进行此操作");
}

// 比较服务端提取的公开部分。私密内容修改、取消公开、删除及排序不要求绑定。
function publishing(before, after) {
  const added = (old, items) => {
    const seen = new Set((old || []).map(item => JSON.stringify(item)));
    return items.some(item => !seen.has(JSON.stringify(item)));
  };
  if (added(before.albums, after.albums)) return true;
  for (const field of ["stories", "tributes", "art"]) {
    for (const id of Object.keys(after[field])) {
      if (JSON.stringify(after[field][id]) !== JSON.stringify((before[field] || {})[id])) return true;
    }
  }
  for (const id of Object.keys(after.boxes)) {
    const old = (before.boxes || {})[id];
    if (added(old && old[0].logs, after.boxes[id][0].logs)) return true;
  }
  return false;
}

module.exports = { bound, check, publishing };
