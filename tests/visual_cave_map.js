'use strict';

const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true
  });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const url = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('#btn-enter').click();
  await page.screenshot({ path: path.resolve(__dirname, '..', 'cave-overview-mobile.png') });
  await page.locator('.cave-card[data-cave="220"]').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.resolve(__dirname, '..', 'cave-detail-mobile.png') });
  await page.locator('.cave-section.active .song-item').first().click();
  await page.waitForFunction("document.body.dataset.state === 'play'");
  await page.evaluate(() => eval('finishSong()'));
  await page.screenshot({ path: path.resolve(__dirname, '..', 'result-mobile.png') });
  await page.setViewportSize({ width: 986, height: 690 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-enter').click();
  await page.locator('.cave-card[data-cave="112"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.resolve(__dirname, '..', 'cave-overview-wide.png') });
  console.log(JSON.stringify({
    errors,
    docW: await page.evaluate(() => document.documentElement.scrollWidth),
    viewW: await page.evaluate(() => document.documentElement.clientWidth)
  }));
  await browser.close();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
