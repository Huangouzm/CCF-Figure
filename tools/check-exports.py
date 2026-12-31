#!/usr/bin/env python3
"""Reopen the browser exports. Run after npm run e2e, using PyMuPDF and Pillow."""
from collections import Counter
from hashlib import sha256
import json
from math import floor, isfinite
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

import fitz
from PIL import Image, ImageChops, ImageStat, __version__ as PILLOW_VERSION

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / 'reports' / 'generated'
SAMPLES = ('fusion', 'attention', 'branches', 'network', 'forecast', 'ablation')
NS = '{http://www.w3.org/2000/svg}'
DPI = 300
MM = 85
# The six regression fixtures all have white backgrounds and no image elements.
SVG_MARKS = {
    'rect': ('rect',), 'block': ('rect',), 'ellipse': ('ellipse',),
    'polyline': ('polyline',), 'polygon': ('polygon',),
    'path': ('path',), 'arrow': ('polyline', 'polygon'),
    'text': (), 'group': (),
}


def visible(nodes, parent=None):
    for node in nodes:
        if not node.get('hidden'):
            yield node, parent
            yield from visible(node.get('children', []), node['id'])


def compact(text):
    return ''.join(text.split())


def inside(rect, page, tolerance=1):
    return (all(isfinite(v) for v in rect)
            and rect[0] >= -tolerance and rect[1] >= -tolerance
            and rect[2] <= page.width + tolerance and rect[3] <= page.height + tolerance)


def color_count(image, rgb):
    # Ignore antialiased edge pixels, but accept minor RGB rounding by PDF readers.
    masks = [ch.point(lambda x: 255 if abs(x-target) <= 3 else 0)
             for ch, target in zip(image.split(), rgb)]
    return ImageChops.darker(masks[0], ImageChops.darker(*masks[1:])).histogram()[255]


def ink_metrics(image):
    # A light threshold suppresses small differences in white backgrounds.
    foreground = ImageChops.difference(image, Image.new('RGB', image.size, 'white'))
    mask = foreground.convert('L').point(lambda x: 255 if x > 20 else 0)
    return {
        'bbox': mask.getbbox(),
        'fraction': round(mask.histogram()[255] / (image.width * image.height), 5),
    }


def vector_inventory(page):
    # MuPDF's get_image_info can rasterize a PDF shading for text extraction.
    # Inspect the display list instead: 'fill-image' covers inline and XObject
    # paints, 'fill-shade' is a native gradient clipped to a path. Also reject
    # unused image resources, including those nested in form objects.
    paints = Counter(op for op, _ in page.get_bboxlog())
    return {
        'images': paints['fill-image'],
        'image_resources': len(page.get_images(full=True)),
        'shadings': paints['fill-shade'],
    }


