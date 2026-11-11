'use strict';

const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');

const PAGE_URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

async function openPage(browser, initScript, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  if (initScript) await page.addInitScript(initScript);
  await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
  return { context, page, errors };
}

async function chooseCave(page, id = '257') {
  await page.locator(`.cave-card:not(.cave-card-clone)[data-cave="${id}"]`).click();
  await page.locator('#cave-detail.active').waitFor();
}

async function testCatalogAndGuqin(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.equal(await page.locator('.song-item').count(), 100, '曲库应扩展为 100 首曲目');
  assert.equal(await page.locator('.inst-chip[data-inst="guqin"]').count(), 1, '缺少古琴音色');
  assert.deepEqual(errors, [], `页面脚本异常: ${errors.join('; ')}`);
  await context.close();
}

async function testLegacyWebviewWithoutFromEntries(browser) {
  const { context, page, errors } = await openPage(browser, 'Object.fromEntries = undefined;');
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.equal(await page.locator('.song-item').count(), 100, '旧 WebView 下 100 首曲库未完整渲染');
  assert.deepEqual(errors, [], `旧 WebView 兼容异常: ${errors.join('; ')}`);
  await context.close();
}

async function testCaveMapGroupsSongsByDefaultBpm(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.equal(await page.locator('.cave-card:not(.cave-card-clone)').count(), 5, '第一层应提供五张横向大洞窟卡');
  assert.deepEqual(await page.locator('.cave-card:not(.cave-card-clone)').evaluateAll(nodes => nodes.map(node => node.dataset.cave)), ['257','285','220','112','156'], '洞窟应使用核实过的真实编号');
  assert.ok(await page.locator('#cave-overview').evaluate(el => el.classList.contains('active')), '入窟后应先看到选洞窟页');
  assert.ok(await page.locator('#cave-detail').evaluate(el => !el.classList.contains('active')), '未选洞窟前不应展示模式、乐器和曲目');
  assert.equal(await page.locator('#cave-overview .latin-tag').count(), 0, '五窟总览顶部不应再出现英文');
  assert.equal(await page.locator('.cave-card:not(.cave-card-clone) .cave-card-copy').count(), 5, '每张洞窟卡都应直接展示介绍文案');
  assert.equal(await page.locator('.cave-card:not(.cave-card-clone) .cave-card-footer').count(), 5, 'BPM 与进入按钮应并列放在卡片底栏');
  const cardVisual = await page.locator('.cave-card:not(.cave-card-clone)').first().evaluate(card => {
    const fact = card.querySelector('.cave-card-copy');
    const fiction = card.querySelector('.cave-card-fiction');
    const art = card.querySelector('.cave-card-art');
    const picture = card.querySelector('.cave-card-picture');
    const factStyle = getComputedStyle(fact);
    const fictionStyle = getComputedStyle(fiction);
    const artRect = art.getBoundingClientRect();
    const pictureRect = picture.getBoundingClientRect();
    return {
      height: card.getBoundingClientRect().height,
      backgroundSize: getComputedStyle(picture).backgroundSize,
      imageInsideFrame: pictureRect.left >= artRect.left && pictureRect.top >= artRect.top && pictureRect.right <= artRect.right && pictureRect.bottom <= artRect.bottom,
      artRect: { left:artRect.left, top:artRect.top, right:artRect.right, bottom:artRect.bottom, width:artRect.width, height:artRect.height },
      pictureRect: { left:pictureRect.left, top:pictureRect.top, right:pictureRect.right, bottom:pictureRect.bottom, width:pictureRect.width, height:pictureRect.height },
      sameFontSize: factStyle.fontSize === fictionStyle.fontSize,
      sameColor: factStyle.color === fictionStyle.color,
      sameLineHeight: factStyle.lineHeight === fictionStyle.lineHeight
    };
  });
  assert.ok(cardVisual.height >= 480, `洞窟卡片应增高以完整展示插画: ${JSON.stringify(cardVisual)}`);
  assert.equal(cardVisual.backgroundSize, 'contain', '洞窟插画必须等比完整显示，不得裁切');
  assert.ok(cardVisual.imageInsideFrame, `洞窟插画应完整位于画框内: ${JSON.stringify(cardVisual)}`);
  assert.ok(cardVisual.sameFontSize && cardVisual.sameColor && cardVisual.sameLineHeight, '两行白色故事文案应使用相同样式');
  assert.equal(await page.locator('.cave-section').count(), 5, '洞窟详情应保留五个 BPM 难度分区');
  const caves = await page.locator('.cave-section').evaluateAll(sections => sections.map(section => ({
    count: section.querySelectorAll('.song-item').length,
    bpms: Array.from(section.querySelectorAll('.song-item')).map(node => Number(node.dataset.bpm)),
  })));
  caves.forEach((cave, index) => {
    assert.equal(cave.count, 20, `第 ${index + 1} 窟应恰好包含 20 首曲目`);
    assert.deepEqual(cave.bpms, cave.bpms.slice().sort((a, b) => a - b), `第 ${index + 1} 窟未按默认 BPM 排序`);
  });
  assert.equal(await page.locator('.song-item[disabled]').count(), 0, '全开放模式不应锁定任何曲目');
  await page.locator('.cave-card:not(.cave-card-clone)[data-cave="257"]').click();
  assert.ok(await page.locator('#cave-detail').evaluate(el => el.classList.contains('active')), '点击洞窟卡后应进入第二层详情页');
  assert.equal(await page.locator('.cave-section.active').getAttribute('data-cave'), '257', '点击的洞窟应成为详情页当前洞窟');
  assert.equal(await page.locator('.cave-section.active .cave-head').count(), 0, '二级选曲页不应重复显示洞窟插画和介绍');
  assert.equal(await page.locator('#detail-kicker').count(), 0, '二级选曲页不应再显示顶部朝代、洞窟和 BPM 小字');
  assert.equal(await page.locator('#mode-challenge').count(), 1, '进入洞窟后才能选择模式');
  assert.equal(await page.locator('.mode-btn small').count(), 2, '两个模式按钮应保留原有说明小字');
  assert.equal(await page.locator('#mode-note').count(), 0, '模式按钮下方不应再单独显示挑战模式说明');
  assert.equal(await page.locator('.inst-chip').count(), 9, '进入洞窟后才能选择乐器');
  const leftEdges = await page.locator('.cave-section.active .song-item').evaluateAll(nodes => nodes.slice(0, 8).map(node => node.getBoundingClientRect().left));
  assert.ok(Math.max.apply(null, leftEdges) - Math.min.apply(null, leftEdges) < 2, `窟内曲目必须统一左对齐: ${leftEdges}`);
  const paletteCount = await page.evaluate(() => eval('new Set(CAVES.map(cave => cave.color)).size'));
  assert.equal(paletteCount, 1, '五座洞窟应统一使用初光窟赭金配色');
  await page.locator('#btn-back-caves').click();
  await page.locator('.cave-card:not(.cave-card-clone)[data-cave="112"]').click();
  assert.equal(await page.locator('.cave-section.active').getAttribute('data-cave'), '112', '横向洞窟切换未生效');
  assert.deepEqual(errors, [], `洞窟地图异常: ${errors.join('; ')}`);
  await context.close();
}

