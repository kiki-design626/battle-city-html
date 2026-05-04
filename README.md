# 坦克大战 · Battle City (HTML5 Canvas)

基于 HTML5 Canvas 的浏览器版经典坦克大战（Battle City）复刻。零外部依赖，打开 `index.html` 即可游玩。

[Play in your browser](https://github.com/yourname/battle-city-html) *(host via GitHub Pages or any static server)*

---

## Features

- 经典 720 × 520 画布，40px 瓦片，还原 FC 风格视觉
- 完整玩家操控：方向键 / WASD 移动，空格射击
- 敌人 AI：3 种坦克（普通 / 装甲 / 快速），遇墙转向，概率追踪玩家
- 3 个关卡，难度递增（更多敌人、更快装甲）
- 可破坏砖墙（2×2 子格半破坏效果） + 钢墙 + 水域 + 草丛遮挡
- 道具系统：火力升级(★)、无敌护盾、冻结时钟、基地铁锹、全屏手雷、加命坦克
- 合成音效：Web Audio API 内置射击、命中、爆炸、拾取、过关/失败音效（无外部音频文件）
- 暂停 / 重新开始 / 游戏结束 / 通关流程

## Controls

| Key | Action |
|-----|--------|
| ↑ ↓ ← → / W A S D | 移动坦克 |
| Space | 射击 |
| P | 暂停 / 继续 |
| R | 重新开始（Game Over 或通关后） |

## 本地运行

无需构建工具，直接打开：

```bash
# Windows
start index.html

# macOS
open index.html

# Linux
xdg-open index.html
```

或使用任意本地静态服务器：

```bash
python -m http.server 8080
# 然后打开 http://localhost:8080
```

## 文件结构

```
index.html   — 页面骨架 + DOM
style.css    — 深色复古主题 + 响应式布局
game.js      — 全部游戏逻辑（Canvas + 物理 + AI + 音效）
```

## 技术栈

- HTML5 Canvas 2D
- Vanilla JavaScript（ES6+，单文件 IIFE）
- Web Audio API（合成音效）
- 无第三方库、无构建工具、无图片素材

---

## License

MIT
