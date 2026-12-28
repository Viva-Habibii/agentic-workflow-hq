"""Build a local npm-format tarball from an explicit path allowlist; no package manager."""
from pathlib import Path, PurePosixPath
from io import BytesIO
import gzip
import hashlib
import json
import tarfile

ROOT = Path(__file__).resolve().parent.parent
FILES = (
    "package.json", "index.js", "cordis.patch.yml", "lib/client.js", "lib/client.hq.js",
    "src/preview.mjs", "README.md", "HANDBACK.md", "LICENSE",
)
contents = {}
for name in FILES:
    path = ROOT / name
    if path.is_symlink() or not path.is_file() or ROOT not in path.resolve().parents:
        raise SystemExit(f"Refusing unavailable or external member: {name}")
    contents[name] = path.read_bytes()
package = json.loads(contents["package.json"])
assert package["name"] == "dsh-agentic-workflow-hq" and package["version"] == "0.1.1"
outdir = ROOT / "dist"
outdir.mkdir(exist_ok=True)
target = outdir / "dsh-agentic-workflow-hq-0.1.1.tgz"
archive = BytesIO()
with gzip.GzipFile(filename="", mode="wb", fileobj=archive, mtime=0) as gz:
    with tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in sorted(contents.items()):
            entry = tarfile.TarInfo("package/" + name)
            entry.size, entry.mtime, entry.mode = len(data), 0, 0o644
            tar.addfile(entry, BytesIO(data))
raw = archive.getvalue()
with tarfile.open(fileobj=BytesIO(raw), mode="r:gz") as verification:
    members = verification.getmembers()
    got = set()
    for part in members:
        segments = PurePosixPath(part.name).parts
        assert part.isfile() and not part.issym() and segments[0] == "package" and ".." not in segments
        name = "/".join(segments[1:])
        assert name not in got
        got.add(name)
        with verification.extractfile(part) as fp:
            assert fp.read() == contents[name]
    assert got == set(contents)
target.write_bytes(raw)
checksum = hashlib.sha256(raw).hexdigest()
(outdir / "SHA256SUMS.txt").write_text(f"{checksum}  {target.name}\n", encoding="utf-8")
(outdir / "package-manifest.json").write_text(json.dumps({
    "archive": target.name, "sha256": checksum, "size": len(raw),
    "members": [{"path": "package/" + n, "sha256": hashlib.sha256(d).hexdigest(), "size": len(d)} for n, d in sorted(contents.items())]
}, indent=2)+"\n", encoding="utf-8")
print(f"{target.name}: {len(raw)} bytes; {len(members)} verified entries; SHA256 {checksum}")
