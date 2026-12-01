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
    const report=await evaluate(`(async()=>{
      document.getElementById('btn-enter').click();
      const nativeTimeout=window.setTimeout;
      window.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===1000?1:ms,...args);
      const results=[];
      try {
        for(let index=0;index<SONGS.length;index++){
          for(const voice of ['pipa','guqin','ruan','konghou','zheng','dizi']){
            instSel=voice;startSong(index);
            await new Promise(r=>nativeTimeout(r,80));
            if(G.state!=='play') throw Error(SONGS[index].name+' '+voice+'未开局');
            clearInterval(G.schedTimer);
            if(!G.notes.length || G.events.some(e=>!Number.isFinite(e.t))) throw Error('无效谱面');
            const expected=G.song.chart.map(n=>noteT(n[0])).sort((a,b)=>a-b);
            G.notes.forEach((n,i)=>{if(Math.abs(n.t-expected[i])>0.001||!Number.isFinite(n.freq)||!(n.duration>0))throw Error(G.song.name+'音符时间或音高无效');});
            // Exercise every distinct pitch with each selectable synthesizer.
            const pitches=new Set();
            G.notes.forEach(n=>{if(!pitches.has(n.freq)){pitches.add(n.freq);Audio2.playNote(voice,Audio2.ctx.currentTime+0.02,n.freq,0.01,n.duration,1);}});
            G.useAudioClock=false;
            for(const note of G.notes){G.perfT0=performance.now()-note.t*1000;hitLane(note.lane);}
            if(G.nM!==0||G.nP!==G.notes.length||G.score<=0) throw Error(G.song.name+'无法完整判定');
            G.perfT0=performance.now()-(G.lastEventT+3)*1000;const audioContext=Audio2.ctx;Audio2.ctx=null;try{schedulerTick();}finally{Audio2.ctx=audioContext;}
            if(G.state!=='result'||Number(document.getElementById('st-score').textContent)!==G.score)throw Error(G.song.name+'无法结算');
            results.push({song:G.song.name,voice,notes:G.notes.length,score:G.score});quitToSelect();
          }
        }
      } finally {window.setTimeout=nativeTimeout;quitToSelect();}
      return results;
    })()`);
    assert.equal(report.length,120);console.log('PASS all 20 songs × 6 voices: valid charts, fresh note clocks, all notes hittable, audio synthesis, end scoring');
    console.log(JSON.stringify(report.filter(x=>x.song==='胡腾踏鼓')));
    assert.deepEqual(errors,[]);
    console.log('PASS catalog playability');
  } finally {if(ws) ws.close();child.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});

