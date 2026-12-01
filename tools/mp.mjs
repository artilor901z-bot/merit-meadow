// 联机冒烟测试（mock room，同一浏览器两个标签页）
// A = 岛主（中期存档），B = 访客：在邻岛面板里看到 A → 去拜访 → 走动、敲木鱼、发表情 → A 那边收到功德与化身
// 需要先在 muyu-meadow 目录起一个 http 服务：python -m http.server 8765
import { launch } from './cdp.mjs';
import { SHOWCASE as MIDGAME } from './bench-lib.mjs';

const OUT = process.argv[2] || '.';
const base = 'http://127.0.0.1:8765/dist/index.html';
const A = await launch({ width: 1400, height: 860, dpr: 1 });
let B;
const step = (s) => console.log('·', s);
try {
  await A.goto(`${base}?mock&isle=hostaaaa`);
  await A.evalJs(MIDGAME);
  await A.goto(`${base}?mock&isle=hostaaaa`);
  await A.wait(2500);
  step('A ready, merit ' + (await A.evalJs('Math.floor(__game.game.S.merit)')));

  B = await A.newTab();
  await B.goto(`${base}?mock&isle=guestbbb`);
  await B.wait(3500);
  const lobby = await B.evalJs(`[...document.querySelectorAll('#net-list .net-row')].map(r => r.innerText.replace(/\\n/g, ' | '))`);
  step('B sees islands: ' + JSON.stringify(lobby));
  await B.evalJs(`(() => { document.getElementById('btn-net').click(); document.querySelector('#net-species [data-sp="rabbit"]').click(); return 1; })()`);
  await B.wait(400);
  await B.shot(`${OUT}/mp-lobby.png`);
  // 点"去拜访"会 reload
  await B.evalJs(`(() => { document.querySelector('#net-list .net-go').click(); return 1; })()`);
  await B.wait(500);
  for (let i = 0; i < 60; i++) {
    await B.wait(200);
    try {
      if (await B.evalJs('document.documentElement.dataset.ready === "1" && document.documentElement.classList.contains("visiting")')) break;
    } catch (e) {}
  }
  await B.wait(4000);
  const vb = await B.evalJs(`({ bar: document.getElementById('visit-bar').innerText.replace(/\\n/g,' '), items: __game.game.S.items.length, herd: __game.herd.size, visit: !!__game.game.visit })`);
  step('B visiting: ' + JSON.stringify(vb));
  const before = await A.evalJs('__game.game.S.total');
  // B 走到木鱼旁边、敲 12 下、发两个表情
  await B.evalJs(`(() => { __game.net.moveTo({ x: 1.6, z: 3.0 }); return 1; })()`);
  await B.wait(3000);
  for (let i = 0; i < 12; i++) {
    await B.evalJs('__game.game.tap(), 1');
    await B.wait(160);
  }
  await B.evalJs(`(() => { document.querySelector('#visit-emotes .emo').click(); return 1; })()`);
  await B.wait(1800);
  const after = await A.evalJs('__game.game.S.total');
  const guests = await A.evalJs(`({ tags: [...document.querySelectorAll('#net-labels .net-tag')].map(t => t.textContent), chip: document.getElementById('net-guests').innerText.replace(/\\n/g,''), hidden: document.getElementById('net-guests').hidden })`);
  step(`A merit gain while B knocked: ${(after - before).toFixed(1)} (passive income ~${(await A.evalJs('__game.game.income()')).toFixed(1)}/s)`);
  step('A sees guests: ' + JSON.stringify(guests));
  // 岛主在来客做客时新建一丛花：来客那边应该也长出来
  const nB0 = await B.evalJs('__game.game.S.items.length');
  const built = await A.evalJs(`(() => { const g = __game.game; for (let r = 5; r < 10; r += 0.4) for (let a = 0; a < 6.28; a += 0.3) { const x = Math.cos(a) * r, z = Math.sin(a) * r; if (g.canPlace('flowers', x, z)) { g.placeAt('flowers', x, z); return [+x.toFixed(2), +z.toFixed(2)]; } } return null; })()`);
  await A.wait(4500);
  step(`host built flowers at ${JSON.stringify(built)}; guest items ${nB0} -> ${await B.evalJs('__game.game.S.items.length')}`);
  // 截图：A 视角拉近看来客；B 视角
  // 后台标签页不跑 rAF：截谁就先把谁切到前台
  await B.evalJs(`(() => { __game.net.moveTo({ x: -1.4, z: 3.6 }); return 1; })()`);
  await A.send('Page.bringToFront');
  await A.evalJs(`(() => { const { camera, controls } = __game; controls.target.set(-0.6, 0.6, 2.6); camera.position.set(-6.5, 6.5, 13.5); controls.update(); return 1; })()`);
  await A.wait(3500);
  await B.evalJs(`(() => { document.querySelectorAll('#visit-emotes .emo')[0].click(); return 1; })()`);
  for (let i = 0; i < 3; i++) {
    await B.evalJs('__game.game.tap(), 1');
    await A.wait(150);
  }
  await A.wait(200);
  await A.shot(`${OUT}/mp-host.png`);
  await B.send('Page.bringToFront');
  await B.evalJs(`(() => { const { camera } = __game; camera.position.set(-3, 7.5, 15.5); return 1; })()`);
  await B.wait(2500);
  await B.evalJs(`(() => { document.querySelectorAll('#visit-emotes .emo')[2].click(); return 1; })()`);
  for (let i = 0; i < 3; i++) {
    await B.evalJs('__game.game.tap(), 1');
    await B.wait(150);
  }
  await B.wait(150);
  await B.shot(`${OUT}/mp-guest.png`);
  // 回家
  await B.evalJs(`(() => { document.getElementById('btn-home').click(); return 1; })()`);
  await B.wait(500);
  for (let i = 0; i < 60; i++) {
    await B.wait(200);
    try {
      if (await B.evalJs('document.documentElement.dataset.ready === "1"')) break;
    } catch (e) {}
  }
  await B.wait(5000);
  step('B back home: visiting=' + (await B.evalJs('document.documentElement.classList.contains("visiting")')));
  step('A guests after B left: ' + JSON.stringify(await A.evalJs(`[...document.querySelectorAll('#net-labels .net-tag')].length`)));
} catch (e) {
  console.error('ERR', e.stack);
} finally {
  if (A.logs.length) console.log('--- A console ---\n' + A.logs.slice(-12).join('\n'));
  if (B?.logs.length) console.log('--- B console ---\n' + B.logs.slice(-12).join('\n'));
  await A.close();
}
