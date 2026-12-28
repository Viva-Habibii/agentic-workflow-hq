"""Create and verify a portable local Canvas App ZIP; no install or publish."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import json
import re
import sys

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'canvas-extension.json').read_text(encoding='utf-8-sig'))
assert manifest['schema_version'] == 1 and manifest['entrypoint'] == 'extension.js'
version = manifest['version']
assert re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version)
names = ['canvas-extension.json', 'extension.js', 'icon.svg', 'LICENSE', 'README.md', 'HANDOFF.md']
directory = root / 'package-output'
directory.mkdir(exist_ok=True)
output = directory / f'agentic-workflow-hq-openhands-{version}.zip'
entries = {name: (root / name).read_bytes() for name in names}
help_root = 'agentic-workflow-hq-openhands/'

def verify():
    with ZipFile(output, 'r') as archive:
        assert archive.testzip() is None
        assert archive.namelist() == [help_root + name for name in names]
        for name, data in entries.items():
            assert archive.read(help_root + name) == data

if '--check' not in sys.argv[1:]:
    if output.exists():
        raise SystemExit('Archive already exists. Refusing to overwrite; use --check.')
    with ZipFile(output, 'x', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in entries.items():
            info = ZipInfo(help_root + name, (2026, 12, 28, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compresslevel=9)
verify()
raw = output.read_bytes()
print(f'{output}\n{len(raw)} bytes; {len(names)} entries exact; SHA256 {sha256(raw).hexdigest()}')
