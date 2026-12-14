// 统一采用 180 × 120 的画稿坐标，缩略图和导出共用同一份景物与纹理。
type Brush = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
function shape(c: Brush, path: string, color: Paint) {
  c.fillStyle = color;
  c.fill(new Path2D(path));
}
function line(c: Brush, path: string, color: Paint, width = 1) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(new Path2D(path));
}
function disk(c: Brush, x: number, y: number, r: number, color: Paint) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function wash(c: Brush, ...colors: string[]) {
  const g = c.createLinearGradient(0, 0, 0, 120);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  c.fillStyle = g;
  c.fillRect(0, 0, 180, 120);
}
function glow(c: Brush, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  disk(c, x, y, r, g);
}

// 固定颗粒位置，重复导出时星点和金粉不跳动。
function dust(c: Brush, color: string, count: number, top = 0, bottom = 120) {
  let seed = 31;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    disk(c, random() * 180, top + random() * (bottom - top), 0.15 + random() ** 4 * 0.95, color);
  }
}

function eclipse(c: Brush) {
  wash(c, "#100f11", "#39111d", "#f43616", "#1e0a13");
  glow(c, 93, 56, 66, "#ff4a0d");
  dust(c, "#ffeabaac", 90, 0, 78);
  disk(c, 93, 56, 34, "#ff9a49");
  disk(c, 93, 56, 32.5, "#fff5cb");
  disk(c, 92, 54.8, 31.7, "#170d18");
  glow(c, 116, 79, 18, "#fffbe3");
  line(c, "M70 80H165 M116 59V98", "#fff4c4", 0.6);
  shape(c, "M0 67L30 79 46 75 60 83 90 91 136 72 157 73 180 58V120H0Z", "#8b1e20");
  shape(c, "M0 51L28 70 42 68 64 87 88 96 112 94 144 81 151 84 180 68V120H0Z", "#39101d");
  shape(c, "M0 68L41 89 57 90 92 105 122 100 144 94 180 78V120H0Z", "#110d16");
  shape(c, "M108 92L89 99 108 100 66 116 93 102 80 100Z", "#ff6331");
  dust(c, "#ff8b57aa", 72, 80);
}

function infinity(c: Brush) {
  wash(c, "#eeeae2", "#91b3cb", "#faffff");
  disk(c, 63, 54, 23, "#fff6de");
  shape(c, "M0 36 Q36 32 82 74 T180 44 V120H0Z", "#97b4c294");
  shape(c, "M0 83 Q22 54 42 64 T92 92 Q120 95 180 53 V120H0Z", "#638da7ae");
  shape(c, "M0 63 Q26 68 52 91 T140 94 L180 74V120H0Z", "#335774");
  shape(c, "M0 94 Q50 116 96 105 T180 91V120H0Z", "#152f4a");
  // 飞鹤的双翼和尾羽
  shape(c, "M86 62Q86 34 55 19L63 30 53 26 65 38 55 35 75 59Z", "#587491");
  shape(
    c,
    "M43 78L78 56Q96 22 149 17L134 25 145 24 122 33 132 32 108 44 116 43 93 59Q105 59 113 52Q124 42 135 53L121 52Q101 73 77 68Z",
    "#fffef9",
  );
  shape(c, "M54 75L32 83 68 68 44 74 78 56 78 68Z", "#243651");
  shape(c, "M97 39Q115 20 149 17L134 25 145 24 122 33 132 32 108 44 116 43 93 59 103 38Z", "#263f5d");
  shape(c, "M127 50L145 56 127 54Z", "#263f5d");
  line(c, "M80 64Q102 70 115 54", "#aec9d7", 1.5);
  disk(c, 124, 49, 3, "#df3e27");
  line(c, "M116 73q6 -1 9 4q1 -5 8 -8", "#2c5066", 1.5);
}

