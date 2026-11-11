'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const allowed = new Set(['.jpg','.css','.gif','.svg','.png','.js','.jpeg','.json','.html','.woff2','.webp','.woff']);
const releaseFiles = ['game.js', 'index.html', 'style.css'];

function collect(directory) {
  return fs.readdirSync(directory, { withFileTypes:true }).flatMap(entry => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? collect(full) : [full];
  });
}

const files = releaseFiles.map(file => path.join(root, file)).concat(collect(path.join(root, 'assets')));
const unsupported = files
  .filter(file => !allowed.has(path.extname(file).toLowerCase()))
  .map(file => path.relative(root, file).replace(/\\/g, '/'));

assert.deepEqual(unsupported, [], `小红书代码包包含不支持的文件类型: ${unsupported.join(', ')}`);
console.log('PASS package file-type policy');
