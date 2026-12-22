// 仅在现有 Web 容器内运行。输入是公开型号列表，输出不含密钥、响应头和错误正文。
const env = process.env;
if (env.LEMO_WEB_SEARCH_PROVIDER !== "deepseek") throw Error("未启用 DeepSeek Search");
const key = env.LEMO_WEB_SEARCH_KEY || env.LEMO_AI_API_KEY;
if (!key) throw Error("没有搜索密钥");

async function search(query) {
  try {
    const r = await fetch("https://api.deepseek.com/v1/tools/search", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({query, ori_question: query, count: 6, need_content: false}),
    });
    if (!r.ok) return {status: r.status};
    const {results} = await r.json();
    if (!Array.isArray(results)) return {status: "invalid"};
    const hits = results.slice(0, 6).map(row => ({
      title: String(row.title || "").slice(0, 180),
      url: String(row.url || row.link || "").slice(0, 800),
      text: String(row.summary || row.snippet || "").slice(0, 700),
    }));
    return {status: hits.length ? "ok" : "empty", hits};
  } catch {
    return {status: "network"};
  }
}

export async function run(queries) {
  if (!Array.isArray(queries) || queries.length > 24 ||
      queries.some(q => typeof q !== "string" || !q || q.length > 240)) throw Error("批次不合法");
  const answers = [];
  for (let i = 0; i < queries.length; i += 4) {
    if (i) await new Promise(resolve => setTimeout(resolve, 500));
    answers.push(...await Promise.all(queries.slice(i, i+4).map(search)));
    if (answers.some(a => [401,403,402,429].includes(a.status))) break;
  }
  console.log(JSON.stringify(answers));
}
