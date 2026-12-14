// 以暗部、四分之一调、中间调、亮部、白场五个采样点建立亮度映射。
// 饱和度控制保留多少原始色差，查表只处理 RGB，不改变去底得到的透明度。
function look(name: string, bg: string, ink: string, saturation: number, stops: number[]) {
  const ramp = new Float32Array(256 * 3);
  for (let y = 0; y < 256; y++) {
    const t = (y / 255) * 4;
    const j = Math.min(3, Math.floor(t));
    for (let k = 0; k < 3; k++) {
      const shift = (2 - k) * 8;
      const a = (stops[j] >> shift) & 255;
      const b = (stops[j + 1] >> shift) & 255;
      ramp[y * 3 + k] = a + (b - a) * (t - j) - y * saturation;
    }
  }
  return { name, bg, ink, saturation, ramp };
}

// 顺序对应本机已保存的主题编号。
export const themes = [
  look("日蚀", "#120c10", "#fff8ee", 1.06, [0x09070e, 0x48202a, 0xa76a57, 0xecbaa1, 0xfff9ec]),
  look("无界", "#f4f4f1", "#172026", 0.78, [0x192431, 0x607482, 0xa4b6bf, 0xdbe4e4, 0xffffff]),
  look("深空", "#060e21", "#e0f6ff", 0.8, [0x020519, 0x162d68, 0x426fab, 0x85cee3, 0xedffff]),
  look("铸造", "#141517", "#f7f6f1", 0.05, [0x060708, 0x25282c, 0x797d81, 0xd6d6d3, 0xfffdf4]),
  look("典藏", "#231815", "#fff0d3", 0.65, [0x211a1b, 0x604031, 0xa5754e, 0xdbae76, 0xffedc6]),
];

export function gradePhoto(data: Uint8ClampedArray, theme: number) {
  const { ramp, saturation } = themes[theme];
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const y = (54 * data[i] + 183 * data[i + 1] + 19 * data[i + 2] + 128) >> 8;
    const j = y * 3;
    data[i] = ramp[j] + data[i] * saturation;
    data[i + 1] = ramp[j + 1] + data[i + 1] * saturation;
    data[i + 2] = ramp[j + 2] + data[i + 2] * saturation;
  }
}
