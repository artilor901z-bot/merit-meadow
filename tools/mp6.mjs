// 联机 v6 冒烟测试（mock room，同一浏览器两个窗口）
// A = 岛主（中期存档，码 HSTAAA），B = 访客（码 GSTBBB）
// B 在邻岛面板输入 A 的岛屿码 → 登岛 → 键盘走动、敲木鱼、表情；A 化身成小羊走动 → B 看到岛主的羊
// 用法：python tools/serve.py 8765  然后  node tools/mp6.mjs <输出目录> [lag毫秒]
import { launch } from './cdp.mjs';
import { MIDGAME } from './bench-lib.mjs';

const OUT = process.argv[2] || '.';
const LAG = process.argv[3] ? `&lag=${process.argv[3]}` : '';
// P2P=1：走真的 PeerJS 点对点（需要联网），否则走本地 mock；HOST/GUEST 可指定岛屿码
const MODE = process.env.P2P ? 'p2p' : 'mock';
const HOST = process.env.HOST || 'HSTAAA', GUEST = process.env.GUEST || 'GSTBBB';
const base = process.env.BASE || 'http://127.0.0.1:8765/dist/index.html';
const A = await launch({ width: 1400, height: 860, dpr: 1 });
let B;
const step = (s) => console.log('·', s);
const key = (P, code, type) => P.evalJs(`dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', key: '${code}' })), 1`);
const hold = async (P, code, ms) => {
  await key(P, code, 'keydown');
  await P.wait(ms);
  await key(P, code, 'keyup');
};
const ready = async (P) => {
  for (let i = 0; i < 80; i++) {
    await P.wait(200);
    try {
      if (await P.evalJs('document.documentElement.dataset.ready === "1"')) return;
    } catch (e) {}
  }
  throw new Error('not ready');
};
try {
  await A.goto(`${base}?${MODE}&code=${HOST}${LAG}`);
  await A.evalJs(MIDGAME);
  await A.goto(`${base}?${MODE}&code=${HOST}${LAG}`);
  await A.wait(2500);
  step('A ready, code ' + (await A.evalJs('__game.net.code')) + ', items ' + (await A.evalJs('__game.game.S.items.length')));

  B = await A.newWindow();
  await B.goto(`${base}?${MODE}&code=${GUEST}${LAG}`);
  await B.wait(3000);
  const tA = await A.evalJs('__game.world.t'), tB = await B.evalJs('__game.world.t');
  await B.wait(1000);
  step(`both windows ticking: A +${((await A.evalJs('__game.world.t')) - tA).toFixed(2)}s, B +${((await B.evalJs('__game.world.t')) - tB).toFixed(2)}s`);
  const lobby = await B.evalJs(`[...document.querySelectorAll('#net-list .net-row')].map(r => r.innerText.replace(/\\n/g, ' | '))`);
  step('B lobby list: ' + JSON.stringify(lobby));

  // 输入码
  await B.evalJs(`(() => { document.getElementById('btn-net').click(); document.querySelector('#net-species [data-sp="rabbit"]').click(); const i = document.getElementById('code-input'); i.value = 'zzz999'; i.dispatchEvent(new Event('input')); document.getElementById('code-form').requestSubmit(); return 1; })()`);
  await B.wait(300);
  step('bad code msg: ' + (await B.evalJs(`document.getElementById('code-msg').textContent`)));
  await B.evalJs(`(() => { const i = document.getElementById('code-input'); i.value = '${HOST.toLowerCase().slice(0, 3)}-${HOST.toLowerCase().slice(3)}'; i.dispatchEvent(new Event('input')); return i.value; })()`).then((v) => step('typed lower-case code shows as ' + JSON.stringify(v)));
  await B.wait(200);
  await B.shot(`${OUT}/v6-panel.png`);
  await B.evalJs(`document.getElementById('code-form').requestSubmit(), 1`);
  await B.wait(400);
  await ready(B);
  await B.wait(3500);
  const vb = await B.evalJs(`({ bar: document.getElementById('visit-bar').innerText.replace(/\\n/g,' '), items: __game.game.S.items.length, visiting: document.documentElement.classList.contains('visiting'), me: __game.net.me.a?.type, state: __game.net.me.a?.state })`);
  step('B after code: ' + JSON.stringify(vb));

  // A 化身成小羊
  await A.evalJs(`document.getElementById('btn-avatar').click(), 1`);
  await A.wait(2200);
  await hold(A, 'KeyA', 900);
  await A.wait(1200);
  const hostAv = await A.evalJs('({ x: __game.net.me.a.pos.x, z: __game.net.me.a.pos.z })');
  const seenHost = await B.evalJs(`(() => { const o = [...__game.net.others.values()].find(o => o.host); return o?.a ? { type: o.a.type, x: o.a.pos.x, z: o.a.pos.z, label: o.label.textContent } : null; })()`);
  step(`A avatar at ${JSON.stringify(hostAv)}; B sees host: ${JSON.stringify(seenHost)}`);

  // B 用键盘走：前进 1.2 秒，再左转 0.8 秒；A 那边对比位置
  const before = await A.evalJs('__game.game.S.total');
  await hold(B, 'KeyW', 1200);
  await hold(B, 'KeyD', 800);
  await B.wait(900);
  const truth = await B.evalJs('({ x: __game.net.me.a.pos.x, z: __game.net.me.a.pos.z })');
  const seen = await A.evalJs(`(() => { const o = [...__game.net.others.values()].find(o => !o.host); return o?.a ? { type: o.a.type, x: o.a.pos.x, z: o.a.pos.z } : null; })()`);
  step(`B true pos ${JSON.stringify(truth)}; A sees B at ${JSON.stringify(seen)}; err ${seen ? Math.hypot(seen.x - truth.x, seen.z - truth.z).toFixed(3) : '—'}`);
  for (let i = 0; i < 12; i++) {
    await B.evalJs('__game.game.tap(), 1');
    await B.wait(130);
  }
  await key(B, 'Digit1', 'keydown');
  await B.wait(1500);
  const after = await A.evalJs('__game.game.S.total');
  step(`A merit +${(after - before).toFixed(1)} while B knocked 12 (passive ~${(await A.evalJs('__game.game.income()')).toFixed(1)}/s)`);
  step('A tags: ' + JSON.stringify(await A.evalJs(`[...document.querySelectorAll('#net-labels .net-tag')].map(t => t.textContent)`)) + ' guests chip ' + (await A.evalJs(`document.getElementById('net-guests').innerText.replace(/\\n/g,'')`)));
  step('meters A ' + JSON.stringify(await A.evalJs('({ up: __game.net.meter.upRate|0, down: __game.net.meter.downRate|0 })')) + ' B ' + JSON.stringify(await B.evalJs('({ up: __game.net.meter.upRate|0, down: __game.net.meter.downRate|0 })')));

  // 岛主新建一丛花 → 访客那边长出来
  const nB0 = await B.evalJs('__game.game.S.items.length');
  await A.evalJs(`(() => { const g = __game.game; for (let r = 5; r < 10; r += 0.4) for (let a = 0; a < 6.28; a += 0.3) { const x = Math.cos(a) * r, z = Math.sin(a) * r; if (g.canPlace('flowers', x, z)) { g.placeAt('flowers', x, z); return 1; } } return 0; })()`);
  await A.wait(4500);
  step(`guest items ${nB0} -> ${await B.evalJs('__game.game.S.items.length')}`);

  // 截图：两边各拉近一点
  await A.evalJs(`(() => { const { camera, controls } = __game; const p = __game.net.me.a.pos; controls.target.set(p.x * 0.8, 0.6, p.z * 0.8 + 0.4); camera.position.set(p.x - 4, 6.5, p.z + 12); controls.update(); return 1; })()`);
  await B.evalJs(`(() => { const { camera, controls } = __game; const p = __game.net.me.a.pos; camera.position.set(controls.target.x - 2, 7, controls.target.z + 13); controls.update(); return 1; })()`);
  await hold(B, 'KeyA', 600);
  await B.wait(1200);
  await key(B, 'Digit2', 'keydown');
  await key(A, 'Digit3', 'keydown');
  await A.wait(500);
  await A.shot(`${OUT}/v6-host.png`);
  await B.shot(`${OUT}/v6-guest.png`);

  // B 回家
  await B.evalJs(`document.getElementById('btn-home').click(), 1`);
  await B.wait(500);
  await ready(B);
  await B.wait(5000);
  step('B back home: visiting=' + (await B.evalJs('document.documentElement.classList.contains("visiting")')) + '; A others=' + (await A.evalJs('__game.net.others.size')));
} catch (e) {
  console.error('ERR', e.stack);
} finally {
  if (A.logs.length) console.log('--- A console ---\n' + A.logs.slice(-12).join('\n'));
  if (B?.logs.length) console.log('--- B console ---\n' + B.logs.slice(-12).join('\n'));
  await A.close();
}
