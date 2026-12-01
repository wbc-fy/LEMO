/// <reference path="../pb_data/types.d.ts" />
onRecordCreateRequest((e) => {
  if (e.auth && !e.auth.isSuperuser()) {
    e.record.set("ownerId", e.auth.id);
    const partId = e.record.getString("partId");
    const available = e.app.findRecordsByFilter("mod_parts", "id={:p} && status='published'", "", 1, 0, { p: partId });
    if (!available.length) throw new BadRequestError("这件作品已不可收藏");
  }
  e.next();
}, "mod_part_favorites");
