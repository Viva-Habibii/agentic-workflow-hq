"""Build/check a local unsigned VSIX with existing Python only. Never installs or publishes."""
import hashlib
import json
import pathlib
import re
import xml.etree.ElementTree as ET
import zipfile
from xml.sax.saxutils import escape, quoteattr

root = pathlib.Path(__file__).resolve().parent.parent
p = json.loads((root / "package.json").read_text(encoding="utf-8"))
for key in ("name", "publisher", "version"):
    if not re.fullmatch(r"[A-Za-z0-9.-]+", p[key]):
        raise SystemExit("Unexpected package identity")
files = [
    "package.json", "README.md", "LICENSE",
    "src/extension.cjs", "src/board-store.cjs", "src/vault.cjs",
    "media/office.mjs", "media/office-entry.mjs", "media/bridge.mjs",
    "media/board.mjs", "media/panel.css", "media/logo.png",
]
mime = {"cjs":"application/javascript","mjs":"application/javascript","css":"text/css","md":"text/markdown","png":"image/png","json":"application/json","vsixmanifest":"text/xml"}
ident = lambda s: quoteattr(str(s))
manifest = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id={ident(p["name"])} Version={ident(p["version"])} Publisher={ident(p["publisher"])} />
    <DisplayName>{escape(p["displayName"])}</DisplayName>
    <Description xml:space="preserve">{escape(p["description"])}</Description>
    <Categories>Other,Machine Learning</Categories>
    <Icon>extension/media/logo.png</Icon>
    <License>extension/LICENSE</License>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value={ident(p["engines"]["vscode"])} /></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/logo.png" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
  </Assets>
</PackageManifest>'''
types = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + "".join(f'<Default Extension="{ext}" ContentType="{m}" />' for ext,m in sorted(mime.items())) + '<Override PartName="/extension/LICENSE" ContentType="text/plain" /></Types>'
out = root / "dist" / (p["name"]+"-"+p["version"]+".vsix")
out.parent.mkdir(exist_ok=True)
def add(z, name, data):
    zi=zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
    zi.compress_type=zipfile.ZIP_DEFLATED
    zi.external_attr=0o100644 << 16
    z.writestr(zi, data)
with zipfile.ZipFile(out, "w") as z:
    add(z, "extension.vsixmanifest", manifest)
    add(z, "[Content_Types].xml", types)
    for name in files:
        src=root / name
        if src.is_symlink() or not src.is_file():
            raise SystemExit("Invalid package path: "+name)
        add(z, "extension/"+name,src.read_bytes())
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    assert set(z.namelist())=={"extension.vsixmanifest","[Content_Types].xml"}|{"extension/"+n for n in files}
    p2=json.loads(z.read("extension/package.json"))
    xml=ET.fromstring(z.read("extension.vsixmanifest"))
    ns={"m":"http://schemas.microsoft.com/developer/vsx-schema/2011"}
    identity=xml.find("m:Metadata/m:Identity",ns).attrib
    assert (identity["Id"],identity["Publisher"],identity["Version"])==(p2["name"],p2["publisher"],p2["version"])
    assert xml.find("m:Installation/m:InstallationTarget",ns).attrib["Id"]=="Microsoft.VisualStudio.Code"
    assert xml.find("m:Metadata/m:Properties/m:Property",ns).attrib["Value"]==p2["engines"]["vscode"]
    assert all(a.attrib["Path"] in z.namelist() for a in xml.findall("m:Assets/m:Asset",ns))
    assert "extension/"+p2["main"].removeprefix("./") in z.namelist()
    assert "extension/"+p2["icon"] in z.namelist()
    ET.fromstring(z.read("[Content_Types].xml"))
print("Verified local unsigned VSIX with "+str(len(files))+" extension files.")
print(out)
print("SHA-256 "+hashlib.sha256(out.read_bytes()).hexdigest())
