# 反弹琵琶 · 敦煌乐舞

纯前端音乐节奏游戏，使用 HTML、CSS、JavaScript、Canvas 和 WebAudio。

## 运行

使用浏览器打开 `index.html` 即可游玩，无需安装依赖或构建。

- 点击“入窟”直接进入反弹琵琶曲目列表，仅保留第一首《飞天旋舞》。
- 默认琵琶音色，可切换古琴、阮咸、箜篌、筝、横笛。
- 使用挑战模式，演奏结束显示得分、准度和最大连击，并在本地保存最佳成绩。
- 键盘使用 D、F、J、K，触屏设备点按对应轨道。

## 检查

```sh
node --check game.js
node tests/single_cave.js
node tests/package_policy.js
```

`tests/single_cave.browser.js` 使用本机无头 Chromium 验证入口、音色、挑战结算与导航；浏览器路径需按运行环境调整。其余测试和 `docs/plans` 记录早期多洞窟版本，部分断言不适用于当前单窟版本。

乐谱依敦煌琵琶谱意象重构，非原谱译奏。
