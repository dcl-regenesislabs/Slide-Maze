#!/usr/bin/env python3
"""
Localized copies of the "Arcade helado" sprites that have their label baked in (assets/images/revamp).

Every baked label is rebuilt from the English sprite itself, so the result matches it pixel for pixel in style:
  * pill buttons / menu items: the matching blank sprite (buttons/, menu/) is stretched to the new width, the icon is
    cut out of the English sprite as it is, and the new label is drawn in the same lettering;
  * text-only sprites (HUD captions, tile tags, the level select title): the lettering alone.
The lettering (Lilita One size, letter spacing, ink outline, solid drop shadow, fill colour) is measured on the English
sprite, so `--check` can redraw the English labels and compare them with the originals.

    python3 tools/i18n-sprites.py            # writes assets/images/revamp/i18n/<lang>/<same path>.png and
                                             # src/hud/spriteSizesI18n.ts
    python3 tools/i18n-sprites.py --check    # redraws English (into a temp folder) and reports how close it is to
                                             # the originals

Needs Pillow, numpy and scipy. The labels themselves live in LABELS below; keep them in step with src/i18n/*.ts.
"""
import os
import runpy
import sys
import tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt as edt, label as cc_label

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
REV = os.path.join(ROOT, 'assets/images/revamp')
OUT = os.path.join(REV, 'i18n')
FONT = os.path.join(ROOT, 'assets/fonts/LilitaOne-Regular.ttf')
INK = np.array([10, 20, 47], np.float32)
SS = 4  # supersampling for the lettering

# ---------------------------------------------------------------------------------------------- labels per language
# key: (english, es, pt). The English one must be the label baked in the original sprite (it is used to measure it).
LABELS = {
    'options': ('Options', 'Opciones', 'Opções'),
    'close': ('Close', 'Cerrar', 'Fechar'),
    'prev': ('Prev', 'Anterior', 'Anterior'),
    'next': ('Next', 'Siguiente', 'Próximo'),
    'my_levels': ('My levels', 'Mis niveles', 'Meus níveis'),
    'levels': ('Levels', 'Niveles', 'Níveis'),
    'lobby': ('Lobby', 'Lobby', 'Lobby'),
    'hint': ('Hint', 'Pista', 'Dica'),
    'restart': ('Restart', 'Reiniciar', 'Reiniciar'),
    '3d_view': ('3D View', 'Vista 3D', 'Visão 3D'),
    'top_down_view': ('Top Down View', 'Vista aérea', 'Visão de cima'),
    'sounds': ('Sounds', 'Sonido', 'Som'),
    'how_to_play': ('How to play', 'Cómo jugar', 'Como jogar'),
    'language': ('Language', 'Idioma', 'Idioma'),
    'loading_ice': ('Loading the ice', 'Cargando el hielo', 'Carregando o gelo'),
    'moves': ('MOVES', 'JUGADAS', 'JOGADAS'),
    'time': ('TIME', 'TIEMPO', 'TEMPO'),
    'level': ('LEVEL', 'NIVEL', 'NÍVEL'),
    'new': ('NEW', 'NUEVO', 'NOVO'),
    'play': ('PLAY!', '¡JUGAR!', 'JOGAR!'),
    'select_level': ('SELECT LEVEL', 'ELIGE UN NIVEL', 'ESCOLHA UM NÍVEL'),
    'e_push': ('to push', 'empujar', 'empurrar'),
    'leaderboard': ('LEADERBOARD', 'RANKING', 'RANKING'),
}
LANGS = {'es': 1, 'pt': 2}

