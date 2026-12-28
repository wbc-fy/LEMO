// 独立的离线同源文档。只读旧网页存储，不运行站点代码，不向网页注册 Java 接口。
(() => {
  const current = () => JSON.parse(localStorage.getItem("lemo.pb.auth") || "null")?.record?.id;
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

  const photos = [];
  const parts = [];
  let owner;
  async function collect() {
    owner = current();
    if (!owner) return { signedOut: true };
    if (!/^[a-zA-Z0-9]{15}$/.test(owner)) throw Error();
    const tasks = [];
    const added = (read("lemo.cabinet.added") || []).filter(m => m.ownerId === owner);
    const prefix = "queue:user:" + owner + ":";
    const data = {
      owner, added, tasks,
      draft: read("lemo.cabinet.addItemDraft:user:" + owner),
      setDraft: read("lemo.cabinet.setEditorDraft:user:" + owner),
      layout: read("lemo.cabinet.layout"), sort: read("lemo.cabinet.sort")
    };
    await database("lemo.cabinet.offline", "records", async table => {
      data.snapshot = await request(table().get("snapshot:user:" + owner));
      const keys = await request(table().getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"), 501));
      if (keys.length > 500) throw Error();
      for (const key of keys) {
        const { files, item, ...more } = await request(table().get(key));
        if (item.ownerId !== owner || key !== prefix + item.id || !Array.isArray(files) || files.length > 9)
          throw Error();
        tasks.push({ item, ...more, images: files.map(file => {
          if (!(file instanceof Blob) || !file.size || file.size > 5242880) throw Error();
          photos.push(file);
          return { size: file.size, type: file.type };
        }) });
      }
    });
    await database("lemo.cabinet.journal", "entries", async table => {
      data.journal = await request(table().get("sync:https://api.lemo67.com:" + owner));
      data.previousJournal = await request(table().get(owner));
    });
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
    const manifest = new Blob([JSON.stringify(data)]);
    if (manifest.size > 16777216) throw Error();
    parts.push(manifest, ...photos);
    return window.advance();
  }).catch(() => { window.transfer = { error: true }; });
})();
