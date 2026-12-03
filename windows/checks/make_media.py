import sys, math, wave, struct
import numpy as np, cv2
from PIL import Image, ImageDraw
out = sys.argv[1]
def card(w,h,c1,c2,label):
    y,x = np.mgrid[0:h,0:w]
    t = (x/w*0.6 + y/h*0.4)[...,None]
    img = (np.array(c1)*(1-t)+np.array(c2)*t).astype(np.uint8)
    im = Image.fromarray(img); d = ImageDraw.Draw(im)
    d.rectangle([20,20,w-20,h-20], outline=(255,255,255), width=6)
    d.text((60,60), label, fill=(255,255,255))
    return im
card(1920,1080,(20,60,160),(240,120,60),"IMG A 16:9").save(f"{out}/sunset.png")
card(1080,1920,(30,140,90),(20,20,60),"IMG B 9:16").save(f"{out}/tall.jpg", quality=90)
card(2560,1440,(120,30,150),(30,160,200),"IMG C").save(f"{out}/violet.webp")
frames=[card(480,270,(i*20%255,80,200-i*10),(40,40,40),f"GIF {i}") for i in range(12)]
frames[0].save(f"{out}/loop.gif", save_all=True, append_images=frames[1:], duration=120, loop=0)
ok=False
for fourcc,name in (("VP90","clip.webm"),("VP80","clip.webm"),("avc1","clip.mp4")):
    vw=cv2.VideoWriter(f"{out}/{name}", cv2.VideoWriter_fourcc(*fourcc), 30, (1280,720))
    if not vw.isOpened(): continue
    for i in range(180):
        f=np.zeros((720,1280,3),np.uint8); f[:]=(60,30,20)
        x=int(i/180*1280); cv2.rectangle(f,(x-40,0),(x+40,720),(40,200,255),-1)
        cv2.putText(f,f"frame {i:03d}",(60,120),cv2.FONT_HERSHEY_SIMPLEX,2.5,(255,255,255),5)
        cv2.rectangle(f,(4,4),(1276,716),(255,255,255),4)
        vw.write(f)
    vw.release(); ok=True; print("video", fourcc, name); break
print("video ok", ok)
for name,freq in (("tone-a.wav",440),("tone-b.wav",660)):
    w=wave.open(f"{out}/{name}","wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(22050)
    n=22050*8
    w.writeframes(b"".join(struct.pack("<h",int(6000*math.sin(2*math.pi*freq*i/22050)*(0.3+0.7*abs(math.sin(i/9000))))) for i in range(n))); w.close()
open(f"{out}/notes.txt","w").write("not media")
