"""Run from the repository root. Use only synthetic video and a local HTTP server."""
from collections import Counter
import http.server
from pathlib import Path
import re
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def __init__(self, *args):
        super().__init__(*args, directory="Tide")


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}/"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    media = Path(temp)

    def ffmpeg(*args):
        subprocess.run(["ffmpeg", "-v", "error", *args], check=True, cwd=temp)

    ffmpeg("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25", "-f", "lavfi",
           "-i", "sine=frequency=440", "-t", "8", "-c:v", "libx264", "-g", "50",
           "-c:a", "aac", "video.mp4")
    for kind in ["fmp4", "mpegts"]:
        ffmpeg("-i", "video.mp4", "-c", "copy", "-hls_segment_type", kind,
               "-hls_time", "2", f"{kind}.m3u8")
    ffmpeg("-i", "video.mp4", "-an", "-c", "copy", "-movflags", "+dash+frag_keyframe",
           "-f", "mp4", "998-1-100050.m4s")

    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", headless=True)
    p = browser.new_page(viewport={"width": 420, "height": 860})
    p.set_default_timeout(9000)
    errors, sent = [], Counter()
    p.on("pageerror", lambda e: errors.append(str(e)))

    def serve(route):
        req = route.request
        name = req.url.split("/")[-1]
        data = (media / name).read_bytes()
        header = req.headers.get("range")
        if header:
            values = re.findall(r"\d+", header)
            lo = int(values[0])
            hi = min(int(values[1]) if len(values) > 1 else len(data)-1, len(data)-1)
            sent[name] += hi - lo + 1
            route.fulfill(status=206, body=data[lo:hi+1], content_type="video/mp4",
                          headers={"content-range": f"bytes {lo}-{hi}/{len(data)}"})
        else:
            sent[name] += len(data)
            route.fulfill(body=data)

    p.route(base + "media/*", serve)
    p.add_init_script("""(()=>{
      const rows=['video.mp4','mpegts.m3u8','fmp4.m3u8','998-1-100050.m4s'].map((name,i)=>{
        const url = location.origin+'/media/'+name;
        return {url,title:name,ext:['mp4','m3u8','m3u8','dash'][i],duration:8,height:360,
          poster:location.origin+'/48.png',video:[{id:name,codec:"H.264",height:360,url}],
          audio:[{codec:"AAC"}],cid:'998'};
      });
      const job={...rows[0],id:'1',created:Date.now(),state:'等待中'};
      Object.assign(chrome,{
        declarativeNetRequest:{updateSessionRules:async()=>{}},
        tabs:{query:async()=>[{id:1}]},runtime:{getManifest:()=>({version:'2.3.0'})},
        storage:{session:{get:async()=>({tab1:rows,job1:job}),remove:async()=>{},set:async()=>{}},
          local:{remove:async()=>{},get:async d=>({...d,notify:false}),set:async o=>window.log=o.log1},
          onChanged:{addListener(){}}},
        downloads:{download:async()=>1,search:async()=>[{state:'complete'}]}
      });
    })()""")

    def enlarged(button):
        button.click()
        p.wait_for_function("document.querySelector('dialog video').currentTime > 0.1")
        video = p.locator("dialog video")
        assert video.evaluate("v=>v.muted && v.defaultMuted && !v.paused")
        video.evaluate("v=>v.muted=false")
        p.locator("#close").click()
        p.wait_for_function("""()=>{const v=document.querySelector('dialog video');
            return v.paused && !v.hasAttribute("src") && v.networkState===v.NETWORK_EMPTY}""")

    p.goto(base + "popup.html")
    p.wait_for_function("document.querySelector('.preview img')?.naturalWidth > 0")
    assert p.locator("#focusHint").is_hidden()
    p.locator(".preview canvas").first.wait_for()
    assert p.locator(".sampling").count() <= 2
    first = p.locator(".preview canvas").first
    frame = first.evaluate("c=>c.toDataURL()")
    p.wait_for_timeout(600)
    assert frame != first.evaluate("c=>c.toDataURL()")
    p.wait_for_function("document.querySelectorAll('.preview canvas').length===4 && !document.querySelector('.sampling')")
    assert p.locator("video").evaluate("v=>!v.currentSrc && v.muted")
    for name in ["video.mp4", "998-1-100050.m4s"]:
        assert 0 < sent[name] < (media / name).stat().st_size, sent
    assert not sent["mpegts2.ts"] and not sent["fmp42.m4s"], sent
    frame = first.evaluate("c=>c.toDataURL()")
    previous = sent.copy()
    p.wait_for_timeout(500)
    assert first.evaluate("c=>c.toDataURL()") == frame and previous == sent
    print("Inline previews stopped. Bytes per resource", sent)
    for i in range(4):
        enlarged(p.locator(".preview").nth(i))
    enlarged(p.get_by_role("button", name="预览", exact=True).first)
    assert p.locator("input:checked").count() == 0
    p.set_viewport_size({"width": 900, "height": 620})
    p.goto(base + "manager.html")
    p.locator(".preview canvas").wait_for()
    p.wait_for_function("window.log?.state==='已完成'")
    assert p.evaluate("!log.url && !log.poster")
    enlarged(p.locator(".preview"))
    p.get_by_role("button", name="删除").click()
    p.locator(".preview").wait_for(state="detached")
    # A server ignoring Range must never cause an unbounded body read.
    used, cancelled = p.evaluate("""async()=>{
      let used=0,cancelled=false;
      const original=window.fetch;
      window.fetch=async()=>new Response(new ReadableStream({
        pull(c){used+=65536;c.enqueue(new Uint8Array(65536))},
        cancel(){cancelled=true}
      }));
      try{
        const M=await import('./vendor/mediabunny.min.mjs');
        await previewSource(M,location.href,'mp4',new AbortController().signal);
        return [used,cancelled];
      }finally{window.fetch=original}
    }""")
    assert cancelled and used <= 2 * 1024 * 1024
    assert not errors, errors
    print("Popup and manager, video-only sampling, mute reset, close and deletion OK")
    browser.close()
