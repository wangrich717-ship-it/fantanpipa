/* ============================================================
   反弹琵琶 · 敦煌乐舞
   纯前端：WebAudio 合成（Karplus-Strong 拨弦）+ Canvas 渲染
   ============================================================ */
'use strict';

/* ---------- 矿物颜料 · 四弦四色 ---------- */
const LANE_COLORS = ['#E8A33D', '#4E9F7A', '#5F8FC7', '#C8402A']; // 金 石绿 青金 朱砂
const LANE_LIGHT  = ['#F7D08A', '#9AD9B8', '#A9C8EC', '#EE8A72'];
const LANE_KEYS   = ['D', 'F', 'J', 'K'];
const KEY_MAP     = { KeyD:0, KeyF:1, KeyJ:2, KeyK:3 };

const WIN_PERFECT = 0.07, WIN_GOOD = 0.15;
const MAX_CANVAS_PIXELS = 1200000;
const LOW_MEMORY = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2;
const MAX_AUDIO_CACHE = LOW_MEMORY ? 16 : 36;

/* ============================================================
   曲谱 —— 依敦煌琵琶谱意象重构
   前 25 首取古曲与藏经洞卷子意象；新增曲目据敦煌壁画题材重构
   记谱：step 为八分音符序号，lane 0-3 仅负责下落轨道；相邻 step 拍距决定实际发声时值。
   第三位可写 'long' 或显式拍数，第四位可写 MIDI 音高。
   ============================================================ */
function seq(start, gap, lanes){ // 连续音列
  return lanes.map((l, i) => [start + i * gap, l]);
}
function dbl(step, a, b){ return [[step, a], [step, b]]; }
function L(step, lane){ return [[step, lane, 'long']]; }

/* 动机库：短句型，组合成段 */
const MO = {
  arch: [[0,1],[2,2],[4,3],[6,2]],   // 上拱
  fall: [[0,2],[2,1],[4,0]],          // 下行
  wave: [[0,0],[2,1],[4,2],[6,1]],    // 波浪上行
  leap: [[0,0],[2,3],[4,1]],          // 跳进
  zig:  [[0,1],[1,2],[2,1],[3,2]],    // 锯齿
  run:  [[0,0],[1,1],[2,2],[3,3]],    // 级进上
  rd:   [[0,3],[1,2],[2,1],[3,0]],    // 级进下
  pair: [[0,1],[1,1],[2,2],[3,2]],    // 叠音上行
};
const at = (step, motif, dl = 0) =>
  motif.map(([s, l]) => [step + s, Math.min(3, Math.max(0, l + dl))]);

/* 谱面生成：动机库随机组句（乐句 16 步 + 句间留白 + 尾句长音），
   同一曲子每次生成完全一致（固定种子） */
