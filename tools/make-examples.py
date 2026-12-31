"""Build the attention and two-branch diagrams from layout specifications.

Each drawing command emits standalone SVG for the reference PNG and a separate
editable SFig object. This script does not load the application or its renderer.
Requires Python 3.10+, Playwright with Chromium for the PNG output.
"""
from contextlib import contextmanager
from html import escape
from pathlib import Path
import json
import sys

ROOT = Path(__file__).resolve().parent.parent
ink, muted, white, wire = '#202C47', '#52617B', '#FFFFFF', '#465574'
violet, grape, ice = '#6252C1', '#C2BBF3', '#F3F1FF'
pine, mint, foam = '#137D72', '#8BD0C4', '#EAF9F5'
sienna, apricot, milk = '#B4601F', '#F0BB84', '#FFF4E6'
blue, mist, sky = '#3564B4', '#A6BEF1', '#EFF5FF'


class Drawing:
    def __init__(self, name, width, height):
        self.items = []
        self.doc = dict(version='1.0', name=name, canvas=dict(width=width, height=height,
                        background=white), styles={}, elements=self.items)
        self.svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
                    f'font-family="Arial"><defs><marker id="head" viewBox="0 0 10 10" '
                    'refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto">'
                    f'<path d="M0,0 L10,5 L0,10 Z" fill="{wire}"/></marker></defs>'
                    '<rect width="100%" height="100%" fill="white"/>']
        self.ids = set()
        self.prefix = ''

    def add(self, key, kind, style=None, ref=None, **attrs):
        uid = self.prefix + key
        assert uid not in self.ids, uid
        self.ids.add(uid)
        node = dict(id=uid, type=kind, **attrs)
        if ref:
            node['styleRef'] = ref
        if style:
            node['style'] = style
        self.items.append(node)
        return {**self.doc['styles'].get(ref, {}), **(style or {})}

    @contextmanager
    def group(self, key, x, y, w, h, name):
        children = []
        self.add(key, 'group', x=x, y=y, w=w, h=h, name=name, children=children)
        self.svg.append(f'<g transform="translate({x},{y})">')
        prev = self.items, self.prefix
        self.items, self.prefix = children, self.prefix + key + '_'
        yield
        self.items, self.prefix = prev
        self.svg.append('</g>')

    def label(self, x, y, w, h, text, s):
        align = s.get('align', 'center')
        anchor, left = {'left': ('start', x), 'center': ('middle', x + w / 2),
                        'right': ('end', x + w)}[align]
        color, size, weight = s['color'], s['fontSize'], s['fontWeight']
        self.svg.append(f'<text x="{left}" y="{y+h/2+size*.34}" text-anchor="{anchor}" '
                        f'font-size="{size}" font-weight="{weight}" fill="{color}">{escape(text)}</text>')

    def text(self, key, x, y, w, h, text, size=18, color=ink, weight=400, align='center'):
        style = dict(fontSize=size, color=color, fontWeight=weight, align=align)
        self.add(key, 'text', style, x=x, y=y, w=w, h=h, text=text)
        self.label(x, y, w, h, text, style)

    def box(self, key, x, y, w, h, fill=white, border='none', r=10, t=1.6, text=None,
            size=18, color=ink, weight=700, ref=None, dash=None, ellipse=False):
        style = dict(fill=fill, stroke=border, strokeWidth=t, radius=r)
        if text:
            style.update(fontSize=size, fontWeight=weight, color=color)
        if dash:
            style['dash'] = dash
        if ref:
            self.doc['styles'].setdefault(ref, style)
            assert self.doc['styles'][ref] == style
        self.add(key, 'ellipse' if ellipse else ('block' if text else 'rect'),
                 None if ref else style, ref, x=x, y=y, w=w, h=h, **({'text': text} if text else {}))
        ds = ' stroke-dasharray="'+' '.join(map(str, dash))+'"' if dash else ''
        geometry = (f'ellipse cx="{x+w/2}" cy="{y+h/2}" rx="{w/2}" ry="{h/2}"' if ellipse else
                    f'rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"')
        self.svg.append(f'<{geometry} fill="{fill}" stroke="{border}" stroke-width="{t}"{ds}/>')
        if text:
            self.label(x, y, w, h, text, style)

    def line(self, key, points, color=wire, t=2, fill='none', dash=None):
        shape = 'polyline' if fill == 'none' else 'polygon'
        x, y = min(p[0] for p in points), min(p[1] for p in points)
        style = dict(stroke=color, strokeWidth=t, fill=fill)
        if dash:
            style['dash'] = dash
        self.add(key, shape, style, x=x, y=y, points=[[round(a-x,2),round(b-y,2)] for a,b in points])
        ps = ' '.join(f'{a},{b}' for a,b in points)
        ds = ' stroke-dasharray="'+' '.join(map(str, dash))+'"' if dash else ''
        self.svg.append(f'<{shape} points="{ps}" fill="{fill}" stroke="{color}" '
                        f'stroke-width="{t}" stroke-linecap="round" stroke-linejoin="round"{ds}/>')

    def link(self, src, dst, points, a='right', b='left', key=None):
        self.doc['styles']['flow'] = dict(stroke=wire, strokeWidth=2.2)
        self.add(key or src + '_to_' + dst, 'arrow', ref='flow', **{'from': src, 'to': dst},
                 fromAnchor=a, toAnchor=b, **({'points':points[1:-1]} if len(points)>2 else {}))
        ps = ' '.join(f'{x},{y}' for x,y in points)
        self.svg.append(f'<polyline points="{ps}" fill="none" stroke="{wire}" '
                        'stroke-width="2.2" stroke-linejoin="round" marker-end="url(#head)"/>')

    def save(self, file, browser):
        (ROOT/'examples'/f'{file}.sfig').write_text(json.dumps(self.doc, ensure_ascii=False, indent=2)+'\n')
        if browser:
            canvas = self.doc['canvas']
            page = browser.new_page(viewport={k:canvas[k] for k in ('width', 'height')})
            page.set_content('<!doctype html><body style="margin:0">'+''.join(self.svg)+'</svg>')
            page.screenshot(path=str(ROOT/'references'/f'{file}.png'))
            page.close()


