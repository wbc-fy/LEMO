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

// 核验过的官方与第三方商品图独立署名。将型号和品番一起校验，避免记录换版后继续显示旧图。
const supplements: Readonly<Record<string, readonly [string, string]>> = {
  auto8db033d63e8: ["BANDAI SPIRITS", "5929baddf0b5341a2f2ec2982be48d8bb98aff6f8771585ef462c53983fa40d0"],
  autof7369a231e9: ["BANDAI SPIRITS", "a6997c9470a595964c51f448d12be5a694f3fbc8d55d43927298cda503ec2ff4"],
  autof5db4025e98: ["BANDAI SPIRITS", "82223a8faf66aef71b8b055ca7bbb86e42a6711c3672907289d2ad96f87fe525"],
  autoec47d16e4dd: ["BANDAI SPIRITS", "2a9d27161abd2b89eacc460f5fa5f3393f5750d8dece5a0bf05f7f12338e40b4"],
  auto998533e3037: ["BANDAI SPIRITS", "943c502488886e8807142efd0f677ddd151a15c6b03245f6c5c52ce0cac5cff3"],
  auto460d62f3e8a: ["BANDAI SPIRITS", "e1ceba18e4efe865d0e4ff8ef7f6b737c9143f5e7d6a99501908fc2b5551cc85"],
  auto24a9fcbbca7: ["BANDAI SPIRITS", "cecd3a3e1e7e59d0120316cd3683a1b08ead9c2dc58f5086bba1c1cf1ce5c776"],
  auto80979671864: ["THE GUNDAM BASE", "cc7b4a35286414596b6b003ee98c52c457d2d65fca03cac8b60d4e72de62ed52"],
  autoc293fa035fe: ["BANDAI SPIRITS", "87f1b3a201241e5860c08d517b12fd1b4c0f798daf454fcd608b362adeab8fbe"],
  auto51bb3c64e19: ["インサイド", "4e01c9900b0a9d6941d8f481bf65f1fc440012a646c5d0cdba694e8342a3cc7d"],
  autob93c10f2b1d: ["BANDAI SPIRITS", "cdf7a2155ced5e7c5e641ef51193a07ea48b5fc19b208251beb59d7fc9bfe711"],
  autof123241d7db: ["BANDAI SPIRITS", "a072d53ceb3eba0c8a7d9ec5765eb084d321411b55a189da753231929ecba21c"],
  auto579e4785b8d: ["BANDAI SPIRITS", "0e0e003461c3a522490605bc9d4d8ed82a54aac536fe2a16072011336c4982d5"],
  auto66ae893b099: ["BANDAI SPIRITS", "5472dccb14a0ec7c0d1d2aca385a698fbfc1bd1b002583653c4a8c68dfe76833"],
  auto63727283dae: ["BANDAI SPIRITS", "e9ddf18a38d5dacb8426c0c22fa0e629e99a06dcb6dd0a3286fe5d357adcc808"],
  auto3b1d10709dc: ["BANDAI SPIRITS", "e49290290571f168d38d5099051b24e46a532e1758a661b10312494bf7bb9a04"],
  autod21de8ad5a8: ["BANDAI SPIRITS", "afc56a1ec8aea5711f32e6795d4aedb5f682635a895cc456cc9e76676c4bb382"],
  autoaeec25fc90a: ["BANDAI SPIRITS", "699639bf8ba9a3792cd885b481d1b730dac54934182c218d63d7f5b8a1e4c69e"],
  auto08a86fb5e5a: ["BANDAI SPIRITS", "b29f00ccc58f24482b69022c378c5365db8673e425034c1b7695b05ede6df19a"],
  autod99cc6c4482: ["BANDAI SPIRITS", "50d6fc925f9c36f19d0cc3846e133edab5cf4f99a5668ca00a7f722c1951c67d"],
  auto2da09485fe4: ["BANDAI SPIRITS", "7fe8827ef0221bf0849faac67babb356df18930180b6e6bf9dd6257700afe98a"],
  autodea2b411fd7: ["THE GUNDAM BASE", "ccb424375d59fbdedeefe96d3ca9986beae822e2d90505a9f503a6c5e7a869d2"],
  autoc887c0ea6eb: ["BANDAI SPIRITS", "b52b56b617c5579a5c42264d1c3201aab2e6c6f7ef1e4f0878eb2db472837067"],
  auto576e7db7d9e: ["BANDAI SPIRITS", "3006e45e683454e506492f0417844a0e2a94ac18d2927dd4fafab66180cbf6b6"],
  autoc0412f4cf4c: ["BANDAI SPIRITS", "bb70a92b38d7a3f2ee201367dbf82548ef742670a98533bfa707b8cff55945ce"],
  autoef4b5edbd21: ["BANDAI SPIRITS", "794b3a664bc49243738f2be3d2a3257a199cf2093745b199bd7013bab946aa9e"],
  autoaf18fa63890: ["BANDAI SPIRITS", "9a6fc74c1206778212066abf0d1b9e1f913be78261ac37d3eb89612624ca56b5"],
  auto98b7bd42370: ["BANDAI SPIRITS", "c833eec067f512fed94fd18042b560c2ec5ef8d6675998b3a654daf0f192599c"],
  auto1d1f6cc74c8: ["THE GUNDAM BASE", "5bdb391f67205502c6f94b36e1723bc9675cd750d71089243cbba4593cccbfb4"],
  auto2035f8753f4: ["BANDAI SPIRITS", "6cd2b63a378d0d021adee916a0309c857550adabd649e91fc20bf57310938317"],
  auto69578c8d01a: ["BANDAI SPIRITS", "09179ef85f1627b18fc8aa49541584802002bd5ac398a2b21162c8a694b7eb41"],
  autoa3d86f6afb3: ["BANDAI SPIRITS", "849868c869d142ddbc5864ffbf1bd12c875968ee1877dc6c821c1816811c1e92"],
  auto6f74b21a23c: ["BANDAI SPIRITS", "f5ad7ed3f5a0be9a96f0a7afde84d30d713021b9610ec86b4f29b098816db2a3"],
  autoe829c23aab5: ["BANDAI SPIRITS", "54f177aa2b1d7748accb208fe1fdd785a54fbaf8adc846f827621032a0cf7e29"],
  autoc55f07dbf2b: ["BANDAI SPIRITS", "7ae3d0f5f8ee8369b5ff20989741c35ae6eb32bd3fc1d31e3fe3db4b66c2d8b5"],
  auto0616668a860: ["BANDAI SPIRITS", "8c0c1198ff6b0ee04b4345353b5cda4ab6fa0cc6164908c4fa4e9643c3dbd4b0"],
  auto4fba8537b33: ["BANDAI SPIRITS", "c266635e5dd51c13375ed8c277e8409d5c919f0903bada79a4278309b0d840b9"],
  auto04b5724beec: ["BANDAI SPIRITS", "b685db9b220edff02bddd52bd8fa243360f9fb72430b2949fb52a6ea15b3c511"],
  auto48d9984392a: ["BANDAI SPIRITS", "e2eb65489f0e1f84119b7f4452d400a46aa9b13202f60c54cae5ad192e9e258c"],
  autof63d60f5120: ["BANDAI SPIRITS", "24f09d365dd2fabc7ca70c3076048d12cd2e605e3bfe2fe768655c13a41a5f4c"],
  auto4fc86c87700: ["BANDAI SPIRITS", "fbab7a08df7364beb73263fc25add29d65075473c9c7e06df57663575c7ac700"],
  auto8cedeba3e6c: ["BANDAI SPIRITS", "36dae6c1fcf7c1008ed50309ca42c335835ed4765ff3840541e35868543bf4d5"],
  autod02815ccd2a: ["BANDAI SPIRITS", "64e60feca016bf1e8b3e4a36c02f3b891a8fd5142ad0044a7d4f67fbd5caca0a"],
  autoabe4c0da9df: ["BANDAI SPIRITS", "cae5ff26fc5dd051cc87f3280bf3c7ac35e2af2ac23664c59de9b45aa71abbf2"],
  auto037f502a99d: ["BANDAI SPIRITS", "555e5d3eb9b740781f01eff0885653e6f746e7c1a8f4a2b72e925a77e2cb0814"],
  auto78cc4cb8b27: ["THE GUNDAM BASE", "f391723932d8730dcab7ca0e034a7e1d3cc64eedc411046cc70037f9f330a9cf"],
  autob1344da28c0: ["BANDAI SPIRITS", "3466bdabd6692787f65bbaf9deb47a41a139352728cec3da4db03b4cf3411168"],
  auto98c01750aca: ["BANDAI SPIRITS", "100173866a75bbc75155280122d888274fe1706b308aae66c519a22d466d4a53"],
  autof1ecfd7c124: ["BANDAI SPIRITS", "aecf105671a3283ba6bfa95494178b4475842b71f6632e38d38ca38dfebf25f4"],
  autoc8f74053bfe: ["BANDAI SPIRITS", "31cd22a76e0053208ce801944de00bfc339bf1b1b555bed00a9a0078b99195b2"],
  auto59f747cd02d: ["BANDAI SPIRITS", "dff4f5e6f2f3127131b292a6a591fe67b4734647cee3fdb2c3657b5d3ff8bd00"],
  auto637756026b1: ["THE GUNDAM BASE", "5aab4d6d004ac1b08ead9524f7b76cadde0643b16ae8b59de2fb0dd0ee4b2170"],
  auto33331febf3b: ["BANDAI SPIRITS", "9dfce395a8c3c39e0135aeedcde6f22c08af1a540da5ef890bfb4d115a86ebde"],
  auto9dddb539be0: ["BANDAI SPIRITS", "45bd1c901240588d320ee6b45d53f9792907960df3f1c580e0b0ceb7253ab200"],
  auto2b456ed8192: ["BANDAI SPIRITS", "0f000f97f184c8ac1480eaf6197b14e1be08fcad5653e09c37174cb8e96f5e23"],
  auto1a62bfa280f: ["BANDAI SPIRITS", "1d9bd039cf78dd4985129b44e1852514f6ae240e705ffcab115095f78b51dadb"],
  autof9ef7b4bf14: ["BANDAI SPIRITS", "220e514704261b664526dc52676367599a97b4f4fd586366867a9d23c7db377f"],
  auto80a6ccc668c: ["BANDAI SPIRITS", "cb90c197d6985a31a9b99218384fe44eafdab741227d6a50b4b5fe31c42302e1"],
  auto0d1c806cc61: ["BANDAI SPIRITS", "a0259ed3143a836b0d606c8183a23a9270ffa8bf27215733603d85e84434a109"],
  autof067d9feb72: ["THE GUNDAM BASE", "6973f655321ad19ca40911b3f32e62f595e2ab80d3728e143d64b65ed6519b33"],
  auto361530fbf05: ["BANDAI SPIRITS", "1924a1597e6a8ffe0beab8029dbbbe00064ec45d8c3d2d4cdf1c86cef0063b38"],
  auto4b32836dc2b: ["BANDAI SPIRITS", "9989dc3ed6b1236b6833eb8bc03b223023145d2753d67b1fd894aa3fffab20a9"],
  auto405b792f717: ["BANDAI SPIRITS", "60aaa6f7a138dfa9f1e786b5c4632f62939e58bb3bda10edc58e6cc0850e76e9"],
  autoe1c818c7cfd: ["BANDAI SPIRITS", "469c51a270603745c95a2612e247ba4260be7f1b442e41ac2996a88b3c89a9d2"],
  auto39d2d5cf9de: ["BANDAI SPIRITS", "84c50a3d0a5769a5a3e663b2fe035132f446c5844fc8ea5b0b9fc7da3182e8af"],
  auto45bb645f0ac: ["BANDAI SPIRITS", "8af2c9ad1302278bc3760ed075f5a0916de206ec52344956c69586f073c168a5"],
  auto86437b0029a: ["藏玩阁", "9d570ab6497ea75c60228b69b5b7aed526bb3a3f1d1e4b5071ccfe01aa03c901"],
  auto9aa69299f79: ["藏玩阁", "a4e7c529b13d8e097bfc304810e24a394eedf6456da53575b4efc607c53e1e6b"],
  cnmodel00000020: ["WAVE", "2ff2564feb280fb5f29ed1b9d0c78bfa77795182dec669f37db491653fb159ba"],
  auto0fba4bb442d: ["Nin-Nin Game（绿色款）", "60ca0eb8e3c004a368e02182e1fcaf0313731cd1614e09ec4b0612578b908245"],
  autoa4b72beead6: ["Bow Tie Cat Toys", "183b7084fdb3b1ca0d8a2441a4220c9faf8c69b4d8fa0f79e3accb96aa55239c"],
  auto174ff8b5781: ["Bow Tie Cat Toys", "48e468625183fbb26de3d8b6796cc042d70b7cfb87d584c08eafe439c0ce93b2"],
  autod1c42c71980: ["Bow Tie Cat Toys", "a7d77bca21fdef0d794f55ba03af7a2039798b935630e791b65b0af33dbb14cb"],
  autof3b5af41594: ["Bow Tie Cat Toys", "08956c123a93c7928a9316813e1bdab9ea3d786037d5e8be2bb465f2abf59ca6"],
  autoe9d4926aa16: ["Bow Tie Cat Toys", "72c88dde9f88f143af8149d8874d33c4c8662f8a5af8f860875111430c31a3d0"],
  auto182fbe13608: ["USA Gundam Store", "d450c377b9115fb92ca288bd7a2f2cb822dfe4651ef05bf5415db73bd6e0da9c"],
  auto68df1b78053: ["模寿", "b7af0b2081eff823660d8b8b776fe2ebd44c78e17e4c12642d083a13d4cc45d5"],
  autoaf8e9b110b5: ["模寿", "913456901c60f17f1d78e29f05cd826fcb257635d2ec27a0a17767f380e6320f"],
  auto3d6b31b26df: ["模寿", "1f711ee4fa8a540ba6b58cac5eecc096e083ccd82d8ec4e6053f29ba836c4995"],
  auto12b9c65cf55: ["77figure（宣传渲染）", "d3331d3397edf30098c8046c9cdfa8a8f273955fc326645046988d06a261c1da"],
  autoa4bff7ffe06: ["模寿", "09d4e2270aae3092b24c7f8f0fe50aceab5a4a202918565d7de9bc544ed4d23a"],
  auto87159e12d09: ["模寿", "4607b21fbd2cbcdb4464491f440a127641c278d976a557de05c8edc2bafbd187"],
  autof98935e8398: ["Bow Tie Cat Toys", "c7f09eb2a5c74d78dc3eb7f146be1e80278e8aa8288039a414d17c576681e14d"],
  auto62e1cda237a: ["Bombusbee", "594555549d52cae758555d7c5ffa009993c124fcaff050b14bda84f95e9053bf"],
  auto1de21236ca9: ["Bow Tie Cat Toys", "15fed3389153d83fa6608997990aed40a4f12c2102784b6a2421fb7d52cdb346"],
  auto0da7d1f7c72: ["Bow Tie Cat Toys", "9f5c7381164f1f9762179b0540409e7ce9c13e0c0e0a808670767edac59905d4"],
  auto3d23d5476c4: ["HobbyLink Japan", "85bd667b884ef53008e40286ee72b3371bdd90c9957ab42daf7acd409fb55215"],
  autof38f10a8710: ["Bow Tie Cat Toys", "aa35dd851887adc331ae0585f07989812ef2b079256fc1008a3ad606fe411ef0"],
  auto5ea2c6416cb: ["TX Revolution", "dbcf45edfcb226b542ff0f6276261ee5236fda3aba461d5424b7b0435efd7fbe"],
  autoaa16034c4f6: ["Gundam Planet", "0db883766614381e8ae1dc93f5f5d0294fb6ba41b1dba397778d182e191f4985"],
  autob136a08d729: ["TX Revolution", "b2997e636890398784cf1cc7de3cf427bcfe3d83f4d89d948b7a698241777af5"],
  auto92050b8c77c: ["天利模型", "376015d88bde2ef321a4993451d8c92aae24f53c449f96b588d161e72ac2710b"],
  autobb0727874f6: ["Gunpla San", "026663a9eee853cd07a2a60e146149f7964b9cf4b773dca13e435ca3d6164095"],
  auto8c516c9113b: ["Cool Dragon Hobby", "0e1eff3a26dfb5f42bf9bc58684b725ac4a5fa4a06d9eaf35d78ace155709c83"],
  autob4ed3828a2c: ["Nin-Nin Game", "402e35305cec7de83d1a1276822622b96a7effe67057308e0a567665ea8dd3ac"],
  auto45cd2f089c9: ["USA Gundam Store", "69451914727ca428209be8dd8c8e4e0c092943e5ea6d78113135e6b1b4c6dc5a"],
  auto6f41e7d00df: ["Bow Tie Cat Toys", "6cc21623bbeee9b180cda01ec6ec7a2eeb1d491e569c53fe090ffe48f209a2a6"],
  auto086bc79b885: ["Nekotwo", "b0497ed7f888bd8bd32cf79afd416db45dca044ab9d8ec5754726e6298a331f4"],
  auto0e826d71623: ["Bow Tie Cat Toys", "852118eb5b36d1b088aca04e00f7e782a08d95edbf4ba0d0d0aa2a295e3a1fda"],
  autoa820bbe6133: ["Newtype", "1bf6d9cfa31215f39f595236cbc561a8e697ff97d85e2dc94cf13706f4ae6873"],
  auto0bfeb0925d6: ["Bow Tie Cat Toys", "1a1382ead6943564769857187f3a283bd0f956c94d27655e0b71739cd9b36e57"],
  auto518cdf3adc0: ["Bow Tie Cat Toys", "975ca8d1a677a18f6797eb13fa53df1cc2fbdd2c0dc9262a310a1d4eef587a1d"],
  autoabfa201f904: ["Gunpla San", "a5ebc1e3680c47559f3dab60268bfde0aa301f4e67367e339072303de3bcd037"],
  auto63e8137e988: ["Bow Tie Cat Toys", "de9ff93f78a3f37782c763734a26f900848aea0c5a6d8ab3e609134082a8fa27"],
  autofa6f4b56886: ["Side00", "fbc825b297c0b60b67fe23f77123e24e5e3d3d71fccb4ea657e2d8b2a13259fb"],
  auto08a51e90456: ["G17 Studio", "b1a65de2c22f1c4daef9e66f7b8f8eea2e923633a4dbf80cf4ef935bdba21427"],
  autoa8935c585e5: ["Side00", "00696c838326ed90552de049c93775a749a3b9cbe68308d24c179325cb7cea2f"],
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
export type KitInfo = Partial<Record<"scale" | "size" | "material" | "series" | "sku" | "contents" | "sculptor" | "price" | "date" | "age" | "finish", string>>;
export type KitSupplement = { gallery?: string[]; info?: KitInfo };
export type KitPreview = KitSupplement & { mark?: "official" | "local"; thumbnail?: string; image: string; page: string; site: string; identity?: { brand:string; name:string; productNo:string; version?:string } };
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