function mulberry(seed){
  let a = seed >>> 0;
  return function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function compose(seed, bpm, secs, density){
  const rnd = mulberry(seed);
  const motifs = [MO.arch, MO.fall, MO.wave, MO.leap, MO.zig, MO.run, MO.rd, MO.pair];
  const pick = () => motifs[(rnd() * motifs.length) | 0];
  const dl = () => ((rnd() * 3) | 0) - 1;
  const chart = [];
  const phrases = Math.max(6, Math.round((bpm * 2 / 60 * secs) / 21));
  let step = 0;
  for (let p = 0; p < phrases; p++){
    const d = density * (0.75 + 0.5 * p / phrases); // 越往后越密
    chart.push(...at(step, pick(), dl()));
    if (rnd() < d * 0.55) chart.push(...at(step + 4, pick(), dl()));
    if (rnd() < d * 0.8)  chart.push(...at(step + 8, pick(), dl()));
    if (rnd() < 0.55) chart.push(...L(step + 12 + ((rnd() * 2) | 0) * 2, (rnd() * 4) | 0));
    if (d > 1.15 && rnd() < 0.5){ const a = (rnd() * 4) | 0; chart.push(...dbl(step + 8, a, (a + 2) % 4)); }
    step += 16;
    if (rnd() < 0.7) step += 8;
  }
  chart.push(...L(step + 2, 0), ...L(step + 6, 2));
  const seen = new Set();
  return chart
    .filter(n => { const k = n[0] * 4 + n[1]; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a[0] - b[0]);
}

/* 轨道只表示操作位置，实际音高独立计算。
   保留原谱面 lane 的相对起伏，同时按乐句推进产生换把与跨八度，
   也允许后续录入转译谱时直接在 chart 第四位写精确 MIDI 音高。 */
const MELODY_MODES = [
  [0, 2, 5, 7, 9],       // 宫调式五声
  [0, 3, 5, 7, 10],      // 羽调式色彩
  [0, 2, 4, 7, 9],       // 清亮变体
];
const MELODY_CONTOUR = [0, 1, 2, 1, 0, -1, 1, 2, 0, -2, 0, 1];
function midiFrequency(midi){ return 440 * Math.pow(2, (midi - 69) / 12); }
function melodyFrequency(song, note, noteIndex){
  if (typeof note[3] === 'number') return midiFrequency(note[3]);
  const signature = (song.name.charCodeAt(0) + song.bpm) >>> 0;
  const mode = MELODY_MODES[signature % MELODY_MODES.length];
  const root = [50, 52, 53, 55][(song.bpm + song.name.length) % 4];
  const phrase = Math.floor(note[0] / 8);
  const contour = MELODY_CONTOUR[(phrase + Math.floor(noteIndex / 6) + signature) % MELODY_CONTOUR.length];
  const degree = note[1] + contour;
  const octave = Math.floor(degree / mode.length);
  const modeIndex = ((degree % mode.length) + mode.length) % mode.length;
  return midiFrequency(root + mode[modeIndex] + octave * 12);
}

/* 管乐在手机外放上只换八度、不改旋律音级，避开低频失真与过高尖啸。 */
function fitFrequencyRange(freq, min, max){
  let result = freq;
  while (result < min) result *= 2;
  while (result > max) result /= 2;
  return result;
}
function fitVoiceFrequency(voice, freq){
  if (voice === 'dizi') return fitFrequencyRange(freq, 330, 1050);
  if (voice === 'xun') return fitFrequencyRange(freq, 220, 660);
  return freq;
}
function isWindVoice(voice){ return voice === 'dizi' || voice === 'xun'; }

const SONGS = [
  {
    name: '阳关三叠', inst: '埙', voice: 'xun', dance: '软舞',
    desc: '渭城朝雨浥轻尘，一曲三叠送故人',
    bpm: 64, spb: 2, travel: 2.15, drums: 'soft', diff: 1,
    chart: compose(1101, 64, 58, 0.78)
  },
  {
    name: '品弄', inst: '阮咸', voice: 'ruan', dance: '软舞',
    desc: '琵琶谱开卷之曲，品弦调声，从容不迫',
    bpm: 66, spb: 2, travel: 2.1, drums: 'soft', diff: 1,
    chart: compose(1102, 66, 60, 0.72)
  },
  {
    name: '何满子', inst: '埙', voice: 'xun', dance: '软舞',
    desc: '一声何满子，双泪落君前',
    bpm: 70, spb: 2, travel: 2.1, drums: 'soft', diff: 1,
    chart: compose(1103, 70, 62, 0.65)
  },
  {
    name: '倾杯乐', inst: '琵琶', voice: 'pipa', dance: '软舞',
    desc: '千秋节御宴之曲，舒缓庄重，宜于初学',
    bpm: 72, spb: 2, travel: 2.1, drums: 'soft', diff: 1,
    chart: [
      ...at(0, MO.arch), ...at(8, MO.wave), ...at(16, MO.fall), ...L(22, 0),
      ...at(32, MO.wave, 1), ...at(40, MO.arch), ...at(48, MO.leap), ...L(54, 1),
      ...at(64, MO.zig), ...at(68, MO.zig), ...at(72, MO.fall), ...at(80, MO.wave),
      ...at(88, MO.arch, -1), ...L(94, 0),
      ...at(104, MO.pair), ...at(108, MO.pair, 1), ...at(112, MO.fall, 1), ...at(120, MO.leap),
      ...L(126, 2),
      ...at(136, MO.run), ...at(140, MO.rd), ...at(144, MO.arch), ...at(152, MO.wave, 1),
      ...at(160, MO.fall), ...seq(166, 2, [1]), ...L(170, 0),
    ]
  },
  {
    name: '长沙女引', inst: '箜篌', voice: 'konghou', dance: '绿腰',
    desc: '箜篌引吭，如湘夫人临水的长叹',
    bpm: 76, spb: 2, travel: 2.05, drums: 'soft', diff: 1,
    chart: [
      ...at(0, MO.leap), ...at(8, MO.fall, 1), ...L(14, 2),
      ...at(24, MO.arch), ...at(32, MO.wave, 1), ...at(40, MO.leap, -1), ...L(46, 0),
      ...at(56, MO.zig), ...at(60, MO.zig, -1), ...at(64, MO.arch), ...at(72, MO.fall),
      ...at(80, MO.wave), ...L(86, 1),
      ...at(96, MO.leap, 1), ...at(104, MO.fall), ...at(112, MO.arch, -1), ...at(120, MO.wave),
      ...L(126, 0),
      ...at(136, MO.pair), ...at(140, MO.pair), ...at(144, MO.leap), ...at(152, MO.fall, 1),
      ...at(160, MO.wave), ...L(166, 1), ...L(172, 0),
    ]
  },
  {
    name: '泛龙舟', inst: '箜篌', voice: 'konghou', dance: '软舞',
    desc: '水殿龙舟事已空，箜篌犹唱旧宫词',
    bpm: 78, spb: 2, travel: 2.05, drums: 'soft', diff: 1,
    chart: compose(1106, 78, 64, 0.68)
  },
  {
    name: '西江月', inst: '横笛', voice: 'dizi', dance: '软舞',
    desc: '笛声如水，月上沙洲',
    bpm: 84, spb: 2, travel: 2.0, drums: 'soft', diff: 1,
    chart: [
      ...at(0, MO.wave), ...at(8, MO.arch), ...L(14, 3),
      ...at(24, MO.fall), ...at(32, MO.wave, 1), ...at(40, MO.arch, -1), ...L(46, 0),
      ...at(56, MO.pair), ...at(60, MO.pair, 1), ...at(64, MO.leap), ...at(72, MO.fall, 1),
      ...at(80, MO.wave), ...L(86, 1),
      ...at(96, MO.zig), ...at(100, MO.zig, -1), ...at(104, MO.arch), ...at(112, MO.fall),
      ...at(120, MO.leap, 1), ...L(126, 3),
      ...at(136, MO.wave), ...at(144, MO.arch), ...at(152, MO.fall), ...seq(158, 2, [1, 0]),
      ...L(164, 0),
    ]
  },
  {
    name: '霓裳羽衣', inst: '方响', voice: 'fangxiang', dance: '软舞',
    desc: '月宫仙乐，铁板清越如闻环佩',
    bpm: 86, spb: 2, travel: 2.0, drums: 'soft', diff: 2,
    chart: compose(1201, 86, 68, 0.85)
  },
  {
    name: '营富', inst: '方响', voice: 'fangxiang', dance: '软舞',
    desc: '卷子仅存其名，今以方响试奏之',
    bpm: 88, spb: 2, travel: 1.95, drums: 'mid', diff: 2,
    chart: compose(1202, 88, 68, 0.90)
  },
  {
    name: '菩萨蛮', inst: '筝', voice: 'zheng', dance: '软舞',
    desc: '教坊名曲，筝声琮琤，慢声小令',
    bpm: 90, spb: 2, travel: 1.95, drums: 'mid', diff: 2,
    chart: compose(1203, 90, 68, 0.90)
  },
  {
    name: '苏莫遮', inst: '阮咸', voice: 'ruan', dance: '浑脱',
    desc: '泼寒胡戏之曲，弦歌浑脱，暑气尽消',
    bpm: 94, spb: 2, travel: 1.9, drums: 'mid', diff: 2,
    chart: compose(1204, 94, 70, 0.95)
  },
  {
    name: '心事子', inst: '埙', voice: 'xun', dance: '软舞',
    desc: '埙声幽咽，欲说还休',
    bpm: 96, spb: 2, travel: 1.9, drums: 'mid', diff: 2,
    chart: [
      ...at(0, MO.pair), ...at(4, MO.pair, 1), ...at(8, MO.fall), ...L(14, 1),
      ...at(24, MO.zig), ...at(28, MO.zig), ...at(32, MO.arch), ...at(40, MO.leap),
      ...L(46, 2),
      ...at(56, MO.wave), ...at(64, MO.zig, -1), ...at(68, MO.zig), ...at(72, MO.fall, 1),
      ...at(80, MO.pair), ...at(84, MO.pair), ...L(90, 0),
      ...at(100, MO.arch, 1), ...at(108, MO.fall), ...at(116, MO.leap), ...at(124, MO.wave),
      ...L(130, 1),
      ...at(140, MO.run), ...at(144, MO.rd), ...at(148, MO.zig), ...at(152, MO.zig, -1),
      ...at(156, MO.arch), ...at(164, MO.fall), ...L(170, 0),
    ]
  },
  {
    name: '凉州', inst: '横笛', voice: 'dizi', dance: '健舞',
    desc: '黄河远上白云间，羌笛何须怨杨柳',
    bpm: 98, spb: 2, travel: 1.9, drums: 'mid', diff: 2,
    chart: compose(1206, 98, 70, 0.95)
  },
  {
    name: '水鼓子', inst: '琵琶', voice: 'pipa', dance: '健舞',
    desc: '水边鼓声分明，八分如雨脚渐密',
    bpm: 100, spb: 2, travel: 1.85, drums: 'mid', diff: 2,
    chart: [
      ...seq(0, 2, [1, 2]), ...seq(3, 1, [1]), ...L(4, 2),
      ...seq(8, 2, [3, 2]), ...seq(11, 1, [1]), ...L(12, 0),
      ...seq(16, 1, [1, 2]), ...seq(18, 2, [3, 2, 1]),
      ...dbl(24, 0, 2), ...seq(26, 2, [1, 2, 3]),
      ...seq(32, 2, [3, 2]), ...seq(35, 1, [1]), ...L(36, 0),
      ...seq(40, 2, [0, 1]), ...seq(43, 1, [2]), ...L(44, 1),
      ...seq(48, 2, [2, 3]), ...seq(52, 1, [3, 2, 1]),
      ...dbl(56, 1, 3), ...seq(58, 2, [2, 1, 0]),
      ...seq(64, 1, [1, 2, 3]), ...seq(68, 2, [3, 2, 1, 0]),
      ...at(80, MO.zig), ...at(84, MO.zig, 1), ...dbl(88, 0, 2), ...at(92, MO.pair),
      ...at(96, MO.pair, 1), ...L(102, 3),
      ...at(112, MO.run), ...at(116, MO.rd), ...at(120, MO.arch), ...dbl(128, 1, 3),
      ...at(132, MO.fall), ...at(140, MO.wave), ...L(146, 2),
      ...at(156, MO.leap), ...at(164, MO.fall, 1), ...dbl(172, 0, 2), ...seq(176, 2, [1, 0]),
      ...L(182, 0),
    ]
  },
  {
    name: '斗百草', inst: '阮咸', voice: 'ruan', dance: '健舞',
    desc: '踏青斗草归来晚，阮咸相和笑声多',
    bpm: 102, spb: 2, travel: 1.85, drums: 'mid', diff: 2,
    chart: compose(1208, 102, 72, 1.0)
  },
  {
    name: '急胡相问', inst: '横笛', voice: 'dizi', dance: '健舞',
    desc: '胡笛互动，一问一答，声声相逐',
    bpm: 106, spb: 2, travel: 1.85, drums: 'mid', diff: 2,
    chart: compose(1209, 106, 72, 1.05)
  },
  {
    name: '甘州', inst: '筝', voice: 'zheng', dance: '绿腰',
    desc: '边塞甘州，筝声激越入云霄',
    bpm: 108, spb: 2, travel: 1.8, drums: 'mid', diff: 2,
    chart: compose(1210, 108, 72, 1.05)
  },
  {
    name: '伊州', inst: '横笛', voice: 'dizi', dance: '胡旋',
    desc: '边州大曲，胡旋转急',
    bpm: 112, spb: 2, travel: 1.8, drums: 'mid', diff: 2,
    chart: [
      ...at(0, MO.run), ...at(4, MO.rd), ...at(8, MO.zig), ...L(14, 3),
      ...at(24, MO.leap), ...at(32, MO.run, -1), ...at(36, MO.zig), ...at(40, MO.arch),
      ...L(46, 2),
      ...at(56, MO.pair), ...at(60, MO.pair, 1), ...at(64, MO.rd, 1), ...at(68, MO.run),
      ...at(72, MO.fall), ...L(78, 0),
      ...at(88, MO.zig), ...at(92, MO.zig), ...at(96, MO.leap, 1), ...at(104, MO.arch),
      ...at(112, MO.rd), ...at(116, MO.run), ...L(122, 3),
      ...at(132, MO.wave), ...at(140, MO.leap), ...at(148, MO.zig), ...at(152, MO.zig, -1),
      ...at(156, MO.fall, 1), ...L(162, 1),
      ...at(172, MO.run), ...at(176, MO.rd), ...at(180, MO.arch), ...at(188, MO.fall),
      ...seq(194, 2, [1]), ...L(198, 0),
    ]
  },
  {
    name: '胡渭州', inst: '筝', voice: 'zheng', dance: '胡旋',
    desc: '胡地新声，筝弦逐旋，衣带当风',
    bpm: 114, spb: 2, travel: 1.75, drums: 'fast', diff: 3,
    chart: compose(1301, 114, 78, 1.25)
  },
  {
    name: '春莺啭', inst: '筝', voice: 'zheng', dance: '软舞',
    desc: '莺啭上林花满枝，筝弄晴光恰恰啼',
    bpm: 116, spb: 2, travel: 1.75, drums: 'fast', diff: 3,
    chart: compose(1302, 116, 78, 1.25)
  },
  {
    name: '柘枝', inst: '琵琶', voice: 'pipa', dance: '健舞',
    desc: '健舞柘枝，鼓催三挝，袖卷飞雪',
    bpm: 118, spb: 2, travel: 1.72, drums: 'fast', diff: 3,
    chart: compose(1303, 118, 80, 1.30)
  },
  {
    name: '撒金砂', inst: '箜篌', voice: 'konghou', dance: '胡旋',
    desc: '弦上金砂，洒落星河',
    bpm: 124, spb: 2, travel: 1.75, drums: 'fast', diff: 3,
    chart: [
      ...dbl(0, 1, 3), ...at(4, MO.rd), ...at(8, MO.run), ...at(12, MO.zig),
      ...L(16, 2),
      ...at(24, MO.leap), ...at(32, MO.run), ...at(36, MO.rd), ...at(40, MO.zig, -1),
      ...at(44, MO.zig), ...L(50, 3),
      ...dbl(60, 0, 2), ...at(64, MO.pair), ...at(68, MO.pair, 1), ...at(72, MO.leap),
      ...at(80, MO.arch), ...at(88, MO.fall, 1), ...L(94, 1),
      ...at(104, MO.run), ...at(108, MO.rd), ...at(112, MO.zig), ...at(116, MO.zig),
      ...at(120, MO.leap), ...L(126, 2),
      ...dbl(136, 1, 3), ...at(140, MO.wave), ...at(148, MO.run, -1), ...at(152, MO.rd),
      ...at(156, MO.arch), ...L(162, 3),
      ...at(172, MO.pair), ...at(176, MO.pair), ...at(180, MO.leap), ...at(188, MO.fall),
      ...dbl(196, 0, 2), ...seq(200, 1, [1, 2, 3]), ...L(206, 0),
    ]
  },
  {
    name: '六幺', inst: '阮咸', voice: 'ruan', dance: '绿腰',
    desc: '六幺水调家家唱，阮咸急拨绿腰翻',
    bpm: 126, spb: 2, travel: 1.68, drums: 'fast', diff: 3,
    chart: compose(1305, 126, 82, 1.35)
  },
  {
    name: '秦王破阵乐', inst: '方响', voice: 'fangxiang', dance: '健舞',
    desc: '太宗破阵，铁板雷动，甲光向日',
    bpm: 130, spb: 2, travel: 1.65, drums: 'fast', diff: 3,
    chart: compose(1306, 130, 82, 1.40)
  },
  {
    name: '急曲子', inst: '琵琶', voice: 'pipa', dance: '胡腾',
    desc: '琵琶急奏，大珠小珠落玉盘',
    bpm: 136, spb: 2, travel: 1.65, drums: 'fast', diff: 3,
    chart: [
      ...dbl(0, 0, 2), ...seq(4, 1, [1, 2, 3]), ...seq(8, 2, [2]),
      ...seq(10, 1, [1, 0]), ...L(12, 1),
      ...seq(16, 1, [2, 3, 2, 1]), ...seq(20, 2, [0]), ...seq(22, 2, [1]),
      ...dbl(24, 1, 3), ...seq(26, 2, [2, 1, 0]),
      ...seq(32, 1, [3, 2, 1, 0]), ...seq(36, 2, [1, 2]), ...L(40, 3),
      ...seq(44, 1, [2, 3, 2]), ...seq(48, 1, [1, 2, 1, 0]),
      ...dbl(52, 0, 2), ...seq(56, 1, [1, 2, 3]), ...seq(60, 1, [3, 2, 1]),
      ...seq(64, 2, [0]), ...seq(66, 1, [1, 2, 3]), ...seq(70, 1, [2, 3]),
      ...L(72, 2), ...seq(76, 1, [1, 2, 1, 0]),
      ...dbl(80, 1, 2), ...seq(84, 2, [3, 2, 1, 0, 1]), ...L(94, 0),
      ...dbl(104, 1, 3), ...at(108, MO.rd), ...at(112, MO.run),
      ...at(116, MO.zig), ...at(120, MO.zig), ...L(126, 2),
      ...at(136, MO.leap), ...at(144, MO.run, -1), ...at(148, MO.rd, 1), ...dbl(152, 0, 2),
      ...at(156, MO.pair), ...at(160, MO.pair, 1), ...L(166, 3),
      ...at(176, MO.zig), ...at(180, MO.zig, -1), ...at(184, MO.leap), ...at(192, MO.arch),
      ...at(200, MO.fall), ...dbl(206, 1, 3),
      ...at(212, MO.run), ...at(216, MO.rd), ...at(220, MO.wave), ...at(228, MO.leap),
      ...at(236, MO.fall, 1), ...seq(242, 2, [2, 1]), ...L(248, 0),
    ]
  },
  {
    name: '九色鹿', inst: '古琴', voice: 'guqin', dance: '壁画叙事',
    desc: '取莫高窟第二五七窟鹿王本生图意，蹄声入林',
    bpm: 68, spb: 2, travel: 2.15, drums: 'soft', diff: 1,
    chart: compose(2101, 68, 64, 0.72)
  },
  {
    name: '莲焰飞天', inst: '古琴', voice: 'guqin', dance: '飞天',
    desc: '莲花火焰映照窟顶，琴声随衣带缓缓回旋',
    bpm: 74, spb: 2, travel: 2.1, drums: 'soft', diff: 1,
    chart: compose(2102, 74, 66, 0.76)
  },
  {
    name: '三兔共耳', inst: '阮咸', voice: 'ruan', dance: '藻井',
    desc: '三兔逐轮而行，三耳相连，循环无始无终',
    bpm: 82, spb: 2, travel: 2.0, drums: 'soft', diff: 1,
    chart: compose(2103, 82, 68, 0.82)
  },
  {
    name: '天宫伎乐', inst: '横笛', voice: 'dizi', dance: '伎乐天',
    desc: '据第二七二窟天宫伎乐意象，笛声穿过千佛',
    bpm: 88, spb: 2, travel: 1.95, drums: 'soft', diff: 2,
    chart: compose(2104, 88, 70, 0.88)
  },
  {
    name: '不鼓自鸣', inst: '箜篌', voice: 'konghou', dance: '天乐',
    desc: '无人拨奏而天乐自鸣，宝池上回声层叠',
    bpm: 92, spb: 2, travel: 1.92, drums: 'mid', diff: 2,
    chart: compose(2105, 92, 72, 0.92)
  },
  {
    name: '宝池莲歌', inst: '古琴', voice: 'guqin', dance: '供养舞',
    desc: '莲茎相连，伎乐与供养菩萨临水相和',
    bpm: 96, spb: 2, travel: 1.9, drums: 'soft', diff: 2,
    chart: compose(2106, 96, 72, 0.96)
  },
  {
    name: '散花飞天', inst: '筝', voice: 'zheng', dance: '飞天',
    desc: '天花沿彩带洒落，弦声一瓣一瓣亮起',
    bpm: 102, spb: 2, travel: 1.85, drums: 'mid', diff: 2,
    chart: compose(2107, 102, 74, 1.02)
  },
  {
    name: '云上箜篌', inst: '箜篌', voice: 'konghou', dance: '飞天',
    desc: '云气托起竖箜篌，余音越过层层窟檐',
    bpm: 108, spb: 2, travel: 1.8, drums: 'mid', diff: 2,
    chart: compose(2108, 108, 76, 1.08)
  },
  {
    name: '丝路驼铃', inst: '方响', voice: 'fangxiang', dance: '商旅',
    desc: '沙碛长路上驼铃相答，东西乐声在此相逢',
    bpm: 112, spb: 2, travel: 1.78, drums: 'mid', diff: 2,
    chart: compose(2109, 112, 76, 1.12)
  },
  {
    name: '胡旋金鼓', inst: '琵琶', voice: 'pipa', dance: '胡旋',
    desc: '鼓点催旋，长袖收放如疾风卷沙',
    bpm: 120, spb: 2, travel: 1.7, drums: 'fast', diff: 3,
    chart: compose(2110, 120, 80, 1.28)
  },
  {
    name: '黑飞天', inst: '横笛', voice: 'dizi', dance: '飞天',
    desc: '取第三二〇窟变色飞天意象，沉色中仍见风姿',
    bpm: 126, spb: 2, travel: 1.68, drums: 'fast', diff: 3,
    chart: compose(2111, 126, 82, 1.34)
  },
  {
    name: '反弹琵琶', inst: '琵琶', voice: 'pipa', dance: '反弹伎乐',
    desc: '据第一一二窟乐舞图意象重构，压轴一舞惊四座',
    bpm: 134, spb: 2, travel: 1.64, drums: 'fast', diff: 3,
    chart: compose(2112, 134, 84, 1.42)
  }
];

/* 新增曲目均为敦煌壁画、丝路乐舞意象重构；与现有 37 首共同组成百曲。 */
const EXTRA_SONG_GROUPS = [
  {
    names: ['沙洲晓钟','月牙泉慢','玉门清露','经卷微风','佛灯初上','鹿野晨光','供养人歌','青鸟衔花','莲台夜语','大漠星垂','香音入梦','云水净心'],
    bpms:  [65,67,69,71,73,75,77,79,64,68,72,76],
    scene: '晨光沿沙洲与窟壁缓缓展开'
  },
  {
    names: ['宝相花开','千佛回廊','伎乐相和','绿洲清商','画壁春风','九层楼月','胡笳入塞','石室闻铃','飞檐雨歇','彩塑凝眸','经幡和月','西域花雨'],
    bpms:  [80,81,83,85,87,89,91,93,84,86,90,94],
    scene: '回廊深处的彩塑与伎乐彼此应和'
  },
  {
    names: ['莲华妙境','鹿王本生','商旅晚歌','鸣沙踏月','云门散序','宝盖流苏','金刚鼓舞','反掌伎乐','天女散花','净土和声','雁过阳关'],
    bpms:  [95,97,99,101,103,105,107,109,96,100,104],
    scene: '莲华经变与丝路故事化作一段新声'
  },
  {
    names: ['飞天旋舞','胡腾踏鼓','苏幕长风','琵琶横抱','箜篌引凤','霓裳急羽','祥云追月','龙门跃浪','敦煌乐队','云中法鼓','金粟梵音','宝车行阵','绛树双声','天宫夜宴'],
    bpms:  [110,111,113,115,117,119,121,123,112,114,116,118,120,122],
    scene: '飞天长带掠过乐台，鼓拍渐次催急'
  },
  {
    names: ['雷音千叠','破阵飞沙','胡旋百转','金鼓连营','万骑出关','天马逐日','狮舞腾云','伎乐争鸣','霞帔凌空','九天急奏','龟兹狂拍','沙场点兵','星河奔流','千窟共鸣'],
    bpms:  [125,127,128,129,131,132,133,135,137,138,139,140,124,136],
    scene: '金鼓与急弦穿行千窟，汇成雷音'
  }
];
const EXTRA_VOICES = ['guqin','xun','ruan','konghou','zheng','dizi','pipa','fangxiang'];
const VOICE_INSTRUMENT = {
  guqin:'古琴', xun:'埙', ruan:'阮咸', konghou:'箜篌',
  zheng:'筝', dizi:'横笛', pipa:'琵琶', fangxiang:'方响'
};
const EXTRA_DANCES = ['飞天','软舞','供养舞','壁画叙事','胡旋','健舞'];
EXTRA_SONG_GROUPS.forEach((group, groupIndex) => {
  group.names.forEach((name, index) => {
    const bpm = group.bpms[index];
    const voice = EXTRA_VOICES[(groupIndex * 3 + index) % EXTRA_VOICES.length];
    const diff = groupIndex < 2 ? 1 : (groupIndex < 4 ? 2 : 3);
    SONGS.push({
      name,
      inst: VOICE_INSTRUMENT[voice],
      voice,
      dance: EXTRA_DANCES[(groupIndex + index) % EXTRA_DANCES.length],
      desc: group.scene + '，以' + VOICE_INSTRUMENT[voice] + '意象重构',
      bpm,
      spb: 2,
      travel: Math.max(1.58, 2.18 - (bpm - 60) * 0.008),
      drums: bpm < 88 ? 'soft' : (bpm < 112 ? 'mid' : 'fast'),
      diff,
      chart: compose(3000 + groupIndex * 100 + index, bpm, 62 + groupIndex * 5, 0.72 + groupIndex * 0.17)
    });
  });
});

// Keep stable record IDs from the original catalog when narrowing to cave 112.
const retainedSongs = SONGS.map((song, index) => ({...song, recordId:index}))
  .filter(song => song.bpm >= 110 && song.bpm <= 123)
  .map(song => ({...song, voice:'pipa', inst:'琵琶'}));
SONGS.splice(0, SONGS.length, ...retainedSongs);
const CAVES = [
  {
    id:'112', no:'莫高窟第112窟', name:'反弹琵琶', period:'中唐', min:110, max:123, range:'110–123 BPM',
    color:'#D9A24A', glow:'rgba(217,162,74,.13)', asset:'assets/feitian.webp', motif:'pipa',
    fact:'南壁观无量寿经变保存著名反弹琵琶伎乐天，舞带展卷、踏足应拍，是中唐乐舞代表。',
    fiction:'飞天以高难舞姿回应每次拨弦，守谱人开始掌握不同乐器的隐藏技法。',
    source:'敦煌研究院《莫高窟第112窟》'
  }
];
let activeCaveId = '112';
let selectLevel = 'overview';
function caveForSong(song){
  for (let i = 0; i < CAVES.length; i++){
    if (song.bpm >= CAVES[i].min && song.bpm <= CAVES[i].max) return CAVES[i];
  }
  return CAVES[0];
}
function playOrder(){
  const order = [];
  CAVES.forEach(cave => caveSongIndexes(cave).forEach(index => order.push(index)));
  return order;
}
function nextSongIndex(songIndex){
  const order = playOrder();
  const position = order.indexOf(songIndex);
  return order[(position + 1 + order.length) % order.length];
}

const LOCAL_PROGRESS_KEY = 'dunhuang-cave-progress-v1';
function emptyLocalProgress(){ return { version:1, mode:'challenge', records:{} }; }
function loadLocalProgress(){
  try {
    const value = JSON.parse(localStorage.getItem(LOCAL_PROGRESS_KEY) || 'null');
    if (!value || value.version !== 1 || !value.records) return emptyLocalProgress();
    const records = {};
    Object.keys(value.records).forEach(key => {
      const source = value.records[key] || {};
      const index = Number(key);
      if (index < 0 || index >= 100 || index % 1 !== 0) return;
      records[index] = {
        bestScore: Math.max(0, Number(source.bestScore) || 0),
        bestAccuracy: Math.max(0, Math.min(1, Number(source.bestAccuracy) || 0)),
        plays: Math.max(0, Number(source.plays) || 0)
      };
    });
    return {
      version: 1,
      mode: 'challenge',
      records
    };
  } catch (err) { return emptyLocalProgress(); }
}
let localProgress = loadLocalProgress();
function saveLocalProgress(){
  try { localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(localProgress)); } catch (err) {}
}

/* ============================================================
   音频引擎
   ============================================================ */
const VOICE_GAIN = {
  guqin:1.45, konghou:1.40, zheng:1.40, xun:1.35,
  dizi:1.05, pipa:1, ruan:1, fangxiang:1
};
function polyphonyCompensation(count){
  return 1 / Math.sqrt(Math.max(1, Number(count) || 1));
}
const Audio2 = {
  ctx: null, master: null, bus: null, droneNodes: [],
  guqinVoicesUntil: [],
  konghouVoicesUntil: [],
  zhengVoicesUntil: [],
  xunVoicesUntil: [],
  bufferCache: new Map(),
  unavailable: false,

  init(){
    if (this.ctx) return true;
    if (this.unavailable) return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC){ this.unavailable = true; return false; }
    try {
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.master.gain.value = LOW_MEMORY ? 0.72 : 0.82;
      this.bus = this.ctx.createGain();
      this.bus.gain.value = 1;
      this.bus.connect(this.master); this.master.connect(comp); comp.connect(this.ctx.destination);
      return true;
    } catch (err) {
      this.ctx = null; this.master = null; this.bus = null; this.unavailable = true;
      return false;
    }
  },

  resume(){
    if (!this.ctx || this.ctx.state !== 'suspended') return Promise.resolve();
    let resumed;
    try { resumed = this.ctx.resume(); } catch (err) { return Promise.resolve(); }
    try {  // iOS 需要在手势里真正启动一个音源才能解锁
      const s = this.ctx.createBufferSource();
      s.buffer = this.ctx.createBuffer(1, 1, 22050);
      s.connect(this.ctx.destination);
      s.start(0);
    } catch (err) {}
    return resumed && typeof resumed.catch === 'function' ? resumed.catch(() => {}) : Promise.resolve();
  },

  resetPlayback(){
    this.stopDrone();
    if (!this.ctx || !this.bus) return;
    // Disconnect already scheduled notes as well as their remaining tails.
    this.bus.disconnect();
    this.bus = this.ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(this.master);
  },

  resolveSoundDuration(value, shortDuration, longDuration, maximum = 4.6){
    if (typeof value === 'number' && isFinite(value)) return Math.max(0.18, Math.min(maximum, value));
    return value ? longDuration : shortDuration;
  },

  /* Karplus-Strong 拨弦采样：预渲染进 AudioBuffer */
  ksBuffer(freq, dampBase = 0.9962, duration = 1.9, character = 'plain'){
    duration = Math.max(0.7, Math.min(LOW_MEMORY ? 3.4 : 4.7, duration));
    const key = freq.toFixed(2) + '@' + dampBase + '@' + duration.toFixed(2) + '@' + character;
    if (this.bufferCache.has(key)) return this.bufferCache.get(key);
    const sr = this.ctx.sampleRate, n = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(1, n, sr);
    const out = buf.getChannelData(0);
    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
    /* 从激发源区分乐器，而不是只靠末端滤波：
       箜篌多次柔化，像指腹拨动长弦；筝保留锐利音头，并加入靠岳山拨弦的梳状泛音。 */
    const smoothingPasses = character === 'konghou' ? 6 : (character === 'guqin' ? 4 : (character === 'zheng' ? 0 : 1));
    for (let pass = 0; pass < smoothingPasses; pass++){
      let previous = ring[period - 1];
      for (let i = 0; i < period; i++){
        const current = ring[i];
        ring[i] = current * 0.58 + previous * 0.42;
        previous = current;
      }
    }
    if (character === 'zheng'){
      const bridgeOffset = Math.max(1, Math.round(period * 0.085));
      const shaped = ring.slice();
      for (let i = 0; i < period; i++) ring[i] = shaped[i] * 0.86 - shaped[(i + bridgeOffset) % period] * 0.28;
    }
    let idx = 0;
    const damp = dampBase - Math.min(0.0035, freq / 220000); // 高音衰减略快
    for (let i = 0; i < n; i++){
      const cur = ring[idx];
      const nxt = ring[(idx + 1) % period];
      out[i] = cur;
      ring[idx] = damp * 0.5 * (cur + nxt);
      idx = (idx + 1) % period;
    }
    // 归一化 + 末端淡出
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
    const fadeStart = n - sr * 0.08;
    for (let i = 0; i < n; i++){
      out[i] = out[i] / (peak || 1) * 0.85;
      if (i > fadeStart) out[i] *= (n - i) / (sr * 0.08);
    }
    if (this.bufferCache.size >= MAX_AUDIO_CACHE){
      const oldest = this.bufferCache.keys().next().value;
      this.bufferCache.delete(oldest);
    }
    this.bufferCache.set(key, buf);
    return buf;
  },

  pluck(t, freq, gain = 0.5, dampBase = 0.9962){
    const src = this.ctx.createBufferSource();
    src.buffer = this.ksBuffer(freq, dampBase);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g); g.connect(this.bus);
    src.start(t);
  },

  roll(t, freq, n = 5){ // 轮指：快速连拨
    for (let i = 0; i < n; i++) this.pluck(t + i * 0.068, freq, 0.34 - i * 0.035);
  },

  /* 管乐基础：埙等柔和持续音 */
  wind(t, freq, gain, dur, cutoff, type = 'sine'){
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 5.4;
    const lg = this.ctx.createGain(); lg.gain.value = freq * 0.006;
    lfo.connect(lg); lg.connect(o.frequency);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = type === 'sine' ? 0.4 : 2.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.05);
    g.gain.setValueAtTime(gain, Math.max(t + 0.06, t + dur - 0.13));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(f); f.connect(g); g.connect(this.bus);
    o.start(t); o.stop(t + dur + 0.05);
    lfo.start(t); lfo.stop(t + dur + 0.05);
  },

  /* 横笛：柔和基音 + 少量泛音 + 气息，避免纯正弦造成的电子蜂鸣感 */
  flute(t, freq, gain, dur){
    if (!this.ctx || !this.bus) return;
    dur = Math.max(0.34, Math.min(4.6, dur));
    const attack = Math.min(0.10, dur * 0.22);
    const release = Math.min(0.34, dur * 0.38);
    const out = this.ctx.createGain();
    const high = this.ctx.createBiquadFilter();
    const low = this.ctx.createBiquadFilter();
    high.type = 'highpass'; high.frequency.value = 180; high.Q.value = 0.25;
    low.type = 'lowpass'; low.frequency.value = 3600; low.Q.value = 0.35;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * 0.43), t + attack);
    out.gain.linearRampToValueAtTime(Math.max(0.001, gain * 0.38), Math.max(t + attack, t + dur - release));
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    high.connect(low); low.connect(out); out.connect(this.bus);

    const lfo = this.ctx.createOscillator();
    const vibrato = this.ctx.createGain();
    lfo.frequency.value = 4.7; vibrato.gain.value = freq * 0.0022;
    lfo.connect(vibrato);
    [
      [1, 0.82], [2, 0.06], [3, 0.012]
    ].forEach((part, i) => {
      const osc = this.ctx.createOscillator();
      const partialGain = this.ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq * part[0];
      osc.detune.value = i === 1 ? 1.5 : (i === 2 ? -2 : 0);
      partialGain.gain.value = part[1];
      vibrato.connect(osc.frequency);
      osc.connect(partialGain); partialGain.connect(high);
      osc.start(t); osc.stop(t + dur + 0.04);
    });
    lfo.start(t + 0.08); lfo.stop(t + dur + 0.04);
    this.breath(t, freq, gain * 0.012, dur);
  },

  /* 埙：避开手机扬声器易失真的低八度纯音，改为陶土般的柔和基音与气息 */
  xun(t, freq, gain, dur, scheduledPolyphony = 1){
    if (!this.ctx || !this.bus) return;
    dur = Math.max(0.42, Math.min(4.6, dur));
    this.xunVoicesUntil = this.xunVoicesUntil.filter(end => end > t);
    const polyphony = Math.max(scheduledPolyphony, this.xunVoicesUntil.length + 1);
    this.xunVoicesUntil.push(t + dur);
    const safeGain = gain * polyphonyCompensation(polyphony);
    const attack = Math.min(0.13, dur * 0.24);
    const release = Math.min(0.38, dur * 0.42);
    const base = freq;
    const high = this.ctx.createBiquadFilter();
    const low = this.ctx.createBiquadFilter();
    const out = this.ctx.createGain();
    high.type = 'highpass'; high.frequency.value = 120; high.Q.value = 0.25;
    low.type = 'lowpass'; low.frequency.value = 1550; low.Q.value = 0.45;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(Math.max(0.001, safeGain * 0.36), t + attack);
    out.gain.linearRampToValueAtTime(Math.max(0.001, safeGain * 0.30), Math.max(t + attack, t + dur - release));
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    high.connect(low); low.connect(out); out.connect(this.bus);

    const lfo = this.ctx.createOscillator();
    const vibrato = this.ctx.createGain();
    lfo.frequency.value = 3.25; vibrato.gain.value = base * 0.0009;
    lfo.connect(vibrato);
    [[1, 0.82], [2, 0.035], [3, 0.008]].forEach(part => {
      const osc = this.ctx.createOscillator();
      const partialGain = this.ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = base * part[0];
      partialGain.gain.value = part[1];
      vibrato.connect(osc.frequency);
      osc.connect(partialGain); partialGain.connect(high);
      osc.start(t); osc.stop(t + dur + 0.05);
    });
    lfo.start(t + 0.12); lfo.stop(t + dur + 0.05);
    this.breath(t, base, safeGain * 0.012, dur);
  },

  /* 方响：铁片敲击，泛音不谐和，衰减干脆 */
  metal(t, freq, gain = 0.4){
    const parts = [1, 2.76, 5.4], amps = [1, 0.55, 0.28], dec = [0.7, 0.35, 0.18];
    parts.forEach((p, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq * p;
      g.gain.setValueAtTime(gain * amps[i] * 0.5, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dec[i]);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + dec[i] + 0.05);
    });
  },

  /* 阮咸专用：低通后的拨弦，圆润发闷 */
  pluckMellow(t, freq, gain, damp, cutoff){
    const src = this.ctx.createBufferSource();
    src.buffer = this.ksBuffer(freq, damp);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.bus);
    src.start(t);
  },

  /* 横笛的气息声 */
  noiseBuf(){
    if (this._nb) return this._nb;
    const sr = this.ctx.sampleRate, n = Math.floor(sr * 1.6);
    const buf = this.ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    let last = 0, peak = 0;
    for (let i = 0; i < n; i++){
      last = last * 0.94 + (Math.random() * 2 - 1) * 0.06;
      d[i] = last;
      peak = Math.max(peak, Math.abs(last));
    }
    const scale = 0.72 / (peak || 1);
    for (let i = 0; i < n; i++) d[i] *= scale;
    this._nb = buf; return buf;
  },
  breath(t, freq, gain, dur){
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf();
    const bf = this.ctx.createBiquadFilter();
    bf.type = 'bandpass'; bf.frequency.value = freq * 3; bf.Q.value = 1.1;
    const ng = this.ctx.createGain();
    const attack = Math.min(0.07, dur * 0.22);
    const release = Math.min(0.28, dur * 0.36);
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(gain, t + attack);
    ng.gain.setValueAtTime(gain, Math.max(t + attack, t + dur - release));
    ng.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(bf); bf.connect(ng); ng.connect(this.bus);
    src.start(t); src.stop(t + dur + 0.05);
  },

  /* 古琴、箜篌与筝沿用琵琶/阮咸已验证好听的纯 JS 拨弦缓冲架构，
     不加载外部音频文件；只调整弦阻尼与共鸣区，兼容小红书代码包白名单。 */
  playBufferedPluck(t, freq, gain, dur, profileName){
    const tone = {
      guqin:   { damping:0.9978, cutoff:1550, body:315,  bodyGain:2.0,  attack:0.012, bridgeGain:0 },
      konghou: { damping:0.9983, cutoff:2750, body:650,  bodyGain:1.7,  attack:0.020, bridgeGain:0 },
      zheng:   { damping:0.9975, cutoff:5200, body:1250, bodyGain:1.3,  attack:0.004, bridgeGain:0.16 }
    }[profileName];
    // Use one reusable tail per pitch; note envelopes still control audible duration.
    const bufferDuration = LOW_MEMORY ? 3.4 : 4.7;
    const source = this.ctx.createBufferSource();
    source.buffer = this.ksBuffer(freq, tone.damping, bufferDuration, profileName);
    const low = this.ctx.createBiquadFilter();
    const body = this.ctx.createBiquadFilter();
    const level = this.ctx.createGain();
    low.type = 'lowpass'; low.frequency.value = LOW_MEMORY ? tone.cutoff * 0.86 : tone.cutoff; low.Q.value = 0.42;
    body.type = 'peaking'; body.frequency.value = tone.body; body.Q.value = 0.72; body.gain.value = tone.bodyGain;
    dur = Math.max(0.28, Math.min(dur + 0.22, source.buffer.duration - 0.03));
    const release = Math.min(profileName === 'zheng' ? 0.34 : (profileName === 'konghou' ? 0.72 : 0.58), dur * 0.48);
    level.gain.setValueAtTime(0.0001, t);
    level.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), t + tone.attack);
    level.gain.linearRampToValueAtTime(Math.max(0.001, gain * 0.58), Math.max(t + 0.02, t + dur - release));
    level.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    source.connect(low); low.connect(body); body.connect(level); level.connect(this.bus);
    if (tone.bridgeGain){
      const bridge = this.ctx.createBiquadFilter();
      const bridgeLevel = this.ctx.createGain();
      bridge.type = 'highpass'; bridge.frequency.value = LOW_MEMORY ? 1650 : 1900; bridge.Q.value = 0.55;
      bridgeLevel.gain.value = tone.bridgeGain;
      source.connect(bridge); bridge.connect(bridgeLevel); bridgeLevel.connect(level);
    }
    source.start(t); source.stop(t + dur + 0.025);
  },

  konghou(t, freq, gain, duration){
    const base = fitFrequencyRange(freq, 220, 760);
    const dur = this.resolveSoundDuration(duration, 0.92, 2.1, 4.6);
    this.konghouVoicesUntil = this.konghouVoicesUntil.filter(end => end > t);
    const polyphony = this.konghouVoicesUntil.length + 1;
    this.konghouVoicesUntil.push(t + dur);
    this.playBufferedPluck(t, base, gain * 0.42 / Math.sqrt(polyphony), dur, 'konghou');
  },

  zheng(t, freq, gain, duration){
    const base = fitFrequencyRange(freq, 220, 880);
    const dur = this.resolveSoundDuration(duration, 0.76, 1.9, 4.0);
    this.zhengVoicesUntil = this.zhengVoicesUntil.filter(end => end > t);
    const polyphony = this.zhengVoicesUntil.length + 1;
    this.zhengVoicesUntil.push(t + dur);
    const safeGain = gain * 0.43 / Math.sqrt(polyphony);
    this.playBufferedPluck(t, base, safeGain, dur, 'zheng');
  },

  /* 古琴：干净的丝弦模态音；同拍叠音越多，单音自动降低，避免手机端压缩失真。 */
  guqin(t, freq, gain, duration){
    const base = fitFrequencyRange(freq, 110, 330);
    const dur = this.resolveSoundDuration(duration, 0.82, 2.2, 4.6);
    this.guqinVoicesUntil = this.guqinVoicesUntil.filter(end => end > t);
    const polyphony = this.guqinVoicesUntil.length + 1;
    this.guqinVoicesUntil.push(t + dur);
    const safeGain = gain * 0.46 / Math.sqrt(polyphony);
    this.playBufferedPluck(t, base, safeGain * 0.82, dur, 'guqin');
  },

  /* 乐器分配器：八般音色，低性能设备也可无声降级运行 */
  playNote(voice, t, freq, gain = 0.5, duration = 0.52, scheduledPolyphony = 1){
    if (!this.ctx || !this.bus) return;
    freq = fitVoiceFrequency(voice, freq);
    gain *= VOICE_GAIN[voice] || 1;
    const dur = this.resolveSoundDuration(duration, 0.52, 1.8, 4.6);
    const sustained = dur > 1.05;
    if (voice === 'guqin'){
      this.guqin(t, freq, gain, dur);
    } else if (voice === 'ruan'){              // 阮咸：低通温厚 + 低八度共鸣，如老牛低语
      if (sustained){
        for (let i = 0; i < 3; i++) this.pluckMellow(t + i * 0.12, freq, gain * (0.6 - i * 0.12), 0.9972, 1500);
        this.pluckMellow(t, freq / 2, 0.15, 0.9965, 800);
      } else {
        this.pluckMellow(t, freq, gain * 0.8, 0.9972, 1500);
        this.pluckMellow(t, freq / 2, gain * 0.22, 0.9965, 800);
      }
    } else if (voice === 'konghou'){    // 箜篌：轻盈单弦 + 复音音量补偿
      this.konghou(t, freq, gain, dur);
    } else if (voice === 'zheng'){      // 筝：当前旋律音，长音为同弦渐弱轮拨
      this.zheng(t, freq, gain, dur);
    } else if (voice === 'dizi'){       // 横笛：清亮高亢 + 气息声
      this.flute(t, freq, gain, dur);
    } else if (voice === 'xun'){        // 埙：柔和陶土共鸣 + 气息
      this.xun(t, freq, gain, dur, scheduledPolyphony);
    } else if (voice === 'fangxiang'){  // 方响：铁板清越
      if (sustained) for (let i = 0; i < 3; i++) this.metal(t + i * 0.16, freq, gain * (0.7 - i * 0.15));
      else this.metal(t, freq, gain * 0.8);
    } else {                            // 琵琶：脆亮干练，大珠小珠落玉盘
      sustained ? this.roll(t, freq) : this.pluck(t, freq, gain);
    }
  },

  drum(t, accent = 0.8){ // 更鼓
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    g.gain.setValueAtTime(0.5 * accent, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.bus);
    o.start(t); o.stop(t + 0.32);
  },

  bell(t, gain = 0.06){ // 碰铃
    [2600, 3900].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(gain / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.1);
    });
  },

  startDrone(root = 196.0){ // 羽调持续音
    if (!this.ctx || !this.bus) return;
    this.stopDrone();
    const g = this.ctx.createGain();
    g.gain.value = 0.0;
    g.connect(this.bus);
    const droneFreqs = LOW_MEMORY ? [root, root * 1.5] : [root, root * 1.5, root * 2.005];
    const oscs = droneFreqs.map((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = i === 2 ? 'sine' : 'triangle';
      o.frequency.value = f;
      const og = this.ctx.createGain();
      og.gain.value = [0.05, 0.032, 0.014][i];
      o.connect(og); og.connect(g); o.start();
      return o;
    });
    // 呼吸般的音量起伏
    const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    lfo.frequency.value = 0.09; lg.gain.value = 0.014;
    lfo.connect(lg); lg.connect(g.gain); lfo.start();
    g.gain.setTargetAtTime(0.055, this.ctx.currentTime, 1.2);
    this.droneNodes = [...oscs, lfo];
    this.droneGain = g;
  },

  stopDrone(){
    this.droneNodes.forEach(o => { try { o.stop(); } catch(e){} });
    this.droneNodes = [];
    if (this.droneGain) { try { this.droneGain.disconnect(); } catch(e){} }
  }
};

