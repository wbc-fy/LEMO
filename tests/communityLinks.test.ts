import { expect,it } from "vitest";
import { communityLinks,communityPostId,findCommunityPost,originalLink } from "../src/lib/communityLinks";

it("站外导读逐条有署名与唯一原帖",()=>{
  const urls=communityLinks.map(item=>{
    expect(item.credit.trim()).toBeTruthy();
    expect(item.summary.trim()).toBeTruthy();
    expect(findCommunityPost(communityPostId(item))).toBe(item);
    expect(item.paragraphs.length).toBeGreaterThan(1);
    const url=originalLink(item);
    expect(url).toMatch(/^https:\/\//);
    return url;
  });
  expect(new Set(urls).size).toBe(urls.length);
});
it("平台编号不能注入跳转参数或外域",()=>{
  expect(originalLink({platform:"闲鱼",id:"123456789&redirect=x"})).toBeNull();
  expect(originalLink({platform:"哔哩哔哩",id:"https://example.com"})).toBeNull();
  const id="0123456789abcdef01234567";
  expect(originalLink({platform:"小红书",id})).toBe("https://www.xiaohongshu.com/explore/"+id);
});