function orbit(c: Brush) {
  wash(c, "#071321", "#212c6a", "#3869bf", "#071321");
  glow(c, 76, 53, 62, "#6989ff");
  dust(c, "#e1fbff", 184);
  c.save();
  c.translate(94, 57);
  c.rotate(-0.36);
  const rings = "M-32 -13C-110 -10 -95 16 0 16S110 -10 32 -13";
  line(c, rings, "#9adfff", 4);
  const planet = c.createRadialGradient(78, 6, 40, 78, 6, 114);
  planet.addColorStop(0, "#11132d");
  planet.addColorStop(0.64, "#212660");
  planet.addColorStop(0.94, "#438ffa");
  planet.addColorStop(1, "#deffff");
  disk(c, 0, 0, 36, planet);
  line(c, "M-60 11Q0 21 60 11", "#e7ffff", 4);
  line(c, "M-64 14Q0 26 64 14", "#b3baff", 1.3);
  c.restore();
  shape(c, "M0 91L21 86 32 92 46 90 74 106 95 100 108 101 149 81 161 83 180 72V120H0Z", "#101634");
  shape(c, "M0 98L42 105 57 102 95 115 147 95 163 94 180 83V120H0Z", "#050e20");
  glow(c, 52, 33, 12, "#a5eaff");
  shape(c, "M52 18L54 31 65 33 54 35 52 48 50 35 39 33 50 31Z", "#fff");
}

function foundry(c: Brush) {
  wash(c, "#272722", "#85442a", "#ffb633", "#421e15");
  glow(c, 98, 80, 44, "#fff5be");
  shape(
    c,
    "M0 81L43 63 44 29H51L53 66H58V44H63L66 63 82 74V120H0Z M116 71L142 55V33H149L152 57 180 63V120H116Z",
    "#793511",
  );
  // 高炉的悬臂、吊索与熔钢包
  shape(c, "M0 14L22 23 29 84H55V120H0Z M180 13L147 26 136 87H124V120H180Z", "#261921");
  line(
    c,
    "M15 31L155 18 M15 43L155 30 M31 30L45 40 56 27 68 38 79 25 91 35 103 24 116 33 128 21 142 29",
    "#261921",
    3,
  );
  line(c, "M84 35V57 M113 33V55", "#301c1b", 2);
  shape(c, "M77 57L119 48 119 70 94 79Z", "#291719");
  line(c, "M76 56L119 47 115 56 M80 59L96 77V112", "#ffef8b", 3);
  glow(c, 96, 97, 23, "#ff9700");
  line(c, "M0 91H73V85H119V99H180 M36 90V76H58V91", "#211720", 4);
  shape(c, "M0 96H65V114H128V92H180V120H0Z", "#17161a");
  dust(c, "#ffcf67", 175, 56);
}

function archive(c: Brush) {
  wash(c, "#211714", "#583028", "#a96d39", "#231517");
  glow(c, 85, 54, 62, "#ffba553d");
  disk(c, 82, 56, 31, "#dc4a2e");
  line(c, "M28 44H65 M43 47H76 M103 64H158 M96 68H135", "#ffda90", 1.1);
  shape(c, "M0 58L28 72 57 55 90 81 129 62 159 76 180 61V120H0Z", "#a86f43");
  shape(c, "M0 61Q29 61 55 79 T120 84 Q156 64 180 59V120H0Z", "#533027");
  line(c, "M0 61Q29 61 55 79 T120 84 Q156 64 180 59", "#f4c984", 1.5);
  c.save();
  c.translate(111, 0);
  line(c, "M0 10V38", "#ffd994", 2);
  for (const y of [17, 21, 25]) disk(c, 0, y, 2.4, "#ffd994");
  for (let i = 0; i < 4; i++) {
    const w = 21 + i * 3;
    c.save();
    c.translate(0, 28 + i * 14);
    c.scale(w / 24, 1);
    shape(c, "M-13 11H13V28H-13Z", "#2a1719");
    line(c, "M-9 15V22 M-5 15V22 M5 15V22 M9 15V22", "#ffc65b", 2);
    shape(c, "M0 0Q-12 13 -24 9Q-20 16 0 16T24 9Q12 13 0 0Z", "#281517");
    line(c, "M-24 9Q-12 13 0 0Q12 13 24 9 M-19 14H19", "#ffe1a0", 1.5);
    c.restore();
  }
  c.restore();
  shape(c, "M0 82Q34 79 69 96L111 87Q151 94 180 73V120H0Z", "#271718");
  line(
    c,
    "M0 82Q34 79 69 96L111 87Q151 94 180 73 M32 112Q96 89 142 99L180 91 M79 110L180 102",
    "#d09a57",
    1.5,
  );
  dust(c, "#ffda8199", 140);
}

export function paintScene(c: Brush, theme: number) {
  [eclipse, infinity, orbit, foundry, archive][theme](c);
}