def branches():
    d = Drawing('Dual-branch encoder', 1080, 560)
    d.text('title', 24, 22, 1032, 50, 'Dual-branch encoder', 30, ink, 700)
    with d.group('encoder', 192, 94, 558, 420, 'Parallel feature extraction'):
        d.box('frame', 0, 0, 558, 420, '#F9FAFE', '#9EAAC3', 18, dash=[7,5])
        d.text('title', 16, 12, 526, 38, 'Parallel feature extraction', 21, ink, 700)
        for i, (key,name,c,edge,bg,first,second) in enumerate([
            ('local','Local branch',violet,grape,ice,'Conv 1D','GELU'),
            ('global','Global branch',pine,mint,foam,'Self-attention','LayerNorm')]):
            with d.group(key, 34, 64+178*i, 490, 150, name):
                d.box('panel', 0, 0, 490, 150, bg, edge, 12)
                d.text('title', 16, 8, 458, 40, name, 20, c, 700)
                for x, label, uid in [(35, first, 'op'),(275,second,'act')]:
                    d.box(uid, x, 60, 180, 60, white, c, 8, 1.8, label, 20, c, ref=key+'Block')
                d.link('encoder_'+key+'_op','encoder_'+key+'_act',[(215,90),(275,90)],key='flow')
    d.box('input', 24, 300, 118, 74, sky, blue, 12, 1.8, 'Input', 20, blue)
    d.box('fusion', 804, 300, 106, 74, milk, sienna, 12, 1.8, 'Fuse', 20, sienna)
    d.box('output', 954, 300, 102, 74, sky, blue, 12, 1.8, 'Output', 20, blue)
    for key, y in [('local',248), ('global',426)]:
        d.link('input','encoder_'+key+'_op', [(142,337),(168,337),(168,y),(261,y)])
        d.link('encoder_'+key+'_act','fusion',[(681,y),(778,y),(778,337),(804,337)])
    d.link('fusion','output',[(910,337),(954,337)])
    return d



# The diagrams below use schematic signals and weights, not measured results.
traces = ('#7862D8', '#0E9685', '#DE8038')