async function testCaveCarouselLoopsInTravelDirection(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.equal(await page.locator('.cave-card:not(.cave-card-clone)').count(), 5, '轮播应保留五张真实洞窟卡');
  assert.equal(await page.locator('.cave-card-clone').count(), 2, '无缝循环应在轨道首尾各放一张镜像卡');

  for (let i = 0; i < 4; i++) {
    await page.locator('#cave-next').click();
    await page.waitForTimeout(460);
  }
  const beforeWrap = await page.locator('#cave-cards').evaluate(rail => rail.scrollLeft);
  await page.locator('#cave-next').click();
  await page.waitForTimeout(120);
  const duringWrap = await page.locator('#cave-cards').evaluate(rail => rail.scrollLeft);
  assert.ok(duringWrap > beforeWrap + 4, `末窟到首窟时仍应继续向左推进: ${JSON.stringify({ beforeWrap, duringWrap })}`);

  await page.waitForTimeout(520);
  const finalState = await page.locator('#cave-cards').evaluate(rail => {
    const realFirst = rail.querySelector('.cave-card:not(.cave-card-clone)[data-cave="257"]');
    const railCenter = rail.getBoundingClientRect().left + rail.clientWidth / 2;
    const cardRect = realFirst.getBoundingClientRect();
    return {
      active:document.querySelector('.cave-card:not(.cave-card-clone).current')?.dataset.cave,
      centerDelta:Math.abs((cardRect.left + cardRect.width / 2) - railCenter)
    };
  });
  assert.equal(finalState.active, '257', `循环后应落到真实第一窟: ${JSON.stringify(finalState)}`);
  assert.ok(finalState.centerDelta < 3, `镜像动画后应无感复位到真实第一窟: ${JSON.stringify(finalState)}`);
  assert.deepEqual(errors, [], `洞窟无缝循环出现脚本异常: ${errors.join('; ')}`);
  await context.close();
}

