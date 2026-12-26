"""Build the unpacked Chrome ZIP and the per-user Windows installer."""
from pathlib import Path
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
(out / "remove.nsh").write_text("\n".join(commands).replace("/",chr(92))+"\n")
subprocess.run(["makensis", "-V2", "installer/setup.nsi"], check=True)
(out / "SHA256SUMS.txt").write_text("".join(
    f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in (archive, exe)
))