/* ============================================================
   游戏状态
   ============================================================ */
const G = {
  state: 'title',          // title | select | play | result
  mode: 'challenge',
  song: null, songIndex: 0,
  startTime: 0, countIn: 4, // 前奏鼓点（拍）
  events: [], evPtr: 0,
  notes: [],               // {t, lane, long, hit, judged}
  lastEventT: 0,
  useAudioClock: false, perfT0: 0,
  // 计分
  score: 0, combo: 0, maxCombo: 0, nP: 0, nG: 0, nM: 0,
  // 视效
  particles: [], popups: [], laneFlash: [0,0,0,0],
  ripple: 0, comboScale: 1, energy: 0, lastMiss: -9,
  dust: [],
  schedTimer: null, ended: false,
};

const tempoBySong = new Array(SONGS.length).fill(1);
let tempoScale = 1;
const effectiveBpm = (song) => Math.max(1, Math.round(song.bpm * tempoScale));
const stepDur = () => (60 / effectiveBpm(G.song)) / G.song.spb;
const noteT = (step) => G.startTime + G.countIn * (60 / effectiveBpm(G.song)) + step * stepDur();
/* 发声时值从谱面的拍距推导：密集音短，疏密音自然延长，long 保留长余韵。 */
function deriveNoteDuration(song, chart, index){
  const note = chart[index];
  const secondsPerBeat = 60 / effectiveBpm(song);
  if (typeof note[2] === 'number') return Math.max(0.16, Math.min(4.6, note[2] * secondsPerBeat));
  let nextStep = Infinity;
  for (let i = 0; i < chart.length; i++){
    if (chart[i][0] > note[0] && chart[i][0] < nextStep) nextStep = chart[i][0];
  }
  const gapSteps = isFinite(nextStep) ? nextStep - note[0] : song.spb * 2.5;
  const gapBeats = Math.max(0.25, gapSteps / song.spb);
  const beats = note[2] === 'long'
    ? Math.max(2.1, Math.min(4.5, gapBeats * 0.92))
    : Math.max(0.32, Math.min(1.9, gapBeats * 0.86));
  return beats * secondsPerBeat;
}
/* 双时钟：优先 WebAudio 时钟；音频上下文受阻时退回性能时钟（无声但可玩） */
const songNow = () => {
  if (G.useAudioClock && Audio2.ctx) return Audio2.ctx.currentTime;
  return (performance.now() - G.perfT0) / 1000;
};

