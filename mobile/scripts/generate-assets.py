#!/usr/bin/env python3
"""生成 LEMO App 图标与启动图。

只在需要改品牌资产时运行；产物已入库，普通构建不依赖 Pillow。
用法：python scripts/generate-assets.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"

RED = "#FF2442"
RED_DARK = "#E11D38"
BG = "#FAFAFA"
WHITE = "#FFFFFF"
TEXT = "#333333"

FONT_CANDIDATES = [
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/seguisb.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def fit_font(draw: ImageDraw.ImageDraw, text: str, target_width: int, max_size: int) -> ImageFont.FreeTypeFont:
    size = max_size
    while size > 20:
        candidate = font(size)
        bbox = draw.textbbox((0, 0), text, font=candidate)
        if bbox[2] - bbox[0] <= target_width:
            return candidate
        size -= 4
    return font(20)


def draw_mark(size: int, background: bool = True, circular: bool = False) -> Image.Image:
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if background:
        margin = int(size * 0.035)
        box = (margin, margin, size - margin, size - margin)
        radius = size // 2 if circular else int(size * 0.22)
        # 轻微纵向渐变，避免纯色图标在深色启动器上发灰。
        start = tuple(int(RED_DARK[i : i + 2], 16) for i in (1, 3, 5))
        end = tuple(int(RED[i : i + 2], 16) for i in (1, 3, 5))
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle(box, radius=radius, fill=255)
        gradient = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        gradient_draw = ImageDraw.Draw(gradient)
        for y in range(box[1], box[3]):
            ratio = (y - box[1]) / max(1, box[3] - box[1] - 1)
            color = tuple(int(start[i] + (end[i] - start[i]) * ratio) for i in range(3))
            gradient_draw.line([(box[0], y), (box[2], y)], fill=color + (255,))
        gradient.putalpha(mask)
        image = gradient
        draw = ImageDraw.Draw(image)

    label = "LEMO"
    target = int(size * (0.54 if background else 0.56))
    mark_font = fit_font(draw, label, target, int(size * 0.23))
    bbox = draw.textbbox((0, 0), label, font=mark_font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    x = (size - text_w) / 2 - bbox[0]
    y = (size - text_h) / 2 - bbox[1] - size * 0.01
    draw.text((x, y), label, font=mark_font, fill=WHITE)
    return image


def save(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", optimize=True)


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    icon = draw_mark(1024, background=True)
    save(icon, ASSETS / "icon-only.png")
    save(icon.convert("RGB"), ASSETS / "icon-background.png")
    save(draw_mark(1024, background=False), ASSETS / "icon-foreground.png")
    splash_logo = draw_mark(512, background=True)
    save(splash_logo, ASSETS / "splash-logo.png")
    splash = Image.new("RGB", (2732, 2732), BG)
    splash.paste(splash_logo, (2732 // 2 - 256, 2732 // 2 - 256), splash_logo)
    save(splash, ASSETS / "splash.png")

    # Android 密度资源
    densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }
    for density, (legacy, foreground) in densities.items():
        folder = ANDROID_RES / f"mipmap-{density}"
        save(draw_mark(legacy, background=True).resize((legacy, legacy), Image.LANCZOS), folder / "ic_launcher.png")
        save(
            draw_mark(legacy, background=True, circular=True).resize((legacy, legacy), Image.LANCZOS),
            folder / "ic_launcher_round.png",
        )
        fg = draw_mark(foreground, background=False)
        save(fg.resize((foreground, foreground), Image.LANCZOS), folder / "ic_launcher_foreground.png")

    nodpi = ANDROID_RES / "drawable-nodpi"
    save(splash_logo, nodpi / "splash_logo.png")

    # 旧模板的位图启动图与 splash.xml 同名会冲突，统一清掉。
    for path in ANDROID_RES.glob("drawable*/splash.png"):
        path.unlink()
    print("assets generated ok")


if __name__ == "__main__":
    main()
