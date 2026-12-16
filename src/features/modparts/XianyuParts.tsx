// 闲鱼公开商品页人工核价，保留多规格区间。仅展示站外链接，不参与站内排序。
const parts = [
  {
    id: "815651516492",
    title: "非凡自由高达 捍卫者背包机翼抬升改件",
    price: "25–30",
    image: "https://img.alicdn.com/bao/uploaded/i1/O1CN01qX3AEN1p5ZgceAISu_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "1014491268491",
    title: "ZGMF-X20A 强袭自由高达 头部替换件",
    price: "69–72",
    image: "https://img.alicdn.com/bao/uploaded/i1/2217821251475/O1CN011Fq7wb1MlbKhnaI3f_!!4611686018427381651-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "1098547042071",
    title: "FM 1/100 风灵高达 MXR001 金属蚀刻片",
    price: "18",
    image: "https://img.alicdn.com/bao/uploaded/i2/2705562283/O1CN01uewOCzQelfJ2vHAO_!!4611686018427386539-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "802370801962",
    title: "EG 1/144 FA-78-1 全装甲高达改件",
    price: "60",
    image: "https://img.alicdn.com/bao/uploaded/i2/O1CN01R3Qhl02FwrlniWsiB_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "1088346602407",
    title: "百万式 / 新生百式 高跟鞋改件（一双）",
    price: "26",
    image: "https://img.alicdn.com/bao/uploaded/i3/55602181/O1CN01eDaLlSbn0GB2vHAO_!!4611686018427382789-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "1100876308966",
    title: "KMR 脉冲 内构填充改件",
    price: "28–50",
    image: "https://img.alicdn.com/bao/uploaded/i4/2870345160/O1CN01DuaqWpOlnZI3thOC_!!4611686018427387336-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "762471252753",
    title: "摩动核威远式 辫发改件",
    price: "15",
    image: "https://img.alicdn.com/bao/uploaded/i1/O1CN01eUYqgS1aLrTkkZVC2_!!0-fleamarket.jpg_450x10000Q90.jpg_.webp",
  },
  {
    id: "731356168638",
    title: "海牛 / 卡沙 / 夜莺 GK 外挂燃料罐",
    price: "50–200",
    image: "https://img.alicdn.com/bao/uploaded/i3/O1CN01A5vvMI2GQB87TDdmE_!!53-fleamarket.heic_450x10000Q90.jpg_.webp",
  },
  {
    id: "1108626821569",
    title: "MG 卡牛 GK 风格头部改件（已拼装）",
    price: "22",
    image: "https://img.alicdn.com/bao/uploaded/i2/432574383/O1CN01xQxfSMmCRzE3thGS_!!4611686018427383727-0-xy_item.jpg_450x10000Q90.jpg_.webp",
  },
];

export default function XianyuParts() {
  return parts.map(({ id, title, price, image }) => (
    <a
      key={id}
      className="lm-xianyu-part"
      href={`https://www.goofish.com/item?id=${id}&categoryId=126860318`}
      target="_blank"
      rel="noopener noreferrer nofollow"
    >
      <span className="lm-xianyu-photo">
        <span aria-hidden>去闲鱼看原图 ↗</span>
        <img
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(event) => { event.currentTarget.hidden = true; }}
        />
      </span>
      <span className="lm-note__body">
        <span className="lm-note__title lm-ellipsis-2">{title}</span>
        <span className="lm-xianyu-price">¥{price}</span>
        <span className="lm-xianyu-meta">
          <time dateTime="2026-12-16">12/16 标价</time>
          <span>闲鱼 ↗</span>
        </span>
      </span>
    </a>
  ));
}
