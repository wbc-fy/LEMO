/// <reference path="../pb_data/types.d.ts" />

// 字段在 schema 层默认隐藏，API 和实时响应仅向本人恢复序列化。
onRecordEnrich((e) => {
  try {
    const auth = e.requestInfo?.auth;
    if (auth && (auth.isSuperuser() ||
      (auth.collection().name === "users" && auth.id === e.record.getString("ownerId")))) {
      e.record.unhide("price", "note", "buildLog");
    }
  } finally {
    e.next();
  }
}, "owned_models");

// PocketBase 的默认表单忽略隐藏字段。仅接回本人创建请求中的值。
onRecordCreateRequest((e) => {
  const auth = e.auth;
  if (auth && !auth.isSuperuser() &&
    auth.collection().name === "users" && auth.id === e.record.getString("ownerId")) {
    const body = new DynamicModel({ price: nullFloat(), note: nullString(), buildLog: nullArray() });
    e.bindBody(body);
    for (const name of ["price", "note", "buildLog"]) e.record.set(name, body[name]);
  }
  e.next();
}, "owned_models");
