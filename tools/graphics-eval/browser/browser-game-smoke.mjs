/** Browser entry-point smoke: no game-source changes, only observe actual frame/input calls.
 * Usage: node browser-game-smoke.mjs <built-web-dir> <output-dir>
 * Requires the npm dependencies from the adjacent package.json.
 */
import chromiumBinary from '@sparticuz/chromium';
import {chromium} from 'playwright-core';
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import assert from 'node:assert/strict';
const root=path.resolve(process.argv[2]||'dist'),output=path.resolve(process.argv[3]||'web-qa');
fs.mkdirSync(output,{recursive:true});
const types={'.html':'text/html;charset=utf-8','.js':'application/javascript','.wasm':'application/wasm','.data':'application/octet-stream','.png':'image/png'};
const server=http.createServer((req,res)=>{
 let uri=new URL(req.url,'http://127.0.0.1').pathname;if(uri==='/')uri='/index.html';
 if(uri==='/favicon.ico')return res.writeHead(204).end();
 const fp=path.resolve(root,'.'+uri);if(!fp.startsWith(root+path.sep)||!fs.existsSync(fp))return res.writeHead(404).end();
 res.setHeader('content-type',types[path.extname(fp)]||'application/octet-stream');fs.createReadStream(fp).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:await chromiumBinary.executablePath(),args:chromiumBinary.args});
