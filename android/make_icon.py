from PIL import Image, ImageDraw
import os

base = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'res')
folder = os.path.join(base, 'mipmap-xxxhdpi')
os.makedirs(folder, exist_ok=True)

img = Image.new('RGBA', (192, 192), (77, 107, 254, 255))
dr = ImageDraw.Draw(img)
dr.rounded_rectangle((36, 46, 156, 140), radius=30, fill=(255, 255, 255, 255))
dr.polygon([(70, 138), (70, 170), (100, 138)], fill=(255, 255, 255, 255))
for cx in (78, 96, 114):
    dr.ellipse((cx - 7, 86, cx + 7, 100), fill=(77, 107, 254, 255))

img.save(os.path.join(folder, 'ic_launcher.png'))
print('icon ok')
