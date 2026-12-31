"""Create a source distribution from reviewed paths, without Git or local data."""
import hashlib
import json
import os
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = 'tools/public-files.json'


def regular_file(root, name):
    """Reject non-portable paths, symlinks in any component and missing inputs."""
    parts = name.split('/')
    if any(p in ('', '.', '..', '.git') for p in parts) or '\\' in name or ':' in name:
        raise ValueError(f'Invalid distribution path: {name}')
    path = root.joinpath(*parts)
    if path.resolve(strict=True) != path or not path.is_file():
        raise ValueError(f'Expected a regular file: {name}')
    return path


def approved_paths(root):
    manifest = json.loads(regular_file(root, MANIFEST).read_text(encoding='utf-8'))
    paths = [*manifest['sources'], *manifest['assets']]
    if len(paths) != len({s.casefold() for s in paths}) or MANIFEST not in paths:
        raise ValueError('Duplicate paths or missing distribution manifest')
    for name in paths:
        path = regular_file(root, name)
        if name in manifest['assets']:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            if digest != manifest['assets'][name]:
                raise ValueError(f'Unreviewed changes to tutorial or fixture: {name}')
        yield name, path


def main():
    approved = list(approved_paths(ROOT))
    # Refuse stale or locally customized HTML even when the filename is unchanged.
    subprocess.run(['node', 'tools/build.js', '--check'], cwd=ROOT, check=True)
    version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    if not all(n.isdigit() for n in version.split('.')):
        raise ValueError('Unexpected version')
    base = 'CCF-Figure-v' + version
    output = ROOT / 'release' / (base + '-source.zip')
    if output.parent.is_symlink():
        raise ValueError('Refusing linked release directory')
    output.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as temp:
        draft = Path(temp) / 'source.zip'
        with ZipFile(draft, 'w', ZIP_DEFLATED, compresslevel=6) as archive:
            for name, path in approved:
                archive.write(path, f'{base}/{name}')
        with ZipFile(draft) as archive:
            bad = archive.testzip()
            if bad or len(archive.namelist()) != len(approved):
                raise ValueError('Archive verification failed')
        os.replace(draft, output)
    print(output.relative_to(ROOT), len(approved), 'files')


if __name__ == '__main__':
    main()
