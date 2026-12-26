"""Local Chromium UI test with a simulated extension API and two video elements."""
import http.server
import threading
from playwright.sync_api import sync_playwright

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def __init__(self,*args): super().__init__(*args,directory="Tide")

server=http.server.ThreadingHTTPServer(("127.0.0.1",0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f"http://127.0.0.1:{server.server_port}/"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/chromium",headless=True)
    ctx=b.new_context()
    ctx.set_default_timeout(3000)
    ctx.add_init_script("""(()=>{
    const evt={listeners:[], addListener(f){this.listeners.push(f)},emit(c,a){for(const f of this.listeners)f(c,a)}}
    const session={
      async get(k){return {[k]:JSON.parse(localStorage.getItem(k)||'null')}},
      async remove(k){localStorage.removeItem(k)}
    }
    const local={
      async get(d){return {...d,float:localStorage.float!=="false"}},
      async set(o){localStorage.float=o.float;evt.emit({float:{newValue:o.float}},"local")}
    }
    Object.assign(chrome,{storage:{local,session,onChanged:evt},tabs:{query:async()=>[{id:7}]},runtime:{id:'demo',getManifest:()=>({version:"2.2.1"}),sendMessage:async m=>{
      if(m.open)localStorage.focus7=JSON.stringify({...m.focus,time:Date.now(),frame:0})
    }}})
    })()""")
    p=ctx.new_page()
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.route(base+"fixture",lambda r:r.fulfill(content_type="text/html",body="""
        <video width=340 height=190 preload=none src="/first.mp4"></video>
        <video width=340 height=190 preload=none src="/second.mp4"></video>
        <script src="content.js"></script>"""))
    p.goto(base+"fixture")
    host=p.locator("[data-tide-float]")
    second=p.locator("video").last
    second.hover()
    rect=host.bounding_box()
    assert rect["width"]<=80 and rect["height"]<=28,rect
    host.click(position={"x":65,"y":12})
    p.locator("video").first.hover()
    assert host.count()==0
    p.reload()
    second.hover()
    assert host.count()==0
    p.evaluate("chrome.storage.local.set({float:true})")
    second.hover(position={"x":10,"y":10})
    host.click(position={"x":20,"y":12})
    assert p.evaluate("JSON.parse(localStorage.focus7).url").endswith("/second.mp4")
    p.evaluate("""()=>{localStorage.tab7=JSON.stringify(['first','second'].map((title,i)=>({url:location.origin+'/'+title+'.mp4',title,ext:'mp4',size:i?30:2000000})))}""")
    p.goto(base+"popup.html")
    p.locator("article.current").wait_for()
    assert p.locator("article").first.locator("strong").inner_text()=="second"
    assert p.locator("input:checked").count()==1
    p.locator("article.current input").uncheck()
    p.evaluate("""chrome.storage.onChanged.emit({tab7:{newValue:JSON.parse(localStorage.tab7)}},"session")""")
    assert p.locator("input:checked").count()==0
    p.reload()
    p.locator("article").first.wait_for()
    assert p.locator("article.current,input:checked").count()==0
    p.evaluate("""()=>{const x={ext:'dash',url:'https://www.bilibili.com/#tide-2-1',cid:'2',frames:[0],audio:[],video:[{url:'v',id:'2-1-123.m4s'}]};
    localStorage.tab7=JSON.stringify([x]);localStorage.focus7=JSON.stringify({frame:0,cid:'2',time:Date.now()})}""")
    p.reload()
    p.locator("article.current").wait_for()
    assert p.locator("input").is_disabled()
    p.evaluate("""()=>{const rows=JSON.parse(localStorage.tab7);rows[0].audio.push({url:'a'});chrome.storage.onChanged.emit({tab7:{newValue:rows}},"session")}""")
    assert p.locator("input").is_checked()
    assert not errors,errors
    print("Close, persistence, direct target, filter override, uncheck and late audio OK")
    b.close()