function renderTempoUI(){
  if (!G.song) return;
  el('hud-bpm').textContent = effectiveBpm(G.song);
  el('tempo-value').textContent = Math.round(tempoScale * 100) + '%';
  const locked = G.mode === 'challenge';
  el('hud-tempo').setAttribute('aria-disabled', locked ? 'true' : 'false');
  el('hud-tempo').classList.toggle('locked', locked);
  el('hud-tempo').title = locked ? '挑战模式使用默认 BPM' : '点击调整 BPM';
}

/* 曲中变速：保留已经进入 0.22 秒调度窗口的音符，其余谱面按新旧 BPM 比例重排。 */
function setTempoScale(nextScale){
  if (!G.song) return;
  if (G.mode === 'challenge'){
    tempoScale = 1;
    setTempoPanel(false);
    renderTempoUI();
    return;
  }
  const clamped = Math.max(0.7, Math.min(1.3, Math.round(nextScale * 20) / 20));
  const oldBpm = effectiveBpm(G.song);
  if (clamped === tempoScale){ renderTempoUI(); return; }
  const now = songNow();
  const anchor = now + 0.22;
  tempoScale = clamped;
  tempoBySong[G.songIndex] = tempoScale;
  const newBpm = effectiveBpm(G.song);
  const ratio = oldBpm / newBpm;
  if (G.state === 'play'){
    G.notes.forEach(note => {
      if (note.t > anchor){
        note.t = anchor + (note.t - anchor) * ratio;
        note.duration *= ratio;
      }
    });
    for (let i = G.evPtr; i < G.events.length; i++){
      if (G.events[i].t > anchor){
        G.events[i].t = anchor + (G.events[i].t - anchor) * ratio;
        if (G.events[i].type === 'note') G.events[i].duration *= ratio;
      }
    }
    if (G.lastEventT > anchor) G.lastEventT = anchor + (G.lastEventT - anchor) * ratio;
  }
  renderTempoUI();
}

