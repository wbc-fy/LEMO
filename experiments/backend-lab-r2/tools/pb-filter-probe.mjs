const base = "http://127.0.0.1:18190";
const filters = [
  'status="published"',
  "status='published'",
  'status="published" && isAd!=true',
  'isAd!=true',
  'id!=""',
];
for (const f of filters) {
  const qs = new URLSearchParams({ page: "1", perPage: "1", filter: f });
  const res = await fetch(`${base}/api/collections/posts/records?${qs}`);
  const text = await res.text();
  console.log(JSON.stringify(f), res.status, text.slice(0, 120));
}
