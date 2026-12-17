import { describe, it, expect } from "vitest";
import { discover, inspectPost, postUrl } from "../../scripts/lib/weibo-posts.mjs";

const uid="7741654964", id="1234567890123456";
const title="核金重构";
const body="机娘 产品名称：交错战线 测试机 产品类型：拼装模型 比例：1/12";
function html(text=body) {
  const itemListElement=[{}, {item:postUrl(id)}, {item:"https://weibo.com/u/"+uid,name:title}];
  const graph={"@graph":[{"@type":"BreadcrumbList",itemListElement}]};
  return '<script type="application/ld+json">'+JSON.stringify(graph)+'</script>'+
    '<div class="username"><span>'+title+'</span></div><article class="article-content">'+text+
    '<div class="image-grid"><img src="https://wx1.sinaimg.cn/middle/a.jpg">'+
    '<img src="http://wx2.sinaimg.cn/middle/b.jpg"></div></article>'+
    '<img src="https://wx3.sinaimg.cn/middle/c.jpg">';
}

describe("厂商官微",()=>{
  it("只调度本人列表内的产品动态",()=>{
    const link='<a class="post-link" href="/news/detail/'+id+'.html"><div class="post-text">机娘开售</div></a>';
    const feed='<title>'+title+'的微博_新浪新闻</title>'+link+link.replace("机娘开售","机娘玩家返图");
    expect(discover(uid,feed)).toEqual([{id,preview:"机娘开售",priority:2}]);
    expect(()=>discover("7772681952",feed)).toThrow();
  });
  it("新款无须预登记，绑定型号、产品线和正文原图",()=>{
    const r=inspectPost(uid,id,html());
    expect(r.info).toMatchObject({scale:"1/12",series:"交错战线"});
    expect(r.photos).toEqual([["https://wx1.sinaimg.cn/large/a.jpg"],["https://wx2.sinaimg.cn/large/b.jpg"]]);
  });
  it("拒绝同名冒用、错误原帖、站外图片及未经复核的多版本",()=>{
    for(const page of [html().replace(uid,uid+"1"),html().replace(id,id+"1"),
      html().replace("wx2.sinaimg.cn","wx2.sinaimg.cn.invalid"),html(body+" 标准版 豪华版"),
      html(body.replace("交错战线","未知系列")),html(body.replace("比例：1/12",""))]){
      expect(()=>inspectPost(uid,id,page)).toThrow();
    }
  });
});