/* ============================================================
   画布与布局
   ============================================================ */
const canvas = document.getElementById('stage');
const ctx2d = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
let laneX = [0,0,0,0], laneW = 0, judgeY = 0, topY = 0;
const noteSpriteCache = new Map();

function resize(){
  W = window.innerWidth; H = window.innerHeight;
  const rawDpr = Math.min(W <= 760 ? 1.5 : 2, window.devicePixelRatio || 1);
  const safeDpr = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, W * H));
  // Do not impose a DPR floor: 4K/8K panels must still respect the pixel budget.
  DPR = Math.min(rawDpr, safeDpr);
  canvas.width = Math.max(1, Math.round(W * DPR));
  canvas.height = Math.max(1, Math.round(H * DPR));
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx2d.setTransform(DPR, 0, 0, DPR, 0, 0);
  const field = Math.min(560, W * 0.92);
  laneW = field / 4;
  const left = (W - field) / 2;
  for (let i = 0; i < 4; i++) laneX[i] = left + laneW * (i + 0.5);
  judgeY = H * 0.82;
  const portraitMobile = W <= 760 && H > 460;
  topY = portraitMobile ? Math.max(136, H * 0.16) : H * 0.08;
  noteSpriteCache.clear();
  for (let lane = 0; lane < 4; lane++){
    getNoteSprite(lane, false);
    getNoteSprite(lane, true);
  }
  const largeTouch = W > 1000 && (navigator.maxTouchPoints > 0 ||
    (window.matchMedia && matchMedia('(pointer: coarse)').matches));
  document.body.classList.toggle('large-touch-screen', !!largeTouch);
}
window.addEventListener('resize', resize);
resize();
document.body.dataset.state = 'title';
document.body.classList.toggle('low-performance', LOW_MEMORY);

/* ============================================================
   音符形状 —— 莲瓣 · 星子 · 云珠 · 弦月
   ============================================================ */
function drawNoteShape(lane, r, context = ctx2d){
  context.beginPath();
  if (lane === 0){ // 莲瓣
    context.moveTo(0, -r);
    context.bezierCurveTo(r * 0.92, -r * 0.35, r * 0.62, r * 0.85, 0, r);
    context.bezierCurveTo(-r * 0.62, r * 0.85, -r * 0.92, -r * 0.35, 0, -r);
  } else if (lane === 1){ // 星子（四角星）
    context.moveTo(0, -r);
    context.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    context.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    context.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    context.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
  } else if (lane === 2){ // 云珠（实心珠 + 外环）
    context.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    context.moveTo(r, 0);
    context.arc(0, 0, r, 0, Math.PI * 2, true);
  } else { // 弦月
    context.arc(0, 0, r, -Math.PI * 0.62, Math.PI * 0.62, false);
    context.arc(r * 0.42, 0, r * 0.76, Math.PI * 0.52, -Math.PI * 0.52, true);
  }
  context.closePath();
}

