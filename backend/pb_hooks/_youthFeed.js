// 只返回已发布的模型文字，不把用户图片、附件、购买入口、评论或原帖链接交给适龄页。
function pick(row) {
  const title = row.title.trim(), text = row.article.trim();
  if (!title || !text || title.length > 96 || text.length > 1800 || row.info.length > 4096) return null;
  const body = [title, text, row.info].join(" ");
  if (/https?:|www\.|[a-z0-9]\.[a-z]{2,}|[@＠<>]|二维码|加群|微信|联系方式|私信|下单|优惠券/i.test(body)) return null;
  const compact = body.normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, "");
  if (/成人|成年向|十八禁|18禁|18岁|18歲|r18|nsfw|nsfl|xxx|adult|sexy?|nude|porn|情色|性暗示|性感|裸|露点|露點|脱衣|爆衣|内衣|泳装|比基尼|情趣|乳|胸部|臀|私处|私密|血腥|暴力|赌|自残|自杀|\d{10}/.test(compact)) return null;
  if (/素体|素體|躯干|軀幹|身体|身體|胴体|胴體|人体|人體|body|human|胸替|胸件|胸型|美少女|胴|换体|換體|裸模|胸模|丰胸|胸改|大胸|胖次|内裤|内衣|美腿|女体/.test(compact)) return null;
  const girl = /机娘|機娘|机甲娘|雞娘|鸡娘|姬娘|畸娘|女神装置|女神裝置|30ms|mechagirl|framearmsgirl/.test(compact);
  if (girl && /胸|腰|腿|胯|肌肤|肤色|肉色|肌色|皮肤|無衣|无衣|换装/.test(compact)) return null;
  if (!/拼装|机甲|装甲|高达|水贴|配色|涂装|场景|模型|板件|支架|战车|飞机|舰船|水口|关节|背包|底座|gundam/.test(compact)) return null;
  return { title, text, category: row.category };
}

function discover(app, id) {
  const entries = [];
  const query = (collection, category, select, extra) => {
    const rows = arrayOf(new DynamicModel({ title: "", article: "", info: "" }));
    app.db().newQuery(`SELECT c.title, ${select} FROM ${collection} c
      WHERE c.status='published' ${extra} AND NOT EXISTS (
        SELECT 1 FROM user_blocks b WHERE (b.blockerId={:id} AND b.blockedId=c.authorId)
        OR (b.blockedId={:id} AND b.blockerId=c.authorId))
      ORDER BY c.created DESC, c.id DESC LIMIT 60`).bind({ id }).all(rows);
    let count = 0;
    for (const row of rows) {
      const item = pick({ title: row.title, article: row.article, info: row.info, category });
      if (item) entries.push(item);
      if (item && ++count >= 6) break;
    }
  };
  query("posts", "社区", "c.excerpt article, c.board||' '||coalesce(cast(c.tags as text),'') info",
    "AND c.isAd=0 AND c.adLabel=''");
  query("mod_parts", "改件", `c.intro article, c.category||' '||c.fitText||' '||c.displayBody||
    ' '||coalesce(cast(c.fitScopes as text),'') info`, "AND c.displayBody IN ('mech','vehicle','none','')");
  return entries;
}
module.exports = { discover, pick };
