import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "assets")
os.makedirs(OUT, exist_ok=True)

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def make_icon(size, path):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 圆角渐变底
    top = (16, 185, 129)     # emerald
    bot = (14, 165, 233)     # sky
    radius = int(size * 0.22)
    for y in range(size):
        c = lerp(top, bot, y / size)
        d.line([(0, y), (size, y)], fill=c + (255,))
    # 圆角遮罩
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    img.putalpha(mask)

    d = ImageDraw.Draw(img)
    # 定位图钉(白色圆 + 尾尖 + 内点)
    cx, cy = size * 0.5, size * 0.44
    r = size * 0.20
    pin_h = size * 0.24
    poly = [(cx, cy + pin_h), (cx - r * 0.72, cy + r * 0.30), (cx + r * 0.72, cy + r * 0.30)]
    d.polygon(poly, fill=(255, 255, 255, 255))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 255))
    inner = size * 0.085
    d.ellipse([cx - inner, cy - inner, cx + inner, cy + inner], fill=(15, 118, 110, 255))

    # 底部小刻度条(像地图)
    bar_y = size * 0.80
    bar_w = size * 0.42
    d.rounded_rectangle([cx - bar_w / 2, bar_y, cx + bar_w / 2, bar_y + size * 0.045],
                        radius=size * 0.02, fill=(255, 255, 255, 210))

    img.save(path, "PNG")
    print("wrote", path, size)

make_icon(192, os.path.join(OUT, "icon-192.png"))
make_icon(512, os.path.join(OUT, "icon-512.png"))