// Eight reusable sprites preserve the note silhouettes, gradients and halos.
function getNoteSprite(lane, long){
  const key = lane + ':' + (long ? 1 : 0);
  if (noteSpriteCache.has(key)) return noteSpriteCache.get(key);
  const radius = laneW * 0.19 * (long ? 1.22 : 1);
  const half = Math.ceil(radius * 1.5 + 34);
  const size = half * 2;
  const scale = Math.min(2, Math.max(1, DPR));
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = Math.ceil(size * scale);
  const context = sprite.getContext('2d');
  context.setTransform(scale, 0, 0, scale, half * scale, half * scale);
  context.shadowColor = LANE_COLORS[lane];
  context.shadowBlur = 16;
  const gradient = context.createRadialGradient(0, -radius * 0.3, radius * 0.1, 0, 0, radius * 1.15);
  gradient.addColorStop(0, LANE_LIGHT[lane]);
  gradient.addColorStop(1, LANE_COLORS[lane]);
  context.fillStyle = gradient;
  drawNoteShape(lane, radius, context);
  lane === 2 ? context.fill('evenodd') : context.fill();
  if (long){
    context.globalAlpha = 0.5;
    context.strokeStyle = LANE_LIGHT[lane]; context.lineWidth = 1;
    context.beginPath(); context.arc(0, 0, radius * 1.5, 0, Math.PI * 2); context.stroke();
  }
  const result = { image:sprite, half, size:sprite.width / scale };
  noteSpriteCache.set(key, result);
  return result;
}

/* ============================================================
   粒子与文字
   ============================================================ */
function burst(x, y, lane, n){
  const particleLimit = LOW_MEMORY ? 54 : 120;
  n = Math.min(n, Math.max(0, particleLimit - G.particles.length));
  for (let i = 0; i < n; i++){
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const sp = 60 + Math.random() * 150;
    G.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 6,
      life: 1, decay: 1.1 + Math.random() * 0.7,
      color: Math.random() < 0.35 ? '#E8A33D' : LANE_COLORS[lane],
      light: LANE_LIGHT[lane],
      r: 3.5 + Math.random() * 4.5,
      kind: Math.random() < 0.5 ? 'petal' : 'spark',
    });
  }
}
function popup(lane, text, color){
  G.popups.push({ x: laneX[lane], y: judgeY - 46, text, color, life: 1 });
}

/* 背景浮尘（常时氛围） */
function initDust(){
  G.dust = [];
  for (let i = 0; i < (LOW_MEMORY ? 18 : 36); i++) G.dust.push({
    x: Math.random() * W, y: Math.random() * H,
    r: 0.6 + Math.random() * 1.6,
    vy: 6 + Math.random() * 14, sway: Math.random() * Math.PI * 2,
    a: 0.04 + Math.random() * 0.12,
  });
}
initDust();

/* ============================================================
   调度器：把谱面事件排进 WebAudio 时钟
   ============================================================ */
function buildEvents(song){
  const evs = [];
  const spbSec = 60 / effectiveBpm(song);
  // 前奏更鼓
  for (let i = 0; i < G.countIn; i++)
    evs.push({ t: G.startTime + i * spbSec, type: 'drum', accent: i === 0 ? 1 : 0.5 });
  // 旋律；同拍双音预先标记复音数，使埙等持续音能对每个声部等功率衰减。
  const noteEvents = G.notes.map(n => ({
    t:n.t, type:'note', lane:n.lane, freq:n.freq,
    duration:n.duration, long:!!n.long, polyphony:1
  }));
  const chordSizes = {};
  noteEvents.forEach(event => {
    const key = event.t.toFixed(4);
    chordSizes[key] = (chordSizes[key] || 0) + 1;
  });
  noteEvents.forEach(event => { event.polyphony = chordSizes[event.t.toFixed(4)]; });
  evs.push(...noteEvents);
  // 鼓与铃
  const lastStep = Math.max(...song.chart.map(n => n[0]));
  const totalBeats = G.countIn + Math.ceil((lastStep + song.spb * 4) / song.spb);
  for (let b = G.countIn; b <= totalBeats; b++){
    const t = G.startTime + b * spbSec;
    if (song.drums !== 'soft' || b % 2 === 0)
      evs.push({ t, type: 'drum', accent: b % 4 === 0 ? 0.9 : 0.42 });
    if (song.drums === 'fast') evs.push({ t: t + spbSec / 2, type: 'bell' });
    else if (song.drums === 'mid' && b % 2 === 1) evs.push({ t: t + spbSec / 2, type: 'bell', g: 0.04 });
  }
  evs.sort((a, b) => a.t - b.t);
  G.lastEventT = evs.length
    ? Math.max.apply(null, evs.map(event => event.t + (event.type === 'note' ? event.duration : 0)))
    : G.startTime;
  return evs;
}

/* 曲中解锁音频后切换到音频时钟：平移全部事件时间，保证谱面对齐不变 */
function adoptAudioClock(){
  if (G.useAudioClock || G.state !== 'play' || !Audio2.ctx || Audio2.ctx.state !== 'running') return;
  const perfNow = (performance.now() - G.perfT0) / 1000;
  const delta = Audio2.ctx.currentTime + 0.03 - perfNow;
  G.startTime += delta;
  G.events.forEach(e => e.t += delta);
  G.notes.forEach(n => n.t += delta);
  G.lastEventT += delta;
  G.useAudioClock = true;
  if (!isWindVoice(G.voice)) Audio2.startDrone(196.0);
}

function schedulerTick(){
  if (G.state !== 'play') return;
  adoptAudioClock();
  const ahead = songNow() + 0.18;
  while (G.useAudioClock && G.evPtr < G.events.length && G.events[G.evPtr].t < ahead){
    const e = G.events[G.evPtr++];
    if (e.type === 'note') Audio2.playNote(G.voice || G.song.voice, e.t, e.freq, 0.5, e.duration, e.polyphony);
    else if (e.type === 'drum') Audio2.drum(e.t, e.accent);
    else if (e.type === 'bell') Audio2.bell(e.t, e.g || 0.06);
  }
  // 曲终判定
  if (!G.ended && songNow() > G.lastEventT + 2.2){
    G.ended = true;
    clearInterval(G.schedTimer);
    finishSong();
  }
}

/* ============================================================
   判定
   ============================================================ */
function hitLane(lane){
  if (G.state !== 'play') return;
  G.laneFlash[lane] = 1;
  G.ripple = Math.min(1, G.ripple + 0.5);
  const now = songNow();
  let best = null, bestDt = Infinity;
  for (const n of G.notes){
    if (n.lane !== lane || n.judged) continue;
    const dt = now - n.t;
    if (dt < -WIN_GOOD) break;          // 后面的更远（按时间有序）
    if (Math.abs(dt) < Math.abs(bestDt)){ best = n; bestDt = dt; }
  }
  if (!best || Math.abs(bestDt) > WIN_GOOD) return; // 空挥不罚
  best.judged = true; best.hit = true;
  const perfect = Math.abs(bestDt) <= WIN_PERFECT;
  if (perfect){ G.nP++; if (G.mode === 'challenge') G.score += 300; popup(lane, '妙', '#E8A33D'); }
  else { G.nG++; if (G.mode === 'challenge') G.score += 120; popup(lane, '善', '#4E9F7A'); }
  G.combo++;
  G.maxCombo = Math.max(G.maxCombo, G.combo);
  if (G.mode === 'challenge') G.score += Math.min(60, Math.floor(G.combo / 8) * 6);
  G.comboScale = 1.28;
  burst(laneX[lane], judgeY, lane, perfect ? 16 : 8);
  updateHUD();
}

function missNote(n){
  n.judged = true;
  G.nM++; G.combo = 0;
  G.lastMiss = songNow();
  popup(n.lane, '失', '#C8402A');
  updateHUD();
}

/* ============================================================
   HUD & 飞天
   ============================================================ */
const el = (id) => document.getElementById(id);
const dancer = el('dancer');
const dancerImage = el('dancer-img');
dancerImage.addEventListener('error', () => {
  const fallback = dancerImage.dataset.fallback;
  if (fallback && dancerImage.getAttribute('src') !== fallback) dancerImage.src = fallback;
});

function updateHUD(){
  el('hud-score-label').textContent = 'SCORE';
  el('hud-score').textContent = G.score;
  const c = el('hud-combo');
  el('combo-num').textContent = G.combo;
  c.classList.toggle('show', G.combo >= 2);
}

/* ============================================================
   渲染主循环
   ============================================================ */
