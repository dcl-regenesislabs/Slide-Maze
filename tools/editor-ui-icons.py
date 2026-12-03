"""Generate the editor's two logical tile markers and small UI action icons.
Run after editor-icons.py (Blender). Requires Pillow."""
from pathlib import Path
from PIL import Image,ImageDraw

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'assets/images/revamp/editor'
OUT.mkdir(parents=True,exist_ok=True)
SS=4
INK=(10,20,47,255)
WHITE=(255,255,255,255)

def art(name,draw):
    im=Image.new('RGBA',(128*SS,128*SS))
    draw(ImageDraw.Draw(im))
    im.resize((128,128),Image.Resampling.LANCZOS).save(OUT/(name+'.png'),optimize=True)

def points(p):return [(round(x*SS),round(y*SS)) for x,y in p]
def rect(x,y,w,h):return (x*SS,y*SS,(x+w)*SS,(y+h)*SS)
def path(d,p):
    for color,w in [(INK,18),(WHITE,9)]:
        d.line(points(p),fill=color,width=w*SS,joint='curve')
        r=w/2
        for x,y in (p[0],p[-1]):d.ellipse(rect(x-r,y-r,w,w),fill=color)
def start(d):
    d.ellipse(rect(10,10,108,108),fill=INK)
    d.ellipse(rect(17,17,94,94),fill=(232,255,246,255))
    d.ellipse(rect(27,27,74,74),fill=(37,171,135,255))
    d.ellipse(rect(38,38,52,52),fill=(81,224,178,255))
def hole(d):
    d.rounded_rectangle(rect(12,12,104,104),radius=13*SS,fill=INK)
    d.rounded_rectangle(rect(22,22,84,84),radius=9*SS,fill=(35,57,78,255))
    d.rounded_rectangle(rect(30,30,68,68),radius=5*SS,fill=(3,9,18,255))
def undo(d):path(d,[(49,25),(22,49),(49,73)]);path(d,[(23,49),(77,49),(98,63),(101,88),(84,101)])
def redo(d):path(d,[(79,25),(106,49),(79,73)]);path(d,[(105,49),(51,49),(30,63),(27,88),(44,101)])
def turn(d):
    for color,w in [(INK,18),(WHITE,9)]:
        d.arc(rect(20,20,88,88),-59,265,fill=color,width=w*SS)
    path(d,[(78,12),(106,36),(80,49)])
def paint(d):
    path(d,[(28,99),(48,80),(102,25)])
    path(d,[(64,69),(49,52),(31,71),(22,100),(51,93),(64,69)])
def area(d):
    for p in [[(25,46),(25,25),(46,25)],[(82,25),(103,25),(103,46)],[(103,82),(103,103),(82,103)],[(46,103),(25,103),(25,82)]]:path(d,p)
    path(d,[(48,64),(80,64)])
def fit(d):
    for p in [[(20,45),(20,20),(45,20)],[(83,20),(108,20),(108,45)],[(108,83),(108,108),(83,108)],[(45,108),(20,108),(20,83)]]:path(d,p)
def plus(d):path(d,[(30,64),(98,64)]);path(d,[(64,30),(64,98)])
def minus(d):path(d,[(30,64),(98,64)])
def menu(d):
    for y in (38,64,90):path(d,[(26,y),(102,y)])
def save(d):
    path(d,[(25,22),(82,22),(103,43),(103,104),(25,104),(25,22)])
    path(d,[(43,23),(43,52),(82,52),(82,23)])
    path(d,[(43,104),(43,75),(86,75),(86,104)])
for name,fn in [('start',start),('hole',hole),('undo',undo),('redo',redo),('turn',turn),('paint',paint),('area',area),('fit',fit),('plus',plus),('minus',minus),('menu',menu),('save',save)]:
    art(name,fn)

# Keep the existing texture warmer and image dimensions catalogue in sync.
f=ROOT/'src/hud/spriteSizes.ts'
s=f.read_text()
lines=s.splitlines()
entries={l.strip().split("'")[1]:l for l in lines if l.strip().startswith("'")}
for p in OUT.glob('*.png'):
    entries['editor/'+p.name]=f"  'editor/{p.name}': [128, 128],"
first=next(i for i,l in enumerate(lines) if l.strip().startswith("'"))
last=max(i for i,l in enumerate(lines) if l.strip().startswith("'"))
f.write_text('\n'.join(lines[:first]+[entries[k] for k in sorted(entries)]+lines[last+1:])+'\n')
