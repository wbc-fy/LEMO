import { createHash } from "node:crypto";
import { mockKits } from "./mock/modparts";
import { kitArtSource } from "./kitArt";

// 按品番固定已核验的 [官网目录缩略图, 单品页]。禁止同域串图或替换成第三方图片。
const verified: Readonly<Record<string,string>> = {
  "MNP-XH01": "e13a74ad15824b52e538e811f9599de145e0bd6b9f799f35e0b51c059e27a880",
  "MNP-XH01E": "66158f872bebbf330bc6aba9bdce1a1949ba75597b1c0e4cd4af595c1d00a89f",
  "MNP-XH02": "87ae169ef598bca0ba3a46c9df18fbeccb384883248ef5f5b06c7b829b5eddd5",
  "MNP-XH02CE": "59f148e184ca92fed1550e7ecd2c826ce1817663e9c4edc3002e29241d1f8a4c",
  "MNP-XH02E": "b4266e6109202acb5508b36ba52971a587bcf116804c7fcbdb3c9f9a22dfd3a0",
  "MNP-XH03": "6939af9a4b98f2807089a7adb5b72bc951a9d3986dc90f14a0bb2d7e40a7cd9f",
  "MNP-XH03T": "d98cb8f6de0384952cf55e6c6005d2c170fc23098d1e89ff45ff572c13ca1257",
  "MNP-XH03E": "f106cf872ceed6957972948d7ad3bae78f81f222bcbaab92987ff1eb5e0885c8",
  "MNP-XH04": "2376028eda3ced5b12a7be1804a9ff2211a068bc996e0a0a30610ac6f780aa04",
  "MNP-XH07": "f6cd3a9b2d4b43707c3d2d0a00993af4d15fe18c7d92e5ce7b72d7066d825762",
  "MNP-XH06": "0df72c048662764dd4f4cae349fe24f99974799a42ba21d7431d92cf6f555bf8",
  "MNQ-XH01": "88f72b2fbb0aa0c15489bc3e976b8491b673b47f9061413e6b25e1caaf56c4f8",
  "MNQ-XH02": "3d51f6653c8842451ca6006dd9e6899a3753854d3ce0152f2118ce04e7e8afe7",
  "MNQ-XH03": "69981aea929cc49248b0726c5e7e3bf367f2330fc7361ce9ba8ce6a7a2e49890",
  "MNQ-XH04": "a677a98db63bd92e695318975b22f11a154e0199771ae38a902b5c6e472c64e8",
  "MNQ-XH05": "1356ce082e18cdda3bcebd93bf36e1bdaae0160a352a79109c7452283895fcee",
  "MNQ-XH05X": "72fb230fd3cbabe59fdbc77135e33b72147651eacc34bc9f846f32b1cd67313b",
  "MNQ-XH06": "20ddbc79debaf0c171e717594c9b4e12a313cc30962b83ea33ee7ec47b166852",
  "MNQ-XH07": "e47752b86c45150ec53e5627e4cb31a11c0fd9bb70e40ecc577564c7a37ca25a",
  "MNQ-XH09X": "761478621eb99b2a7ddd178eca83f199e187ae8526d17d17f46bdd9ee6f60863",
};

/** 原站分享卡片只在本机演示时解析。正式图库用 kits.photo，避免将预览配置打进客户端包。 */
export type KitPreview = { image: string; page: string; site: string };
export type KitPreviews = Record<string, KitPreview>;

export function readKitPreviews(host: string, backend?: string, raw?: string): KitPreviews {
  if (backend !== "mock" || !raw || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return {};
  const result: KitPreviews = {};
  try {
    const pairs = JSON.parse(raw);
    for (const kit of mockKits) {
      const pair = pairs?.[kit.id];
      if (!kit.productNo || !Object.hasOwn(verified, kit.productNo) || !Array.isArray(pair) || pair.length !== 2) continue;
      const source = kitArtSource(kit);
      if (!source?.official || pair[1] !== source.href) continue;
      const digest = createHash("sha256").update(JSON.stringify(pair)).digest("hex");
      if (digest === verified[kit.productNo]) result[kit.id] = { image:pair[0], page:source.href, site:source.credit };
    }
  } catch { return {}; }
  return result;
}
