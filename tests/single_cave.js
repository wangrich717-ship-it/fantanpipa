const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('game.js', 'utf8');
const catalog = source.slice(0, source.indexOf('const LOCAL_PROGRESS_KEY')) + source.slice(source.indexOf('function caveSongIndexes('), source.indexOf('function recordLabel('));
const data = vm.runInNewContext(catalog + ';({SONGS,CAVES,order:playOrder()})', {navigator:{}});
assert.equal(data.CAVES.length, 1);
assert.equal(data.CAVES[0].id, '112');
assert.equal(data.SONGS.length, 1);
assert.equal(data.SONGS[0].name,'飞天旋舞');
assert.equal(data.SONGS[0].recordId,72);
assert.ok(data.SONGS.every(song => song.voice === 'pipa' && song.inst === '琵琶'));
assert.equal(data.order.length, 1);
const html = fs.readFileSync('index.html', 'utf8');
assert.ok(!html.includes('mode-appreciate'));
assert.ok(!html.includes('返回五窟'));
console.log('PASS single pipa cave catalog');

