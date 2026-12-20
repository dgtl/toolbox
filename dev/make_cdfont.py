# Builds dev/cdfont.js: glyph bitmaps (8 alpha levels) for the email countdown GIF. Run once; output is committed.
# Font: Inter (SIL Open Font License 1.1), https://rsms.me/inter/
import base64, json, os
from PIL import Image, ImageDraw, ImageFont
D = os.path.dirname(os.path.abspath(__file__)) + '/'
F = '/usr/share/fonts/opentype/inter/'
ASCII = ''.join(chr(c) for c in range(32, 127))
def build(path, size, chars):
    f = ImageFont.truetype(F + path, size)
    asc, desc = f.getmetrics()
    g = {}
    for ch in chars:
        adv = round(f.getlength(ch))
        box = f.getbbox(ch)
        w, h = max(0, box[2] - box[0]), max(0, box[3] - box[1])
        if w == 0 or h == 0:
            g[ch] = [adv, 0, 0, 0, 0, '']; continue
        im = Image.new('L', (w, h), 0)
        ImageDraw.Draw(im).text((-box[0], -box[1]), ch, font=f, fill=255)
        data = bytes((p * 7 + 127) // 255 for p in im.getdata())
        g[ch] = [adv, box[0], box[1], w, h, base64.b64encode(data).decode()]
    return {'asc': asc, 'desc': desc, 'g': g}
fonts = {
    'big': build('Inter-Bold.otf', 76, '0123456789'),
    'mid': build('Inter-Bold.otf', 50, '0123456789'),
    'title': build('Inter-Bold.otf', 28, ASCII),
    'label': build('Inter-SemiBold.otf', 15, ASCII),
    'foot': build('Inter-Medium.otf', 17, ASCII),
}
open(D + 'cdfont.js', 'w').write('// Inter (SIL OFL 1.1) glyphs for the countdown GIF, made by make_cdfont.py\nconst CDFONT = ' + json.dumps(fonts, separators=(',', ':')) + ';\n')
print('ok', os.path.getsize(D + 'cdfont.js'))
