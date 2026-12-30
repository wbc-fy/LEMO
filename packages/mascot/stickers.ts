// 标记也是旧客户端、通知、引用及审核看到的文本。发布后保留原标记，图片只取自本站清单。
export const xiaoleStickers = [
  ["太帅了", "wow", "star"],
  ["好耶", "happy", "heart"],
  ["收到", "wink", "star"],
  ["谢谢啦", "shy", "heart"],
  ["来啦", "greet", "heart"],
  ["学会了", "answer", "star"],
  ["拿捏了", "proud", "star"],
  ["求教程", "confused", "blue"],
  ["蹲更新", "idle", "heart"],
  ["再买一盒", "guide", "star"],
  ["让我想想", "thinking", "blue"],
  ["零件呢", "puzzled", "blue"],
  ["断桩了", "scared", "blue"],
  ["气鼓鼓", "angry", "pop"],
  ["不想打磨", "disgusted", "pop"],
  ["明天拼", "sleep", "blue"],
] as const;

export type Sticker = (typeof xiaoleStickers)[number];
export const stickerToken = ([caption]: Sticker) => `[小乐·${caption}]`;
const byToken = new Map(xiaoleStickers.map(item => [stickerToken(item), item]));

export const stickerByToken = (text: string) => byToken.get(text);
