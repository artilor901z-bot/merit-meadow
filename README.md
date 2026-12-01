# 功德草原 · Merit Meadow

**Play:** https://artilor901z-bot.github.io/merit-meadow/

Tap a wooden fish and a floating island grows: merit calls spirit animals, the animals become buildings, and the buildings earn more merit. Friends can walk onto each other's islands as animals, using a six-character island code.

敲木鱼，积功德，草原便慢慢长起来：功德引来小生灵，小生灵化作草木，草木又为你积功德。把六位岛屿码发给朋友，就能化作小生灵去对方的岛上做客。

## How to play · 玩法

| | English | 中文 |
|---|---|---|
| Knock | Click the wooden fish or press Space | 点木鱼或按空格 |
| Build | Pick a building at the bottom, click the grass | 在底部挑建筑，点草地放下 |
| Avatar | **Avatar** button; walk with WASD / arrows or click; 1 2 3 emotes | 顶栏「化身」；WASD / 方向键或点草地走动；1 2 3 发表情 |
| Visit | **Neighbours** → share your code, or type a friend's and press Visit | 「邻岛」→ 复制你的岛屿码，或输入朋友的码点「登岛」 |
| Language | **EN / 中** in the top bar | 顶栏 EN / 中 |

Knocking on someone else's wooden fish adds merit to *their* total (the Buddhist idea of dedicating merit, 回向). A code works while its owner has the game open. Progress is saved in your own browser.

在别人的岛上敲木鱼，功德记在岛主名下（回向）。岛主开着游戏时码才有效。进度只保存在你自己的浏览器里。

## Multiplayer · 联机

- On GitHub Pages, players connect peer to peer over WebRTC with [PeerJS](https://peerjs.com/). PeerJS's free public server only introduces browsers to each other; game data goes directly between them. Each room (the lobby, an island, an island's map) has one "hub" peer that relays presence; the island's owner is usually the hub of their own island.
- On claude.ai the same game uses the Artifact `room` capability instead (`src/net.js` picks whichever is available).

## Project · 项目结构

- `src/` — ES modules (Three.js). `net.js` multiplayer, `p2p.js` PeerJS room adapter, `i18n.js` Chinese/English.
- `python build.py` → bundles everything into one file, `dist/index.html`; copy it to `docs/index.html` to update the site.
- `python tools/serve.py` → local server (UTF-8). Open `dist/index.html?mock&code=AAAAAA` and `?mock&code=BBBBBB` in two tabs to test multiplayer locally without the network.
- `tools/` — headless-Chrome tests: `mp6.mjs` (two-window multiplayer check; `P2P=1` uses real PeerJS), `netbench.mjs` (network before/after benchmark), screenshot scripts.

Made for USC Procedural Expression, with Claude as a coding partner.
