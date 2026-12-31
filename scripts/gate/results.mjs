// 各探针各自计数，统一输出验收结果。
export function createResults() {
  let pass = 0, fail = 0, skip = 0;
  const t = (name, ok, extra = "") => {
    if (ok === "SKIP") { skip++; console.log(`SKIP | ${name} | ${extra}`); return; }
    ok ? pass++ : fail++;
    console.log(`${ok ? "PASS" : "FAIL"} | ${name}${extra ? " | " + extra : ""}`);
  };
  return { t, summary: () => `PASS=${pass} FAIL=${fail} SKIP=${skip}`, exitCode: () => fail ? 1 : 0 };
}
