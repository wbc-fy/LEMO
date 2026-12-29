// 国内 users 是唯一资料源。只有通过当前版本授权与登录核验的公开字段才可投影。
// 头像只提供 PB 文件定位，不传文件内容、任意 URL、账号权限或联系方式。
function styleOf(user) {
  const value = user.getString("avatarStyle");
  return value ? JSON.parse(value) : null;
}

function cleanStyle(style) {
  const result = {};
  if (Array.isArray(style?.gradient) && style.gradient.length === 2 &&
      style.gradient.every(x => typeof x === "string" && /^#[0-9a-f]{3,8}$/i.test(x))) result.gradient = style.gradient;
  if (typeof style?.emoji === "string" && style.emoji.length <= 32) result.emoji = style.emoji;
  return result;
}

function read(user) {
  const avatarStyle = cleanStyle(styleOf(user));
  const file = user.getString("avatar");
  if (file) avatarStyle.sourceAvatar = { id:user.id, file };
  return { handle:user.getString("handle"), name:user.getString("name"), bio:user.getString("bio"), avatarStyle };
}

function apply(user, profile) {
  if (!profile || typeof profile.handle !== "string" || !/^[a-z0-9_]{3,20}$/.test(profile.handle) ||
      typeof profile.name !== "string" || typeof profile.bio !== "string" ||
      !profile.avatarStyle || typeof profile.avatarStyle !== "object") throw new ForbiddenError();
  const style = cleanStyle(profile.avatarStyle);
  const source = profile.avatarStyle.sourceAvatar;
  if (source !== undefined) {
    if (!source || typeof source.id !== "string" || !/^[a-z0-9]{15}$/.test(source.id) ||
        typeof source.file !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,240}$/.test(source.file)) throw new ForbiddenError();
    style.sourceAvatar = { id:source.id, file:source.file };
  }
  let changed = false;
  for (const field of ["handle","name","bio"]) {
    if (user.getString(field) === profile[field]) continue;
    user.set(field,profile[field]);
    changed = true;
  }
  // 只按 subject 绑定。乐模号冲突由 users 唯一约束拒绝，绝不认领同名账号。
  const old = styleOf(user) || {};
  if (JSON.stringify(old,Object.keys(old).concat(["id","file"]).sort()) !==
      JSON.stringify(style,Object.keys(style).concat(["id","file"]).sort())) {
    user.set("avatarStyle",style);
    changed = true;
  }
  return changed;
}

module.exports = { read, apply };
