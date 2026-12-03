#!/usr/bin/env python3
"""Rebuild the localized lobby model textures from the original painted art.

Requires Pillow, NumPy and SciPy. Run this script before committing generated model assets;
--check verifies they are reproducible. Each portal embeds only its own cropped English
atlas band. Other languages use the same crop as a standalone material override, so the
GLB mesh, pose and collider never have to be replaced in the Explorer.
"""
import argparse
import io
import json
from pathlib import Path
import re
import struct

import numpy as np
from PIL import Image
from scipy.ndimage import label, binary_dilation

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / 'assets/models/Lobby'
TEXTURES = MODELS / 'textures'
LANGS = ('en', 'es', 'pt')
PORTALS = ('LevelsPanel', 'EditorPanel', 'CommunityPanel')
RESAMPLE = Image.Resampling.LANCZOS

def read_glb(path):
    data = path.read_bytes()
    size, kind = struct.unpack_from('<II', data, 12)
    assert kind == 0x4E4F534A
    doc = json.loads(data[20:20+size])
    n, kind = struct.unpack_from('<II', data, 20+size)
    assert kind == 0x004E4942
    return doc, data[28+size:28+size+n]

def embedded_model(path, image_bytes, portal=None):
    doc, binary = read_glb(path)
    binary = bytearray(binary[:doc['buffers'][0]['byteLength']])
    img = doc['images'][0]
    if 'bufferView' in img:
        index = img.pop('bufferView')
        assert index == len(doc['bufferViews'])-1, 'Expected last bufferView to be the image'
        view = doc['bufferViews'].pop()
        binary = binary[:view.get('byteOffset', 0)]
    img.pop('uri', None)
    img.pop('mimeType', None)

    if portal is not None:
        atlas = Image.open(io.BytesIO(image_bytes)).convert('RGBA')
        # Original UVs point into a vertical strip of the common atlas. Crop that strip
        # with two pixels of padding and remap the V coordinate once. Store the bounds
        # so subsequent generator runs remain reproducible.
        meta = doc.setdefault('extras', {})
        accessor = doc['accessors'][doc['meshes'][0]['primitives'][0]['attributes']['TEXCOORD_0']]
        view = doc['bufferViews'][accessor['bufferView']]
        assert accessor['componentType'] == 5126 and accessor['type'] == 'VEC2'
        offset = view.get('byteOffset',0)+accessor.get('byteOffset',0)
        stride = view.get('byteStride',8)
        if 'portalAtlasCrop' not in meta:
            uv = [struct.unpack_from('<ff',binary,offset+i*stride) for i in range(accessor['count'])]
            y0 = max(0,int(np.floor(min(v for _,v in uv)*atlas.height))-2)
            y1 = min(atlas.height,int(np.ceil(max(v for _,v in uv)*atlas.height))+2)
            meta['portalAtlasCrop'] = [y0,y1]
            for i,(u,v) in enumerate(uv):
                struct.pack_into('<ff',binary,offset+i*stride,u,(v*atlas.height-y0)/(y1-y0))
        y0,y1=meta['portalAtlasCrop']
        image_bytes=png(atlas.crop((0,y0,atlas.width,y1)))
        # These are painted signs, not transparent glass. A cutout writes depth normally
        # and avoids renderer-dependent transparent sorting. Unlit keeps the actual lettering
        # readable even where a doorway is in shadow or mobile disables scene lights.
    used=doc.setdefault('extensionsUsed', [])
    if 'KHR_materials_unlit' not in used:
        used.append('KHR_materials_unlit')
    for material in doc['materials']:
        if portal is not None:
            material['alphaMode']='MASK'
            material['alphaCutoff']=0.25
        material.setdefault('extensions', {})['KHR_materials_unlit']={}
    # Unique resource names avoid aliasing across different sign assets in asset-bundle pipelines.
    img['name']=path.stem+'_paint'
    for material in doc['materials']:
        material['name']=path.stem+'_paint'


    binary.extend(b'\0' * (-len(binary)%4))
    img['bufferView']=len(doc['bufferViews'])
    img['mimeType']='image/png'
    doc['bufferViews'].append({'buffer':0,'byteOffset':len(binary),'byteLength':len(image_bytes)})
    binary.extend(image_bytes)
    doc['buffers'][0]['byteLength'] = len(binary)
    payload = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    payload += b' ' * (-len(payload)%4)
    binary.extend(b'\0' * (-len(binary)%4))
    glb = (struct.pack('<4sII', b'glTF', 2, 28+len(payload)+len(binary)) +
            struct.pack('<II', len(payload), 0x4e4f534a) + payload +
            struct.pack('<II', len(binary), 0x004e4942) + bytes(binary))
    return glb, image_bytes

