#!/usr/bin/env python3
"""Generate the community selector's icons and Jump/title sprites using the existing UI art kit."""
from pathlib import Path
import ast
import io
import re
import runpy
import sys
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parents[1]
REV=ROOT/'assets/images/revamp'
SS=4
INK=(10,20,47,255)
WHITE=(255,255,255,255)

def art(draw_fn):
    im=Image.new('RGBA',(128*SS,128*SS))
    draw_fn(ImageDraw.Draw(im))
    return im.resize((128,128),Image.Resampling.LANCZOS)

def coords(points): return [(round(x*SS),round(y*SS)) for x,y in points]
def box(x0,y0,x1,y1): return tuple(v*SS for v in (x0,y0,x1,y1))

def search(d):
    for color,width in [(INK,23),(WHITE,10)]:
        d.ellipse(box(24,18,87,81),outline=color,width=width*SS)
        d.line(coords([(78,73),(108,104)]),fill=color,width=width*SS)
        r=width//2
        d.ellipse(box(108-r,104-r,108+r,104+r),fill=color)

def random(d):
    d.rounded_rectangle(box(19,19,109,109),radius=22*SS,fill=INK)
    d.rounded_rectangle(box(29,29,99,99),radius=13*SS,fill=WHITE)
    for x,y in [(45,45),(83,45),(64,64),(45,83),(83,83)]:
        d.ellipse(box(x-6,y-6,x+6,y+6),fill=INK)

def thumb(d):
    points=[(19,52),(39,52),(49,41),(58,17),(70,14),(80,21),(81,33),(75,47),(100,47),(111,57),(109,72),(101,100),(91,110),(48,110),(39,103),(19,103)]
    d.polygon(coords(points),fill=WHITE)
    d.line(coords(points+[points[0]]),fill=INK,width=10*SS,joint='curve')
    d.line(coords([(39,54),(39,102)]),fill=INK,width=8*SS)

def write(im,rel,check):
    path=REV/rel
    if check:
        buf=io.BytesIO()
        im.save(buf,format='PNG',optimize=True)
        if not path.is_file() or path.read_bytes()!=buf.getvalue():
            raise SystemExit('Stale community sprite: '+rel)
    else:
        path.parent.mkdir(parents=True,exist_ok=True)
        im.save(path,optimize=True)
    return [im.width,im.height]

def main(check=False):
    m=runpy.run_path(str(ROOT/'tools/i18n-sprites.py'))
    generated={}
    for name,fn in [('community_search',search),('community_random',random),('community_like',thumb)]:
        im=art(fn);generated[f'icons/icon_{name}.png']=write(im,f'icons/icon_{name}.png',check)
        if name=='community_like':
            generated['icons/icon_community_dislike.png']=write(im.transpose(Image.Transpose.ROTATE_180),'icons/icon_community_dislike.png',check)
    cache={}
    labels={}
    for lang in ('en','es','pt'):
        source=(ROOT/'src/i18n'/f'{lang}.ts').read_text()
        def value(key):
            return ast.literal_eval(re.search(r"'" + re.escape(key) + r"': ([^\n]+),$",source,re.M).group(1))
        labels[lang]=(value('community.jump'),value('community.title'))
    for lang,(jump,title) in labels.items():
        folder='' if lang=='en' else f'i18n/{lang}/'
        for state in ('normal','hover','pressed'):
            layout=m['pill_layout']('buttons_labeled/btn_options','buttons/btn_primary',state,'options','left',cache)
            patch,x,y,under=layout['icon']
            # Original play triangle, fitted to the same icon slot as every other action pill.
            play=Image.open(REV/'icons/icon_play.png').convert('RGBA')
            play=play.crop(play.getbbox())
            play.thumbnail((patch.shape[1],patch.shape[0]),Image.Resampling.LANCZOS)
            icon=Image.new('RGBA',(patch.shape[1],patch.shape[0]))
            icon.alpha_composite(play,((icon.width-play.width)//2,(icon.height-play.height)//2))
            layout['icon']=(np.array(icon,dtype=np.float32),x,y,under)
            arr=m['build_pill'](layout,jump,fixed_width=layout['lab'].shape[1])
            rel=f'{folder}buttons_labeled/btn_community_jump_{state}.png'
            generated[rel]=write(Image.fromarray(np.clip(arr,0,255).astype(np.uint8)),rel,check)
        arr=m['build_text']('text/title_select_level','select_level',title,cache)
        rel=f'{folder}text/title_community.png'
        generated[rel]=write(Image.fromarray(np.clip(arr,0,255).astype(np.uint8)),rel,check)
    # Keep the sprite catalogue update explicit and reproducible even if the other generator is rerun.
    for file,localized in [('spriteSizes.ts',False),('spriteSizesI18n.ts',True)]:
        path=ROOT/'src/hud'/file
        lines=path.read_text().splitlines()
        entries={line.strip().split("'")[1]:line for line in lines if line.strip().startswith("'")}
        for key,(w,h) in generated.items():
            if key.startswith('i18n/')!=localized: continue
            entry=f"  '{key}': [{w}, {h}],"
            if check and entries.get(key)!=entry:
                raise SystemExit('Stale community sprite catalogue: '+key)
            entries[key]=entry
        first=next(i for i,l in enumerate(lines) if l.strip().startswith("'"))
        last=max(i for i,l in enumerate(lines) if l.strip().startswith("'"))
        if not check: path.write_text('\n'.join(lines[:first]+[entries[k] for k in sorted(entries)]+lines[last+1:])+'\n')
    return generated
if __name__=='__main__':main('--check' in sys.argv)
