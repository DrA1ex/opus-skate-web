import c from '@sparticuz/chromium';
import {chromium} from 'playwright-core';
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
// Usage: node performance_frozen.mjs <dist> <label> <output.json> [frames=66]
// The normal game is opened and Enter enters Free Skate. This is an idle
// chase-camera benchmark, not a coerced render callback or a fake timer.
const [root,label,file,n] = process.argv.slice(2);const samples=Math.max(24,Number(n)||66);
const srv=http.createServer((req,res)=>{let name=new URL(req.url,'http://127.0.0.1').pathname;if(name==='/')name='/index.html';
 if(!['/index.html','/index.js','/index.wasm','/index.data'].includes(name))return res.writeHead(404).end();
 let fp=path.join(root,name);if(!fs.existsSync(fp))return res.writeHead(404).end();
 res.setHeader('content-type',name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript':'text/html');fs.createReadStream(fp).pipe(res);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b=await chromium.launch({executablePath:await c.executablePath(),args:c.args});
try{
 const p=await b.newPage({viewport:{width:896,height:504},deviceScaleFactor:1});
 let errors=[];const logs=[];
 p.on('pageerror',m=>errors.push(String(m)));p.on('console',m=>{const t=m.text();if(/shader compile error|program link error|webgl error|abort\(|fbo incomplete|context lost/i.test(t))errors.push(t);if(/Concrete Jungle|cache disabled|cache active|cache reuse confirmed/i.test(t))logs.push(t);});
 await p.addInitScript(()=>{
   const P=WebGL2RenderingContext.prototype;
   const hudPrograms=new WeakSet(),state=new WeakMap();
   const S=g=>{let s=state.get(g);if(!s){s={program:null,main:true,epoch:0,lastHudEpoch:-1};state.set(g,s);}return s;};
   const audit={events:[],mainDepthClears:0,hudDraws:0,duplicateInClearEpoch:0,hudWithoutNewClear:0,hudPrograms:0};
   window.skateCompleteFrames=audit;
   // Identify the actual existing HUD program by its unique font sampler.
   // In the game source streamDraw(hud...) is one indexed draw, in the default
   // framebuffer, after opaque world, alpha wire, water and particles.
   const sources=new WeakMap(),attached=new WeakMap();
   const shaderSource=P.shaderSource,attach=P.attachShader,link=P.linkProgram;
   P.shaderSource=function(shader,source){sources.set(shader,String(source));return shaderSource.call(this,shader,source);};
   P.attachShader=function(program,shader){const list=attached.get(program)||[];list.push(shader);attached.set(program,list);return attach.call(this,program,shader);};
   P.linkProgram=function(program){const ret=link.call(this,program);const text=(attached.get(program)||[]).map(sh=>sources.get(sh)||'').join('\n');
     if(text.includes('uFont')&&text.includes('uScreen')&&!hudPrograms.has(program)){hudPrograms.add(program);audit.hudPrograms++;}return ret;};
   const getUniform=P.getUniformLocation;
   P.getUniformLocation=function(program,name){const result=getUniform.call(this,program,name);if(name==='uFont'&&result!==null&&!hudPrograms.has(program)){hudPrograms.add(program);audit.hudPrograms++;}return result;};
   const use=P.useProgram;
   P.useProgram=function(program){S(this).program=program;return use.call(this,program);};
   const bind=P.bindFramebuffer;
   P.bindFramebuffer=function(target,buffer){if(target===this.FRAMEBUFFER||target===this.DRAW_FRAMEBUFFER)S(this).main=buffer===null;return bind.call(this,target,buffer);};
   const clear=P.clear;
   P.clear=function(mask){const s=S(this);if(s.main&&(mask&this.DEPTH_BUFFER_BIT)){audit.mainDepthClears++;s.epoch++;}return clear.call(this,mask);};
   const complete=g=>{
     const s=S(g);if(!s.main||!s.program||!hudPrograms.has(s.program))return;
     audit.hudDraws++;
     if(s.lastHudEpoch===s.epoch){audit.duplicateInClearEpoch++;audit.hudWithoutNewClear++;}
     s.lastHudEpoch=s.epoch;
     // Timestamp after issuing the final actual screen draw, not on rAF
     // or an arbitrary glClear call. No glFinish injected, so this measures
     // normal browser frame pacing, including its scheduling/backpressure.
     audit.events.push({time:performance.now(),epoch:s.epoch,hudDraw:audit.hudDraws,clears:audit.mainDepthClears});
   };
   const drawE=P.drawElements,drawA=P.drawArrays;
   P.drawElements=function(...args){const result=drawE.apply(this,args);complete(this);return result;};
   P.drawArrays=function(...args){const result=drawA.apply(this,args);complete(this);return result;};
 });
 await p.goto('http://127.0.0.1:'+srv.address().port);
 await p.waitForFunction(()=>typeof window.Module?._web_resize==='function',{}, {timeout:120000});
 await p.waitForFunction(()=>window.skateCompleteFrames.events.length>=2,{}, {timeout:180000});
 let beforeEnter=await p.evaluate(()=>window.skateCompleteFrames.events.length);await p.keyboard.press('Enter');
 await p.waitForFunction(goal=>window.skateCompleteFrames.events.length>=goal,beforeEnter+14,{timeout:180000});
 let start=await p.evaluate(()=>window.skateCompleteFrames.events.length);
 await p.waitForFunction(goal=>window.skateCompleteFrames.events.length>=goal,start+samples, {timeout:240000});
 const o=await p.evaluate(({start,samples})=>{
    const a=window.skateCompleteFrames;
    const points=a.events.slice(start-1,start+samples);
    const d=points.slice(1).map((v,i)=>v.time-points[i].time).sort((a,b)=>a-b);
    const avg=d.reduce((a,b)=>a+b,0)/d.length;
    const gl=document.querySelector('canvas').getContext('webgl2');
    const rendererExt=gl.getExtension('WEBGL_debug_renderer_info');
    const hudDelta=points.at(-1).hudDraw-points[0].hudDraw;
    const clearDelta=points.at(-1).clears-points[0].clears;
    const clearEpochAudit=clearDelta===0?'no main depth clear; actual HUD observation remains independent':clearDelta===hudDelta?'one main depth clear per completed HUD draw':'unexpected clear/HUD mismatch';
    return {renderer:rendererExt?gl.getParameter(rendererExt.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight],frame_count:d.length,mean_ms:avg,median_ms:d[Math.floor(d.length/2)],p95_ms:d[Math.ceil(d.length*.95)-1],fps:1000/avg,gl_error:gl.getError(),
      observer:'after actual unique uFont HUD draw on default framebuffer, following world/alpha/water/particles; ordinary browser loop, no finish or rAF proxy',
      audit:{hudDrawDelta:hudDelta,mainDepthClearDelta:clearDelta,clearEpochAudit,hudPrograms:a.hudPrograms,duplicateInClearEpochTotal:a.duplicateInClearEpoch,uniqueEpochs:new Set(points.map(v=>v.epoch)).size,points:points.length},
      gpuTimerExtensionAvailable:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')};
 },{start,samples});
 o.label=label;o.page_errors=errors;o.console=logs;fs.writeFileSync(file,JSON.stringify(o,null,2));console.log(o);
 if(errors.length||o.gl_error||o.audit.hudPrograms!==1||o.audit.hudDrawDelta!==samples||o.audit.clearEpochAudit==='unexpected clear/HUD mismatch')process.exitCode=1;
}finally{await b.close();srv.close();}
