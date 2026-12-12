// 从边缘连续扩散，保护与背景同色但被主体隔开的内侧细节。
// 复杂背景无法可靠分离时保留原照，用户也可在预览中点选要清除的背景。
export function removeBackground(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  seed?: [number, number],
) {
  const count = width * height;
  const queue = new Int32Array(count);
  const visited = new Uint8Array(count);
  let end = 0;
  function fill(start: number) {
    if (visited[start]) return;
    let cursor = end;
    const origin = start * 4;
    function visit(index: number) {
      if (visited[index]) return;
      const i = index * 4;
      const distance = Math.max(
        Math.abs(pixels[i] - pixels[origin]),
        Math.abs(pixels[i + 1] - pixels[origin + 1]),
        Math.abs(pixels[i + 2] - pixels[origin + 2]),
      );
      if (pixels[i + 3] > 10 && distance > (seed ? 34 : 23)) return;
      visited[index] = 1;
      queue[end++] = index;
    }
    visit(start);
    while (cursor < end) {
      const i = queue[cursor++];
      if (i % width) visit(i - 1);
      if (i % width < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i < count - width) visit(i + width);
    }
  }
  if (seed) {
    fill(seed[1] * width + seed[0]);
  } else {
    for (let i = 0; i < 12; i++) {
      const x = Math.floor((i * (width - 1)) / 11);
      const y = Math.floor((i * (height - 1)) / 11);
      fill(x);
      fill(count - width + x);
      fill(y * width);
      fill(y * width + width - 1);
    }
    if (end < count * 0.18 || end > count * 0.94) return false;
  }
  for (let i = 0; i < end; i++) pixels[queue[i] * 4 + 3] = 0;
  return true;
}

// 首件放在最后一排中央，其他展品按行错落排布。
export function lineup(n: number) {
  if (!n) return [];
  const cols = Math.ceil(Math.sqrt(n * 1.7));
  const rows = Math.ceil(n / cols);
  const slots: { x: number; y: number; w: number; h: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const size = Math.ceil((n - slots.length) / (rows - row));
    for (let i = 0; i < size; i++) {
      slots.push({ x: (i + 0.5) / size, y: (row + 1) / rows, w: 1 / size, h: 1 / rows });
    }
  }
  const center = slots.reduce(
    (best, s, i) =>
      Math.abs(s.x - 0.5) + 1 - s.y < Math.abs(slots[best].x - 0.5) + 1 - slots[best].y ? i : best,
    0,
  );
  slots.unshift(...slots.splice(center, 1));
  return slots;
}