async function testSelectDetailBreathingRoom(browser) {
  const { context, page, errors } = await openPage(browser, null, { width:390, height:844 });
  await page.locator('#btn-enter').click();
  await chooseCave(page, '112');
  await page.waitForTimeout(500);
  const layout = await page.evaluate(() => {
    const title = document.querySelector('#detail-title').getBoundingClientRect();
    const mode = document.querySelector('.mode-switch').getBoundingClientRect();
    const instruments = document.querySelector('#inst-row').getBoundingClientRect();
    const list = document.querySelector('.song-list').getBoundingClientRect();
    const firstSong = document.querySelector('.cave-section.active .song-item').getBoundingClientRect();
    const routeStyle = getComputedStyle(document.querySelector('.cave-section.active .cave-route'));
    return {
      viewportWidth:innerWidth,
      title:{ top:title.top, bottom:title.bottom, left:title.left, right:title.right },
      modeGap:mode.top - title.bottom,
      instrumentGap:instruments.top - mode.bottom,
      songGap:firstSong.top - instruments.bottom,
      listHeight:list.height,
      routeGap:parseFloat(routeStyle.rowGap || routeStyle.gap || '0')
    };
  });
  assert.ok(layout.title.top >= 30, `洞窟标题应下移至小红书宿主按钮行: ${JSON.stringify(layout)}`);
  assert.ok(layout.title.left >= 48 && layout.viewportWidth - layout.title.right >= 48,
    `标题左右应避让宿主返回与分享按钮: ${JSON.stringify(layout)}`);
  assert.ok(layout.modeGap >= 12, `标题与模式按钮之间过于拥挤: ${JSON.stringify(layout)}`);
  assert.ok(layout.instrumentGap >= 9, `模式与乐器之间过于拥挤: ${JSON.stringify(layout)}`);
  assert.ok(layout.songGap >= 18, `乐器与曲目之间过于拥挤: ${JSON.stringify(layout)}`);
  assert.ok(layout.routeGap >= 9, `曲目卡之间应保留呼吸感: ${JSON.stringify(layout)}`);
  assert.ok(layout.listHeight >= 260, `增加间距后仍需保留足够的可滚动曲目区域: ${JSON.stringify(layout)}`);
  assert.deepEqual(errors, [], `选曲详情页间距调整出现脚本异常: ${errors.join('; ')}`);
  await context.close();
}

async function testChallengeAndAppreciationModes(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  await chooseCave(page);
  assert.equal(await page.locator('#mode-challenge').getAttribute('aria-pressed'), 'true', '默认应为挑战模式');
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.locator('#hud-tempo').dispatchEvent('click');
  assert.equal(await page.locator('#tempo-panel').evaluate(el => el.classList.contains('show')), false, '挑战模式不应允许打开 BPM 调速');
  assert.equal(await page.locator('#hud-tempo').getAttribute('aria-disabled'), 'true', '挑战模式 BPM 应明确标为锁定');
  await page.locator('#btn-quit').click();

  await page.locator('#mode-appreciate').click();
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.locator('#hud-score').textContent(), '赏玩', '赏玩模式 HUD 应明确显示不计分');
  await page.locator('#hud-tempo').click();
  assert.ok(await page.locator('#tempo-panel').evaluate(el => el.classList.contains('show')), '赏玩模式应允许打开 BPM 调速');
  await page.evaluate(() => eval('G.score = 8888; G.nP = 8; G.nG = 1; G.nM = 1; finishSong()'));
  assert.equal(await page.locator('#st-score').textContent(), '不计分', '赏玩结算不应显示分数');
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('dunhuang-cave-progress-v1')));
  assert.deepEqual(saved.records, {}, '赏玩模式不得写入挑战纪录');

  await page.locator('#btn-toselect').click();
  await page.locator('#mode-challenge').click();
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.evaluate(() => eval('G.score = 12345; G.nP = 10; G.nG = 0; G.nM = 0; G.maxCombo = 10; finishSong()'));
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('dunhuang-cave-progress-v1')));
  assert.equal(saved.records['0'].bestScore, 12345, '挑战最高分应保存到本地');
  assert.equal(saved.records['0'].bestAccuracy, 1, '挑战最高准度应保存到本地');
  assert.equal(saved.records['0'].plays, 1, '挑战完成次数应保存到本地');
  const expectedNext = await page.evaluate(() => eval('nextSongIndex(G.songIndex)'));
  await page.locator('#btn-next-song').click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.evaluate(() => eval('G.songIndex')), expectedNext, '结算页“下一首”应按洞窟曲序继续');
  await page.evaluate(() => eval('finishSong()'));

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-enter').click();
  await chooseCave(page);
  assert.equal(await page.locator('#mode-challenge').getAttribute('aria-pressed'), 'true', '挑战模式选择应在本地保留');
  assert.match(await page.locator('.song-item[data-song="0"] .record-score').textContent(), /12345/, '刷新后地图应恢复最佳成绩');
  assert.deepEqual(errors, [], `双模式或本地纪录异常: ${errors.join('; ')}`);
  await context.close();
}

