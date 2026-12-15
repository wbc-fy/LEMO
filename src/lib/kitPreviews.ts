import { createHash } from "node:crypto";
import { mockKits } from "./mock/modparts";
import { kitArtSource } from "./kitArt";

// 按品番固定已核验的 [官网目录缩略图, 单品页]。禁止同域串图。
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

// 第三方分享图独立署名。将型号和品番一起校验，避免记录换版后继续显示旧图。
const supplements: Readonly<Record<string, readonly [string, string]>> = {
  cnmodel00000001: ["Hpoi", "1e6c9159d71076867d9b8101659894aaf6616408bade2db806ed1859a07c1546"],
  cnmodel00000002: ["Hpoi", "56e047df8b306aa5ed751aab36b9fd245210371ffbb9adb28fdcf396a0b96b76"],
  cnmodel00000003: ["Hpoi", "96f677bf12d3c94951bf39ab16b040348258e122b885b776fde460c08a6526b3"],
  cnmodel00000004: ["Hpoi", "d4cd714223f3e5ab05326b6ec30357bad726d1d681e45440858498d82de81506"],
  cnmodel00000005: ["Hpoi", "1eaa87955108b976138cf58597db274eae42d4cd180df69ab962ad7c37a9cece"],
  cnmodel00000006: ["Hpoi（共用本体图）", "77f8b484b9b5746114189bae3d6353689873c81d56df4f6e1e5bd70601532fbc"],
  cnmodel00000007: ["Hpoi（共用本体图）", "5a7024aac40aa72232f44ec90db4528eda9d35bc761c464097ec156a243e11a5"],
  cnmodel00000008: ["Hpoi", "9cbee0b271ded725b186d659cc932dd670874161f4dee337508beab00dfc09fc"],
  cnmodel00000009: ["Hpoi", "38dce7cd3b4cc9e77efaf0772947eea56ab01d632917bc402d285ce9d914272b"],
  cnmodel00000010: ["Hpoi", "3b9ca8fbe8382df8a127ba149b960fdf3fa93ab8041f6c38e0821c8c3604752f"],
  cnmodel00000011: ["Hpoi", "57207f1d8f508cc1a01d629af683aef24ec6c500e185aaf02ac0d016942d84d7"],
  cnmodel00000012: ["Hpoi", "ff51d46964107297820d3947e12a4124617d2178528e715f928ee61c261b533d"],
  cnmodel00000013: ["Hpoi", "b57a6ba0450617dc837f2f767878447653b17aee6ed99b62e66fd9626d51efcf"],
  cnmodel00000014: ["Hpoi", "08ff96fe0e75652d2a59e268d074faf9529a1cc2ac490edebb901caa3f3fd207"],
  cnmodel00000015: ["Hpoi", "39e723e407891f5df900b98c665f980fd4692ff1c45bfd8126c87630dbd8e664"],
  cnmodel00000016: ["Hpoi", "248da339b5f3f7215b0494e93b5e3e0f7cbedc7096b5865280e9a34fe156bbd7"],
  cnmodel00000017: ["Hpoi", "61c28a18ecf2b35d371534a8a55f564d9fdeee8a4fca60253abe0255eea2638d"],
  cnmodel00000018: ["Hpoi", "514021f85dced91ba6baaff3db98c1a0ae7c209dad1e4693e03a60dbb6181faf"],
  cnmodel00000019: ["Hpoi", "4f9b522726194e47ae4091ed9856774b9b04b111cd654db03f9cfd1375eaee7d"],
  cnmodel00000020: ["Hpoi", "db3ab6807dfc53b87392487ffaea4063996a6be64f7d73a260234eb6fed63fed"],
  bandai002316367: ["Newtype", "6c2cb2b2bb4da3a9961ac159c9e78ff300fd843216ce3d9e923b8ab821d3c777"],
  bandai002143383: ["USA Gundam Store", "bdaccbe9c9aba323a55bb31e6cf41a93179764d5cce6f9170f321ac0bd01195e"],
  bandai002304000: ["Newtype", "a7f57cb7cfc6122611fe5b3212d933da97abeae19a667ab6ba38aceed6d96b8b"],
  bandai002583176: ["Newtype", "959f401f9f145c9c65268c94bd771a63234b16633123344daa93354b8830f75f"],
  bandai002211988: ["Newtype", "8396d4629116ed7b6573babaabe80d447457c63001576466144be5b586b20c50"],
  bandai002000728: ["Newtype", "4567b854aeee1d0012382927e43a46aa9bbfb4bfcc972a3f0e0946702e520c1a"],
};

function digest(values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

/** 原站分享卡片只在本机演示时解析。正式图库用 kits.photo，避免将预览配置打进客户端包。 */
export type KitPreview = { image: string; page: string; site: string };
export type KitPreviews = Record<string, KitPreview>;

export function isLocalPreview(host: string, backend?: string) {
  return backend === "mock" && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

export function readKitPreviews(host: string, backend?: string, raw?: string): KitPreviews {
  if (!raw || !isLocalPreview(host, backend)) return {};
  const result: KitPreviews = {};
  try {
    const pairs = JSON.parse(raw);
    for (const kit of mockKits) {
      const pair = pairs?.[kit.id];
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(url => typeof url === "string" && url.startsWith("https://"))) continue;
      if (Object.hasOwn(supplements, kit.id)) {
        const [site, expected] = supplements[kit.id];
        if (digest([kit.brand, kit.name, kit.productNo, ...pair]) === expected)
          result[kit.id] = { image:pair[0], page:pair[1], site };
        continue;
      }
      if (!kit.productNo || !Object.hasOwn(verified, kit.productNo)) continue;
      const source = kitArtSource(kit);
      if (!source?.official || pair[1] !== source.href) continue;
      if (digest(pair) === verified[kit.productNo]) result[kit.id] = { image:pair[0], page:source.href, site:source.credit };
    }
  } catch { return {}; }
  return result;
}
