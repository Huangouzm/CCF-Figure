"""Reopen the generated artifacts from test/paper-browser.js and typeset a local fixture."""
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import fitz
from PIL import Image

output = Path(sys.argv[1]).resolve()
work = Path(tempfile.mkdtemp(prefix='ccf-typeset-'))
names = ['framework', 'mechanism', 'network', 'ablation', 'forecast', 'motivation']
report = {}
with ZipFile(output / 'submission.zip') as files:
    (work / 'figures').mkdir()
    for name in names:
        path = f'figures/{name}.pdf'
        raw = files.read(path)
        (work / path).write_bytes(raw)
        with fitz.open(stream=raw, filetype='pdf') as pdf:
            assert len(pdf) == 1
            page = pdf[0]
            width = page.rect.width * 25.4 / 72
            assert math.isclose(width,178 if name=='framework' else 85,abs_tol=0.01)
            paths = len(page.get_drawings())
            chars = len(page.get_text().strip())
            assert paths > 0 and chars > 10 and not page.get_images(), name
            report[path] = {'width_mm':round(width,2),'native_paths':paths,'text_chars':chars}
            page.get_pixmap(matrix=fitz.Matrix(2,2)).save(work / f'{name}.png')
    tex = files.read('figures.tex').decode()
    assert tex.index('fig:motivation') < tex.index('fig:framework')
    assert 'Why forecasts need context' in tex
    assert r'10\% A\_B \& \#1 \$x\$ \{Q\}' in tex
    assert r'\begin{figure*}' in tex and r'\begin{figure}' in tex
    (work / 'figures.tex').write_text(tex)

with ZipFile(output / 'mixed.zip') as files:
    with Image.open(BytesIO(files.read('figures/network.png'))) as image:
        image.load()
        assert image.size[0] == round(85 * 300 / 25.4)
        assert image.mode == 'RGBA' and image.getpixel((0,0))[3] == 0
        assert math.isclose(image.info['dpi'][0],300,abs_tol=0.01)
        report['png'] = {'size':image.size,'dpi':image.info['dpi'],'alpha':0}
    svg = ET.fromstring(files.read('figures/mechanism.svg'))
    assert math.isclose(float(svg.attrib['width'])*25.4/96,85,abs_tol=0.01)
    assert not svg.findall('.//*[@data-background]') and not svg.findall('.//{*}image')
    assert svg.findall('.//{*}text') and svg.findall('.//{*}rect')
    report['svg'] = {'viewBox':svg.attrib['viewBox'],'text_nodes':len(svg.findall('.//{*}text'))}

if (output / 'workbench-update.zip').exists():
    with ZipFile(output / 'workbench.zip') as before, ZipFile(output / 'workbench-update.zip') as after:
        changed = 'figures/framework.pdf'
        assert set(after.namelist()) == {changed, 'ccf-figures.json'}
        for archive,expected in [(before,False),(after,True)]:
            with fitz.open(stream=archive.read(changed),filetype='pdf') as doc:
                assert ('Split tokens' in doc[0].get_text()) is expected
        report['workbench_update'] = {'changed_file':changed,'changed_text':'Split tokens'}
source = r"""\documentclass[twocolumn]{article}
\usepackage{graphicx}
\usepackage[a4paper,textwidth=178mm,columnsep=8mm]{geometry}
\begin{document}
\noindent See figures \ref{fig:motivation}, \ref{fig:framework}, \ref{fig:mechanism},
\ref{fig:network}, \ref{fig:ablation} and \ref{fig:forecast}.
\input{figures.tex}
\end{document}
"""
(work / 'minimal.tex').write_text(source)
compiler = shutil.which('pdflatex')
if not compiler:
    raise SystemExit(f'pdflatex not found. Retry in {work}.')
for run in (1,2):
    result = subprocess.run([compiler,'-no-shell-escape','-interaction=nonstopmode','-halt-on-error','minimal.tex'],
          capture_output=True,cwd=work,timeout=45,env={**os.environ,"TEXMFVAR":str(work/"texcache")})
    if result.returncode:
        print(result.stdout.decode(errors='replace')[-2500:])
        result.check_returncode()
log = (work / 'minimal.log').read_text()
assert 'undefined references' not in log and 'multiply defined' not in log
with fitz.open(work / 'minimal.pdf') as pdf:
    text = ''.join(p.get_text() for p in pdf)
    assert '??' not in text
    assert all('Figure '+str(i)+':' in text for i in range(1,7))
    for index,page in enumerate(pdf):
        page.get_pixmap().save(work / f'compiled-{index}.png')
    report['tex']={'runs':2,'pages':len(pdf),'references':6}
(output / 'paper-artifacts.json').write_text(json.dumps(report,indent=2))
evidence = output / 'latex'
evidence.mkdir(exist_ok=True)
for name in ['minimal.tex', 'figures.tex', 'minimal.pdf', 'framework.png']:
    shutil.copy2(work / name, evidence / name)
for render in work.glob('compiled-*.png'):
    shutil.copy2(render,evidence / render.name)
shutil.copytree(work / 'figures',evidence / 'figures',dirs_exist_ok=True)
print(evidence)
print(json.dumps(report,indent=2))
