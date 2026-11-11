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
    await evaluate(`localStorage.setItem(LOCAL_PROGRESS_KEY,JSON.stringify({version:1,mode:'appreciation',records:{}})); location.reload();`);
    await new Promise(r=>setTimeout(r,800));
    const initial=await evaluate(`document.getElementById('btn-enter').click(); ({detail:document.querySelector('#cave-detail').classList.contains('active'), count:document.querySelectorAll('.song-item').length, mode:G.mode, voice:instSel, instruments:INSTRUMENTS.map(x=>x[0]), caves:CAVES.map(c=>c.id)})`);
    assert.equal(initial.detail,true);assert.equal(initial.count,20);assert.equal(initial.mode,'challenge');assert.equal(initial.voice,'pipa');assert.deepEqual(initial.caves,['112']);assert.ok(!initial.instruments.includes('xun')&&!initial.instruments.includes('fangxiang'));
    await evaluate(`document.querySelector('[data-inst="guqin"]').click();document.querySelector('.song-item').click();`);
    await new Promise(r=>setTimeout(r,650));
    assert.equal(await evaluate('G.voice'),'guqin');
    const result=await evaluate(`clearInterval(G.schedTimer);G.score=1320;G.nP=4;G.nG=1;G.nM=1;finishSong();({score:document.getElementById('st-score').textContent, label:document.getElementById('st-score-label').textContent, saved:localProgress.records[G.song.recordId].bestScore})`);
    assert.equal(result.score,'1320');assert.equal(result.label,'得分');assert.equal(result.saved,1320);
    await evaluate(`document.getElementById('btn-next-song').click()`);
    await new Promise(r=>setTimeout(r,600));
    assert.equal(await evaluate('caveForSong(G.song).id'),'112');
    await evaluate(`document.getElementById('btn-quit').click();document.getElementById('btn-back-caves').click()`);
    assert.equal(await evaluate('G.state'),'title');
    assert.deepEqual(errors,[]);
    console.log('PASS browser: direct entry, 20 songs, legacy mode, instrument switch, score persistence, next song, return home');
  } finally {if(ws) ws.close();child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});

