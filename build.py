"""Build the unpacked Chrome ZIP and the per-user Windows installer."""
from pathlib import Path
import base64
import hashlib
import json
import os
import subprocess
import zipfile

os.chdir(Path(__file__).resolve().parent)
out = Path("dist")
out.mkdir(exist_ok=True)
src = Path("Tide")
version = json.loads((src / "manifest.json").read_text(encoding="utf8"))["version"]
manifest = json.loads((src / "manifest.json").read_text(encoding="utf8"))
key = base64.b64decode(manifest["key"])
ext_id = "".join(chr(97 + int(c, 16)) for c in hashlib.sha256(key).hexdigest()[:32])
host = json.loads(Path("installer/host.json").read_text())
assert host["allowed_origins"] == [f"chrome-extension://{ext_id}/"]
assert host["allowed_origins"][0] in Path("updater/origin.go").read_text()
subprocess.run(["go", "build", "-trimpath", "-ldflags=-s -w", "-o", "../dist/TideUpdater.exe", "."],
               cwd="updater", env=dict(os.environ, GOOS="windows", GOARCH="amd64", CGO_ENABLED="0"), check=True)
name = f"Tide-Video-Downloader-{version}"
files = sorted(p for p in src.rglob("*") if p.is_file())
archive = out / f"{name}-Chrome.zip"
exe = out / f"{name}-Setup.exe"
with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for p in files:
        z.write(p, p.relative_to(src))
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    assert "manifest.json" in z.namelist()
(out / "version.nsh").write_text(f'!define VERSION "{version}"\n')
# Only remove files shipped with this version, leaving unrelated files intact.
commands = [f'Delete "$INSTDIR/{p.as_posix()}"' for p in files]
commands += ['RMDir "$INSTDIR/Tide/vendor"', 'RMDir "$INSTDIR/Tide"']
commands += [line.replace("$INSTDIR/Tide", "$INSTDIR/Tide.previous") for line in commands]
(out / "remove.nsh").write_text("\n".join(commands).replace("/",chr(92))+"\n")
subprocess.run(["makensis", "-V2", "installer/setup.nsi"], check=True)
(out / "SHA256SUMS.txt").write_text("".join(
    f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in (archive, exe)
))