async function testInstrumentAndCaveScene(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page, '112');
  await page.locator('.song-item[data-song="20"]').click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.locator('#technique-pad').count(), 0, '八连击技法互动应从演奏页完整移除');
  const scoreBefore = await page.evaluate(() => eval('G.score'));
  await page.keyboard.press('s');
  assert.equal(await page.evaluate(() => eval('G.score')), scoreBefore, 'S 键不应再触发额外技法得分');

  const firstScene = await page.locator('#dancer-img').getAttribute('src');
  await page.locator('#btn-quit').click();
  await page.locator('#btn-back-caves').click();
  await chooseCave(page, '257');
  await page.locator('.cave-section.active .song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const deerScene = await page.locator('#dancer-img').getAttribute('src');
  assert.notEqual(deerScene, firstScene, '不同洞窟应切换不同的敦煌角色或标志元素');
  assert.match(deerScene, /cave-257/, '第257窟应使用九色鹿场景素材');
  assert.deepEqual(errors, [], `乐器选择或洞窟场景异常: ${errors.join('; ')}`);
  await context.close();
}

async function testAudioUnavailableStaysPlayable(browser) {
  const { context, page, errors } = await openPage(
    browser,
    'window.AudioContext = undefined; window.webkitAudioContext = undefined;'
  );
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  await chooseCave(page);
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.deepEqual(errors, [], `无 WebAudio 时不应崩溃: ${errors.join('; ')}`);
  await context.close();
}

async function testBottomBackNavigation(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.ok(await page.locator('#btn-back-title').evaluate(el => el.classList.contains('btn-ghost')), '选曲返回按钮应恢复为页面底部按钮');
  await chooseCave(page);
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.ok(await page.locator('#btn-quit').evaluate(el => el.classList.contains('btn-quit')), '游玩返回按钮应恢复为底部按钮');
  const backBox = await page.locator('#btn-quit').boundingBox();
  const viewport = page.viewportSize();
  assert.ok(backBox && viewport && Math.abs(backBox.x + backBox.width / 2 - viewport.width / 2) < 2, '游玩返回按钮必须水平居中');
  assert.ok(backBox && viewport && backBox.y > viewport.height - 90, '游玩返回按钮必须位于页面底部');
  assert.ok(await page.locator('#btn-toselect').evaluate(el => el.classList.contains('btn-ghost')), '结算返回选曲应位于底部操作区');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.navigationLocked), 'gesture-only', '横向手势保护不得接管宿主返回');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overscrollBehaviorX), 'none', '未禁用横向越界滑动');
  const horizontalMovePrevented = await page.evaluate(() => {
    const touchEvent = (type, x, y) => {
      const event = new Event(type, { bubbles:true, cancelable:true });
      Object.defineProperty(event, 'touches', { value:[{ clientX:x, clientY:y }] });
      return event;
    };
    document.body.dispatchEvent(touchEvent('touchstart', 18, 240));
    const move = touchEvent('touchmove', 82, 244);
    document.body.dispatchEvent(move);
    return move.defaultPrevented;
  });
  assert.equal(horizontalMovePrevented, true, '游戏内容区域的横向误滑仍应被拦截');
  assert.deepEqual(errors, [], `返回控制异常: ${errors.join('; ')}`);
  await context.close();
}

async function testHostBackCanExit(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page, '285');
  await page.locator('.cave-section.active .song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const gameUrl = page.url();
  assert.ok(!await page.evaluate(() => history.state && history.state.dunhuangGameGuard),
    '游戏不得在浏览器历史中插入返回哨兵');
  await page.evaluate(() => { setTimeout(() => history.back(), 0); });
  await page.waitForFunction(url => location.href !== url, gameUrl);
  assert.notEqual(page.url(), gameUrl, '小红书宿主返回应能离开游戏页面');
  assert.deepEqual(errors, [], `宿主返回退出异常: ${errors.join('; ')}`);
  await context.close();
}

