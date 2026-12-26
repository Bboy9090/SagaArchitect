// Native browser playback on the named device host; no display/speaker/GPU
// acceleration claim. Receipts bind the actual MP4 bytes and measured callbacks.
// Node >=22, installed Chromium-family browser. No dependencies or network.
// node tests/e2e/workbench-device-playback.mjs <browser-exe> <master.mp4>
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir, hostname, platform, release } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const [browser, input] = process.argv.slice(2);
if (!browser || !input) throw new Error('Provide the installed browser executable and local MP4.');
const file = resolve(input), sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
const dir = mkdtempSync(join(tmpdir(), 'workbench-playback-'));
const profile = join(dir, 'profile'), page = join(dir, 'test.html');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await f();
    if (result) return result;
    await sleep(100);
  }
  throw new Error('Timed out waiting for browser playback.');
};
writeFileSync(page, `<!doctype html><meta charset="utf-8"><video id="video" muted playsinline preload="auto" width="1280" height="720"></video>
<script>
(async () => {
 const v=document.querySelector('video'), event=(name)=>new Promise((r,j)=>{v.addEventListener(name,r,{once:true});v.addEventListener('error',()=>j(Error(v.error?.message||'Video error')),{once:true});});
 try {
  let loaded=event('loadeddata');v.src=${JSON.stringify(pathToFileURL(file).href)};await loaded;
  const duration=v.duration, seeked=event('seeked');v.currentTime=duration/2;await seeked;
  const seek=v.currentTime, canvas=document.createElement('canvas');canvas.width=v.videoWidth;canvas.height=v.videoHeight;
  const ctx=canvas.getContext('2d');ctx.drawImage(v,0,0);const pixel=Array.from(ctx.getImageData(960,540,1,1).data);
  const reset=event('seeked');v.currentTime=0;await reset;
  const before=v.getVideoPlaybackQuality(), frames=[];let id;
  const onFrame=(now,m)=>{frames.push({now,mediaTime:m.mediaTime,presentedFrames:m.presentedFrames});id=v.requestVideoFrameCallback(onFrame);};
  id=v.requestVideoFrameCallback(onFrame);const end=event('ended'), start=performance.now();await v.play();await end;
  const wallMs=performance.now()-start;v.cancelVideoFrameCallback(id);const after=v.getVideoPlaybackQuality();
  window.receipt={width:v.videoWidth,height:v.videoHeight,duration,seek,pixel,wallMs,frames,
   decodedFrames:after.totalVideoFrames-before.totalVideoFrames,droppedFrames:after.droppedVideoFrames-before.droppedVideoFrames,
   ended:v.ended,muted:v.muted,userAgent:navigator.userAgent};
 } catch(e) {window.receipt={error:String(e)};}
})();
</script>`);
const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir='+profile,
  '--no-first-run', '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required', '--window-size=1500,900', pathToFileURL(page).href], { stdio:'ignore', windowsHide:true });
let ws;
try {
  const portFile = join(profile,'DevToolsActivePort');
  const port = await until(() => existsSync(portFile) ? Number(readFileSync(portFile,'utf8').split(/\r?\n/)[0]) : null);
  const target = await until(async () => {
    try { return (await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.url.startsWith('file:')); }
    catch { return null; }
  });
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let id=0;
  const call=(method,params={})=>new Promise((r,j)=>{
    const n=++id;const handler=e=>{const msg=JSON.parse(e.data);if(msg.id!==n)return;ws.removeEventListener('message',handler);if(msg.error) j(Error(msg.error.message)); else r(msg.result);};
    ws.addEventListener('message',handler);ws.send(JSON.stringify({id:n,method,params}));
  });
  const raw=await until(async()=>{
    const r=await call('Runtime.evaluate',{expression:'window.receipt && JSON.stringify(window.receipt)',returnByValue:true});
    return r.result?.value ? JSON.parse(r.result.value) : null;
  });
  const {frames,...rest}=raw;
  if(raw.error) throw new Error(raw.error);
  const deltas=frames.slice(1).map((f,i)=>f.now-frames[i].now).sort((a,b)=>a-b);
  const p95=deltas[Math.min(deltas.length-1,Math.floor(deltas.length*0.95))];
  const result={host:hostname(),platform:platform(),osRelease:release(),sha256,...rest,
    observedFrameCallbacks:frames.length,mediaPTSFirst:frames[0]?.mediaTime,mediaPTSLast:frames.at(-1)?.mediaTime,
    p95PresentationIntervalMs:p95,largestPresentationIntervalMs:deltas.at(-1)};
  console.log(JSON.stringify(result));
  assert.equal(raw.width,1920);assert.equal(raw.height,1080);assert.equal(raw.ended,true);
  assert.ok(Math.abs(raw.seek-raw.duration/2)<0.1&&raw.pixel[3]===255);
  assert.ok(Math.abs(raw.wallMs-raw.duration*1000)<500,'wall-clock playback differs from duration');
  assert.ok(frames.length>=Math.floor(raw.duration*24*0.9),'too few compositor frame callbacks');
  assert.ok(raw.droppedFrames>=0&&raw.droppedFrames<=Math.max(2,Math.floor(raw.decodedFrames*0.05)),'excessive dropped frames');
  assert.ok(Number.isFinite(p95)&&p95<=80,'presentation interval p95 exceeds 80 ms');
  assert.ok(frames.every((f,i)=>!i||f.mediaTime>frames[i-1].mediaTime),'media PTS must advance');
  console.log('PASS device-host decode, seek and real-time presentation; muted headless, not visible display or speaker qualification.');
  await Promise.race([call('Browser.close').catch(()=>{}), sleep(1000)]);
} finally {
  ws?.close();
  if(child.exitCode===null) {child.kill();await sleep(300);}
  try{rmSync(dir,{recursive:true,force:true});}catch(e){console.error('Temporary browser profile retained:',dir,e.message);}
}
