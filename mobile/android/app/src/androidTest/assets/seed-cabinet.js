// 仅限隔离模拟器，结构与 offline.ts / useCloudJournal.ts / useDraftForm.ts 一致。
(async () => {
  if (localStorage.length || (await indexedDB.databases()).length) throw Error();
  const owner = "aaaaaaaaaaaaaaa", other = "bbbbbbbbbbbbbbb";
  const item = { id: "om_test1", ownerId: owner, modelName: "试装", cover: {} };
  const files = window.samples.map((encoded, i) => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    return new File([bytes], i + ".png", { type: "image/png" });
  });
  if (files.length !== 9) throw Error();
  function seed(name, store, populate) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => populate(req.result.createObjectStore(store));
      req.onerror = reject;
      req.onsuccess = () => { req.result.close(); resolve(); };
    });
  }
  await seed("lemo.cabinet.offline", "records", rows => {
    rows.put({ item, files, coverIndex: 3, parts: ["part1"], modNote: "试装备注" }, "queue:user:" + owner + ":" + item.id);
    rows.put({ item: { id: "om_test2", ownerId: owner }, files: [], coverIndex: -1, parts: [], modNote: "" },
      "queue:user:" + owner + ":om_test2");
    rows.put({ models: [{ ...item, id: "om_saved" }], sets: [], virtual: [], stage: [] }, "snapshot:user:" + owner);
    rows.put({ item: { ...item, ownerId: other }, files }, "queue:user:" + other + ":" + item.id);
  });
  await seed("lemo.cabinet.journal", "entries", rows => {
    rows.put({ version: 7, dirty: true, state: { boxes: { om_saved: [{ price: 99, logs: [] }] } } },
      "sync:https://api.lemo67.com:" + owner);
  });
  localStorage.setItem("lemo.cabinet.addItemDraft:user:" + owner, JSON.stringify({ name: "草稿" }));
  localStorage.setItem("lemo.cabinet.addItemDraft", "unowned-never-transfer");
  localStorage.setItem("lemo.pb.auth", JSON.stringify({ record: { id: owner }, token: "fixture-never-transfer" }));
  window.seedResult = 1;
})().catch(() => { window.seedResult = -1; });
