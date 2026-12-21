"""Reproducible public bundle. Files from a working directory never enter the archive."""
import json
from pathlib import Path
import subprocess as sp
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ALLOW = ['manifest.json','worker.js','tracks.js','menu.js','player.js',
         'library.js','library.html','library.css','library.json',
         'icons/16.png','icons/32.png','icons/48.png','icons/128.png']

def committed(path):
    return sp.check_output(['git', 'show', 'HEAD:' + path], cwd=ROOT)

def main():
    data = {n:committed('extension/'+n) for n in ALLOW}
    data['LICENSE'] = committed('LICENSE')
    if data['library.json'].strip() != b'[]':
        raise ValueError('Public packages must start with an empty library')
    manifest = json.loads(data['manifest.json'])
    output = ROOT / 'dist'
    output.mkdir(exist_ok=True)
    name = output / ('local-cc-' + manifest['version'] + '.zip')
    with zipfile.ZipFile(name, 'w') as archive:
        for path, content in sorted(data.items()):
            item = zipfile.ZipInfo(path, (2025, 1, 1, 0, 0, 0))
            item.external_attr = 0o100644 << 16
            archive.writestr(item, content, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(name) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == set(data)
        assert json.loads(archive.read('library.json')) == []
    print(name)

if __name__ == '__main__':
    main()
