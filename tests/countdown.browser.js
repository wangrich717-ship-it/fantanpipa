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
    await evaluate(`document.getElementById('btn-enter').click();document.querySelector('.song-item').click()`);
    assert.equal(await evaluate('G.state'),'countdown');
    assert.equal(await evaluate(`document.getElementById('countdown-number').textContent`),'3');
    await new Promise(r=>setTimeout(r,1100));
    assert.equal(await evaluate(`document.getElementById('countdown-number').textContent`),'2');
    await new Promise(r=>setTimeout(r,1000));
    assert.equal(await evaluate(`document.getElementById('countdown-number').textContent`),'1');
    assert.equal(await evaluate('G.score + G.nM'),0);
    await new Promise(r=>setTimeout(r,1100));
    assert.equal(await evaluate('G.state'),'play');
    assert.equal(await evaluate(`document.getElementById('song-countdown').hidden`),true);
    assert.ok(await evaluate(`Math.abs(G.notes[0].t-noteT(G.song.chart[0][0]))<0.001`),'音符应与音乐时钟同步');
    await evaluate(`G.score=900;G.combo=3;quitToSelect();startSong(0)`);
    assert.equal(await evaluate('G.state'),'countdown');
    assert.equal(await evaluate('G.score + G.combo + G.nP + G.nG + G.nM'),0);
    assert.equal(await evaluate(`document.getElementById('countdown-number').textContent`),'3');
    await new Promise(r=>setTimeout(r,3200));
    assert.equal(await evaluate('G.state'),'play');
    assert.ok(await evaluate(`G.notes[0].t > songNow()`),'重新进入应从曲目开头开始');
    await evaluate(`quitToSelect();startSong(1);quitToSelect()`);
    await new Promise(r=>setTimeout(r,3200));
    assert.equal(await evaluate('G.state'),'select');
    assert.equal(await evaluate(`document.getElementById('song-countdown').hidden`),true);
    assert.deepEqual(errors,[]);
    console.log('PASS countdown: 3-2-1, no early score, synchronized start, cancellation');
  } finally {if(ws) ws.close();child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});

