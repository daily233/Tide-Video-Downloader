# Run from workspace with ffmpeg, Playwright and Chromium. Synthetic test, no site access.
import json, subprocess, tempfile, pathlib, re, threading, http.server
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as cases:
 fixture=pathlib.Path(cases)/'tracks.json'
 subprocess.run(['node','Tide-tests/detect.cjs',str(fixture)],check=True)
 tracks=json.loads(fixture.read_text())
 for row in tracks: row.pop("poster", None)
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def __init__(self,*args):super().__init__(*args,directory='Tide')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
 base=pathlib.Path(temp)
 for filename,source,codec in [('998-1-100050.m4s','testsrc2=size=640x360:rate=25','libx264'),('998-1-30280.m4s','sine=frequency=440','aac')]:
  subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',source,'-t','8','-c',codec,'-movflags','+dash+frag_keyframe','-f','mp4',str(base/filename)],check=True)
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
 p=b.new_page()
 p.set_default_timeout(8000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 def serve(route):
  req=route.request
  file=base/req.url.split('?')[0].split('/')[-1]
  data=file.read_bytes()
  lo,hi=map(int,re.findall(r'\d+',req.headers['range']))
  hi=min(hi,len(data)-1,lo+65535)
  route.fulfill(status=206,body=data[lo:hi+1],headers={'content-range':f'bytes {lo}-{hi}/{len(data)}','Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Content-Range'})
 p.route('https://video.bilivideo.com/**',serve)
 p.add_init_script("""(()=>{
 const store={tab1:TRACKS}
 Object.assign(chrome,{
 declarativeNetRequest:{updateSessionRules:async()=>{}},
 tabs:{query:async()=>[{id:1}]},runtime:{getManifest:()=>({version:"2.2.0"}),sendMessage:async m=>{localStorage.jobs=JSON.stringify(Object.fromEntries(m.tasks.map(j=>['job'+j.id,j])));return false}},
 storage:{session:{get:async()=>({...store,...JSON.parse(localStorage.jobs||'{}')}),set:async()=>{},remove:async()=>{}},local:{get:async s=>s||{},set:async()=>{},remove:async()=>{}},onChanged:{addListener(){}}},
 downloads:{download:async({url,filename})=>{const a=document.createElement('a');a.href=url;a.download=filename;a.click();return 1},search:async()=>[{state:'complete'}]},
 notifications:{create:async()=>{}}
 })
 })()""".replace('TRACKS',json.dumps(tracks)))
 def visit(name):
  p.goto(f'http://127.0.0.1:{server.server_port}/{name}.html')
 visit('popup')
 assert p.locator('article').count()==2
 assert p.locator('article').first.get_by_role('button',name='合并下载 MP4').is_disabled()
 p.locator('article').last.get_by_role('button',name='合并下载 MP4').click()
 try:
  with p.expect_download() as download:visit('manager')
  dest=str(base/'out.mp4')
  download.value.save_as(dest)
  p.wait_for_timeout(700)
  streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,duration','-of','json',dest]))['streams']
  print(streams)
  assert {s['codec_name'] for s in streams}=={'aac','h264'}
  assert all(abs(float(s['duration'])-8)<0.2 for s in streams)
  subprocess.run(['ffmpeg','-v','error','-xerror','-i',dest,'-f','null','-'],check=True)
  assert not errors,errors
 finally:
  print(errors,p.locator('body').inner_text())
  b.close()
