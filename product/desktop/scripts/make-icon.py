# Draws the app icon (the SYRA star) into desktop/build: python desktop/scripts/make-icon.py desktop/build
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=(25, 22, 51, 255))
# The brand star: M16 6c1.2 5.6 4.4 8.8 10 10-5.6 1.2-8.8 4.4-10 10-1.2-5.6-4.4-8.8-10-10 5.6-1.2 8.8-4.4 10-10z (32-unit box)
def bez(p0, p1, p2, p3, n=40):
    return [((1-t)**3*p0[0]+3*(1-t)**2*t*p1[0]+3*(1-t)*t*t*p2[0]+t**3*p3[0], (1-t)**3*p0[1]+3*(1-t)**2*t*p1[1]+3*(1-t)*t*t*p2[1]+t**3*p3[1]) for t in [i/n for i in range(n+1)]]
segs = [((16,6),(17.2,11.6),(20.4,14.8),(26,16)), ((26,16),(20.4,17.2),(17.2,20.4),(16,26)), ((16,26),(14.8,20.4),(11.6,17.2),(6,16)), ((6,16),(11.6,14.8),(14.8,11.6),(16,6))]
pts = []
for s in segs: pts += bez(*s)
k = S / 32
d.polygon([(x*k, y*k) for x, y in pts], fill=(169, 156, 255, 255))
img.save(out + "/icon.png")
img.save(out + "/icon.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
tray = img.resize((32, 32), Image.LANCZOS); tray.save(out + "/tray.png")
print("ok")
