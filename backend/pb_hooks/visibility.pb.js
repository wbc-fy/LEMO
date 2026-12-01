/// <reference path="../pb_data/types.d.ts" />
// 公开展柜和举报响应共用原记录。字段只在各自授权上下文中输出。
onRecordEnrich((e) => {
  try {
    const auth = e.requestInfo?.auth;
    if (!auth?.isSuperuser() && auth?.id !== e.record.getString("ownerId")) {
      e.record.hide("price", "note", "buildLog", "boxes");
    }
  } finally {
    e.next();
  }
}, "owned_models");

onRecordEnrich((e) => {
  try {
    const auth = e.requestInfo?.auth;
    if (!auth?.isSuperuser() && !auth?.getBool("isAdmin")) {
      e.record.hide("handlerId");
    }
  } finally {
    e.next();
  }
}, "reports");