let lastFrame = performance.now();
let lastDancerFilterEnergy = -1;
function frame(now){
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  ctx2d.clearRect(0, 0, W, H);
  const t = songNow();
  const playing = G.state === 'play';

  /* ---- 浮尘 ---- */
  ctx2d.save();
  for (const d of G.dust){
    d.y -= d.vy * dt; d.sway += dt * 0.7;
    if (d.y < -8){ d.y = H + 8; d.x = Math.random() * W; }
    ctx2d.globalAlpha = d.a;
    ctx2d.fillStyle = '#E8A33D';
    ctx2d.beginPath();
    ctx2d.arc(d.x + Math.sin(d.sway) * 14, d.y, d.r, 0, Math.PI * 2);
    ctx2d.fill();
  }
  ctx2d.restore();

  if (playing || G.state === 'result'){
    /* ---- 轨道 ---- */
    if (playing){
    const fieldL = laneX[0] - laneW / 2, fieldR = laneX[3] + laneW / 2;
    ctx2d.save();
    // 轨道底色
    const grd = ctx2d.createLinearGradient(0, topY, 0, judgeY);
    grd.addColorStop(0, 'rgba(12,8,5,0)');
    grd.addColorStop(1, 'rgba(12,8,5,0.42)');
    ctx2d.fillStyle = grd;
    ctx2d.fillRect(fieldL, topY, fieldR - fieldL, judgeY - topY);
    // 边线与分隔
    ctx2d.strokeStyle = 'rgba(232,163,61,0.20)';
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(fieldL, topY); ctx2d.lineTo(fieldL, judgeY);
    ctx2d.moveTo(fieldR, topY); ctx2d.lineTo(fieldR, judgeY);
    ctx2d.stroke();
    ctx2d.strokeStyle = 'rgba(242,231,206,0.06)';
    for (let i = 1; i < 4; i++){
      ctx2d.beginPath();
      ctx2d.moveTo(fieldL + laneW * i, topY);
      ctx2d.lineTo(fieldL + laneW * i, judgeY);
      ctx2d.stroke();
    }

    /* ---- 判定弦 ---- */
    G.ripple *= Math.pow(0.02, dt);
    ctx2d.strokeStyle = 'rgba(232,163,61,0.72)';
    ctx2d.lineWidth = 1.6;
    ctx2d.shadowColor = 'rgba(232,163,61,0.8)';
    ctx2d.shadowBlur = 10 + G.ripple * 26;
    ctx2d.beginPath();
    for (let x = fieldL; x <= fieldR; x += 6){
      const y = judgeY + Math.sin(x * 0.05 + now * 0.012) * (1.2 + G.ripple * 5);
      x === fieldL ? ctx2d.moveTo(x, y) : ctx2d.lineTo(x, y);
    }
    ctx2d.stroke();
    ctx2d.restore();

    /* ---- 莲座与键位 ---- */
    for (let i = 0; i < 4; i++){
      G.laneFlash[i] *= Math.pow(0.001, dt);
      const flash = G.laneFlash[i];
      ctx2d.save();
      ctx2d.translate(laneX[i], judgeY);
      ctx2d.globalAlpha = 0.35 + flash * 0.65;
      ctx2d.shadowColor = LANE_COLORS[i];
      ctx2d.shadowBlur = flash * 30;
      ctx2d.strokeStyle = LANE_COLORS[i];
      ctx2d.lineWidth = 1.4;
      ctx2d.beginPath(); ctx2d.ellipse(0, 0, laneW * 0.30, 9, 0, 0, Math.PI * 2); ctx2d.stroke();
      ctx2d.globalAlpha = 0.75;
      ctx2d.fillStyle = '#F2E7CE';
      ctx2d.font = '13px ui-monospace, monospace';
      ctx2d.textAlign = 'center'; ctx2d.textBaseline = 'middle';
      ctx2d.fillText(LANE_KEYS[i], 0, 30);
      ctx2d.restore();
    }
    } /* end playing-only lanes */

    /* ---- 音符 ---- */
    if (playing){
      const travel = G.song.travel;
      for (const n of G.notes){
        if (n.judged && t - n.t > 0.3) continue;
        const prog = 1 - (n.t - t) / travel;   // 0→1 落到弦上
        if (prog < -0.05) continue;
        let y, alpha = 1;
        if (!n.judged){
          y = topY + (judgeY - topY) * prog;
          if (prog > 1){ // 过线未击 → 失
            if (t - n.t > WIN_GOOD){ missNote(n); continue; }
          }
        } else { // 已击中：消散
          y = judgeY; alpha = Math.max(0, 1 - (t - n.t) / 0.28);
        }
        const sway = Math.sin(prog * 5.2 + n.lane * 1.7) * 7 * (1 - prog * 0.4);
        const x = laneX[n.lane] + sway;
        ctx2d.save();
        ctx2d.translate(x, y);
        ctx2d.rotate(sway * 0.02);
        ctx2d.globalAlpha = alpha * Math.min(1, prog * 4 + 0.25);
        const sprite = getNoteSprite(n.lane, n.long);
        ctx2d.drawImage(sprite.image, -sprite.half, -sprite.half, sprite.size, sprite.size);
        ctx2d.restore();
      }
    }

    /* ---- 粒子 ---- */
    for (let i = G.particles.length - 1; i >= 0; i--){
      const p = G.particles[i];
      p.life -= p.decay * dt;
      if (p.life <= 0){ G.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 210 * dt; p.vx *= 0.985;
      p.rot += p.vr * dt;
      ctx2d.save();
      ctx2d.translate(p.x, p.y);
      ctx2d.rotate(p.rot);
      ctx2d.globalAlpha = Math.min(1, p.life * 1.4);
      if (p.kind === 'petal'){
        ctx2d.fillStyle = p.color;
        ctx2d.beginPath();
        ctx2d.ellipse(0, 0, p.r, p.r * 0.45, 0, 0, Math.PI * 2);
        ctx2d.fill();
      } else {
        ctx2d.fillStyle = p.light;
        ctx2d.shadowColor = p.color; ctx2d.shadowBlur = 8;
        ctx2d.beginPath(); ctx2d.arc(0, 0, p.r * 0.32, 0, Math.PI * 2); ctx2d.fill();
      }
      ctx2d.restore();
    }

    /* ---- 判定文字 ---- */
    for (let i = G.popups.length - 1; i >= 0; i--){
      const p = G.popups[i];
      p.life -= dt * 1.7;
      if (p.life <= 0){ G.popups.splice(i, 1); continue; }
      ctx2d.save();
      ctx2d.globalAlpha = Math.min(1, p.life * 2);
      ctx2d.fillStyle = p.color;
      ctx2d.shadowColor = p.color; ctx2d.shadowBlur = 14;
      ctx2d.font = `${26 + (1 - p.life) * 6}px "Kaiti SC","STKaiti","KaiTi",serif`;
      ctx2d.textAlign = 'center'; ctx2d.textBaseline = 'middle';
      ctx2d.fillText(p.text, p.x, p.y - (1 - p.life) * 34);
      ctx2d.restore();
    }
  }

  /* ---- 飞天舞动 ---- */
  if (playing){
    const target = Math.min(1, G.combo / 36) * (t - G.lastMiss < 1.2 ? 0.25 : 1);
    G.energy += (target - G.energy) * Math.min(1, dt * 3);
  } else {
    G.energy += ((G.state === 'title' ? 0.25 : 0.12) - G.energy) * dt;
  }
  const e = G.energy;
  const sway = Math.sin(now * 0.0016) * (2.5 + e * 5);
  const bob = Math.sin(now * 0.0011) * (6 + e * 8);
  G.comboScale += (1 - G.comboScale) * Math.min(1, dt * 8);
  const mobile = W <= 760;
  dancer.style.transform = mobile
    ? `translate(50%,-50%) rotate(${sway}deg) translateY(${bob}px) scale(${1 + e * 0.05})`
    : `translateY(-52%) rotate(${sway}deg) translateY(${bob}px) scale(${1 + e * 0.05})`;
  // Updating an image filter every frame forces unnecessary raster work on phones.
  if (Math.abs(e - lastDancerFilterEnergy) >= 0.04){
    dancer.style.filter = `brightness(${0.72 + e * 0.4}) saturate(${0.82 + e * 0.35})`;
    lastDancerFilterEnergy = e;
  }
  el('combo-num').style.transform = `scale(${G.comboScale})`;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ============================================================
   流程控制
   ============================================================ */
function showScreen(id){
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  if (id) el(id).classList.add('active');
  el('hud').classList.toggle('active', id === null);
  document.body.dataset.state = id === null ? 'play' : id.replace('screen-', '');
}

function setSongScene(song){
  const cave = caveForSong(song);
  const image = el('dancer-img');
  activeCaveId = cave.id;
  document.body.dataset.cave = cave.id;
  document.body.dataset.sceneVariant = String((song.bpm + song.name.length) % 3);
  if (image){
    image.src = cave.asset;
    image.dataset.fallback = 'assets/feitian.webp';
  }
}

let countdownTimer = null;
let songRun = 0;
function cancelSongCountdown(){
  songRun++;
  clearTimeout(countdownTimer);
  countdownTimer = null;
  el('song-countdown').hidden = true;
}
function startSong(idx){
  cancelSongCountdown();
  const run = songRun;
  clearInterval(G.schedTimer);
  Audio2.resetPlayback();
  idx = Math.max(0, Math.min(SONGS.length - 1, Number(idx) || 0));
  G.mode = 'challenge';
  G.songIndex = idx;
  G.song = SONGS[idx];
  tempoScale = G.mode === 'challenge' ? 1 : (tempoBySong[idx] || 1);
  G.voice = (typeof instSel !== 'undefined' && instSel !== 'orig') ? instSel : G.song.voice;
  G.state = 'countdown';
  G.notes = []; G.events = [];
  G.score = 0; G.combo = 0; G.maxCombo = 0;
  G.nP = 0; G.nG = 0; G.nM = 0;
  G.particles = []; G.popups = []; G.ended = false; G.evPtr = 0;
  Audio2.guqinVoicesUntil = [];
  Audio2.konghouVoicesUntil = [];
  Audio2.zhengVoicesUntil = [];
  Audio2.xunVoicesUntil = [];
  setSongScene(G.song);
  el('hud-song').textContent = G.song.name + (G.voice !== G.song.voice ? ' · ' + INST_NAME[G.voice] : '');
  setTempoPanel(false);
  renderTempoUI();
  updateHUD();
  showScreen(null);

  el('song-countdown').hidden = false;
  el('countdown-number').textContent = '3';
  clearTimeout(G.hintTimer);
  el('touch-hint').classList.remove('show');

  Audio2.init(); Audio2.resume();
  const actx = Audio2.ctx;
  const begin = () => {
    if (run !== songRun || G.state !== 'countdown') return;
    G.startTime = 0;
    G.useAudioClock = !!actx && actx.state === 'running';
    // 轨道与音高分离：lane 管操作，freq 管旋律。
    G.notes = G.song.chart.map((n, i) => ({
      t: noteT(n[0]), lane: n[1], freq: melodyFrequency(G.song, n, i),
      duration: deriveNoteDuration(G.song, G.song.chart, i),
      long: n[2] === 'long', judged: false, hit: false,
    })).sort((a, b) => a.t - b.t);
    /* 预渲染本曲音色的拨弦缓冲，避免曲中现场合成造成卡顿 */
    const PW = {
      pipa:    [[1, 0.9962]],
      ruan:    [[1, 0.9972], [0.5, 0.9965]],
    }[G.voice];
    if (PW && actx){
      const preloadFreqs = [];
      G.notes.forEach(note => {
        if (preloadFreqs.indexOf(note.freq) < 0) preloadFreqs.push(note.freq);
      });
      preloadFreqs.forEach(f => PW.forEach(([m, d]) => Audio2.ksBuffer(f * m, d)));
    }
    if (actx && ['guqin','konghou','zheng'].indexOf(G.voice) >= 0){
      const bufferedFreqs = [];
      const damping = { guqin:0.9978, konghou:0.9983, zheng:0.9975 }[G.voice];
      G.notes.forEach(note => {
        if (bufferedFreqs.indexOf(note.freq) < 0) bufferedFreqs.push(note.freq);
      });
      bufferedFreqs.forEach(freq => Audio2.ksBuffer(fitVoiceFrequency(G.voice, freq), damping, LOW_MEMORY ? 3.4 : 4.7, G.voice));
    }
    let remaining = 3;
    const tick = () => {
      if (run !== songRun || G.state !== 'countdown') return;
      if (--remaining > 0){
        el('countdown-number').textContent = String(remaining);
        countdownTimer = setTimeout(tick, 1000);
        return;
      }
      countdownTimer = null;
      el('song-countdown').hidden = true;
      G.useAudioClock = !!actx && actx.state === 'running';
      G.perfT0 = performance.now();
      G.startTime = (G.useAudioClock && actx ? actx.currentTime : 0) + 0.35;
      // Prepared notes used a zero origin. Shift them with the fresh music clock.
      G.notes.forEach(note => { note.t += G.startTime; });
      G.events = buildEvents(G.song);
      G.state = 'play';
      if (G.useAudioClock && !isWindVoice(G.voice)) Audio2.startDrone(196.0);
      /* 触屏引导：开局提示一次 */
      const th = el('touch-hint');
      clearTimeout(G.hintTimer);
      th.classList.remove('show');
      if (window.matchMedia && matchMedia('(pointer: coarse)').matches){
        th.classList.add('show');
        G.hintTimer = setTimeout(() => th.classList.remove('show'), 4200);
      }

      G.schedTimer = setInterval(schedulerTick, 28);
    };
    countdownTimer = setTimeout(tick, 1000);
  };
  /* iOS Safari 的 resume() 是异步的：等上下文真正 running 再开局，
     最多等 0.5 秒，超时则以无声备用时钟运行（保证可玩）。
     没有用户手势时（如自动化测试）不碰 resume()，
     避免留下永不兑现的挂起 Promise 污染后续手势内的恢复调用 */
  if (!actx) begin();
  else if (actx.state === 'running') begin();
  else if (navigator.userActivation && !navigator.userActivation.isActive) begin();
  else {
    Promise.race([
      actx.resume(),
      new Promise(r => setTimeout(r, 500)),
    ]).then(begin, begin);
  }
}

function finishSong(){
  G.state = 'result';
  setTempoPanel(false);
  Audio2.stopDrone();
  const total = G.nP + G.nG + G.nM;
  const acc = total ? (G.nP + G.nG * 0.5) / total : 0;
  let seal, flavor;
  if (acc >= 0.96){ seal = '仙乐'; flavor = '仙乐天成 · 飞天为之回眸'; }
  else if (acc >= 0.88){ seal = '妙音'; flavor = '妙音绕梁 · 壁上飘带轻扬'; }
  else if (acc >= 0.75){ seal = '知音'; flavor = '知音在堂 · 古谱初见天日'; }
  else { seal = '初闻'; flavor = '初闻其声 · 千年等一次练习'; }
  el('seal-text').textContent = seal;
  el('result-flavor').textContent = flavor;
  el('st-perfect').textContent = G.nP;
  el('st-good').textContent = G.nG;
  el('st-miss').textContent = G.nM;
  el('st-maxcombo').textContent = G.maxCombo;
  el('st-score-label').textContent = '得分';
  el('st-score').textContent = G.score;
  el('st-acc').textContent = (acc * 100).toFixed(1) + '%';
  if (G.mode === 'challenge') saveChallengeRecord(G.songIndex, G.score, acc);
  showScreen('screen-result');
  const sealEl = el('seal');
  sealEl.classList.remove('stamp');
  void sealEl.offsetWidth;
  sealEl.classList.add('stamp');
}

/* ============================================================
   输入与界面事件
   ============================================================ */
function quitToSelect(){
  cancelSongCountdown();
  clearInterval(G.schedTimer);
  clearTimeout(G.hintTimer);
  el('touch-hint').classList.remove('show');
  Audio2.resetPlayback();
  G.notes = []; G.events = []; G.evPtr = 0;
  setTempoPanel(false);
  G.state = 'select';
  showScreen('screen-select');
  enterCave(caveForSong(G.song || SONGS[0]).id, false);
}

/* 小红书 WebView：只拦截游戏内容区域的横向误滑。
   不写入浏览器历史，让宿主顶部返回与系统返回正常退出游戏。 */
function protectHorizontalGestures(){
  document.documentElement.dataset.navigationLocked = 'gesture-only';
  let touchX = 0, touchY = 0;
  document.addEventListener('touchstart', ev => {
    if (!ev.touches || ev.touches.length !== 1) return;
    touchX = ev.touches[0].clientX; touchY = ev.touches[0].clientY;
  }, { passive: true, capture: true });
  document.addEventListener('touchmove', ev => {
    if (!ev.touches || ev.touches.length !== 1) return;
    const dx = ev.touches[0].clientX - touchX;
    const dy = ev.touches[0].clientY - touchY;
    if (ev.target && ev.target.closest && ev.target.closest('.cave-card-rail')) return;
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) && ev.cancelable) ev.preventDefault();
  }, { passive: false, capture: true });
}
protectHorizontalGestures();

