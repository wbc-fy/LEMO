// 每一袋抽完才重新洗牌，换袋时也避开上一句。
function makeBag(lines: readonly string[]) {
  const bag: string[] = [];
  let last: string | undefined;
  return () => {
    if (!bag.length) {
      bag.push(...lines);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      const end = bag.length - 1;
      if (bag[end] === last) [bag[0], bag[end]] = [bag[end], bag[0]];
    }
    last = bag.pop()!;
    return last;
  };
}

/** 等级从 1 开始，每三次点击先抽一句等级台词，再抽两句通用台词。 */
export function createTapLinePicker(
  common: readonly string[],
  byLevel: readonly (readonly string[])[],
) {
  if (!common.length || !byLevel.length || byLevel.some(lines => !lines.length)) {
    throw new RangeError("通用台词和各等级台词均不能为空");
  }
  const general = makeBag(common);
  const stages = byLevel.map(makeBag);
  let turn = 0;
  return (level: number) => {
    const index = Number.isInteger(level) && level > 0 ? Math.min(level, stages.length) - 1 : 0;
    return turn++ % 3 === 0 ? stages[index]() : general();
  };
}
