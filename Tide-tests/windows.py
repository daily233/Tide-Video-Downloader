"""Run only on a clean Windows CI runner, before or after publishing."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import winreg
from playwright.sync_api import sync_playwright

if os.getenv("GITHUB_ACTIONS") != "true":
    raise SystemExit("This test installs and uninstalls Tide on disposable Windows CI only.")

root = Path(os.environ["LOCALAPPDATA"]) / "Tide-Video-Downloader"
ext = root / "Tide"
assert not root.exists()
version = json.loads(Path("Tide/manifest.json").read_text(encoding="utf8"))["version"]
published = "--published" in sys.argv
setup = Path("packages") / ("previous.exe" if published else f"Tide-Video-Downloader-{version}-Setup.exe")
key = r"Software\Google\Chrome\NativeMessagingHosts\com.daily233.tide"
subprocess.run([str(setup), "/S"], check=True, timeout=90)
with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as k:
    assert Path(winreg.QueryValueEx(k, "")[0]) == root / "host.json"
host = json.loads((root/"host.json").read_text())
origin = host["allowed_origins"][0]
assert json.loads((ext/"installed.json").read_text())["host"] == host["name"]
manifest = ext / "manifest.json"
with tempfile.TemporaryDirectory() as profile, sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(
        profile, channel="chromium", headless=True,
        args=[f"--load-extension={ext}"],
        ignore_default_args=["--disable-extensions"])
    try:
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=20000)
        print("Worker:",sw.url)
        assert sw.url == origin+"background.js"
        # Windows protects the developer-mode preference. Use the visible
        # toggle in this disposable test profile, exactly as in the guide.
        extensions=ctx.new_page()
        extensions.goto("chrome://extensions/")
        extensions.locator("#devMode").wait_for(timeout=10000)
        dev="async()=> (await chrome.developerPrivate.getProfileConfiguration()).inDeveloperMode"
        if not extensions.evaluate(dev):
            extensions.locator("#devMode").click(timeout=5000)
            extensions.wait_for_function(dev,timeout=5000)
        print("Developer mode enabled",extensions.evaluate(dev),flush=True)
        p = ctx.new_page()
        p.goto(origin+"settings.html")
        p.get_by_text("检查并安装",exact=True).wait_for(timeout=10000)
        if published:
            assert p.evaluate("chrome.runtime.getManifest().version") == "2.3.0"
            p.get_by_text("检查并安装",exact=True).click()
            import time
            for _ in range(90):
                if json.loads(manifest.read_text(encoding="utf8"))["version"]==version:
                    break
                time.sleep(1)
            else:
                raise RuntimeError(p.locator("#updates").inner_text())
            p2=ctx.new_page()
            p2.goto("chrome://extensions/")
            for _ in range(12):
                p2.wait_for_timeout(1000)
                info=p2.evaluate("""async()=> (await chrome.developerPrivate.getExtensionsInfo()).filter(x=>x.id==='hkkhgfhcfolohnlhlmcdkagdohlimeik').map(x=>[x.state,x.version,x.disableReasons,x.manifestErrors,x.runtimeErrors.map(e=>e.message)])""")
                print("Reload state", info, flush=True)
                if info and info[0][0]=="ENABLED" and info[0][1]==version:break
            fresh=ctx.new_page()
            fresh.goto(origin+"settings.html")
            assert fresh.evaluate("chrome.runtime.getManifest().version")==version
            assert (root/"Tide.previous"/"manifest.json").exists()
            print("Automatic upgrade from GitHub and extension reload verified")
        else:
            reply=p.evaluate("""async version=>chrome.runtime.sendNativeMessage('com.daily233.tide',{action:'install',version})""",version)
            assert reply=={"version":version},reply
            print("Chrome native messaging verified")
            # Simulate only the API outage. Follow the real GitHub release
            # redirects and parse the live checksums inside the MV3 worker.
            fallback = sw.evaluate("""async () => {
                const original = self.fetch;
                self.fetch = (url, options) => url === releaseAPI
                    ? Promise.resolve(new Response(null, {status:403}))
                    : original(url, options);
                try { return await releaseVersion(); }
                finally { self.fetch = original; }
            }""")
            assert fallback and len(fallback.split(".")) == 3, fallback
            print("GitHub 403 fallback verified", fallback, flush=True)
            # Verify the actual content script, worker and toolbar popup together.
            fixture=ctx.new_page()
            fixture.set_default_timeout(8000)
            fixture.route("https://tide.test/*",lambda route:route.fulfill(
                content_type="text/html",body="""
                <title>Tide test</title>
                <video width="400" height="200" preload="none" src="/one.mp4"></video>
                <video width="400" height="200" preload="none" src="/two.mp4"></video>"""))
            fixture.goto("https://tide.test/fixture")
            fixture.bring_to_front()
            fixture.wait_for_timeout(500)
            first=fixture.locator("video").first
            second=fixture.locator("video").last
            floating=fixture.locator("[data-tide-float]")
            first.hover()
            floating.click(position={"x":65,"y":12})
            p.wait_for_function("async()=> (await chrome.storage.local.get('float')).float===false",timeout=5000)
            fixture.reload()
            fixture.wait_for_timeout(500)
            second.hover()
            assert floating.count()==0
            p.bring_to_front()
            p.locator('[name="float"]').check()
            p.wait_for_function("async()=> (await chrome.storage.local.get('float')).float===true",timeout=5000)
            fixture.bring_to_front()
            first.hover()
            floating.click(position={"x":20,"y":12})
            for _ in range(25):
                fixture.wait_for_timeout(200)
                result=p.evaluate("""()=>{
                  const view=chrome.extension.getViews({type:"popup"})[0];
                  if(!view)return null;
                  const doc=view.document;
                  return [doc.querySelectorAll('input:checked').length,doc.querySelector('#list article:first-child.current input')?.checked,doc.querySelector('.current-tag')?.textContent]
                }""")
                if result and result[0]:break
            print("Popup selection",json.dumps(result),flush=True)
            assert result==[1,True,"当前视频"],result
    finally:
        ctx.close()
subprocess.run([str(root/"Uninstall.exe"),"/S","_?="+str(root)],check=True,timeout=45)
assert not manifest.exists()
try:
    winreg.OpenKey(winreg.HKEY_CURRENT_USER,key)
except FileNotFoundError:
    print("Uninstall verified")
else:
    raise AssertionError("Native host still registered")