# ---------------------------------------------------------------------------------------------- what to rebuild
# pill: (sprite base in revamp/, blank base, states, label key, icon side)
PILLS = [
    ('buttons_labeled/btn_options', 'buttons/btn_primary', ['normal', 'hover', 'pressed'], 'options', 'left'),
    ('buttons_labeled/btn_options_open', 'buttons/btn_primary', ['normal', 'hover', 'pressed'], 'options', 'left'),
    ('buttons_labeled/btn_close', 'buttons/btn_danger', ['normal', 'hover', 'pressed'], 'close', 'left'),
    ('buttons_labeled/btn_prev', 'buttons/btn_secondary', ['normal', 'hover', 'pressed', 'disabled'], 'prev', 'left'),
    ('buttons_labeled/btn_next', 'buttons/btn_secondary', ['normal', 'hover', 'pressed', 'disabled'], 'next', 'right'),
    ('buttons_labeled/btn_my_levels', 'buttons/btn_primary', ['normal', 'hover', 'pressed'], 'my_levels', None),
]
MENU = [
    ('menu_labeled/menu_levels', 'levels'),
    ('menu_labeled/menu_lobby', 'lobby'),
    ('menu_labeled/menu_hint', 'hint'),
    ('menu_labeled/menu_restart', 'restart'),
    ('menu_labeled/menu_3d_view', '3d_view'),
    ('menu_labeled/menu_top_down_view', 'top_down_view'),
    ('menu_labeled/menu_sounds_on', 'sounds'),
    ('menu_labeled/menu_sounds_off', 'sounds'),
    ('menu_labeled/menu_how_to_play', 'how_to_play'),
]
TEXTS = [
    ('hud/label_moves', 'moves'),
    ('hud/label_time', 'time'),
    ('hud/label_level', 'level'),
    ('level_tiles/tag_new', 'new'),
    ('level_tiles/tag_play', 'play'),
    ('text/title_select_level', 'select_level'),
]


def load(rel):
    return np.array(Image.open(os.path.join(REV, rel + '.png')).convert('RGBA')).astype(np.float32)


def save(arr, lang, rel):
    # --check redraws English into a temp folder (compare by eye with the originals), never into the repo
    root = os.path.join(tempfile.gettempdir(), 'i18n-sprites-check') if lang == 'en' else OUT
    path = os.path.join(root, lang, rel + '.png')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)
    return path


def stretch(img, width):
    """Widen a pill by repeating its middle column (the pills are uniform across their middle)."""
    h, w, _ = img.shape
    if width <= w:
        return img.copy()
    cx = w // 2
    return np.concatenate([img[:, :cx], np.repeat(img[:, cx:cx + 1], width - w, axis=1), img[:, cx:]], axis=1)


def over(dst, src, x, y):
    """Alpha-composite src (RGBA float) onto dst at (x, y)."""
    h, w, _ = src.shape
    H, W, _ = dst.shape
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x0 >= x1 or y0 >= y1:
        return dst
    s = src[y0 - y:y1 - y, x0 - x:x1 - x]
    d = dst[y0:y1, x0:x1]
    sa = s[..., 3:4] / 255
    da = d[..., 3:4] / 255
    oa = sa + da * (1 - sa)
    rgb = (s[..., :3] * sa + d[..., :3] * da * (1 - sa)) / np.maximum(oa, 1e-6)
    dst[y0:y1, x0:x1] = np.concatenate([rgb, oa * 255], axis=2)
    return dst


# ---------------------------------------------------------------------------------------------- lettering
class Style:
    def __init__(self, size, track, outline, shadow, fill, fill2=None):
        # fill2: bottom colour of a vertical gradient (the leaderboard title); None = flat
        self.size, self.track, self.outline, self.shadow, self.fill, self.fill2 = size, track, outline, shadow, fill, fill2

    def to_json(self):
        return dict(size=self.size, track=self.track, outline=self.outline, shadow=self.shadow, fill=list(map(float, self.fill)))


def glyph_mask(text, size, track):
    """Core (fill) mask of a label at SS x, tight horizontally, with the font's ascent as the top. Returns mask, cap top."""
    f = ImageFont.truetype(FONT, int(round(size * SS)))
    asc, desc = f.getmetrics()
    pad = int(size * SS)
    width = int(sum(f.getlength(ch) for ch in text) + track * SS * max(0, len(text) - 1)) + 2 * pad
    m = Image.new('L', (width, asc + desc + 2 * pad), 0)
    d = ImageDraw.Draw(m)
    x = pad
    for ch in text:
        d.text((x, pad), ch, font=f, fill=255)
        x += f.getlength(ch) + track * SS
    a = np.array(m) > 127
    cap_top = pad + asc - f.getbbox('H')[3] + f.getbbox('H')[1]  # y of the top of a capital H
    cap_top = pad + f.getbbox('H')[1]
    return a, cap_top


