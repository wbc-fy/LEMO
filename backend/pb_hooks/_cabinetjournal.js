// 公开数据只能逐字段构造。永远不透传 box、story、log、album 或客户端声明的公开副本。
function check(ok) {
  if (!ok) throw Error("invalid journal");
}
function str(s, n) {
  check(typeof s === "string" && s.length <= n);
  return s;
}
function key(s) {
  check(!["__proto__", "prototype", "constructor"].includes(s));
  return str(s, 255);
}
function list(a, max) {
  check(Array.isArray(a) && a.length <= max);
  return a;
}
function keys(a, max = 20000) {
  return list(a, max).map(key);
}
function map(o, fn) {
  check(o && typeof o === "object" && !Array.isArray(o));
  const out = {};
  for (const k of Object.keys(o)) {
    key(k);
    const v = fn(o[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
function photo(s) {
  if (!s) return undefined;
  check(typeof s === "string" && s.length < 8000000 && /^data:image\/(jpeg|png|webp);base64,/.test(s));
  return s;
}
function frame(v) {
  const { x, y, zoom } = v;
  check(
    [x, y, zoom].every(Number.isFinite) && x >= 0 && x <= 100 && y >= 0 && y <= 100 && zoom >= 1 && zoom <= 3,
  );
  return { x, y, zoom };
}
function publicFields(data) {
  const view = {
    favorites: keys(data.favorites, 3),
    tributes: map(data.tributes || {}, (entry) => ({
      label: str(entry.label, 10),
      caption: str(entry.caption, 40),
    })),
    following: keys(data.following),
    virtual: keys(data.virtual),
    whole: keys(data.whole || []),
    tags: map(data.tags, (t) => keys(t, 150)),
    art: map(data.art, (a) => ({ mobile: frame(a.mobile), wide: frame(a.wide), banner: photo(a.banner) })),
    stories: map(data.stories, (s) => {
      check(typeof s.public === "boolean");
      const text = str(s.text, 500),
        images = list(s.images, 3).map(photo);
      if (s.public === true) return { public: true, text, images };
    }),
    albums: list(data.albums, 2000)
      .map((a) => {
        check(typeof a.published === "boolean");
        return {
          id: key(a.id),
          title: str(a.title, 24),
          intro: str(a.intro, 64),
          ids: keys(a.ids),
          published: a.published,
        };
      })
      .filter((a) => a.published === true),
    boxes: map(data.boxes, (boxes) => {
      const logs = [];
      for (const box of list(boxes, 10000)) {
        str(box.status, 32);
        str(box.kind, 100);
        str(box.stage, 100);
        str(box.date, 32);
        str(box.memo, 50000);
        str(box.channel, 1000);
        photo(box.photo);
        if (box.price != null) check(Number.isFinite(box.price) && box.price >= 0);
        for (const entry of list(box.logs, 20000)) {
          check(typeof entry.public === "boolean");
          const log = {
            id: key(entry.id),
            type: str(entry.type, 100),
            date: str(entry.date, 32),
            text: str(entry.text, 50000),
            image: photo(entry.image),
            public: true,
          };
          if (entry.public === true) logs.push(log);
        }
      }
      // 不返回空盒、分盒数量、价格、渠道、日期、状态、私人备注或盒照。
      if (logs.length) return [{ logs }];
    }),
  };
  if (data.name !== undefined) view.name = str(data.name, 100);
  if (data.intro !== undefined) view.intro = str(data.intro, 2000);
  map(data.plans, (p) => {
    str(p.rank, 100);
    str(p.budget, 50);
    check(typeof p.pre === "boolean");
  });
  map(data.goals, (v) => keys(v));
  return view;
}
// 每次读都校验现存归属以及当前展台，删除藏品和撤下展台后旧图片不再出现在分享结果。
function visible(app, owner, v) {
  const rows = app.findRecordsByFilter("owned_models", "isPublic=true && reviewKey='' && ownerId={:owner}", "-created,id", 0, 0, { owner });
  const id = (m) => m.getString("legacyId") || m.id;
  const models = new Set(rows.map(id));
  const stage = app.findRecordsByFilter("cabinet_stages", "owner={:owner} && reviewKey=''", "", 1, 0, { owner })[0];
  const selected = new Set(stage ? stage.getStringSlice("items") : []);
  const photos = rows.filter((m) => (m.getStringSlice("photo").length || m.getString("cloudPhotos").length) > 0);
  const pinned = photos.filter((m) => selected.has(m.id));
  const shown = new Set(pinned.map(id));
  for (const field of ["tags", "stories", "boxes", "art"]) {
    for (const k of Object.keys(v[field])) if (!(field === "art" ? shown : models).has(k)) delete v[field][k];
  }
  v.favorites = v.favorites.filter((k) => models.has(k));
  for (const k of Object.keys(v.tributes || {})) if (!v.favorites.includes(k)) delete v.tributes[k];
  v.whole = v.whole.filter((k) => models.has(k));
  const all = new Set(models);
  if (v.albums.length)
    for (const m of app.findRecordsByFilter("virtual_collectibles", "isPublic=true && reviewKey='' && ownerId={:owner}", "", 0, 0, { owner }))
      all.add(id(m));
  for (const a of v.albums) a.ids = a.ids.filter((k) => all.has(k));
  v.ownedKits = rows
    .filter((m) => m.getString("status") !== "reserved")
    .map((m) => m.getString("kitId"))
    .filter(Boolean);
  return v;
}
// 只比较公开副本中的文案。私人备注、图片数据、单纯排序和撤下内容均不送审。
function changedText(before, after) {
  const changed = [];
  function add(oldValue, value) {
    if (value && oldValue !== value) changed.push(value);
  }
  for (const key of ["name", "intro"]) add(before[key], after[key]);
  for (const [id, story] of Object.entries(after.stories)) add(before.stories?.[id]?.text, story.text);
  for (const [id, entry] of Object.entries(after.tributes)) {
    for (const key of ["label", "caption"]) add(before.tributes?.[id]?.[key], entry[key]);
  }
  for (const [id, tags] of Object.entries(after.tags)) {
    const old = new Set(before.tags?.[id] || []);
    for (const tag of tags) if (!old.has(tag)) changed.push(tag);
  }
  const albums = new Map((before.albums || []).map(a => [a.id, a]));
  for (const album of after.albums) {
    for (const key of ["title", "intro"]) add(albums.get(album.id)?.[key], album[key]);
  }
  for (const [id, boxes] of Object.entries(after.boxes)) {
    const old = new Map((before.boxes?.[id]?.[0]?.logs || []).map(l => [l.id, l]));
    for (const log of boxes[0].logs) {
      for (const key of ["type", "text", "date"]) add(old.get(log.id)?.[key], log[key]);
    }
  }
  return changed;
}
module.exports = { publicFields, visible, changedText };
