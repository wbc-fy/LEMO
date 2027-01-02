// 独立的离线同源文档。只读旧网页存储，不运行站点代码，不向网页注册 Java 接口。
(() => {
  // 配对站仅在原标签页会话仍可核对时盘点数量。禁止按同号回退、导出会话或复制本站内容。
  const paired = window.origin === "https://lemo67.net";
  const pairKey = "lemo.shared.v1:https://api.lemo67.net:https://api.lemo67.com";
  // 仅离线隔离文档可由原生注入刚经服务端核对的双 ID。普通盘点依旧只返回数量。
  const verified = paired && window.verifiedSite;
  const tool = window.expectedToolOwner;
  const editsById = new Map();
  const editPhotos = [];
  let session;
  function current() {
    if (!paired) return JSON.parse(localStorage.getItem("lemo.pb.auth") || "null")?.record?.id;
    const stored = sessionStorage.getItem(pairKey);
    if (verified) {
      if (window.verifiedSite !== verified || window.expectedToolOwner !== tool || verified === tool ||
          ![verified,tool].every(id => typeof id === "string" && /^[a-z0-9]{15}$/.test(id))) throw Error();
      // 独立 WebView 通常没有旧标签页会话。若存在则必须与服务端结果一致。
      if (!stored && !session) return verified;
    }
    const {site, tools} = JSON.parse(stored || "null") || {};
    if (verified && site?.record?.id !== verified) throw Error();
    if (!site || !tools || ![site.record?.id, tools.record?.id, site.subject, site.sid].every(v => typeof v === "string") ||
        !/^[a-z0-9]{15}$/.test(site.record?.id) ||
        !/^[a-z0-9]{15}$/.test(tools.record?.id) || site.record.id === tools.record.id ||
        tools.record.id !== window.expectedToolOwner ||
        !/^[A-Za-z0-9]{32}$/.test(site.subject) || site.subject !== tools.subject ||
        !/^[a-f0-9]{64}$/.test(site.sid) || site.sid !== tools.sid ||
        ![site,tools].every(entry => Number.isSafeInteger(entry.expires) && entry.expires > Date.now()))
      throw Error();
    const identity = [site.record.id, tools.record.id, site.subject, site.sid].join(":");
    if (session && session !== identity) throw Error();
    session = identity;
    return site.record.id;
  }
  const read = key => JSON.parse(localStorage.getItem(key) || "null");
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = reject;
  });
  async function database(name, store, run) {
    if (!(await indexedDB.databases()).some(db => db.name === name)) return;
    const open = indexedDB.open(name);
    // 盘点后库被清除时拒绝自动创建空库。
    open.onupgradeneeded = () => open.transaction.abort();
    open.onblocked = () => { window.transfer = { error: true }; };
    const db = await request(open);
    try {
      if (db.version !== 1) throw Error();
      await run(() => db.transaction(store, "readonly").objectStore(store));
    } finally { db.close(); }
  }

  // 编辑稿不是待上传任务。只核对数量、文件和封面下标，不复制正文或向原生队列提交。
  async function edits(table, owner, found) {
    const prefix = "edit:pocketbase:lemo.cabinet.addItemDraft:edit:" + owner + ":";
    const keys = await request(table().getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"), 501));
    if (keys.length > 500) throw Error();
    for (const key of keys) {
      const draft = await request(table().get(key));
      if (!key.startsWith(prefix) || !key.slice(prefix.length) || !draft?.values || !Array.isArray(draft.changed))
        throw Error();
      const album = draft.album;
      if (album) {
        const { keep, original, files, confirmed, coverIndex } = album;
        if (![keep, original, files].every(Array.isArray) || keep.some(name => !original.includes(name))) throw Error();
        const count = keep.length + files.length;
        if (count > 9 || files.some(file => !(file instanceof Blob) || !file.size || file.size > 5242880) ||
            (confirmed && (!Array.isArray(confirmed) || confirmed.length !== count)) ||
            (coverIndex !== null && (!Number.isInteger(coverIndex) || coverIndex < 0 || coverIndex >= count))) throw Error();
      }
      found.add(key.slice(prefix.length));
      if (verified) saveEdit(key.slice(prefix.length), draft);
    }
  }

  // 永不复制登录信息、临时链接或完整用户记录。图片在清单之后逐张传输。
  const pick = (value, keys) => Object.fromEntries(keys.split(" ").filter(k => value?.[k] !== undefined)
    .map(k => [k,value[k]]));
  const values = input => pick(input, "name modelName brand status boxes price kitId productLine marketPartIds addedAt craftNote note modNote modPartIds privateThought isPublic coverIndex");
  function queuedItem(item) {
    const result = {...values(item), id:item.id, ownerId:tool};
    // 照片另行分块，封面只允许展示字段，禁止复制私有地址。
    if (Array.isArray(item.cover?.gradient) && item.cover.gradient.length === 2 &&
        item.cover.gradient.every(c => /^#[a-f0-9]{6}$/i.test(c))) result._preset = pick(item.cover,"gradient emoji");
    return result;
  }
  function saveEdit(id, draft) {
    if (!draft?.values || !Array.isArray(draft.changed)) throw Error();
    const row = { id, tagsLoaded:draft.tagsLoaded === true, base:draft.base, changed:draft.changed, values:values(draft.values), images:[] };
    if (draft.album) {
      row.album = pick(draft.album,"original keep confirmed coverIndex");
      for (const file of draft.album.files) {
        editPhotos.push(file);
        row.images.push({size:file.size,type:file.type});
      }
    }
    editsById.set(id,row);
  }

  const photos = [];
  const parts = [];
  let owner;
  async function collect() {
    owner = current();
    if (!owner) return { signedOut: true };
    if (!/^[a-zA-Z0-9]{15}$/.test(owner)) throw Error();
    const tasks = [];
    const found = new Set();
    const editPrefix = "lemo.cabinet.addItemDraft:edit:" + owner + ":";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(editPrefix) && key.length > editPrefix.length) found.add(key.slice(editPrefix.length));
    }
    const added = (read("lemo.cabinet.added") || []).filter(m => m.ownerId === owner);
    const prefix = "queue:user:" + owner + ":";
    const data = {
      owner, added, tasks,
      draft: read("lemo.cabinet.addItemDraft:user:" + owner),
      setDraft: read("lemo.cabinet.setEditorDraft:user:" + owner),
      layout: paired ? null : read("lemo.cabinet.layout"), sort: paired ? null : read("lemo.cabinet.sort")
    };
    await database("lemo.cabinet.offline", "records", async table => {
      await edits(table, owner, found);
      data.snapshot = await request(table().get("snapshot:user:" + owner));
      const keys = await request(table().getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"), 501));
      if (keys.length > 500) throw Error();
      for (const key of keys) {
        const { files, item, ...more } = await request(table().get(key));
        if (item.ownerId !== owner || key !== prefix + item.id || !Array.isArray(files) || files.length > 9)
          throw Error();
        tasks.push({ item, ...more, images: files.map(file => {
          if (!(file instanceof Blob) || !file.size || file.size > 5242880) throw Error();
          if (!paired || verified) photos.push(file);
          return { size: file.size, type: file.type };
        }) });
      }
    });
    if (paired) {
      if (current() !== owner) throw Error();
      const models = data.snapshot?.models ?? [];
      if (verified) {
        if (found.size > 500 || tasks.length > 500 || models.some(m => m.ownerId !== owner)) throw Error();
        for (const id of found) if (!editsById.has(id)) saveEdit(id, read(editPrefix + id));
        photos.push(...editPhotos);
        return { version:2, site:owner, owner:tool,
          saved:[...new Set([...added, ...models].map(m => m.id))],
          added:added.map(m => ({...values(m),id:m.id,ownerId:tool})),
          draft:data.draft ? values(data.draft) : null,
          setDraft:data.setDraft ? pick(data.setDraft,"title subtitle coverIndex blocks") : null,
          edits:[...editsById.values()],
          tasks:tasks.map(t => ({item:queuedItem(t.item),
            ...pick(t,"images parts modNote coverIndex queueId")})) };
      }
      if (!Array.isArray(models) || models.some(row => row.ownerId !== owner)) throw Error();
      const pending = new Set(tasks.map(task => task.item.id));
      const saved = new Set([...added, ...models].map(row => row.id).filter(id => !pending.has(id)));
      return { previewOnly:true, saved:saved.size, pending:pending.size,
        photos:tasks.reduce((n, task) => n + task.images.length, 0),
        drafts:found.size + Number(!!data.draft) + Number(!!data.setDraft) };
    }
    await database("lemo.cabinet.journal", "entries", async table => {
      data.journal = await request(table().get("sync:https://api.lemo67.com:" + owner));
      data.previousJournal = await request(table().get(owner));
    });
    data.editDrafts = found.size;
    return data;
  }

  // 一次只返回一个小块。原生端确认写入后才继续，避免九张照片同时跨进程编码。
  window.advance = async () => {
    window.transfer = null;
    try {
      if (current() !== owner) throw Error();
      if (!parts.length) {
        window.transfer = { end: true };
        return;
      }
      const blob = parts[0];
      const chunk = blob.slice(0, 131072);
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(chunk);
      });
      const last = blob.size === chunk.size;
      if (last) parts.shift();
      else parts[0] = blob.slice(chunk.size);
      window.transfer = { data, last };
    } catch { window.transfer = { error: true }; }
  };
  collect().then(data => {
    const manifest = new Blob([JSON.stringify(data, verified ? (key,value) =>
      /token|credential|password|authorization|cookie|secret|session|url$/i.test(key) ? undefined : value : undefined)]);
    if (manifest.size > 16777216) throw Error();
    parts.push(manifest, ...photos);
    return window.advance();
  }).catch(() => { window.transfer = { error: true }; });
})();