async function testAdjustableBpm(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await page.locator('#screen-select.active').waitFor();
  assert.equal(await page.locator('#tempo-range').count(), 0, 'BPM 调速不应出现在选曲页');
  await chooseCave(page);
  await page.locator('#mode-appreciate').click();
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.locator('#hud-bpm').textContent(), '64', '游玩 HUD 应显示当前曲目 BPM');
  const lastNoteBefore = await page.evaluate(() => eval("G.notes[G.notes.length - 1].t"));
  const durationBefore = await page.evaluate(() => eval("G.events.find(event => event.type === 'note' && event.t > songNow() + 0.5).duration"));
  await page.locator('#hud-tempo').click();
  assert.ok(await page.locator('#tempo-panel').evaluate(el => el.classList.contains('show')), '点击 BPM 后应展开调速控件');
  await page.locator('#tempo-up').click();
  assert.equal(await page.locator('#tempo-value').textContent(), '105%', '加速比例没有更新');
  assert.equal(await page.locator('#hud-bpm').textContent(), '67', '实际 BPM 没有随调速更新');
  const lastNoteAfter = await page.evaluate(() => eval("G.notes[G.notes.length - 1].t"));
  assert.ok(lastNoteAfter < lastNoteBefore, '加速后尚未落下的谱面时间应缩短');
  const durationAfter = await page.evaluate(() => eval("G.events.find(event => event.type === 'note' && event.t > songNow() + 0.5).duration"));
  assert.ok(durationAfter < durationBefore, '加速后音符的实际发声时值也应同比缩短');
  await page.locator('#btn-quit').click();
  await page.locator('.song-item[data-song="1"]').click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.locator('#hud-bpm').textContent(), '66', '调速应只属于当前曲目');
  await page.locator('#btn-quit').click();
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  assert.equal(await page.locator('#hud-bpm').textContent(), '67', '返回该曲目时应记住它的 BPM');
  assert.deepEqual(errors, [], `BPM 调速异常: ${errors.join('; ')}`);
  await context.close();
}

