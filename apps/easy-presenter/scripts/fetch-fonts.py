"""
Free fonts (SIL Open Font License) the installer ships for PPTX -> PDF conversion: the families
Canva / PowerPoint templates use most. PowerPoint (GDI) cannot pick weights out of a variable font,
so each weight becomes its own static TrueType with proper names ("Montserrat" Bold,
"Montserrat ExtraBold" ...), cut down to Latin (Indonesian / English) to keep the installer small.

    python -m pip install fonttools          (once, on the build PC)
    python scripts/fetch-fonts.py            -> vendor/fonts/*.ttf + OFL.txt

pack.cjs copies vendor/fonts into the installer (resources/fonts).
"""
import io
import os
import sys
import urllib.request

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

RAW = 'https://raw.githubusercontent.com/google/fonts/main/ofl/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'vendor', 'fonts')

# family dir -> (variable file or None, weights). Static families list their own files.
VARIABLE = {
    'montserrat':      ('Montserrat[wght].ttf',          [300, 400, 500, 600, 700, 800, 900]),
    'opensans':        ('OpenSans[wdth,wght].ttf',       [400, 600, 700, 800]),
    'roboto':          ('Roboto[wdth,wght].ttf',         [300, 400, 500, 700, 900]),
    'raleway':         ('Raleway[wght].ttf',             [400, 600, 700, 800]),
    'inter':           ('Inter[opsz,wght].ttf',          [400, 600, 700, 800]),
    'nunito':          ('Nunito[wght].ttf',              [400, 600, 700, 800]),
    'oswald':          ('Oswald[wght].ttf',              [300, 400, 500, 700]),
    'leaguespartan':   ('LeagueSpartan[wght].ttf',       [400, 600, 700, 800]),
    'playfairdisplay': ('PlayfairDisplay[wght].ttf',     [400, 700, 900]),
    'lora':            ('Lora[wght].ttf',                [400, 700]),
    'dancingscript':   ('DancingScript[wght].ttf',       [400, 700]),
    'plusjakartasans': ('PlusJakartaSans[wght].ttf',     [400, 600, 700, 800]),
}
STATIC = {
    'poppins':   ['Poppins-Light', 'Poppins-Regular', 'Poppins-Medium', 'Poppins-SemiBold',
                  'Poppins-Bold', 'Poppins-ExtraBold', 'Poppins-Black'],
    'lato':      ['Lato-Light', 'Lato-Regular', 'Lato-Bold', 'Lato-Black'],
    'bebasneue': ['BebasNeue-Regular'],
    'anton':     ['Anton-Regular'],
    'greatvibes': ['GreatVibes-Regular'],
    'tenorsans': ['TenorSans-Regular'],   # seen in speakers' decks (2026-12)
}
WEIGHT_NAME = {100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium',
               600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black'}

# Basic Latin, Latin-1, Latin Extended-A/B, general punctuation, currency, arrows/bullets in decks
UNICODES = [*range(0x20, 0x250), *range(0x2000, 0x2070), 0x20AC, 0x20B9, 0x2122, 0x2190, 0x2192,
            0x2022, 0x25CF, 0x25A0, 0x2713, 0x2714, 0xFB01, 0xFB02]


def download(url: str) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': 'font-fetch'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def shrink(font: TTFont) -> TTFont:
    opts = subset.Options()
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.name_languages = ['*']
    opts.notdef_outline = True
    opts.glyph_names = False
    s = subset.Subsetter(opts)
    s.populate(unicodes=UNICODES)
    s.subset(font)
    return font


def family_of(font: TTFont) -> str:
    return font['name'].getDebugName(16) or font['name'].getDebugName(1)


def save(font: TTFont, name: str) -> int:
    path = os.path.join(OUT, name)
    shrink(font).save(path)
    return os.path.getsize(path)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    total, count = 0, 0
    for fam, (fname, weights) in VARIABLE.items():
        data = download(RAW + fam + '/' + urllib.request.quote(fname))
        for w in weights:
            vf = TTFont(io.BytesIO(data))
            axes = {a.axisTag: a.defaultValue for a in vf['fvar'].axes}
            axes['wght'] = w
            # Pins every axis and renames from the STAT table: "Montserrat" Bold, "Montserrat ExtraBold" Regular
            inst = instancer.instantiateVariableFont(vf, axes, updateFontNames=True)
            base = fname.split('[')[0]
            total += save(inst, f'{base}-{WEIGHT_NAME[w]}.ttf')
            count += 1
        print(f'  {fam}: {weights}')
    for fam, files in STATIC.items():
        for f in files:
            total += save(TTFont(io.BytesIO(download(RAW + fam + '/' + f + '.ttf'))), f + '.ttf')
            count += 1
        print(f'  {fam}: {len(files)} file')
    with open(os.path.join(OUT, 'OFL.txt'), 'w', encoding='utf-8') as fh:
        fh.write('These fonts are licensed under the SIL Open Font License, Version 1.1 (https://openfontlicense.org).\n'
                 'Source: Google Fonts (github.com/google/fonts). Copyright belongs to their respective authors.\n'
                 'Cut down to Latin characters; variable fonts made static per weight for PowerPoint.\n')
    print(f'OK {count} font files, {total / 1048576:.1f} MB -> {os.path.abspath(OUT)}')


if __name__ == '__main__':
    sys.exit(main())
