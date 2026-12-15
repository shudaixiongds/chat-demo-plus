import zipfile, shutil, os

pj = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(pj, 'base-unaligned.apk')
dst = os.path.join(pj, 'base.apk')
shutil.copyfile(src, dst)
with zipfile.ZipFile(dst, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(pj, 'dex', 'classes.dex'), 'classes.dex')
print('dex added:', os.path.getsize(os.path.join(pj, 'dex', 'classes.dex')))