def inspect(name, report):
    def check(key, condition, detail=None):
        report['checks'][key] = bool(condition)
        if not condition:
            report['failures'].append(key if detail is None else f'{key} · {detail}')

    files = {ext: REPORTS / 'browser' / f'{name}.{ext}' for ext in ('sfig', 'svg', 'pdf', 'png')}
    for key, path in files.items():
        check(f'{key}.exists', path.is_file(), path.name)
    if report['failures']:
        return
    report['sha256'] = {ext: sha256(path.read_bytes()).hexdigest() for ext, path in files.items()}
    doc = json.loads(files['sfig'].read_text(encoding='utf-8-sig'))
    width, height = doc['canvas']['width'], doc['canvas']['height']
    layers = list(visible(doc['elements']))
    labels = [line for node, _ in layers for line in node.get('text', '').splitlines()]
    if name == 'fusion':
        edited = next(node for node, _ in layers if node['id'] == 'text_tokenizer')
    else:
        edited = next(node for node, _ in layers if node['type'] == 'text')
    color = edited['style']['color'].lower()
    check('source.edited_color', color == '#cc5522')
    rgb = tuple(bytes.fromhex(color[1:]))
    report['source'] = {
        'canvas_px': [width, height], 'visible_nodes': len(layers), 'text_lines': len(labels),
        'edited_id': edited['id'], 'edited_color': color,
    }

    root = ET.parse(files['svg']).getroot()
    check('svg.root', root.tag == NS + 'svg')
    size = [float(root.attrib[attr]) for attr in ('width', 'height')]
    view_box = list(map(float, root.attrib['viewBox'].split()))
    check('svg.dimensions', size == [width, height] and view_box == [0, 0, width, height])
    svg_layers = list(root.iter(NS + 'g'))
    parents = {child: parent.get('data-id') for parent in root.iter() for child in parent}
    check('svg.identity_order_parentage',
          [(el.get('data-id'), parents[el]) for el in svg_layers] ==
          [(node['id'], pid) for node, pid in layers])
    marks = Counter()
    wrong_marks = []
    svg_text = []
    for el, (node, _) in zip(svg_layers, layers):
        direct = [child.tag[len(NS):] for child in el if child.tag not in (NS+'text', NS+'g')]
        expected_marks = SVG_MARKS[node['type']]
        if node['type'] == 'arrow' and node.get('head') is False:
            expected_marks = ('polyline',)
        if tuple(direct) != expected_marks:
            wrong_marks.append(node['id'])
        marks.update(direct)
        lines = el.findall(NS + 'text')
        svg_text.extend(t.text or '' for t in lines)
        if node['id'] == edited['id']:
            check('svg.edited_color', bool(lines) and all(t.get('fill', '').lower() == color for t in lines))
    check('svg.native_marks', bool(marks) and not wrong_marks, wrong_marks[:10])
    check('svg.native_text', svg_text == labels)
    check('svg.no_bitmap', root.find('.//' + NS + 'image') is None)
    check('svg.no_script', root.find('.//' + NS + 'script') is None)
    report['svg'] = {
        'size_px': size, 'viewBox': view_box, 'text_lines': len(svg_text),
        'native_marks_without_background': dict(marks),
    }

    with fitz.open(files['pdf']) as pdf:
        check('pdf.single_page', len(pdf) == 1)
        page = pdf[0]
        box = page.rect
        check('pdf.size_pt', abs(box.width - width*.75) < .02 and abs(box.height - height*.75) < .02)
        drawings = page.get_drawings()
        objects = vector_inventory(page)
        fonts = page.get_fonts()
        check('pdf.native_vectors', len(drawings) + objects['shadings'] >= sum(marks.values()), len(drawings))
        check('pdf.gradient_count', objects['shadings'] == len(root.findall('.//' + NS + 'linearGradient')))
        check('pdf.no_bitmap', objects['images'] == 0 and objects['image_resources'] == 0)
        check('pdf.embedded_fonts', bool(fonts) and all(
            f[0] and bool(pdf.extract_font(f[0])[3]) for f in fonts
        ))
        if name == 'forecast':
            check('pdf.distinct_weights', len(fonts) >= 2)
        # Read glyphs in content-stream order. Text extraction with inferred
        # line breaks can merge adjacent cells or split a superscript.
        traces = page.get_texttrace()
        glyphs = [char for span in traces for char in span['chars']]
        extracted = ''.join(chr(c[0]) if c[0] >= 0 else '\ufffd' for c in glyphs)
        expected = compact(''.join(labels))
        check('pdf.all_text_in_order', compact(extracted) == expected,
              f'{len(compact(extracted))} / {len(expected)} non-space characters')
        check('pdf.no_missing_glyph', all(c[1] > 0 for c in glyphs) and '\ufffd' not in extracted)
        check('pdf.visible_text', all(t.get('type') != 3 and t.get('opacity', 1) > 0 for t in traces))
        outside_paths = [list(d['rect']) for d in drawings if not inside(d['rect'], box)]
        outside_text = [list(t['bbox']) for t in traces if not inside(t['bbox'], box)]
        check('pdf.drawings_within_page', not outside_paths, outside_paths[:3])
        check('pdf.text_within_page', not outside_text, outside_text[:3])
        pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csRGB, alpha=False)
        preview = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        destination = REPORTS / 'pdf-preview' / f'{name}.png'
        preview.save(destination)
        report['pdf'] = {
            'size_pt': [box.width, box.height], 'drawings': len(drawings), **objects,
            'font_names': [f[3] for f in fonts], 'glyphs': len(glyphs),
            'text_traces': len(traces), 'text_sample': extracted[:100],
            'paths_outside_page': len(outside_paths), 'text_outside_page': len(outside_text),
            'preview': destination.relative_to(ROOT).as_posix(),
        }

    # Round each dimension independently, matching Math.round on positive values.
    ideal_width = MM * DPI / 25.4
    expected_size = (floor(ideal_width + .5), floor(ideal_width * height / width + .5))
    with Image.open(files['png']) as source:
        source.load()
        check('png.format', source.format == 'PNG')
        check('png.size_px', source.size == expected_size, source.size)
        dpi = source.info.get('dpi', ())
        check('png.dpi', len(dpi) == 2 and all(abs(v - DPI) < .05 for v in dpi), dpi)
        check('png.has_alpha', 'A' in source.getbands())
        rgba = source.convert('RGBA')
        alpha = rgba.getchannel('A')
        corners = [alpha.getpixel((x, y)) for x in (0, source.width - 1) for y in (0, source.height - 1)]
        check('png.transparent_corners', not any(corners), corners)
        check('png.alpha_range', alpha.getextrema() == (0, 255))
        visible_box = alpha.getbbox()
        check('png.content_not_clipped', visible_box and visible_box[0] > 0 and visible_box[1] > 0
              and visible_box[2] < source.width and visible_box[3] < source.height, visible_box)
        raster = Image.new('RGB', source.size, 'white')
        raster.paste(rgba, mask=alpha)
        report['png'] = {
            'size_px': source.size, 'dpi': dpi, 'mode': source.mode, 'corner_alpha': corners,
            'alpha_bounds': visible_box, 'transparent_fraction': round(
                alpha.histogram()[0] / (source.width * source.height), 5),
        }

    # Compare at the same physical extent on white. Font substitution and
    # antialiasing make exact pixel equality inappropriate here.
    pdf_image = preview.resize(raster.size, Image.Resampling.LANCZOS)
    for fmt, image in [('png', raster), ('pdf', pdf_image)]:
        ink = ink_metrics(image)
        report[fmt]['ink'] = ink
        check(fmt + '.visible_content', .01 < ink['fraction'] < .96, ink['fraction'])
        pixels = color_count(image, rgb)
        report[fmt]['edited_color_pixels'] = pixels
        check(fmt + '.edited_color_visible', pixels > 5, pixels)
    delta = ImageChops.difference(pdf_image, raster)
    mean = sum(ImageStat.Stat(delta).mean) / 3
    report['pdf_png_mean_abs_rgb_0_255'] = round(mean, 4)
    check('pdf_png.similar_rendering', mean < 12, round(mean, 3))
    a, b = report['png']['ink']['bbox'], report['pdf']['ink']['bbox']
    check('pdf_png.similar_content_bounds', a and b and max(abs(x-y) for x, y in zip(a, b)) <= 10,
          [a, b])


