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
      // 边缘色差大时整张保留，避免从不同颜色的起点侵蚀主体。
      for (const index of [x, count - width + x, y * width, y * width + width - 1]) {
        for (let channel = 0; channel < 4; channel++) {
          if (Math.abs(pixels[index * 4 + channel] - pixels[channel]) > 23) return false;
        }
      }
    }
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
