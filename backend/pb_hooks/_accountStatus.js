function checkAuthor(e) {
  let banned = false;
  try {
    if (e.auth.getBool("isBanned")) {
      const until = e.auth.getString("bannedUntil") || "";
      const now = new Date().toISOString().slice(0, 19).replace("T", " ");
      banned = !until || until >= now;
    }
  } catch (err) {
    console.log("[security] 封禁判定异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
  }
  if (banned) throw new BadRequestError("账号已被封禁", null);
}

module.exports = { checkAuthor };
