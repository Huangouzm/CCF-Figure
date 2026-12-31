"""Validate local AppKit smoke-test output. Requires PyMuPDF and pdfLaTeX."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

import fitz

here = Path(__file__).resolve().parent
example = here.parent / "reports/mac-project/paper"
folder = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else example
names = ["framework", "mechanism", "motivation", "network", "forecast", "ablation"]
record = {"pymupdf": fitz.VersionBind, "figures": {}}
for name in names:
    with fitz.open(folder / "figures" / (name + ".pdf")) as pdf:
        assert len(pdf) == 1, name
        page = pdf[0]
        text = page.get_text().strip()
        paths = len(page.get_drawings())
        width = round(page.rect.width * 25.4 / 72, 2)
        assert abs(width - (178 if name == "framework" else 85)) < 0.02
        assert paths and len(text) > 8 and not page.get_images(), name
        if name == "framework":
            assert "TokenSplit" in "".join(text.split())
        record["figures"][name] = {"width_mm": width, "paths": paths, "characters": len(text)}
with tempfile.TemporaryDirectory(prefix="ccf-typeset-") as temp:
    work = Path(temp)
    shutil.copyfile(example / "minimal.tex", work / "minimal.tex")
    shutil.copyfile(folder / "figures.tex", work / "figures.tex")
    shutil.copytree(folder / "figures", work / "figures")
    for run in range(2):
        subprocess.run(["pdflatex", "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "minimal.tex"],
                       cwd=work, timeout=45, env={**os.environ, "TEXMFVAR": temp},
                       stdout=subprocess.DEVNULL, check=True)
    log = (work / "minimal.log").read_text()
    assert "undefined references" not in log and "multiply defined" not in log
    with fitz.open(work / "minimal.pdf") as pdf:
        text = "".join(p.get_text() for p in pdf)
        assert "??" not in text and "10% noise & sparse masks" in text
        assert all("Figure " + str(i) + ":" in text for i in range(1, 7))
        record["compiled"] = {"engine": log.split(" (preloaded")[0].splitlines()[0], "pages": len(pdf), "references": 6, "runs": 2}
    shutil.copyfile(work / "minimal.pdf", folder / "minimal.pdf")
report = json.dumps(record, indent=2)
(folder / "checked.json").write_text(report + "\n")
print(report)
