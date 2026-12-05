#!/usr/bin/env python3
"""Share images for blog posts: og/blog/<slug>.png (1200x630) from content/blog/<slug>.json.
Skips posts that already have one. Needs Pillow and the Poppins font; if either is missing the
builder just uses og/guides.png, so this step is optional.
Usage: python3 scripts/blog-og.py [--force]"""
import json, os, sys, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = ['/usr/share/fonts/truetype/google-fonts/Poppins-', '/Library/Fonts/Poppins-', os.path.expanduser('~/Library/Fonts/Poppins-')]
def font(w, s):
    for base in FONTS:
        if os.path.exists(base + w + '.ttf'): return ImageFont.truetype(base + w + '.ttf', s)
    return ImageFont.load_default()
def split(title):
    words = title.split(); best = (10**9, 1)
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:]); best = min(best, (abs(len(a) - len(b)), i))
    return ' '.join(words[:best[1]]), ' '.join(words[best[1]:])
def card(post, out, kicker=None, cta='Read free', foot='takekash.com/blog'):
    W, H = 1200, 630; bg = (14, 17, 20); acc = (232, 69, 47); ink = (244, 245, 242)
    im = Image.new('RGB', (W, H), bg); glow = Image.new('RGB', (W, H), bg); g = ImageDraw.Draw(glow)
    g.ellipse((700, -380, 1500, 420), fill=tuple(int(a * .45 + b * .55) for a, b in zip(acc, bg))); im = Image.blend(im, glow.filter(ImageFilter.GaussianBlur(140)), .9)
    d = ImageDraw.Draw(im)
    d.text((72, 62), 'TAKEKASH', font=font('Bold', 30), fill=ink)
    d.text((72, 140), kicker or ('TAKEKASH BLOG · ' + ' · '.join(t.upper() for t in post.get('tags', [])[:2])), font=font('Bold', 24), fill=acc)
    l1, l2 = split(post['title'].replace(':', ''))
    def fit(t, mx, start):
        s = start
        while d.textlength(t, font=font('Bold', s)) > mx and s > 36: s -= 2
        return font('Bold', s)
    size = min(fit(l1, 1060, 78).size, fit(l2, 1060, 78).size)
    d.text((68, 200), l1, font=font('Bold', size), fill=ink)
    d.text((68, 200 + int(size * 1.25)), l2, font=font('Bold', size), fill=acc)
    pf = font('Bold', 28); tw = d.textlength(cta, font=pf)
    d.rounded_rectangle((72, 505, 72 + tw + 56, 567), radius=14, fill=acc); d.text((100, 515), cta, font=pf, fill=ink)
    m = font('Medium', 26); d.text((W - 72 - d.textlength(foot, font=m), 522), foot, font=m, fill=(150, 156, 160))
    d.rectangle((0, H - 10, W, H), fill=acc)
    im.save(out, optimize=True)
if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT, 'og/blog'), exist_ok=True); n = 0
    for f in sorted(glob.glob(os.path.join(ROOT, 'content/blog/*.json'))):
        if os.path.basename(f).startswith('_'): continue
        p = json.load(open(f)); out = os.path.join(ROOT, 'og/blog', p['slug'] + '.png')
        if os.path.exists(out) and '--force' not in sys.argv: continue
        card(p, out); n += 1
    print(f'blog-og: {n} image(s) written')