window.addEventListener('keydown', (ev) => {
  if (ev.repeat) return;
  if (ev.code in KEY_MAP){ hitLane(KEY_MAP[ev.code]); return; }
  if (ev.code === 'Enter' || ev.code === 'Space'){
    if (G.state === 'title') el('btn-enter').click();
    else if (G.state === 'result') el('btn-retry').click();
  }
});

canvas.addEventListener('pointerdown', (ev) => {
  if (G.state !== 'play') return;
  Audio2.resume(); // iOS 被中断后点按即恢复
  const fieldL = laneX[0] - laneW / 2;
  const lane = Math.max(0, Math.min(3, Math.floor((ev.clientX - fieldL) / laneW)));
  hitLane(lane);
});

/* pointerdown 不产生用户激活，音频恢复要挂在 click / touchend / keydown 上 */
['click', 'touchend', 'keydown'].forEach(t =>
  document.addEventListener(t, () => Audio2.resume(), true));

el('btn-enter').addEventListener('click', () => {
  Audio2.init(); Audio2.resume();
  /* iOS 音频解锁：在手势内播放一段 1 采样静音 */
  try { if (Audio2.ctx) {
    const s = Audio2.ctx.createBufferSource();
    s.buffer = Audio2.ctx.createBuffer(1, 1, 22050);
    s.connect(Audio2.ctx.destination);
    s.start(0);
  }} catch (err) {}
  G.state = 'select';
  showScreen('screen-select');
  enterCave('112', false);
});
el('btn-back-caves').addEventListener('click', () => {
  G.state = 'title';
  showScreen('screen-title');
});
/* 音色选择：原谱配器或任选一种乐器，点按即试听 */
const INSTRUMENTS = [
  ['pipa', '琵琶'], ['guqin', '古琴'], ['ruan', '阮咸'], ['konghou', '箜篌'],
  ['zheng', '筝'], ['dizi', '横笛'],
];
const INST_NAME = {};
INSTRUMENTS.forEach(pair => { INST_NAME[pair[0]] = pair[1]; });
let instSel = 'pipa';
function previewInst(voice){
  Audio2.init(); Audio2.resume();
  if (!Audio2.ctx) return;
  const t0 = Audio2.ctx.currentTime + 0.1;
  const scale = [392, 440, 523.25, 587.33, 659.25]; // 五声上行 + 长音收尾
  scale.forEach((f, i) => Audio2.playNote(voice, t0 + i * 0.21, f, 0.5, false));
  Audio2.playNote(voice, t0 + scale.length * 0.21 + 0.06, 783.99, 0.5, true);
}
(function renderInstRow(){
  const row = el('inst-row');
  if (!row) return;
  row.innerHTML = INSTRUMENTS.map(([id, name]) =>
    `<button class="inst-chip${id === instSel ? ' on' : ''}" data-inst="${id}">${name}</button>`).join('');
  row.querySelectorAll('.inst-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      instSel = btn.dataset.inst;
      row.querySelectorAll('.inst-chip').forEach(b => b.classList.toggle('on', b === btn));
      if (instSel !== 'orig') previewInst(instSel);
    });
  });
})();
/* 洞窟地图：按曲目默认 BPM 分区，所有曲目始终开放。 */
function songNumber(value){
  if (value < 10) return '00' + value;
  if (value < 100) return '0' + value;
  return String(value);
}
function caveSongIndexes(cave){
  const indexes = [];
  SONGS.forEach((song, index) => {
    if (song.bpm >= cave.min && song.bpm <= cave.max) indexes.push(index);
  });
  indexes.sort((a, b) => SONGS[a].bpm - SONGS[b].bpm || a - b);
  return indexes;
}
function recordLabel(songIndex){
  const record = localProgress.records[SONGS[songIndex].recordId];
  return record ? '最佳 ' + record.bestScore : '尚未挑战';
}
function caveById(id){
  for (let i = 0; i < CAVES.length; i++) if (CAVES[i].id === String(id)) return CAVES[i];
  return CAVES[0];
}
function setActiveCave(id, resetScroll = true){
  const cave = caveById(id);
  activeCaveId = cave.id;
  document.querySelectorAll('.cave-card').forEach(card => {
    const active = card.dataset.cave === cave.id;
    card.classList.toggle('current', active);
    card.setAttribute('aria-current', active ? 'true' : 'false');
  });
  document.querySelectorAll('.cave-section').forEach(section => {
    const active = section.dataset.cave === cave.id;
    section.classList.toggle('active', active);
    section.setAttribute('aria-hidden', active ? 'false' : 'true');
  });
  const title = el('detail-title');
  if (title) title.textContent = cave.name.split('').join(' ');
  const list = document.querySelector('.song-list');
  if (resetScroll && list) list.scrollTop = 0;
}
function enterCave(id, resetScroll = true){
  selectLevel = 'detail';
  setActiveCave(id, resetScroll);
  const overview = el('cave-overview');
  const detail = el('cave-detail');
  if (overview){ overview.classList.remove('active'); overview.setAttribute('aria-hidden', 'true'); }
  if (detail){ detail.classList.add('active'); detail.setAttribute('aria-hidden', 'false'); }
}
function renderCaveMap(){
  const list = document.querySelector('.song-list');
  if (!list) return;
  list.innerHTML = CAVES.map(cave => {
    const indexes = caveSongIndexes(cave);
    const nodes = indexes.map(songIndex => {
      const song = SONGS[songIndex];
      return `
        <button class="song-item map-node" data-song="${songIndex}" data-bpm="${song.bpm}" aria-label="${song.name}，${song.bpm} BPM">
          <span class="song-index">${songNumber(songIndex + 1)}</span>
          <span class="song-body">
            <span class="song-name">${song.name}</span>
            <span class="song-desc">${song.desc}</span>
            <em class="song-inst">${song.inst} · ${song.dance}</em>
          </span>
          <span class="song-meta">
            <em class="stars">${'✦'.repeat(song.diff)}<i>${'✦'.repeat(3 - song.diff)}</i></em>
            <span class="bpm">${song.bpm} BPM</span>
            <span class="record-score">${recordLabel(songIndex)}</span>
          </span>
        </button>`;
    }).join('');
    return `
      <section class="cave-section" data-cave="${cave.id}" style="--cave-color:${cave.color};--cave-glow:${cave.glow}">
        <div class="cave-route">${nodes}</div>
      </section>`;
  }).join('');
  list.querySelectorAll('.song-item').forEach(btn => {
    btn.addEventListener('click', () => startSong(+btn.dataset.song));
  });
  setActiveCave(activeCaveId, false);
}
function saveChallengeRecord(songIndex, score, accuracy){
  const previous = localProgress.records[SONGS[songIndex].recordId] || { bestScore:0, bestAccuracy:0, plays:0 };
  localProgress.records[SONGS[songIndex].recordId] = {
    bestScore: Math.max(previous.bestScore, score),
    bestAccuracy: Math.max(previous.bestAccuracy, accuracy),
    plays: previous.plays + 1
  };
  localProgress.mode = 'challenge';
  saveLocalProgress();
  renderCaveMap();
}
renderCaveMap();
enterCave('112', false);
let tempoPanelTimer = null;
function setTempoPanel(show){
  const panel = el('tempo-panel');
  const trigger = el('hud-tempo');
  if (!panel || !trigger) return;
  clearTimeout(tempoPanelTimer);
  panel.classList.toggle('show', !!show);
  panel.setAttribute('aria-hidden', show ? 'false' : 'true');
  trigger.setAttribute('aria-expanded', show ? 'true' : 'false');
  if (show) tempoPanelTimer = setTimeout(() => setTempoPanel(false), 4500);
}
el('hud-tempo').addEventListener('click', () => {
  if (G.mode === 'challenge'){
    setTempoPanel(false);
    el('hud-tempo').classList.remove('locked-pulse');
    void el('hud-tempo').offsetWidth;
    el('hud-tempo').classList.add('locked-pulse');
    return;
  }
  setTempoPanel(!el('tempo-panel').classList.contains('show'));
});
el('tempo-down').addEventListener('click', () => {
  if (G.mode === 'challenge') return;
  setTempoScale(tempoScale - 0.05);
  setTempoPanel(true);
});
el('tempo-up').addEventListener('click', () => {
  if (G.mode === 'challenge') return;
  setTempoScale(tempoScale + 0.05);
  setTempoPanel(true);
});
el('btn-retry').addEventListener('click', () => startSong(G.songIndex));
el('btn-next-song').addEventListener('click', () => startSong(nextSongIndex(G.songIndex)));
el('btn-quit').addEventListener('click', quitToSelect);
el('btn-toselect').addEventListener('click', () => {
  G.state = 'select';
  showScreen('screen-select');
  enterCave(caveForSong(G.song || SONGS[0]).id, false);
});

/* 藻井花瓣（程序化纹样） */
(function paintZaojing(){
  const g = document.getElementById('petals');
  if (!g) return;
  let s = '';
  for (let i = 0; i < 12; i++){
    const a = i * 30;
    s += `<ellipse cx="200" cy="120" rx="14" ry="46" transform="rotate(${a} 200 200)"/>`;
  }
  s += '<circle cx="200" cy="200" r="34"/>';
  g.innerHTML = s;
})();

/* 页面隐藏时暂停音频时钟（currentTime 随之冻结，天然对齐） */
document.addEventListener('visibilitychange', () => {
  if (!Audio2.ctx) return;
  if (document.hidden) Audio2.ctx.suspend();
  else if (G.state === 'play') Audio2.ctx.resume();
});

/* 自动化冒烟测试：?auto=N 自动游玩第 N 首（不影响正常使用） */
(function(){
  const m = location.search.match(/auto=(\d+)/);
  if (!m) return;
  setTimeout(() => {
      startSong(+m[1]);
      const iv = setInterval(() => {
        if (G.state !== 'play'){ clearInterval(iv); document.title = 'SMOKE_DONE'; return; }
        const now = songNow();
        for (const n of G.notes){
          if (!n.judged && Math.abs(now - n.t) < 0.02) hitLane(n.lane);
        }
      }, 16);
  }, 900);
})();
