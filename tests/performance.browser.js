'use strict';
const assert = require('assert');
const {spawn} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'pipa-check-'));
  const child = spawn('C:/Users/14764/AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe', ['--headless=new','--autoplay-policy=no-user-gesture-required','--disable-gpu','--no-first-run','--remote-debugging-port=9337','--user-data-dir='+profile,'about:blank'], {windowsHide:true,stdio:'ignore'});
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
    await call('Emulation.setCPUThrottlingRate',{rate:4});
    const metrics=await evaluate(`(async()=>{
      document.getElementById('btn-enter').click();
      const original=Audio2.ksBuffer; let misses=0,totalMs=0,maxMs=0;
      Audio2.ksBuffer=function(...args){const cached=new Set(this.bufferCache.values()); const start=performance.now(); const result=original.apply(this,args);const cost=performance.now()-start;if(!cached.has(result)){misses++;totalMs+=cost;maxMs=Math.max(maxMs,cost);}return result;};
      startSong(0); await new Promise(r=>setTimeout(r,650));
      const prepared=Audio2.bufferCache.size; const required=new Set(G.notes.map(n=>n.freq)).size;
      if(prepared < required) throw Error('音高预热不完整: '+prepared+'/'+required);
      misses=0;totalMs=0;maxMs=0; await new Promise(r=>setTimeout(r,8000));
      const stats={misses,totalMs,maxMs,cacheSize:Audio2.bufferCache.size,uniquePitches:new Set(G.notes.map(n=>n.freq)).size};clearInterval(G.schedTimer);return stats;
    })()`);
    assert.equal(metrics.misses,0,'演奏期间不应现场合成拨弦缓冲');
    console.log(JSON.stringify(metrics));
    assert.deepEqual(errors,[]);
    console.log('PASS complete pitch prewarm');
  } finally {if(ws) ws.close();child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});