def main():
    (REPORTS / 'pdf-preview').mkdir(parents=True, exist_ok=True)
    result = {
        'tool': 'tools/check-exports.py',
        'environment': {'python': sys.version.split()[0], 'PyMuPDF': fitz.VersionBind, 'Pillow': PILLOW_VERSION},
        'expected': {'png_width_mm': MM, 'png_dpi': DPI, 'pdf_pt_per_px': .75},
        'thresholds': {'pdf_bounds_tolerance_pt': 1, 'max_pdf_png_bbox_delta_px': 10,
                       'pdf_png_mean_abs_rgb_exclusive_limit': 12},
        'samples': {},
    }
    for name in SAMPLES:
        report = {'checks': {}, 'failures': []}
        result['samples'][name] = report
        try:
            inspect(name, report)
        except Exception as exc:
            report['failures'].append(f'{type(exc).__name__} · {exc}')
        report['passed'] = not report['failures']
        print(name, 'PASS' if report['passed'] else 'FAIL', *report['failures'])
    special = result['supplementary'] = {}
    # Negative control: prove the detector rejects an actual raster image.
    with fitz.open() as raster_pdf:
        page = raster_pdf.new_page()
        page.insert_image(fitz.Rect(0, 0, 200, 120), filename=str(REPORTS / 'browser' / 'attention.png'))
        objects = vector_inventory(page)
        special['detects_real_bitmap'] = objects['images'] == 1 and objects['image_resources'] >= 1
    with Image.open(REPORTS / 'browser' / 'double-600.png') as raster:
        special['high_resolution'] = raster.width == round(178*600/25.4) and abs(raster.info['dpi'][0]-600)<.05
        special['transparent_raster'] = raster.convert('RGBA').getpixel((0,0))[3] == 0
    with fitz.open(REPORTS / 'browser' / 'double.pdf') as pdf:
        p = pdf[0]
        special['double_width_178mm'] = abs(p.rect.width * 25.4 / 72 - 178) < .01
        special['transparent_pdf'] = p.get_pixmap(alpha=True).pixel(0, 0)[3] == 0
    with fitz.open(REPORTS / 'browser' / 'formula.pdf') as pdf:
        p = pdf[0]
        special['formula_vectors'] = not p.get_image_info() and len(p.get_drawings()) > 10
        special['formula_uncropped'] = all(inside(d['rect'],p.rect) for d in p.get_drawings())
        p.get_pixmap(matrix=fitz.Matrix(3,3)).save(REPORTS / 'pdf-preview' / 'formula.png')
    print('Supplementary', special)
    result['passed'] = sum(sample['passed'] for sample in result['samples'].values())
    result['total'] = len(SAMPLES)
    (REPORTS / 'exports.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return int(result['passed'] != result['total'] or not all(special.values()))


if __name__ == '__main__':
    raise SystemExit(main())
