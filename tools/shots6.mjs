// v6 展示截图：岛主（化身小羊）+ 两位来客（小兔、九色鹿）同在一座岛上
// 用法：python tools/serve.py 8765  然后  node tools/shots6.mjs <outDir> [tod]
import { launch } from './cdp.mjs';
import { SHOWCASE } from './bench-lib.mjs';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] || 'shots';
const TOD = process.argv[3] || '0.3';
mkdirSync(OUT, { recursive: true });
const base = 'http://127.0.0.1:8765/dist/index.html';
const W = 1600, H = 900;
const A = await launch({ width: W, height: H, dpr: 1 });
const ready = async (P) => {
  for (let i = 0; i < 100; i++) {
    await P.wait(200);
    try {
      if (await P.evalJs('document.documentElement.dataset.ready === "1"')) return;
    } catch (e) {}
  }
};
const enter = async (P, code, sp) => {
  await P.goto(`${base}?mock&code=${code}`);
  await P.wait(2500);
  await P.evalJs(`(() => { document.querySelector('#net-species [data-sp="${sp}"]').click(); const i = document.getElementById('code-input'); i.value = 'HSTAAA'; i.dispatchEvent(new Event('input')); document.getElementById('code-form').requestSubmit(); return 1; })()`);
  await P.wait(600);
  await ready(P);
};
const key = (P, code) => P.evalJs(`dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })), 1`);
try {
  await A.goto(`${base}?mock&code=HSTAAA`);
  await A.evalJs(SHOWCASE);
  await A.goto(`${base}?mock&code=HSTAAA`);
  await A.evalJs(`(() => { __game.quality.force(0); __game.world.tod.t = ${TOD}; return 1; })()`);
  const B = await A.newWindow();
  const C = await A.newWindow();
  await enter(B, 'RAB234', 'rabbit');
  await enter(C, 'DEE567', 'deer');
  await A.wait(5000);
  // 面板截图（B 回到家里打开面板太麻烦：用 A 打开面板）
  await A.evalJs(`(() => { document.getElementById('btn-net').click(); document.activeElement.blur(); return 1; })()`);
  await A.wait(600);
  await A.shot(`${OUT}/v6-panel-host.png`);
  await A.evalJs(`document.getElementById('net-close').click(), 1`);
  // 岛主化身
  await A.evalJs(`document.getElementById('btn-avatar').click(), 1`);
  await A.wait(2500);
  await A.evalJs(`__game.net.moveTo({ x: -1.5, z: 4.9 }), 1`);
  await B.evalJs(`__game.net.moveTo({ x: 1.3, z: 4.3 }), 1`);
  await C.evalJs(`__game.net.moveTo({ x: 0.1, z: 6.3 }), 1`);
  await A.wait(3500);
  for (const P of [A, B, C]) await P.evalJs(`(() => { __game.quality.force(0); return 1; })()`);
  // 岛主视角：拉近，三只都在画面里
  await A.evalJs(`(() => { const { camera, controls } = __game; controls.target.set(0, 0.9, 4.6); camera.position.set(1.5, 5.2, 13.2); controls.update(); return 1; })()`);
  await A.wait(1200);
  await key(B, 'Digit1');
  await key(C, 'Digit3');
  await key(A, 'Digit2');
  await A.wait(450);
  await A.shot(`${OUT}/v6-three.png`);
  // 来客视角
  await B.evalJs(`(() => { __game.world.tod.t = ${TOD}; const { camera, controls } = __game; controls.target.set(0.2, 0.9, 4.4); camera.position.set(-3, 6.2, 14); controls.update(); return 1; })()`);
  await B.wait(1500);
  await key(B, 'Digit2');
  for (let i = 0; i < 4; i++) {
    await B.evalJs('__game.game.tap(), 1');
    await B.wait(120);
  }
  await B.shot(`${OUT}/v6-guest-view.png`);
  // 夜景
  await A.evalJs(`(() => { __game.world.tod.t = 0.72; return 1; })()`);
  await A.wait(2500);
  await key(B, 'Digit1');
  await key(C, 'Digit1');
  await A.wait(450);
  await A.shot(`${OUT}/v6-night.png`);
  // 无界面版（封面用）：藏掉所有 HUD，只留名牌
  await A.evalJs(`(() => { const st = document.createElement('style'); st.textContent = '#nav,#status,#tray-wrap,#visit-bar,#hint,#toast,#combo,#floaters{display:none!important}'; document.head.appendChild(st); return 1; })()`);
  await key(B, 'Digit3');
  await key(A, 'Digit2');
  await A.wait(450);
  await A.shot(`${OUT}/v6-night-clean.png`);
  console.log('A tags', JSON.stringify(await A.evalJs(`[...document.querySelectorAll('#net-labels .net-tag')].map(t => t.textContent)`)));
  console.log('C tags', JSON.stringify(await C.evalJs(`[...document.querySelectorAll('#net-labels .net-tag')].map(t => t.textContent)`)));
} catch (e) {
  console.error('ERR', e.stack);
} finally {
  if (A.logs.length) console.log('--- A console ---\n' + A.logs.slice(-12).join('\n'));
  await A.close();
}