def attention():
    d = Drawing('Scaled dot-product attention', 1160, 636)
    d.text('title', 28, 22, 1104, 54, 'Scaled dot-product attention', 32, ink, 700, 'left')
    d.text('kind', 742, 22, 390, 54, 'Single head   /   5 tokens', 20, muted, 400, 'right')
    with d.group('projection', 28, 108, 248, 430, 'Linear projections'):
        d.box('frame', 0, 0, 248, 430, sky, mist, 14)
        d.text('title', 8, 12, 232, 40, 'Linear projections', 22, blue, 700)
        d.box('x', 18, 186, 72, 60, blue, r=8, text='X', size=23, color=white)
        for name, symbol, y in [('Query', 'Q', 112), ('Key', 'K', 216), ('Value', 'V', 391)]:
            d.text(symbol+'_label', 117, y-64, 110, 30, name, 18, muted)
            d.box(symbol, 129, y-30, 86, 60, white, blue, 8, 1.8, symbol, 23, blue, ref='projected')
            via = [] if y == 216 else [(109,216), (109,y)]
            d.link('projection_x', 'projection_'+symbol, [(90,216), *via, (129,y)], key=symbol+'_flow')
    weights = [[55,18,12,10,5], [8,19,52,16,5], [21,13,5,48,13], [8,9,64,8,11], [9,12,7,27,45]]
    values = [[0.8,0.7,0.1,0.4,0.3,0.1], [0.5,0.2,0.6,0.9,0.1,0.6],
              [0.1,0.1,0.9,0.7,0.3,0.3], [0.5,0.9,0.2,0.3,0.6,0.1], [0.2,0.2,0.4,0.2,1.0,0.5]]
    def shade(c, intensity):
        density = min(.98, .05+intensity)
        return '#' + ''.join(f'{round(255*(1-density)+int(c[j:j+2],16)*density):02X}' for j in [1,3,5])

    with d.group('weights', 332, 108, 480, 314, 'Attention weights'):
        d.box('frame', 0, 0, 480, 314, ice, grape, 14)
        d.text('title', 20, 12, 440, 40, 'Attention weights', 22, violet, 700)
        d.box('score', 28, 82, 182, 60, white, violet, 9, 1.8, 'QKᵀ / √d', 22, violet)
        d.box('softmax', 28, 186, 182, 60, violet, r=9, text='Row softmax', size=20, color=white)
        d.link('weights_score','weights_softmax',[(119,142),(119,186)],'bottom','top','normalize')
        with d.group('grid', 272, 78, 175, 175, 'A'):
            for i, row in enumerate(weights):
                for j, v in enumerate(row):
                    d.box(f'cell{i}{j}', j*35, i*35, 32, 32, shade(violet,v/65),r=3)
        d.text('label', 259, 260, 198, 38, 'A  (5 × 5)', 18, violet, 700)
        d.link('weights_softmax','weights_grid',[(210,216),(241,216),(241,165.5),(272,165.5)],key='a')
    d.box('values', 332, 460, 480, 78, foam, mint, 14, 1.6, 'Value vectors   V  (5 × 6)', 21, pine)
    with d.group('context', 868, 108, 264, 430, 'Contextual representations'):
        d.box('frame', 0, 0, 264, 430, foam, mint, 14)
        d.text('title', 8, 12, 248, 40, 'Context vectors', 22, pine, 700)
        with d.group('grid', 33, 67, 198, 165, 'Y'):
            for i, row in enumerate(weights):
                for j in range(6):
                    v = sum(row[k]*values[k][j]/100 for k in range(5))
                    d.box(f'cell{i}{j}', j*33, i*33, 30, 30, shade(pine,v), r=3)
        d.box('product', 52, 286, 160, 60, pine, r=9, text='A × V', size=22, color=white)
        d.link('context_product','context_grid', [(132,286),(132,232)],'top','bottom','output')
        d.text('label', 177, 241, 76, 40, 'Y', 21, pine, 700)

    d.link('projection_Q','weights_score',[(243,220),(360,220)])
    d.link('projection_K','weights_score',[(243,324),(305,324),(305,220),(360,220)])
    d.link('projection_V','values',[(243,499),(332,499)])
    d.link('weights_grid','context_product',[(779,273.5),(840,273.5),(840,424),(920,424)])
    d.link('values','context_product',[(812,499),(1000,499),(1000,454)],'right','bottom')
    with d.group('key', 28, 564, 1104, 46, 'Color guide'):
        d.text('low', 0, 0, 61, 46, 'Low', 18, muted, 400, 'left')
        for i in range(6):
            d.box('level'+str(i), 52+34*i, 12, 33, 22, shade(violet,0.06+0.18*i), r=2)
        d.text('high', 268, 0, 60, 46, 'High', 18, muted, 400, 'left')
        d.text('note', 518, 0, 586, 46, 'Illustrative weights and output vectors', 18, muted, 400, 'right')
    return d


def main(browser):
    attention().save("attention", browser)
    branches().save('branches', browser)


if __name__ == '__main__':
    if '--json-only' in sys.argv:
        main(None)
    else:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch()
            main(browser)
            browser.close()
