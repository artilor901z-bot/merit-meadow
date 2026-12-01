// 性能基准：造一个中期存档 → 重载 → 白天/黄昏/夜晚各测一段同步帧耗时
// node tools/bench.mjs [url] [label]
import { launch } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
import { MIDGAME } from './bench-lib.mjs';

const url = process.argv[2] || 'file:///C:/Users/pc/muyu-meadow/dist/index.html';
const label = process.argv[3] || 'run';
const page = await launch({ width: 1600, height: 900, dpr: 2 });


const MEASURE = (frames) => `(async () => {
  const { renderer, pipe, world, controls } = __game;
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const raf = () => new Promise(r => requestAnimationFrame(r));
  for (let i = 0; i < 20; i++) await raf();
  // 1) 真实 rAF 帧间隔
  const iv = []; let last = performance.now();
  for (let i = 0; i < ${frames}; i++) { await raf(); const n = performance.now(); iv.push(n - last); last = n; }
  // 2) 强制 GPU 同步的单帧渲染耗时
  const sync = [];
  for (let i = 0; i < ${frames}; i++) {
    const t0 = performance.now();
    for (const f of world.updaters) f(1/60, world.t);
    pipe.render(1/60, world.t, world.tod.night);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    sync.push(performance.now() - t0);
    await raf();
  }
  const med = a => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(2); };
  const p95 = a => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length * 0.95)].toFixed(2); };
  renderer.info.autoReset = false; renderer.info.reset();
  for (let i = 0; i < 6; i++) pipe.render(1/60, world.t, world.tod.night);
  const info = { calls: Math.round(renderer.info.render.calls / 6), tris: Math.round(renderer.info.render.triangles / 6) };
  renderer.info.autoReset = true;
  return { rafMed: med(iv), rafP95: p95(iv), syncMed: med(sync), syncP95: p95(sync), ...info, pr: renderer.getPixelRatio(), buf: gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight, q: world.quality ?? null };
})()`;

try {
  await page.goto(url);
  const gpu = await page.evalJs(`(() => { const gl = __game.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`);
  console.log('GPU:', gpu);
  console.log('placed', await page.evalJs(MIDGAME));
  await page.goto(url);
  await page.wait(1500);
  const out = { label, gpu };
  for (const [name, tod, view] of [
    ['day-sun', 0.3, [-8, 5, -22]],
    ['day-default', 0.3, null],
    ['night', 0.72, null],
  ]) {
    await page.evalJs(`(() => { const { world, camera, controls, quality } = __game; quality.force(0); world.tod.t = ${tod}; world.tod.speed = 0; ${view ? `camera.position.set(${view});` : 'camera.position.set(0, 12.5, 31);'} controls.update(); return 1; })()`);
    await page.wait(600);
    out[name] = await page.evalJs(MEASURE(240));
    console.log(name, JSON.stringify(out[name]));
  }
  writeFileSync(`tools/bench-${label}.json`, JSON.stringify(out, null, 2));
} catch (e) {
  console.error('ERR', e.stack);
} finally {
  if (page.logs.length) console.log('--- console ---\n' + page.logs.slice(-15).join('\n'));
  await page.close();
}
