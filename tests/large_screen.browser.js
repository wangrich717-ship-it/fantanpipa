'use strict';
const assert = require('assert');
const {spawn} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'pipa-check-'));
  const child = spawn('C:/Users/14764/AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe', ['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=9337','--user-data-dir='+profile,'about:blank'], {windowsHide:true,stdio:'ignore'});
  let ws;
  try {
    let targets;
    for(let i=0;i<60;i++) {try {targets = await (await fetch('http://127.0.0.1:9337/json')).json(); if(targets.length) break;}catch{} await new Promise(r=>setTimeout(r,200));}
    ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise(r=>ws.addEventListener('open',r,{once:true}));
    let serial=0; const pending=new Map();
    ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
    const call=(method,params={})=>new Promise(r=>{const id=++serial;pending.set(id,r);ws.send(JSON.stringify({id,method,params}));});
    const errors=[];
    ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);});
    await call('Runtime.enable');
    await call('Page.navigate',{url:'file:///'+path.resolve('index.html').replace(/\\/g,'/')});
    await new Promise(r=>setTimeout(r,1200));
    const evaluate=async expression=>{const m=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(m.result.exceptionDetails) throw Error(JSON.stringify(m.result.exceptionDetails));return m.result.result.value;};
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:10});
    for(const [width,height] of [[3840,2160],[7680,4320],[1920,1080],[390,844]]){
      await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:false});
      const metrics=await evaluate(`resize();({pixels:canvas.width*canvas.height, cssWidth:W, cssHeight:H, stageWidth:canvas.getBoundingClientRect().width, lite:liteRendering})`);
      assert.ok(metrics.pixels<=1202000,'大屏绘制像素超限: '+JSON.stringify(metrics));
      if(width>1000){
        assert.equal(metrics.lite,true);
        assert.equal(metrics.stageWidth,720);
        assert.ok(metrics.pixels<=361000);
        console.log(width+' × '+height+': '+metrics.pixels+' animated pixels');
      }
      assert.equal(await evaluate(`document.body.classList.contains('large-touch-screen')`),width>1000);
    }
    await evaluate(`document.getElementById('btn-enter').click();startSong(0)`);
    await new Promise(r=>setTimeout(r,3600));
    const notes=await evaluate(`(async()=>{
      let gradients=0;const original=ctx2d.createRadialGradient.bind(ctx2d);
      ctx2d.createRadialGradient=(...args)=>{gradients++;return original(...args);};
      await new Promise(r=>setTimeout(r,1800));
      ctx2d.createRadialGradient=original;return {gradients,cacheSize:noteSpriteCache.size};
    })()`);
    assert.ok(notes.cacheSize<=8&&notes.cacheSize>0);
    assert.equal(notes.gradients,0,'每帧应复用预绘制音符');
    // Simulate slow frames on a device whose touch capability was not reported.
    await call('Emulation.setTouchEmulationEnabled',{enabled:false});
    await call('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    assert.equal(await evaluate(`resize();const savedRAF=requestAnimationFrame;
      try{window.requestAnimationFrame=()=>0;for(let i=0;i<20;i++){const n=performance.now();lastFrame=n-40;frame(n);}}
      finally{window.requestAnimationFrame=savedRAF;}liteRendering`),true);
    const hits=await evaluate(`G.useAudioClock=false;
      [0,1,2,3].map(lane=>{
        const note=G.notes.find(n=>!n.judged && n.lane===lane);
        const x=laneX[lane], y=judgeY;
        G.perfT0=performance.now()-note.t*1000;
        const target=document.elementFromPoint(x,y);
        target.dispatchEvent(new PointerEvent('pointerdown',{clientX:x,clientY:y,bubbles:true}));
        return target===canvas && note.hit;
      })`);
    assert.deepEqual(hits,[true,true,true,true]);
    console.log('PASS bounded canvas at 4K/8K/desktop/mobile and cached note effects');
    assert.deepEqual(errors,[]);
    console.log('PASS large-screen rendering');
  } finally {if(ws) ws.close();child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});

