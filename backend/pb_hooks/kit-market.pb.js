/// <reference path="../pb_data/types.d.ts" />
// 只读聚合快照，绝不返回私有店铺、采集地址或导入原文。
routerAdd("GET", "/api/lemo/kit-market", e => {
  const kit = String((e.requestInfo().query || {}).kit || "");
  if (!/^[a-z0-9]{15}$/.test(kit)) return e.json(400, {error:"模型编号无效"});
  const dir = $os.getenv("LEMO_PRICE_DIR");
  if (!dir) return e.json(200, {days:[]});
  let raw, reference = false;
  try { raw = toString($os.readFile(dir + "/market-" + kit + ".json")); }
  catch {
    try {
      raw = toString($os.readFile(dir + "/reference-" + kit + ".json"));
      reference = true;
    } catch { return e.json(200, {days:[]}); }
  }
  try {
    const data = JSON.parse(raw);
    if (data.kit !== kit || !Array.isArray(data.days)) throw new Error();
    // 快照可能比主档旧。只接受仍存在的型号，新版参考行情还要逐项核对发行版本。
    const current = $app.findRecordsByFilter("kits", "id={:id}", "", 1, 0, {id:kit})[0];
    if (!current || (reference && !current.getString("sourceUrl"))) return e.json(200, {days:[]});
    if (reference && data.edition !== undefined) {
      const keys = ["brand","name","productNo","version","grade","scale","productType"];
      if (!data.edition || !keys.every(k => typeof data.edition[k] === "string")) throw new Error();
      if (keys.some(k => current.getString(k) !== data.edition[k])) return e.json(200, {days:[]});
    }
    let last = 0;
    const days = data.days.map(({hour, count, cents, comparable}) => {
      if (!Number.isSafeInteger(hour) || (hour+8)%24 || hour <= last || hour > Date.now()/3600000 ||
          !Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(cents) ||
          cents < 0 || cents > 99999999 || (reference ? (count > 3 || cents < 2500) : (count < 3) !== (cents === 0))) throw new Error();
      last = hour;
      return {hour, count, cents, comparable:!reference && comparable === true};
    });
    return e.json(200, reference ? {days, reference:true} : {days});
  } catch { return e.json(503, {error:"行情快照无效"}); }
});