const report={root,started:new Date().toISOString(),rendererNote:'Headless Chromium software WebGL (ANGLE/SwiftShader); not a hardware GPU, native iOS Safari or FPS benchmark. Retained drawing buffer for actual canvas readback, no source changes.',tests:[]};
async function setup(p,rec){
 rec.errors=[];rec.console=[];rec.frames=[];
 p.on('pageerror',e=>rec.errors.push('pageerror: '+String(e)));
 p.on('console',m=>{const t=m.text(); if(m.type()==='error'||/shader.*(compile|link).*error|WebGL error|context lost|abort\(/i.test(t))rec.errors.push('console: '+t); else if(rec.console.length<60)rec.console.push({type:m.type(),text:t});});
 p.on('requestfailed',q=>rec.errors.push('requestfailed: '+q.url()+' '+q.failure()?.errorText));
 p.on('response',r=>{if(r.status()>=400)rec.errors.push('HTTP '+r.status()+': '+r.url());});
 await p.addInitScript(()=>{
  // Observer, not a simulator: calls go to the original WebGL methods unchanged.
  window.__smoke={frame:0,keyboard:[],touch:[],lost:0,context:null};
  // This is a functional screenshot test, NOT a speed measurement. Retain
  // the actual WebGL frame for toDataURL when Chromium's compositor hangs.
  const getContext=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,opts){
   return /^webgl/.test(type)?getContext.call(this,type,{...opts,preserveDrawingBuffer:true}):getContext.call(this,type,opts);
  };
  const proto=WebGL2RenderingContext.prototype,clear=proto.clear,bind=proto.bindFramebuffer;
  const bound=new WeakMap();
  proto.bindFramebuffer=function(t,buf){if(t===this.FRAMEBUFFER||t===this.DRAW_FRAMEBUFFER)bound.set(this,buf);return bind.call(this,t,buf);};
  proto.clear=function(mask){if(bound.get(this)==null && (mask&0x4100)===0x4100){window.__smoke.frame++;window.__smoke.context=this;}return clear.call(this,mask);};
  for(const name of ['keydown','keyup'])window.addEventListener(name,e=>{if(e.isTrusted)window.__smoke.keyboard.push([name,e.code]);},true);
  document.addEventListener('webglcontextlost',()=>window.__smoke.lost++,true);
 });
}
async function frames(p,n){const baseline=await p.evaluate(()=>window.__smoke.frame);await p.waitForFunction(([b,n])=>window.__smoke.frame>=b+n,[baseline,n],{timeout:180000,polling:250});}
async function snapshot(p,rec,name){
 const status=await p.evaluate(()=>{
  const g=window.__smoke.context,cv=document.querySelector('#canvas'),r=cv.getBoundingClientRect();const dbg=g?.getExtension('WEBGL_debug_renderer_info');
  return {frame:window.__smoke.frame,canvas:[cv.width,cv.height],drawingBuffer:[g?.drawingBufferWidth,g?.drawingBufferHeight],
          viewport:[innerWidth,innerHeight],canvasRect:[r.left,r.top,r.width,r.height],devicePixelRatio,
          renderer:dbg?g.getParameter(dbg.UNMASKED_RENDERER_WEBGL):g?.getParameter(g.RENDERER),
          glError:g?.getError(),lost:window.__smoke.lost,pageFocused:document.hasFocus()};
 });
 assert.ok(status.drawingBuffer[0]>0 && status.drawingBuffer[1]>0,'blank canvas');
 assert.equal(status.glError,0,'WebGL error during actual game');
 assert.equal(status.lost,0,'lost WebGL context');
 assert.ok(Math.abs(status.canvasRect[2]-status.viewport[0])<=1 && Math.abs(status.canvasRect[3]-status.viewport[1])<=1,'canvas must fill viewport');
 assert.ok(Math.abs(status.drawingBuffer[0]/status.drawingBuffer[1]-status.viewport[0]/status.viewport[1])<.025,'rendered buffer aspect must track viewport, not stretch portrait or rotate stale framebuffer');
 const frameData=await p.evaluate(()=>document.querySelector('#canvas').toDataURL('image/png'));
 assert.ok(frameData.startsWith('data:image/png;base64,'));
 const bytes=Buffer.from(frameData.split(',')[1],'base64');
 assert.ok(bytes.length>10000,'blank or unexpectedly small frame');
 fs.writeFileSync(path.join(output,rec.device+'-'+name+'.png'),bytes);
 console.log(rec.device,name,'frame',status.frame,'buffer',status.drawingBuffer.join('x'));
 rec.frames.push({name,...status});
 return status;
}
async function desktop(){
 const rec={device:'desktop'};report.tests.push(rec);
 const context=await browser.newContext({viewport:{width:896,height:504},deviceScaleFactor:1});
 try{
  const p=await context.newPage();await setup(p,rec);await p.goto(url,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__smoke.frame>=3,{},{timeout:120000});
  await snapshot(p,rec,'00-title');
  await p.keyboard.press('Enter');await frames(p,5);await snapshot(p,rec,'01-free-skate');
  await p.keyboard.press('h');await frames(p,2); // cycle the actual help overlay; preserve the real game HUD
  await p.keyboard.down('w');await frames(p,11);await snapshot(p,rec,'02-push');
  await p.keyboard.down('a');await frames(p,7);await snapshot(p,rec,'03-turn');
  await p.keyboard.up('a');await p.keyboard.down('Space');await frames(p,4);await snapshot(p,rec,'04-crouch');
  await p.keyboard.up('Space');await frames(p,3);await snapshot(p,rec,'05-ollie');await p.keyboard.up('w');await frames(p,5);
  await snapshot(p,rec,'06-after');
  rec.trustedKeyboard=await p.evaluate(()=>window.__smoke.keyboard);
  for(const key of ['Enter','KeyW','KeyA','Space'])for(const event of ['keydown','keyup'])assert.ok(rec.trustedKeyboard.some(([ev,k])=>ev===event&&k===key),'missing trusted keyboard event '+key+' '+event);
  assert.deepEqual(rec.errors,[]);rec.success=true;
 }catch(e){rec.success=false;rec.failure=String(e);throw e;}finally{await context.close();}
}
async function mobile(){
 const rec={device:'mobile'};report.tests.push(rec);
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 try{
  const p=await context.newPage();await setup(p,rec);await p.goto(url+'?touch=1',{waitUntil:'domcontentloaded'});
  const free=p.getByRole('button',{name:'FREE SKATE',exact:true});await free.waitFor({state:'visible',timeout:120000});
  await p.waitForFunction(()=>window.__smoke.frame>=3&&!document.querySelector('[data-menu-action="9"]').disabled,{},{timeout:120000});
  await p.evaluate(()=>{const original=Module._mobile_input;
    Module._mobile_input=function(a,d){window.__smoke.touch.push([a,d]);return original.call(this,a,d);};
  });
  assert.equal(await free.isEnabled(),true);
  await snapshot(p,rec,'00-title-portrait');
  // Actual trusted touch tap on the visible Free Skate button (not invoking exported game code).
  await free.tap();await p.locator('#mobile-title-menu').waitFor({state:'hidden',timeout:20000});
  await p.locator('#dpad').waitFor({state:'visible'});await p.locator('#action-ollie').waitFor({state:'visible'});
  await frames(p,5);await snapshot(p,rec,'01-free-skate-portrait');
  const cdp=await context.newCDPSession(p);
  async function point(sel){const b=await p.locator(sel).boundingBox();assert.ok(b);return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2),radiusX:5,radiusY:5,id:1};}
  async function down(sel){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[await point(sel)]});}
  async function move(sel){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[await point(sel)]});}
  async function end(){await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  await down('#dpad-up');await p.waitForFunction(()=>document.querySelector('#dpad-up').classList.contains('active'));await frames(p,11);
  await snapshot(p,rec,'02-push-portrait');
  await move('#dpad-left');await p.waitForFunction(()=>document.querySelector('#dpad-left').classList.contains('active'));await frames(p,7);
  await snapshot(p,rec,'03-turn-portrait');await end();
  await p.waitForFunction(()=>!document.querySelector('#dpad .active'));
  await down('#action-ollie');await p.waitForFunction(()=>document.querySelector('#action-ollie').classList.contains('active'));await frames(p,5);
  await snapshot(p,rec,'04-crouch-portrait');await end();await frames(p,3);await snapshot(p,rec,'05-ollie-portrait');
  assert.equal(await p.locator('#touch-controls .active').count(),0,'stuck touch control');
  rec.mobileInputCalls=await p.evaluate(()=>window.__smoke.touch);
  for(const action of [9,0,2,4])for(const down of [0,1])assert.ok(rec.mobileInputCalls.some(([a,d])=>a===action&&d===down),'missing actual mobile callback '+action+' '+down);
  // Rotation/resizing: preserve the session and controls; no synthetic game method call.
  await p.setViewportSize({width:844,height:390});await frames(p,5);await snapshot(p,rec,'06-rotated-landscape');
  const layout=await p.evaluate(()=>Object.fromEntries(['#dpad','#actions','#action-ollie'].map(sel=>{const r=document.querySelector(sel).getBoundingClientRect();return[sel,[r.left,r.top,r.right,r.bottom]]})));
  for(const [sel,[l,t,r,b]] of Object.entries(layout))assert.ok(l>=-1&&t>=-1&&r<=845&&b<=391,'control outside resized viewport: '+sel);
  rec.rotatedControls=layout;assert.deepEqual(rec.errors,[]);rec.success=true;
 }catch(e){rec.success=false;rec.failure=String(e);throw e;}finally{await context.close();}
}
try{for(const t of [desktop,mobile]){try{await t();}catch(e){console.error(e);process.exitCode=1;}}}
finally{report.finished=new Date().toISOString();report.success=report.tests.length===2&&report.tests.every(t=>t.success);fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));await browser.close();server.close();console.log(JSON.stringify({success:report.success,tests:report.tests.map(t=>({device:t.device,success:t.success,failure:t.failure,frames:t.frames.length,errors:t.errors}))},null,2));if(!report.success)process.exitCode=1;}
