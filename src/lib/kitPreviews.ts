import { createHash } from "node:crypto";
import type { Kit } from "./types";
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
  cnmodel00000001: ["Bow Tie Cat Toys", "4d04beb370b079f8bc6c0b3560facfb912f1c879f642395c695b73e22b7b15d7"],
  cnmodel00000002: ["Bow Tie Cat Toys", "1d618b95d875ad88ce29726fd156f1cac3553abe153fa960ff25aa3bdc6785de"],
  cnmodel00000003: ["Bow Tie Cat Toys", "a5b0bd1efd4715ce6c2cc3bee83ddbd0960345c6e536e9e9b51f8afc95bd8129"],
  cnmodel00000004: ["Bow Tie Cat Toys", "0daa021b99bb5b098352715381ba87121bb0dc06a043ea659f66a896c6d17626"],
  cnmodel00000005: ["Bow Tie Cat Toys", "0a6c21d438a4d498125ad509ef5022678778627c250a91f78a337ec6e06f0000"],
  cnmodel00000006: ["Bow Tie Cat Toys", "b4513808b336d9d7135adf786bf7eed1deaf24638b94024b71da4d7ac54af1a3"],
  cnmodel00000007: ["WAVE（本体图）", "30eebe5740b88df2de905c617630e276901daf2de88f2142f9804b0b8046b303"],
  cnmodel00000008: ["Bow Tie Cat Toys", "099e598f534ef90ace0a46c8d293ebadba24988463f3412e5a32abe730181db8"],
  cnmodel00000009: ["Side00", "69a465ffed10a0f3715c04488773eebc93255b7c0242cc71005ebe7ef125516e"],
  cnmodel00000010: ["Bow Tie Cat Toys", "d88044bb144ce7e5aea3cb8ab760097f31b0dff57af86386a51b465d4520e15b"],
  cnmodel00000011: ["Bow Tie Cat Toys", "a3ec255d2444fd39d180891d65e68ab7cea8595634d3bf55b0563c5ff0e2d63a"],
  cnmodel00000012: ["Bow Tie Cat Toys", "be64d50a8f44593ad6b27a95487467b91263090fc824201d7f2ad0a503b0c566"],
  cnmodel00000013: ["Bow Tie Cat Toys", "9a2157a2242919f13c4b3a023fb72b61196ba44f67aa96829ab70584c1a9f42b"],
  cnmodel00000015: ["Bow Tie Cat Toys", "091a4b8aeaf923dc6d2d02efec5ece7017016f11900dc4d3fee6a35c3289c8ac"],
  cnmodel00000016: ["Bow Tie Cat Toys", "24b6b590500ca0000aa5eae76e0509026a6a77de0ce0ec8c19224351ba073b67"],
  cnmodel00000017: ["WAVE（本体图）", "1d5df17e93d9ff2b98cdb647b6e40757d7cbc572433a333cb7de0d26e0378d7d"],
  cnmodel00000018: ["STAR Model", "c8ab9af9ad9a889aeb22f343f2e41b76816e9d7d262585dd8779577e5e2ca49c"],
  cnmodel00000019: ["WAVE", "be64b7514e0faf40204f428dc813f4077e8341c1c3aead14bc9d838133c76774"],
  autode76e61a37e: ["Bow Tie Cat Toys", "2892ed9fc4e9309f3b101d3e930a7659b30eeeee523524ed9b5940c91c68bb79"],
  autoba2001fcbec: ["Bow Tie Cat Toys", "b3c0a270cb6e5b6e853ec6de767df8593f62486b581dc7f6bec55e888fd0e5f8"],
  autofb7c07774d3: ["Bow Tie Cat Toys", "780b9162240daac79f0b967eb0c44d32e32325d85cde8ac521047b832025cac0"],
  autoee09eda02bb: ["HobbyLink Japan", "9102c0eac377a830d1084ea0a4dc330c7b578cf02053a3468d1543a7e7f391a1"],
  auto85dd96ab569: ["Bow Tie Cat Toys", "df2acf0c2b5e776302882959bff41dce418a7b48c9afa03577903fa18be24409"],
  auto6e37707186c: ["Bow Tie Cat Toys", "156f928a1c32633a561e9177f2b9c795fc994298f1286030a90fb28329ca0123"],
  auto7bedc9246b2: ["DL Model Shop", "54c7daec609ae110c8b8684e63796c009a22318881f3dfaef8c8ac102e268f92"],
  auto1f0064bbef6: ["Bow Tie Cat Toys", "3a542cc240cd1a398196154d28cbee6f0d2dfb6c3fc542e7f20791f59263ba46"],
  auto295ad7a9dba: ["Hobbybase Vienna", "58f80d16628f476c889ef4e8dab054d5cf964d0fd99df7bc17f4873c9bd77fd4"],
  auto43743c80928: ["Navito World", "7d33a580a54af30a0fc504ae65a7dcc7f70b890e9a9939df370d056fbd56e757"],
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

export function readKitPreviews(host: string, backend?: string, raw?: string, extra: readonly Kit[] = []): KitPreviews {
  if (!raw || !isLocalPreview(host, backend)) return {};
  const result: KitPreviews = {};
  try {
    const pairs = JSON.parse(raw);
    for (const kit of [...mockKits, ...extra]) {
      const pair = pairs?.[kit.id];
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(url => typeof url === "string" && url.startsWith("https://"))) continue;
      if (pair.some(url => /^(?:[^/]+\.)?hpoi\.net(?:\.cn)?\.?$/i.test(URL.parse(url)?.hostname ?? ""))) continue;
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