async function testPlayingHudRespectsHostControls(browser) {
  const { context, page, errors } = await openPage(browser, null, { width:390, height:844 });
  await page.locator('#btn-enter').click();
  await chooseCave(page, '257');
  await page.locator('.cave-section.active .song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const layout = await page.evaluate(() => eval(`(() => {
    const left = document.querySelector('.hud-left').getBoundingClientRect();
    const right = document.querySelector('.hud-right').getBoundingClientRect();
    const quit = document.querySelector('#btn-quit').getBoundingClientRect();
    return {
      left:{ top:left.top, bottom:left.bottom, right:left.right },
      right:{ top:right.top, bottom:right.bottom, left:right.left },
      trackTop:topY,
      judgeLine:judgeY,
      quitTop:quit.top,
      height:innerHeight
    };
  })()`));
  assert.ok(layout.left.top >= 70 && layout.right.top >= 70,
    `演奏信息与积分应下移避开小红书宿主按钮: ${JSON.stringify(layout)}`);
  assert.ok(layout.left.right + 8 <= layout.right.left,
    `曲名区域与积分区域不应互相重叠: ${JSON.stringify(layout)}`);
  assert.ok(layout.trackTop >= Math.max(layout.left.bottom, layout.right.bottom) + 6,
    `音符轨道顶部应位于 HUD 信息栏下方: ${JSON.stringify(layout)}`);
  assert.ok(layout.judgeLine - layout.trackTop >= 280,
    `下移顶部后仍需保留足够的演奏行程: ${JSON.stringify(layout)}`);
  assert.ok(layout.quitTop > layout.judgeLine,
    `底部返回按钮不得覆盖判定线: ${JSON.stringify(layout)}`);
  assert.deepEqual(errors, [], `演奏 HUD 宿主避让出现脚本异常: ${errors.join('; ')}`);
  await context.close();
}

async function testComboStaysBelowSongHeader(browser) {
  const { context, page, errors } = await openPage(browser, null, { width:390, height:844 });
  await page.locator('#btn-enter').click();
  await chooseCave(page, '257');
  await page.locator('.cave-section.active .song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const layout = await page.evaluate(() => eval(`(() => {
    G.combo = 3;
    updateHUD();
    const left = document.querySelector('.hud-left').getBoundingClientRect();
    const right = document.querySelector('.hud-right').getBoundingClientRect();
    const combo = document.querySelector('#hud-combo').getBoundingClientRect();
    return {
      headerBottom:Math.max(left.bottom, right.bottom),
      combo:{ top:combo.top, bottom:combo.bottom },
      judgeLine:judgeY
    };
  })()`));
  assert.ok(layout.combo.top >= layout.headerBottom + 8,
    `连击数字应位于曲名和积分信息栏下方: ${JSON.stringify(layout)}`);
  assert.ok(layout.combo.bottom < layout.judgeLine - 120,
    `连击数字不应遮挡判定区: ${JSON.stringify(layout)}`);
  assert.deepEqual(errors, [], `连击 HUD 布局异常: ${errors.join('; ')}`);
  await context.close();
}

async function testLaneAndPitchAreIndependent(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page);
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const pitchStats = await page.evaluate(() => {
    const noteEvents = eval("G.events.filter(event => event.type === 'note')");
    const unique = new Set(noteEvents.map(event => event.freq));
    const laneSets = [0, 1, 2, 3].map(lane => new Set(
      noteEvents.filter(event => event.lane === lane).map(event => event.freq)
    ).size);
    const durations = noteEvents.map(event => Math.round(event.duration * 20) / 20);
    return { unique: unique.size, laneSets, durationKinds: new Set(durations).size, minDuration: Math.min.apply(null, durations), maxDuration: Math.max.apply(null, durations) };
  });
  assert.ok(pitchStats.unique > 4, `整首曲目不应只有四个音高: ${JSON.stringify(pitchStats)}`);
  assert.ok(pitchStats.laneSets.some(count => count > 1), `同一轨道应能播放不同音高: ${JSON.stringify(pitchStats)}`);
  assert.ok(pitchStats.durationKinds >= 3, `谱面不应只有短音和长音两种时值: ${JSON.stringify(pitchStats)}`);
  assert.ok(pitchStats.maxDuration >= pitchStats.minDuration * 2.5, `慢曲应同时包含短、中、长发声时值: ${JSON.stringify(pitchStats)}`);
  assert.deepEqual(errors, [], `旋律音高拆分异常: ${errors.join('; ')}`);
  await context.close();
}

async function testAllSongPitchRanges(browser) {
  const { context, page, errors } = await openPage(browser);
  const songs = await page.evaluate(() => eval(`SONGS.map(song => {
    const frequencies = song.chart.map((note, index) => melodyFrequency(song, note, index));
    return {
      name: song.name,
      min: Math.min.apply(null, frequencies),
      max: Math.max.apply(null, frequencies),
      unique: new Set(frequencies.map(value => value.toFixed(2))).size
    };
  })`));
  songs.forEach(song => {
    assert.ok(song.unique > 4, `${song.name} 仍被压缩成四个音高`);
    assert.ok(song.min >= 100 && song.max <= 1400, `${song.name} 音域超出手机友好范围: ${JSON.stringify(song)}`);
  });
  assert.deepEqual(errors, [], `全曲库音高检查异常: ${errors.join('; ')}`);
  await context.close();
}

async function testInstrumentPreview(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page);
  await page.locator('.inst-chip[data-inst="guqin"]').click();
  await page.waitForTimeout(300);
  await page.locator('.inst-chip[data-inst="dizi"]').click();
  await page.waitForTimeout(300);
  await page.locator('.inst-chip[data-inst="xun"]').click();
  await page.waitForTimeout(300);
  await page.locator('#btn-back-caves').click();
  await chooseCave(page, '285');
  await page.locator('.song-item[data-song="6"]').click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.locator('#btn-quit').click();
  await page.locator('#screen-select.active').waitFor();
  assert.deepEqual(errors, [], `乐器试听或返回保护异常: ${errors.join('; ')}`);
  await context.close();
}

async function testWindVoicesAvoidElectricalNoise(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page);
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.waitForTimeout(250);
  const diagnostics = await page.evaluate(() => eval(`(() => {
    const raw = [80, 160, 220, 440, 880, 1300];
    const dizi = raw.map(value => fitVoiceFrequency('dizi', value));
    const xun = raw.map(value => fitVoiceFrequency('xun', value));
    const data = Audio2.noiseBuf().getChannelData(0);
    let energy = 0, diffEnergy = 0;
    for (let i = 1; i < data.length; i++) {
      energy += data[i] * data[i];
      const diff = data[i] - data[i - 1];
      diffEnergy += diff * diff;
    }
    return {
      dizi, xun,
      noiseRoughness: Math.sqrt(diffEnergy / energy),
      droneCount: Audio2.droneNodes.length
    };
  })()`));
  assert.ok(diagnostics.dizi.every(value => value >= 330 && value <= 1050), `横笛音域不适合手机外放: ${JSON.stringify(diagnostics)}`);
  assert.ok(diagnostics.xun.every(value => value >= 220 && value <= 660), `埙音域不适合手机外放: ${JSON.stringify(diagnostics)}`);
  assert.ok(diagnostics.noiseRoughness < 0.5, `气息噪声仍过于接近白噪声: ${JSON.stringify(diagnostics)}`);
  assert.equal(diagnostics.droneCount, 0, '埙与横笛曲目不应叠加持续三角波底音');
  assert.deepEqual(errors, [], `管乐音色异常: ${errors.join('; ')}`);
  await context.close();
}

async function testXunPolyphonyIsSoftened(browser) {
  const { context, page, errors } = await openPage(browser);
  const diagnostics = await page.evaluate(() => eval(`(() => {
    Audio2.init();
    Audio2.xunVoicesUntil = [];
    const t = Audio2.ctx.currentTime + 0.05;
    const singleScale = polyphonyCompensation(1);
    const doubleScale = polyphonyCompensation(2);
    Audio2.xun(t, 330, 0.5, 1.4);
    Audio2.xun(t, 392, 0.5, 1.4);
    return { singleScale, doubleScale, voices:Audio2.xunVoicesUntil.length };
  })()`));
  assert.equal(diagnostics.singleScale, 1, '埙单音不应被额外削弱');
  assert.ok(diagnostics.doubleScale >= 0.62 && diagnostics.doubleScale <= 0.72,
    `埙双音应按等功率规则柔化，而不是完整增益叠加: ${JSON.stringify(diagnostics)}`);
  assert.equal(diagnostics.voices, 2, '埙应跟踪同拍复音数量');
  assert.deepEqual(errors, [], `埙复音柔化出现脚本异常: ${errors.join('; ')}`);
  await context.close();
}

async function testStringTimbresAndAccompaniment(browser) {
  const { context, page, errors } = await openPage(browser);
  await page.locator('#btn-enter').click();
  await chooseCave(page);
  await page.locator('.inst-chip[data-inst="guqin"]').click();
  await page.locator('.song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const audioShape = await page.evaluate(() => eval(`(() => ({
    bellEvents: G.events.filter(event => event.type === 'bell').length,
    droneCount: Audio2.droneNodes.length,
    hasExternalSampleLoader: typeof Audio2.loadGuqinSample === 'function',
    hasBufferedPluck: typeof Audio2.playBufferedPluck === 'function'
  }))()`));
  assert.ok(audioShape.droneCount > 0, '非管乐曲目应恢复持续底音');
  assert.ok(!audioShape.hasExternalSampleLoader && audioShape.hasBufferedPluck, '古琴应只使用小红书兼容的纯 JS 拨弦缓冲');
  const timbreContrast = await page.evaluate(() => eval(`(() => {
    const konghou = Audio2.ksBuffer(330, 0.9978, 1.9, 'konghou');
    const zheng = Audio2.ksBuffer(330, 0.9978, 1.9, 'zheng');
    const roughness = buffer => {
      const data = buffer.getChannelData(0);
      const length = Math.min(data.length, Math.floor(buffer.sampleRate * 0.16));
      let signal = 0, difference = 0;
      for (let i = 1; i < length; i++){
        signal += data[i] * data[i];
        const delta = data[i] - data[i - 1];
        difference += delta * delta;
      }
      return difference / Math.max(0.000001, signal);
    };
    return {
      sameBuffer:konghou === zheng,
      konghouRoughness:roughness(konghou),
      zhengRoughness:roughness(zheng)
    };
  })()`));
  assert.equal(timbreContrast.sameBuffer, false, `筝与箜篌不得复用同一条拨弦波形: ${JSON.stringify(timbreContrast)}`);
  assert.ok(timbreContrast.zhengRoughness > timbreContrast.konghouRoughness * 1.35,
    `筝的音头应明显比箜篌明亮锐利: ${JSON.stringify(timbreContrast)}`);

  await page.locator('#btn-quit').click();
  await page.locator('#btn-back-caves').click();
  await chooseCave(page, '285');
  await page.locator('.inst-chip[data-inst="konghou"]').click();
  await page.locator('.cave-section.active .song-item').last().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  const layered = await page.evaluate(() => eval(`(() => {
    const now = Audio2.ctx ? Audio2.ctx.currentTime + 0.02 : 0;
    Audio2.konghouVoicesUntil = [];
    if (Audio2.ctx) for (let i = 0; i < 8; i++) Audio2.konghou(now, 330 + i * 18, 0.5, false);
    return { voices: Audio2.konghouVoicesUntil.length, bellEvents: G.events.filter(event => event.type === 'bell').length };
  })()`));
  assert.equal(layered.voices, 8, '箜篌复音追踪应覆盖同拍叠音');
  assert.ok(layered.bellEvents > 0, '中高速曲目应恢复碰铃节拍层');
  assert.deepEqual(errors, [], `弦乐音色或背景伴奏异常: ${errors.join('; ')}`);
  await context.close();
}

async function testSmallAndLandscapeLayout(browser) {
  for (const viewport of [
    { width: 320, height: 568 }, { width: 360, height: 640 },
    { width: 390, height: 844 }, { width: 430, height: 932 },
    { width: 768, height: 1024 }, { width: 844, height: 390 },
    { width: 986, height: 690 }, { width: 1024, height: 768 }
  ]) {
    const { context, page, errors } = await openPage(browser, null, viewport);
    await page.locator('#btn-enter').click();
    await page.locator('#screen-select.active').waitFor();
    const dimensions = await page.evaluate(() => ({
      docW: document.documentElement.scrollWidth,
      viewW: document.documentElement.clientWidth,
      canvasPixels: document.getElementById('stage').width * document.getElementById('stage').height,
    }));
    assert.ok(dimensions.docW <= dimensions.viewW, `出现横向溢出: ${JSON.stringify(viewport)}`);
    assert.ok(dimensions.canvasPixels <= 3000000, `画布像素过高: ${JSON.stringify(viewport)}`);
    assert.deepEqual(errors, [], `布局脚本异常 ${JSON.stringify(viewport)}: ${errors.join('; ')}`);
    await context.close();
  }
}

async function testLowMemoryDeviceStability(browser) {
  const { context, page, errors } = await openPage(
    browser,
    "Object.defineProperty(navigator, 'deviceMemory', { configurable:true, value:2 });",
    { width: 360, height: 640 }
  );
  await page.locator('#btn-enter').click();
  await chooseCave(page, '285');
  await page.locator('.inst-chip[data-inst="konghou"]').click();
  await page.locator('.cave-section.active .song-item').last().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => eval(`({
    lowMemory: LOW_MEMORY,
    canvasPixels: canvas.width * canvas.height,
    droneCount: Audio2.droneNodes.length,
    cacheSize: Audio2.bufferCache.size,
    audioReady: !Audio2.unavailable
  })`));
  assert.equal(state.lowMemory, true, '低内存设备分支未启用');
  assert.ok(state.canvasPixels <= 2500000, `低内存设备画布过大: ${JSON.stringify(state)}`);
  assert.ok(state.droneCount <= 3, `低内存设备持续底音节点过多: ${JSON.stringify(state)}`);
  assert.ok(state.cacheSize <= 36, `低内存设备音频缓存超限: ${JSON.stringify(state)}`);
  assert.equal(state.audioReady, true, '支持 WebAudio 的低内存设备不应无声降级');
  assert.deepEqual(errors, [], `低内存设备出现脚本或音频异常: ${errors.join('; ')}`);
  await context.close();
}

async function main() {
  const tests = [
    testCatalogAndGuqin,
    testLegacyWebviewWithoutFromEntries,
    testCaveMapGroupsSongsByDefaultBpm,
    testCaveCarouselLoopsInTravelDirection,
    testSelectDetailBreathingRoom,
    testChallengeAndAppreciationModes,
    testInstrumentAndCaveScene,
    testAudioUnavailableStaysPlayable,
    testBottomBackNavigation,
    testHostBackCanExit,
    testAdjustableBpm,
    testPlayingHudRespectsHostControls,
    testComboStaysBelowSongHeader,
    testLaneAndPitchAreIndependent,
    testAllSongPitchRanges,
    testInstrumentPreview,
    testWindVoicesAvoidElectricalNoise,
    testXunPolyphonyIsSoftened,
    testStringTimbresAndAccompaniment,
    testSmallAndLandscapeLayout,
    testLowMemoryDeviceStability,
  ];
  const failures = [];
  const browser = await chromium.launch({ headless: true, executablePath: EDGE });
  try {
    for (const test of tests) {
      try {
        await test(browser);
        console.log(`PASS ${test.name}`);
      } catch (error) {
        failures.push([test.name, String(error)]);
        console.log(`FAIL ${test.name}: ${error}`);
      }
    }
  } finally {
    await browser.close();
  }
  if (failures.length) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exit(1); });
