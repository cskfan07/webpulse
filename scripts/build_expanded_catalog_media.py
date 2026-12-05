"""Build original vector-style demo illustrations, not product photographs (Pillow required).

Only expanded product assets are written; foundation images and videos stay intact.
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageColor

ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / 'backend/media'
DATA = ROOT / 'backend/app/modules/products/expanded_catalog.json'
MANIFEST = ROOT / 'backend/app/modules/products/media_manifest.json'


def illustration(item):
    # Drawing coordinates use a 960 × 600 stage. Every model has its own palette.
    accent = ImageColor.getrgb(item['color'])
    dark = tuple(round(v * .35) for v in accent)
    light = tuple(round(v * .43 + 255 * .57) for v in accent)
    ink = '#293534'
    bg = Image.new('RGB', (960, 600), '#e8ede6')
    d = ImageDraw.Draw(bg)
    for y in range(600):
        f = y / 599
        d.line((0,y,960,y), fill=tuple(round(247*(1-f)+v*f) for v in (215,225,218)))
    shadow = Image.new('RGBA', bg.size)
    ImageDraw.Draw(shadow).ellipse((180, 440, 780, 505), fill=(31,48,42,68))
    bg = Image.alpha_composite(bg.convert('RGBA'), shadow.filter(ImageFilter.GaussianBlur(22))).convert('RGB')
    d = ImageDraw.Draw(bg)
    def rr(b,r,fill,outline=None,w=2): d.rounded_rectangle(b,r,fill=fill,outline=outline,width=w)
    def ell(b,fill,outline=None,w=2): d.ellipse(b,fill=fill,outline=outline,width=w)
    def poly(points,fill): d.polygon(points,fill=fill)
    def line(points,fill,w=4): d.line(points,fill=fill,width=w,joint='curve')
    def screen(b):
        x,y,x2,y2=b; rr(b,10,dark)
        # Angular abstract wallpaper clipped inside the screen's inset rectangle.
        poly([(x+12,y2-12),(x+12,y+int((y2-y)*.56)),(x+int((x2-x)*.48),y+12),(x2-12,y+12),(x2-12,y+int((y2-y)*.28)),(x+int((x2-x)*.34),y2-12)],accent)
        poly([(x+int((x2-x)*.52),y2-12),(x2-12,y+int((y2-y)*.32)),(x2-12,y2-12)],light)
    def lens(cx,cy,r):
        for k,c in [(1,ink),(.86,accent),(.73,'#222d35'),(.54,'#354e60'),(.35,'#17262d')]:
            t=int(r*k); ell((cx-t,cy-t,cx+t,cy+t),c)
        ell((cx-int(r*.30),cy-int(r*.37),cx-int(r*.08),cy-int(r*.15)),light)
    shape=item['shape']
    if shape=='laptop':
        rr((245,117,715,417),18,ink); screen((260,132,700,399)); ell((477,123,483,129),accent)
        poly([(245,414),(715,414),(805,469),(155,469)],accent); poly([(155,469),(805,469),(790,483),(170,483)],dark)
        for row in range(4):
            for col in range(13):
                x=278+col*30-row*3; y=424+row*7; rr((x,y,x+24,y+5),1,ink)
        rr((426,454,534,466),3,light)
    elif shape=='monitor':
        rr((205,103,755,408),17,ink); screen((220,118,740,389)); rr((457,406,503,467),5,dark); rr((345,460,615,477),8,accent)
    elif shape=='phone':
        # Front and rear silhouettes communicate the two sides of the fictional model.
        rr((302,105,514,475),35,accent,ink,3); rr((318,125,398,211),15,dark)
        lens(342,150,17); lens(374,183,14); ell((373,141,383,151),light)
        rr((456,117,668,487),35,ink); screen((467,128,657,476)); rr((532,136,592,149),6,ink)
        rr((667,210,673,278),3,accent)
    elif shape=='headset':
        d.arc((302,108,658,451),180,360,fill=ink,width=44); d.arc((319,123,641,436),180,360,fill=accent,width=13)
        for x in (290,573):
            rr((x,276,x+98,449),40,dark); rr((x+13,289,x+85,436),29,accent); rr((x+28,304,x+70,421),20,ink)
        if item['id']=='raid-headset': line([(610,413),(602,470),(530,481)],ink,12); rr((506,470,543,490),9,accent)
    elif shape=='buds':
        rr((300,295,660,470),70,dark); rr((312,306,648,454),61,accent); rr((310,330,650,341),5,light); ell((475,415,485,425),'#f0f4e9')
        for x,y in [(370,163),(544,195)]:
            rr((x,y+33,x+40,y+139),20,accent,ink,2); ell((x-22,y,x+62,y+68),light,ink); ell((x-13,y+12,x+8,y+36),dark)
    elif shape=='speaker':
        rr((288,172,672,451),43,dark); rr((305,189,655,431),35,accent)
        for y in range(208,415,10):
            for x in range(326,643,10): ell((x,y,x+3,y+3),dark)
        rr((401,164,559,184),8,ink)
        for x in (430,480,530): ell((x-5,169,x+5,179),light)
    elif shape=='mouse':
        rr((366,142,594,461),107,dark); rr((380,150,580,432),96,accent); line([(480,155),(480,272)],ink,3); rr((468,193,492,246),12,ink); line([(387,265),(454,275)],dark,3); line([(505,275),(574,265)],dark,3)
    elif shape in ('hub','ssd'):
        if shape=='hub':
            rr((250,269,710,389),19,dark); rr((250,238,710,356),19,accent)
            for x in range(280,685,69): rr((x,345,x+43,367),3,ink); rr((x+6,350,x+37,355),1,light)
            line([(480,239),(480,187),(590,153),(670,153)],ink,13); rr((669,140,715,166),6,accent)
        else:
            rr((337,157,623,444),26,dark); rr((337,145,623,420),26,accent)
            for x in range(358,610,13): line([(x,179),(x,390)],dark,2)
            rr((447,409,513,429),5,ink); rr((449,415,511,419),2,light)
    elif shape=='keyboard':
        rr((211,216,749,418),16,dark); rr((211,201,749,402),16,accent)
        for y in range(5):
            for x in range(14): rr((225+36*x,215+35*y,256+36*x,245+35*y),3,ink if (x+y)%7 else light)
        rr((365,355,582,385),4,dark)
    elif shape=='controller':
        # Grips and controls are independently illustrated rather than an image reused across types.
        poly([(320,227),(390,192),(570,192),(640,227),(715,413),(692,468),(629,454),(567,346),(393,346),(331,454),(268,468),(245,413)],dark)
        rr((300,202,660,368),62,accent); ell((257,296,398,452),accent); ell((562,296,703,452),accent)
        for x,y in [(415,330),(548,330)]: ell((x-35,y-35,x+35,y+35),ink); ell((x-24,y-24,x+24,y+24),dark,light,2)
        rr((340,251,408,271),5,ink); rr((364,227,384,295),5,ink)
        for x,y in [(586,246),(612,271),(560,271),(586,296)]: ell((x-10,y-10,x+10,y+10),ink,light,2)
        rr((455,222,505,239),6,light)
    elif shape in ('camera','action','webcam'):
        if shape=='camera':
            rr((263,208,697,438),25,ink); rr((275,194,685,413),22,accent); rr((339,156,457,212),10,dark); rr((592,175,645,210),7,ink); rr((628,233,675,401),17,dark); lens(480,321,112)
        elif shape=='action':
            rr((302,195,658,437),25,dark); rr((314,203,646,417),22,accent); rr((337,240,445,370),10,ink); screen((345,248,437,362)); lens(548,302,76); ell((354,220,365,231),light)
        else:
            rr((265,222,695,370),65,ink); rr((280,234,680,358),55,accent); lens(480,296,57); ell((624,281,637,294),light); rr((442,370,518,426),9,dark); rr((371,418,589,438),8,ink)
    elif shape in ('watch','band'):
        narrow=shape=='band'; half=54 if narrow else 80
        rr((480-half,91,480+half,500),42,accent)
        for y in range(420,482,15): ell((475,y,485,y+7),dark)
        if item['id']=='summit-watch':
            ell((369,188,591,410),ink); ell((383,202,577,396),dark); ell((392,211,568,387),accent); ell((400,219,560,379),ink); line([(480,299),(480,247)],light,5); line([(480,299),(529,318)],accent,6)
        else:
            w=65 if narrow else 105; rr((480-w,177,480+w,423),42,ink); screen((490-w,189,470+w,411)); rr((480+w,256,488+w,288),4,dark)
    elif shape=='sensor':
        rr((326,158,634,454),47,dark); rr((326,148,634,438),43,accent); rr((354,183,606,351),15,light)
        # Abstract display bars, not measured environmental data.
        for x,h in [(392,34),(433,61),(474,83),(515,49),(556,70)]: rr((x,315-h,x+20,315),4,dark)
        for x in range(401,570,24): ell((x,390,x+5,395),dark)
    else:
        raise ValueError(shape)
    return bg


def describe(path):
    with Image.open(path) as im:
        width,height=im.size
    return {'path':f'/media/{path.name}','width':width,'height':height,'bytes':path.stat().st_size,'mime_type':'image/webp'}


def main():
    data=json.loads(DATA.read_text(encoding='utf-8'))
    manifest=json.loads(MANIFEST.read_text(encoding='utf-8'))
    for item in data['products']:
        key=item['id']; image=illustration(item)
        views=[]
        for view,label,art,size in [('overview','Overview',image,(960,600)),('detail','Detail crop',image.crop((192,120,768,480)),(720,450))]:
            prefix=key if view=='overview' else key+'-detail'
            variants={}
            for quality,dimensions,compression in [('high',size,86),('low',(size[0]//4,size[1]//4),48)]:
                path=MEDIA/f'{prefix}-{quality}.webp'
                art.resize(dimensions,Image.Resampling.LANCZOS).save(path,quality=compression,method=6)
                variants[quality]=describe(path)
            if variants['low']['bytes'] >= variants['high']['bytes']:
                raise RuntimeError(f'{key}: low image not smaller')
            views.append({'id':view,'label':label,**variants})
        manifest[key]=views
    MANIFEST.write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':
    main()
