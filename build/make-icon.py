from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PNG = ROOT / 'src' / 'ps5-interface-icon.png'
ICO = ROOT / 'src' / 'ps5-interface-icon.ico'
FONT_BOLD = Path('C:/Windows/Fonts/segoeuib.ttf')
FONT_SEMI = Path('C:/Windows/Fonts/segoeui.ttf')

SIZE = 1024
BLUE = (54, 156, 255)


def gradient_background():
    image = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    pixels = image.load()
    for y in range(SIZE):
        t = y / (SIZE - 1)
        color = (int(4 + 10 * t), int(9 + 28 * t), int(22 + 58 * t), 255)
        for x in range(SIZE):
            pixels[x, y] = color
    mask = Image.new('L', (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (26, 26, SIZE - 26, SIZE - 26), radius=210, fill=255
    )
    image.putalpha(mask)
    return image


def add_blue_glow(base):
    glow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)
    draw.rounded_rectangle(
        (54, 54, SIZE - 54, SIZE - 54),
        radius=188,
        outline=(*BLUE, 210),
        width=22,
    )
    draw.arc((196, 196, 828, 828), start=198, end=342, fill=(*BLUE, 170), width=26)
    draw.arc((196, 196, 828, 828), start=18, end=162, fill=(120, 190, 255, 120), width=18)
    blurred = glow.filter(ImageFilter.GaussianBlur(38))
    return Image.alpha_composite(base, blurred)


def tracked_width(draw, text, font, tracking):
    return sum(draw.textlength(char, font=font) for char in text) + tracking * (len(text) - 1)


def draw_tracked(draw, x, y, text, font, fill, tracking):
    for char in text:
        draw.text((x, y), char, font=font, fill=fill)
        x += draw.textlength(char, font=font) + tracking


def add_text(base, text, y, size, tracking, font_path, glow_color, fill):
    font = ImageFont.truetype(str(font_path), size)
    probe = ImageDraw.Draw(base)
    width = tracked_width(probe, text, font, tracking)
    x = (SIZE - width) / 2

    glow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    draw_tracked(glow_draw, x, y, text, font, (*glow_color, 255), tracking)
    base = Image.alpha_composite(base, glow.filter(ImageFilter.GaussianBlur(24)))

    draw = ImageDraw.Draw(base)
    draw_tracked(draw, x, y, text, font, fill, tracking)
    return base


base = add_blue_glow(gradient_background())
draw = ImageDraw.Draw(base)

draw.rounded_rectangle((252, 646, 772, 658), radius=6, fill=(*BLUE, 235))
draw.rounded_rectangle((318, 668, 706, 674), radius=3, fill=(150, 205, 255, 140))

base = add_text(
    base,
    'PSN',
    288,
    318,
    14,
    FONT_BOLD,
    (48, 150, 255),
    (248, 251, 255, 255),
)
base = add_text(
    base,
    'PS5 INTERFACE',
    712,
    86,
    12,
    FONT_SEMI,
    (36, 130, 235),
    (214, 233, 255, 255),
)

base.save(PNG, format='PNG')
base.resize((256, 256), Image.Resampling.LANCZOS).save(
    ICO,
    format='ICO',
    sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print(f'{PNG} | {PNG.stat().st_size} bytes')
print(f'{ICO} | {ICO.stat().st_size} bytes')
