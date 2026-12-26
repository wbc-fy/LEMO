import { expect, it } from "vitest";
import { profileRegionName } from "../../src/lib/profileRegion";

it("归属地展示只接收标准区域代码", () => {
  expect(profileRegionName("CN-BJ")).toBe("北京");
  expect(profileRegionName("CN-TW")).toBe("中国台湾");
  expect(profileRegionName("US")).toBe("美国");
  for (const value of [undefined, "", "CN-ZZ", "192.0.2.1", "某市", "ZZ", "cn", "<img>"]) {
    expect(profileRegionName(value)).toBe("");
  }
});