def png(im):
    dst=io.BytesIO()
    im.save(dst, format='PNG', optimize=True)
    return dst.getvalue()

def crop(atlas, rect):
    im=atlas.crop(rect)
    # The original atlas letters nearly touch. Remove tiny fragments from neighboring glyphs
    # while preserving the main painted glyph and its original antialiased outline.
    arr=np.array(im)
    components,count=label(arr[...,3]>96)
    if count:
        counts=np.bincount(components.ravel())
        counts[0]=0
        main=components==counts.argmax()
        keep=binary_dilation(main,iterations=3)
        arr[~keep]=0
        im=Image.fromarray(arr)
    bbox=im.getbbox()
    return im.crop(bbox) if bbox else im

def resize(im, height, width=None):
    return im.resize((width or round(im.width*height/im.height), height), RESAMPLE)

def painted_glyphs(atlas):
    # Reuse the actual painted letter pixels, including highlights, cracks and outlines.
    rects={
        'L': (49,85,198,366), 'E': (200,85,348,365),
        'V': (348,85,534,365), 'S': (828,83,977,369),
        'D': (207,397,404,672), 'I': (407,396,488,672),
        'R': (835,395,1016,674),
        'C': (8,703,134,936), 'O': (134,703,256,936),
        'M': (256,703,385,936), 'U': (511,703,626,936),
        'N': (626,703,735,936),
    }
    gs={letter:crop(atlas,rect) for letter,rect in rects.items()}
    # A uses the original angular V inverted and an icy crossbar from I.
    legs=gs['V'].transpose(Image.Transpose.ROTATE_180)
    a=Image.new('RGBA',legs.size)
    bar=gs['I'].transpose(Image.Transpose.ROTATE_90).resize((round(a.width*.67),round(a.height*.16)),RESAMPLE)
    a.alpha_composite(bar,((a.width-bar.width)//2,round(a.height*.56)))
    a.alpha_composite(legs)
    gs['A']=a
    # Acute accent: a small diagonal shard of the actual painted I, above the stem.
    i=gs['I']
    accent=i.resize((round(i.width*.52),round(i.height*.19)),RESAMPLE).rotate(-28,resample=Image.Resampling.BICUBIC,expand=True)
    accented=Image.new('RGBA',(max(i.width,accent.width+12),i.height+accent.height+8))
    accented.alpha_composite(i,((accented.width-i.width)//2,accent.height+8))
    accented.alpha_composite(accent,((accented.width-accent.width)//2+4,0))
    gs['Í']=accented
    return gs

def compose_word(word, glyphs, width, height):
    # Align the glyphs' cap bottoms; an accent extends above its capital stem.
    pieces=[resize(glyphs[c], 220 if c!='Í' else round(220*glyphs[c].height/glyphs['I'].height)) for c in word]
    gap=9
    line=Image.new('RGBA',(sum(p.width for p in pieces)+gap*(len(pieces)-1),max(p.height for p in pieces)))
    x=0
    for p in pieces:
        line.alpha_composite(p,(x,line.height-p.height));x+=p.width+gap
    k=min(width/line.width,height/line.height)
    return line.resize((round(line.width*k),round(line.height*k)),RESAMPLE)

def portal_variant(atlas, lang, glyphs, labels):
    out=atlas.copy()
    # Keep the English EDITOR band unchanged. Both other words stay within their original UV bands.
    for key,box in [('Levels',(28,80,996,376)),('Community',(6,700,1018,946))]:
        x0,y0,x1,y1=box
        out.paste((0,0,0,0),box)
        line=compose_word(labels[key][lang],glyphs,x1-x0-8,y1-y0-12)
        if key=='Levels' and lang=='pt':
            line=line.resize((max(line.width,810),line.height),RESAMPLE)
        out.alpha_composite(line,(x0+(x1-x0-line.width)//2,y0+(y1-y0-line.height)//2))
    return out

def make_rank_glyphs(gs):
    # K and G do not occur in the source portal atlas. Construct their angular strokes
    # from the existing icy I and C instead of introducing a different typeface.
    k=Image.new('RGBA',(175,260))
    stem=resize(gs['I'],260,62)
    k.alpha_composite(stem,(0,0))
    stroke=resize(gs['I'],156,54).rotate(-46,resample=Image.Resampling.BICUBIC,expand=True)
    k.alpha_composite(stroke,(25,-2))
    stroke=resize(gs['I'],156,54).rotate(46,resample=Image.Resampling.BICUBIC,expand=True)
    k.alpha_composite(stroke,(25,104))
    gs['K']=k.crop(k.getbbox())
    g=resize(gs['C'],250,145)
    bar=resize(gs['I'].transpose(Image.Transpose.ROTATE_90),43,78)
    g.alpha_composite(bar,(65,117))
    stem=resize(gs['I'],100,44)
    g.alpha_composite(stem,(99,125))
    gs['G']=g
    return gs

def leaderboard_variant(atlas, glyphs, title):
    out=atlas.copy()
    # Replace only the painted title, interpolating the untouched board immediately
    # above and below it; retain all stone, runes and UV islands pixel-for-pixel.
    arr=np.array(out)
    x0,y0,x1,y1=196,330,469,399
    top=arr[y0-1,x0:x1].astype(float)
    bottom=arr[y1,x0:x1].astype(float)
    for y in range(y0,y1):
        k=(y-y0+1)/(y1-y0+1)
        arr[y,x0:x1]=np.round((1-k)*top+k*bottom).astype(np.uint8)
    out=Image.fromarray(arr)
    word=compose_word(title,glyphs,251,51)
    # Match the original title's narrower, engraved lettering and blue-green colour.
    word=word.resize((min(230,round(word.width*.83)),word.height),RESAMPLE)
    rgba=np.array(word)
    rgb=rgba[...,:3].astype(float)
    rgb=rgb*.77 + np.array([15,31,36],dtype=float)
    rgba[...,:3]=np.clip(rgb,0,255).astype(np.uint8)
    word=Image.fromarray(rgba)
    out.alpha_composite(word,(333-word.width//2,364-word.height//2))
    return out

def dictionary_label(lang,key):
    text=(ROOT/'src/i18n'/f'{lang}.ts').read_text()
    return re.search(r"'" + re.escape(key) + r"': '([^']+)'",text).group(1)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    # Source atlases remain offline build inputs, never required by the Explorer.
    original_portal=(TEXTURES/'portal-en.png').read_bytes()
    original_board=(TEXTURES/'leaderboard-en.png').read_bytes()
    portal=Image.open(io.BytesIO(original_portal)).convert('RGBA')
    board=Image.open(io.BytesIO(original_board)).convert('RGBA')
    glyphs=make_rank_glyphs(painted_glyphs(portal))
    labels={name:{lang:dictionary_label(lang,key) for lang in LANGS}
            for name,key in [('Levels','lobby.signLevels'),('Community','lobby.signCommunity'),('Leaderboard','lobby.signLeaderboard')]}
    files={TEXTURES/'portal-en.png':original_portal,TEXTURES/'leaderboard-en.png':original_board}
    for lang in LANGS[1:]:
        files[TEXTURES/f'portal-{lang}.png']=png(portal_variant(portal,lang,glyphs,labels))
    # ES and PT share the same RANKING title, so share the actual texture as well.
    assert labels['Leaderboard']['es']==labels['Leaderboard']['pt']
    files[TEXTURES/'leaderboard-ranking.png']=png(leaderboard_variant(board,glyphs,labels['Leaderboard']['es']))
    for name in (*PORTALS,'Leaderboard'):
        base=MODELS/f'{name}.glb'
        texture='leaderboard' if name=='Leaderboard' else 'portal'
        variants=('en','ranking') if name=='Leaderboard' else ('en',) if name=='EditorPanel' else LANGS
        for variant in variants:
            glb,paint=embedded_model(base,files[TEXTURES/f'{texture}-{variant}.png'],portal=name if name in PORTALS else None)
            if variant=='en':
                files[base]=glb
            else:
                files[MODELS/'signage-textures'/f'{name.lower()}-{variant}.png']=paint
    if args.check:
        changed=[str(p.relative_to(ROOT)) for p,data in files.items() if not p.is_file() or p.read_bytes()!=data]
        if changed:
            raise SystemExit('Stale generated files: '+', '.join(changed))
        print(f'{len(files)} lobby models/textures verified')
    else:
        for p,data in files.items():
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_bytes(data)
        print(f'{len(files)} lobby models/textures written')

if __name__=='__main__':
    main()