def letter(text, st):
    """RGBA lettering (float, 1x) plus where the core starts: (img, core_left, cap_top) in 1x pixels inside img."""
    core, cap_top = glyph_mask(text, st.size, st.track)
    ys, xs = np.where(core)
    r = st.outline * SS
    s = int(round(st.shadow * SS))
    m = int(r + s + 2 * SS)
    y0, y1, x0, x1 = ys.min() - m, ys.max() + m, xs.min() - m, xs.max() + m
    core = core[max(0, y0):y1, max(0, x0):x1]
    ph = (-y0 if y0 < 0 else 0)
    if y0 < 0 or x0 < 0:
        core = np.pad(core, ((max(0, -y0), 0), (max(0, -x0), 0)))
    # snap to whole 1x pixels
    H = (core.shape[0] + SS - 1) // SS * SS
    W = (core.shape[1] + SS - 1) // SS * SS
    core = np.pad(core, ((0, H - core.shape[0]), (0, W - core.shape[1])))
    ring = edt(~core) <= r
    shadow = np.zeros_like(ring)
    shadow[s:] = ring[:H - s] if s else ring
    ink = ring | shadow

    def down(mask):
        return mask.reshape(H // SS, SS, W // SS, SS).mean(axis=(1, 3))

    a_ink = down(ink)
    a_core = down(core)
    img = np.zeros((H // SS, W // SS, 4), np.float32)
    img[..., :3] = INK
    img[..., 3] = a_ink * 255
    fill = np.array(st.fill, np.float32)
    if st.fill2 is not None:
        cy = np.where(a_core.any(1))[0]
        t = np.clip((np.arange(a_core.shape[0]) - cy.min()) / max(1, cy.max() - cy.min()), 0, 1)[:, None, None]
        fill = fill * (1 - t) + np.array(st.fill2, np.float32) * t
    k = a_core[..., None]
    img[..., :3] = img[..., :3] * (1 - k) + fill * k
    img[..., 3] = np.maximum(img[..., 3], a_core * 255)
    core_left = (xs.min() - max(0, x0) + (-x0 if x0 < 0 else 0)) / SS
    cap = (cap_top - max(0, y0) + (-y0 if y0 < 0 else 0)) / SS
    return img, core_left, cap


def cap_line(orig_top, english, st, white=False):
    """Where the capital-letter line of the original lettering is, from the top of its fill. Aligning on the cap line
    (not on the top of the ink) keeps accents (Í, Ó, Ç...) and lowercase-only words where they belong."""
    img, _, cap = letter(english, st)
    ys, _ = np.where(light_mask(img))  # the lettering alone: any fill colour counts
    return orig_top - (ys.min() - cap)


def light_mask(arr, white=False):
    """Pixels of the label's fill in a sprite or decoration layer. white: only near-white (lettering on a pill, whose
    own gloss is light too); otherwise anything well away from the ink (white, light blue or amber lettering)."""
    if white:
        return (arr[..., 3] > 200) & (np.linalg.norm(arr[..., :3] - 255, axis=2) < 60)
    return (arr[..., 3] > 200) & (np.linalg.norm(arr[..., :3] - INK, axis=2) > 280)


def fit_style(deco, text, fill, outline=None, shadow=None, white=False):
    """Measure size / tracking / outline / shadow of the lettering `text` found in the RGBA layer `deco`."""
    core = light_mask(deco, white)
    ys, xs = np.where(core)
    want_h = ys.max() - ys.min() + 1
    want_w = xs.max() - xs.min() + 1
    best = None
    for size in np.arange(10, 90, 0.25):
        c, _ = glyph_mask(text, size, 0)
        yy, xx = np.where(c)
        h = (yy.max() - yy.min() + 1) / SS
        if best is None or abs(h - want_h) < abs(best[1] - want_h):
            best = (size, h)
    size = best[0]
    c, _ = glyph_mask(text, size, 0)
    yy, xx = np.where(c)
    w0 = (xx.max() - xx.min() + 1) / SS
    track = (want_w - w0) / max(1, len(text) - 1)
    ink = deco[..., 3] > 128
    iy, ix = np.where(ink)
    if outline is None:
        outline = float(np.clip(ys.min() - iy.min(), 1, 12))
    if shadow is None:
        shadow = float(np.clip((iy.max() - ys.max()) - outline, 0, 14))
    return Style(float(size), float(track), outline, shadow, fill)


def fill_colour(deco, white=False):
    c = deco[light_mask(deco, white)][:, :3]
    return np.median(c, axis=0)


# ---------------------------------------------------------------------------------------------- pills
def split_decoration(lab, blank):
    """The icon + label layer of a labeled pill: where it differs from the blank pill stretched to its width."""
    B = stretch(blank, lab.shape[1])
    d = np.abs(lab - B).sum(2) > 24
    # ignore the caps (the baked pill's right cap sits a pixel or two off the blank one)
    cap = int(lab.shape[0] * 0.38)
    d[:, :cap] = False
    d[:, lab.shape[1] - cap:] = False
    lbl, n = cc_label(d)
    return d, lbl, n


def components_x(mask):
    """Split a decoration mask into horizontal groups separated by empty columns (icon | label)."""
    cols = mask.any(0)
    groups, start = [], None
    for x, v in enumerate(cols):
        if v and start is None:
            start = x
        if not v and start is not None:
            groups.append([start, x - 1])
            start = None
    if start is not None:
        groups.append([start, len(cols) - 1])
    # merge groups closer than 6 px (letters of one word)
    merged = []
    for g in groups:
        if merged and g[0] - merged[-1][1] <= 10:
            merged[-1][1] = g[1]
        else:
            merged.append(g)
    return merged


def pill_layout(base, blank_base, state, key, icon_side, style_cache):
    lab = load(f'{base}_{state}')
    blank = load(f'{blank_base}_{state}')
    d, _, _ = split_decoration(lab, blank)
    groups = components_x(d)
    if icon_side == 'left':
        icon_g, text_g = groups[0], [groups[1][0], groups[-1][1]]
    elif icon_side == 'right':
        icon_g, text_g = groups[-1], [groups[0][0], groups[-2][1]]
    else:
        icon_g, text_g = None, [groups[0][0], groups[-1][1]]
    tmask = d.copy()
    tmask[:, :text_g[0]] = False
    tmask[:, text_g[1] + 1:] = False
    deco = lab * tmask[..., None]
    english = LABELS[key][0]
    white = light_mask(deco, True).sum() > 200  # disabled frames letter in grey
    sk = (base, key, white)
    if sk not in style_cache:
        # the kit letters every pill with the same 7 px ink outline and 6 px drop shadow (measured on the blue ones;
        # on the warm pills the ink blends into the pill's own dark edge and cannot be measured)
        style_cache[sk] = fit_style(deco, english, fill_colour(deco, white), outline=7.0, shadow=6.0, white=white)
    st = style_cache[sk]
    icon = None
    if icon_g:
        im = d.copy()
        im[:, :icon_g[0]] = False
        im[:, icon_g[1] + 1:] = False
        # take the icon with a 2 px skirt so its antialiased outline comes along
        ys, xs = np.where(im)
        y0, y1, x0, x1 = ys.min() - 2, ys.max() + 3, xs.min() - 2, xs.max() + 3
        patch = lab[y0:y1, x0:x1].copy()
        under = stretch(blank, lab.shape[1])[y0:y1, x0:x1]
        alpha = (np.abs(patch - under).sum(2) > 24).astype(np.float32)
        # soften: keep the original pixels, alpha 1 where the icon is, fading on the skirt
        from scipy.ndimage import binary_dilation
        alpha = np.maximum(alpha, binary_dilation(alpha > 0, iterations=1) * 0.0)
        patch[..., 3] = alpha * 255
        icon = (patch, x0, y0, under)
    ys, xs = np.where(light_mask(deco, white))
    return dict(lab=lab, blank=blank, st=st, icon=icon, icon_side=icon_side, core_left=xs.min(), core_right=xs.max(),
                cap_top=ys.min(), english=english)


def build_pill(L, text, fixed_width=None):
    st = L['st']
    img, cl, cap = letter(text, st)
    # where the new core goes: same left edge as the English core (or same right edge for a right icon)
    core_w = np.where(light_mask(img))[1]
    new_core_w = core_w.max() - core_w.min() + 1 if len(core_w) else 0
    old_core_w = L['core_right'] - L['core_left'] + 1
    W0 = L['lab'].shape[1]
    if fixed_width:
        W = fixed_width
        room = W0 - int(L['lab'].shape[0] * 0.45) - L['core_left']
        if new_core_w > room:  # too long for a fixed-width item: shrink the lettering to fit
            k = room / new_core_w
            st = Style(st.size * k, st.track * k, st.outline, st.shadow, st.fill)
            img, cl, cap = letter(text, st)
    else:
        W = max(L['blank'].shape[1], int(round(W0 + new_core_w - old_core_w)))
    out = stretch(L['blank'], W)
    # the icon keeps its place on its side
    if L['icon']:
        patch, x0, y0, _ = L['icon']
        ix = x0 if L['icon_side'] == 'left' else x0 + (W - W0)
        out = over(out, patch, ix, y0)
    # lettering, aligned on the English cap line (pressed frames are already shifted down in the blank)
    ys, xs = np.where(light_mask(img))
    tx = int(round(L['core_left'] - xs.min()))
    ty = int(round(cap_line(L['cap_top'], L['english'], L['st'], True) - cap))
    if fixed_width is None and L['icon_side'] is None:
        tx = int(round((W - (xs.max() - xs.min() + 1)) / 2 - xs.min()))
    out = over(out, img, tx, ty)
    return out


def build_language_menu(state, text, cache):
    """New menu item: use Levels' exact pill, label styling and icon position, with a matching globe icon."""
    L = pill_layout('menu_labeled/menu_levels', 'menu/menuitem_default', state, 'levels', 'left', cache)
    patch, x, y, under = L['icon']
    h, w = patch.shape[:2]
    icon = Image.new('RGBA', (w * SS, h * SS))
    draw = ImageDraw.Draw(icon)
    ink = tuple(map(int, INK)) + (255,)
    white = (255, 255, 255, 255)

    def box(x0, y0, x1, y1):
        return tuple(round(v * SS) for v in (x0, y0, x1, y1))

    # A white globe with the same dark outline/shadow and visual footprint as the menu's other icons.
    draw.ellipse(box(3, 8, w - 4, h - 3), fill=ink)
    draw.ellipse(box(3, 3, w - 4, h - 8), fill=ink)
    draw.ellipse(box(8, 8, w - 9, h - 13), fill=white)
    draw.ellipse(box(18, 8, w - 19, h - 13), outline=ink, width=3 * SS)
    cy = (8 + h - 13) / 2
    draw.line(box(9, cy, w - 10, cy), fill=ink, width=3 * SS)
    globe = np.array(icon.resize((w, h), Image.Resampling.LANCZOS), dtype=np.float32)
    L['icon'] = (globe, x, y, under)
    return build_pill(L, text, fixed_width=L['lab'].shape[1])


def write_language_menu(cache):
    sizes = {}
    for lang, li in [('en', 0), *LANGS.items()]:
        for state in ['normal', 'hover', 'pressed']:
            rel = f'menu_labeled/menu_language_{state}'
            out = build_language_menu(state, LABELS['language'][li], cache)
            if lang == 'en':
                Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA').save(
                    os.path.join(REV, rel + '.png'), optimize=True)
            else:
                save(out, lang, rel)
                sizes[f'i18n/{lang}/{rel}.png'] = [out.shape[1], out.shape[0]]
    return sizes


def write_loading_sprites(cache):
    """Keep the original fixed canvas and baseline across the three animated dot frames."""
    lab = load('labels/loading_ice_3')
    h, w = lab.shape[:2]
    original = LABELS['loading_ice'][0] + '...'
    st = fit_style(lab, original, fill_colour(lab))
    sizes = {}
    for lang, li in LANGS.items():
        text = LABELS['loading_ice'][li]
        full, _, _ = letter(text + '...', st)
        k = min(1, (w - 16) / full.shape[1], (h - 8) / full.shape[0])
        fitted = Style(st.size * k, st.track * k, st.outline, st.shadow, st.fill)
        full, _, _ = letter(text + '...', fitted)
        # Account for the fixed-width lettering outline after shrinking the font.
        while full.shape[1] > w - 10 or full.shape[0] > h - 6:
            fitted.size *= 0.98
            fitted.track *= 0.98
            full, _, _ = letter(text + '...', fitted)
        x, y = (w - full.shape[1]) // 2, (h - full.shape[0]) // 2
        for n in (1, 2, 3):
            img, _, _ = letter(text + '.' * n, fitted)
            out = over(np.zeros_like(lab), img, x, y)
            rel = f'labels/loading_ice_{n}'
            save(out, lang, rel)
            sizes[f'i18n/{lang}/{rel}.png'] = [w, h]
    return sizes


def build_text(rel, key, text, style_cache):
    lab = load(rel)
    sk = rel
    if sk not in style_cache:
        style_cache[sk] = fit_style(lab, LABELS[key][0], fill_colour(lab))
    st = style_cache[sk]
    img, cl, cap = letter(text, st)
    ys, xs = np.where(light_mask(img))
    oys, oxs = np.where(light_mask(lab))
    # same margins as the original around the lettering
    left = oxs.min()
    right = lab.shape[1] - 1 - oxs.max()
    W = int(xs.max() - xs.min() + 1 + left + right)
    out = np.zeros((lab.shape[0], W, 4), np.float32)
    out = over(out, img, int(left - xs.min()), int(round(cap_line(oys.min(), LABELS[key][0], st) - cap)))
    return out


def build_leaderboard(text, cache):
    """buttons_labeled/leaderboard_panel.png: the title (amber gradient, between two stars) in another language."""
    rel = 'buttons_labeled/leaderboard_panel'
    lab = load(rel)
    band = lab[120:280].copy()
    core = light_mask(band) & (band[..., 2] < 120)  # amber letters and stars
    title = core.copy()
    title[:, :170] = False
    title[:, 850:] = False
    if 'lb' not in cache:
        deco = band * title[..., None]
        ys, xs = np.where(title)
        top = np.median(band[ys == ys.min()][:, :3] if False else band[ys.min() + 1, xs.min():xs.max()][title[ys.min() + 1, xs.min():xs.max()]][:, :3], 0)
        bot = np.median(band[ys.max() - 1, xs.min():xs.max()][title[ys.max() - 1, xs.min():xs.max()]][:, :3], 0)
        st = fit_style(deco, 'LEADERBOARD', top, outline=10.0, shadow=10.0)
        st.fill2 = bot
        cache['lb'] = (st, ys.min() + 120, (xs.min() + xs.max()) / 2)
    st, cap_top, cx = cache['lb']
    out = lab.copy()
    # stars, cut out before the title band is wiped
    stars = []
    for x0, x1 in ((100, 165), (858, 924)):
        patch = lab[175:235, x0:x1].copy()
        stars.append((patch, x0))
    # wipe the band: every row of the panel is one colour across, so repeat each row's colour at x=70
    for y in range(140, 268):
        out[y, 60:965] = lab[y, 70]
    img, _, cap = letter(text, st)
    ys, xs = np.where(light_mask(img))
    w = xs.max() - xs.min() + 1
    line = cap_line(cap_top, 'LEADERBOARD', st)
    room = 862 - 160 - 2 * 24
    if w > room:
        k = room / w
        st2 = Style(st.size * k, st.track * k, st.outline, st.shadow, st.fill, st.fill2)
        img, _, cap = letter(text, st2)
        ys, xs = np.where(light_mask(img))
        w = xs.max() - xs.min() + 1
    tx = int(round(cx - w / 2 - xs.min()))
    ty = int(round(line - cap))
    out = over(out, img, tx, ty)
    # stars keep their gap to the lettering (the English one: 185 - 149 = 36 px)
    gap = 185 - 149
    left = tx + xs.min() - gap - (149 - 100)
    right = tx + xs.max() + gap - (874 - 858)
    for (patch, x0), nx in zip(stars, (left, right)):
        sp = patch.copy()
        # the star patch carries the panel colour around it: keep only the star (amber) and its ink
        m = (np.linalg.norm(sp[..., :3] - lab[200, 70, :3], axis=2) > 30)
        sp[..., 3] = m * 255
        out = over(out, sp, int(nx), 175)
    return out


def build_prompt(text, cache):
    """hud/prompt_e_push.png: the [E] key cap kept, the words after it in another language."""
    rel = 'hud/prompt_e_push'
    lab = load(rel)
    if 'prompt' not in cache:
        deco = lab.copy()
        deco[:, :110] = 0
        deco[:, 312:] = 0
        cache['prompt'] = fit_style(deco, LABELS['e_push'][0], np.array([255, 255, 255], np.float32), outline=7.0, shadow=6.0, white=True)
    st = cache['prompt']
    img, _, cap = letter(text, st)
    ys, xs = np.where(light_mask(img, True))
    core_w = xs.max() - xs.min() + 1
    W = 119 + core_w + (lab.shape[1] - 301)
    mid = W - 109 - (lab.shape[1] - 311)
    out = np.concatenate([lab[:, :109], np.repeat(lab[:, 108:109], mid, axis=1), lab[:, 311:]], axis=1)
    oys, _ = np.where(light_mask(lab[:, 119:302], True))
    out = over(out, img, int(119 - xs.min()), int(round(cap_line(oys.min(), LABELS['e_push'][0], st, True) - cap)))
    return out


def iou(a, b):
    A = a[..., 3] > 128
    B = b[..., 3] > 128
    h, w = min(A.shape[0], B.shape[0]), min(A.shape[1], B.shape[1])
    A, B = A[:h, :w], B[:h, :w]
    return (A & B).sum() / max(1, (A | B).sum())


def colour_err(a, b):
    h, w = min(a.shape[0], b.shape[0]), min(a.shape[1], b.shape[1])
    m = (a[:h, :w, 3] > 200) & (b[:h, :w, 3] > 200)
    return float(np.abs(a[:h, :w, :3][m] - b[:h, :w, :3][m]).mean()) if m.any() else 0


def main():
    check = '--check' in sys.argv
    cache = {}
    sizes = {}
    report = []
    langs = ['en'] if check else list(LANGS)
    for lang in langs:
        li = 0 if lang == 'en' else LANGS[lang]
        for base, blank_base, states, key, side in PILLS:
            for s in states:
                L = pill_layout(base, blank_base, s, key, side, cache)
                out = build_pill(L, LABELS[key][li])
                rel = f'{base}_{s}'
                if check:
                    report.append((rel, out.shape[1], L['lab'].shape[1], iou(out, L['lab']), colour_err(out, L['lab'])))
                    save(out, 'en', rel)
                else:
                    save(out, lang, rel)
                    sizes[f'i18n/{lang}/{rel}.png'] = [out.shape[1], out.shape[0]]
        for base, key in MENU:
            for s in ['normal', 'hover', 'pressed']:
                L = pill_layout(base, 'menu/menuitem_default', s, key, 'left', cache)
                out = build_pill(L, LABELS[key][li], fixed_width=L['lab'].shape[1])
                rel = f'{base}_{s}'
                if check:
                    report.append((rel, out.shape[1], L['lab'].shape[1], iou(out, L['lab']), colour_err(out, L['lab'])))
                    save(out, 'en', rel)
                else:
                    save(out, lang, rel)
                    sizes[f'i18n/{lang}/{rel}.png'] = [out.shape[1], out.shape[0]]
        for rel, key in TEXTS:
            out = build_text(rel, key, LABELS[key][li], cache)
            if check:
                lab = load(rel)
                report.append((rel, out.shape[1], lab.shape[1], iou(out, lab), colour_err(out, lab)))
                save(out, 'en', rel)
            else:
                save(out, lang, rel)
                sizes[f'i18n/{lang}/{rel}.png'] = [out.shape[1], out.shape[0]]
        for name, fn, key in (('buttons_labeled/leaderboard_panel', build_leaderboard, 'leaderboard'), ('hud/prompt_e_push', build_prompt, 'e_push')):
            out = fn(LABELS[key][li], cache)
            if check:
                lab = load(name)
                report.append((name, out.shape[1], lab.shape[1], iou(out, lab), colour_err(out, lab)))
                save(out, 'en', name)
            else:
                save(out, lang, name)
                sizes[f'i18n/{lang}/{name}.png'] = [out.shape[1], out.shape[0]]
    if not check:
        sizes.update(write_language_menu(cache))
        sizes.update(write_loading_sprites(cache))
    if check:
        for r in report:
            print(f'{r[0]:44s} width {r[1]:4d} (orig {r[2]:4d})  shape match {r[3]:.3f}  colour err {r[4]:.1f}')
    else:
        ts = os.path.join(ROOT, 'src/hud/spriteSizesI18n.ts')
        with open(ts, 'w') as f:
            f.write('// Generated by tools/i18n-sprites.py: pixel size (width, height) of every localized sprite. Do not edit.\n')
            f.write('export const SPRITE_SIZE_I18N: Record<string, [number, number]> = {\n')
            for k in sorted(sizes):
                f.write(f"  '{k}': [{sizes[k][0]}, {sizes[k][1]}],\n")
            f.write('}\n')
        print(f'wrote {len(sizes)} sprites to {OUT} and their sizes to {ts}')
    runpy.run_path(os.path.join(ROOT, 'tools/community-ui-sprites.py'))['main'](check)


if __name__ == '__main__':
    main()
