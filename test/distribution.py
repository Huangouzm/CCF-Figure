"""Offline boundary tests. Never stage files or operate on the real Git index."""
import json
import shutil
import subprocess
import tempfile
from uuid import uuid4
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
PLAN = json.loads((ROOT / 'tools/public-files.json').read_text(encoding='utf-8'))
PUBLIC = PLAN['sources'] + list(PLAN['assets'])
MARKER = ('local-only-' + uuid4().hex).encode('ascii')
EXAMPLES = [
    'userdata/paper/method.sfig', 'local/notes.md', 'private/images/data.json',
    'unpublished/notes.sfig', 'unpublished/project.sproj', 'unpublished/.ccf/trash/f.sfig',
    'unpublished/.ccf/resources/notes.txt', 'workspace/model.slib', 'src/.env.local',
    '.env', 'credential.p12', 'test/key.pem', 'somewhere/tokens.local.txt',
    'my-study/results.csv', 'unpublished/figures.tex', 'paper/figures/experiment.pdf',
    'project-backup.zip', 'release/local.md', 'references/network.png',
    'references/transformer.png', 'references/transformer-attention.png',
    'examples/transformer-private.sfig', 'examples/Transformer.slib', 'personal/transformer.sfig',
    'reports/browser/notes.html', 'examples/private/notes.md', 'examples/local.sfig',
    'examples/Fusion-Project/.ccf/resources/private.json',
    'examples/Fusion-Project/.ccf/trash/note.txt',
    'reports/private.zip', 'trials/other/request.md', 'test/fixtures/other.json',
]


def run(root, *cmd, failure=None):
    result = subprocess.run(cmd, cwd=root, capture_output=True, text=True)
    if failure:
        if result.returncode == 0 or failure not in result.stderr:
            raise RuntimeError(f'Unexpected outcome for {cmd}: {result.stderr[-500:]}')
    elif result.returncode:
        raise RuntimeError(f'{cmd} failed: {result.stderr[-500:]}')
    return result.stdout


def check():
    with tempfile.TemporaryDirectory(prefix='figure-dist-check-') as temp:
        tree = Path(temp).resolve()
        for name in PUBLIC:
            source = ROOT / name
            if source.resolve() != source:
                raise RuntimeError(f'Linked input: {name}')
            target = tree / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
        (tree / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        run(tree, 'git', 'init', '--quiet', '--template=')
        for name in EXAMPLES + ['src/accidental-note.md', 'tools/unreleased.py']:
            path = tree / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(MARKER)
        ignored = run(tree, 'git', '-c', 'core.excludesFile=/dev/null', 'check-ignore',
                      '--no-index', '--', *PUBLIC, *EXAMPLES).splitlines()
        if set(ignored) != set(EXAMPLES):
            raise RuntimeError(f'Unexpected ignore results: {set(ignored) ^ set(EXAMPLES)}')
        print(f'PASS Git excludes {len(EXAMPLES)} private paths and permits {len(PUBLIC)} distribution files')
        run(tree, 'node', 'tools/build.js', '--check')
        run(tree, 'python3', 'tools/checkpoint.py')
        output, = (tree / 'release').glob('*-source.zip')
        original = output.read_bytes()
        with ZipFile(output) as archive:
            contents = {k.split('/', 1)[1]: k for k in archive.namelist()}
            if set(contents) != set(PUBLIC):
                raise RuntimeError('Unexpected archive members')
            for name, key in contents.items():
                data = archive.read(key)
                if data != (ROOT / name).read_bytes() or MARKER in data:
                    raise RuntimeError(f'Archive mismatch: {name}')
        print('PASS Extra code, private files and unsolicited reference PNG omitted from page and archive')
        ref = tree / 'references/attention.png'
        ref.write_bytes(MARKER)
        run(tree, 'node', 'tools/build.js', failure='教学素材内容已改变')
        run(tree, 'python3', 'tools/checkpoint.py', failure='Unreviewed changes')
        shutil.copy2(ROOT / 'references/attention.png', ref)
        template = tree / 'examples/transformer.sfig'
        template.write_bytes(MARKER)
        run(tree, 'node', 'tools/build.js', failure='教学素材内容已改变')
        run(tree, 'python3', 'tools/checkpoint.py', failure='Unreviewed changes')
        shutil.copy2(ROOT / 'examples/transformer.sfig', template)
        demo = tree / 'examples/Fusion-Project/.ccf/resources/style.json'
        demo.unlink()
        demo.symlink_to(ROOT / 'examples/Fusion-Project/.ccf/resources/style.json')
        run(tree, 'python3', 'tools/checkpoint.py', failure='Expected a regular file')
        demo.unlink()
        shutil.copy2(ROOT / 'examples/Fusion-Project/.ccf/resources/style.json', demo)
        (tree / 'index.html').write_bytes(MARKER)
        run(tree, 'python3', 'tools/checkpoint.py', failure='离线页面与当前源码不一致')
        if output.read_bytes() != original:
            raise RuntimeError('Failed release replaced the last known good package')
        print('PASS Reject changed PNG or Transformer template, linked history and stale HTML without replacing a good ZIP')


if __name__ == '__main__':
    check()
