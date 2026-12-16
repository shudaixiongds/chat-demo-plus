from PIL import Image, ImageDraw
import os

S = 768
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

# 蓝色垂直渐变背景
bg = Image.new('RGBA', (S, S), (77, 107, 254, 255))
px = bg.load()
for y in range(S):
    t = y / (S - 1)
    r = int(77 + (108 - 77) * t)
    g = int(107 + (141 - 107) * t)
    b = int(254 + (255 - 254) * t)
    for x in range(S):
        px[x, y] = (r, g, b, 255)

# 圆角方形遮罩
mask = Image.new('L', (S, S), 0)
md = ImageDraw.Draw(mask)
md.rounded_rectangle((0, 0, S, S), radius=170, fill=255)
img = Image.composite(bg, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask)
dr = ImageDraw.Draw(img)

# 白色对话气泡
dr.rounded_rectangle((150, 140, 618, 500), radius=130, fill=(255, 255, 255, 255))
dr.polygon([(270, 470), (270, 600), (400, 490)], fill=(255, 255, 255, 255))

# 蓝色小鲸鱼
blue = (77, 107, 254, 255)
dr.ellipse((235, 275, 530, 440), fill=blue)
dr.polygon([(520, 330), (610, 290), (575, 360)], fill=blue)
dr.polygon([(520, 380), (610, 425), (575, 355)], fill=blue)
dr.ellipse((260, 385, 520, 440), fill=(183, 199, 255, 255))
dr.ellipse((300, 320, 340, 360), fill=(255, 255, 255, 255))
dr.ellipse((312, 332, 328, 348), fill=(30, 32, 48, 255))
dr.arc((330, 350, 430, 410), 20, 110, fill=(30, 32, 48, 255), width=10)

base = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'res')
folder = os.path.join(base, 'mipmap-xxxhdpi')
os.makedirs(folder, exist_ok=True)
img.resize((192, 192), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher.png'))
print('icon ok')
