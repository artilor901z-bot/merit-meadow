// 弱机模拟：cpu = CPU 降速 6 倍（真 GPU）；swift = SwiftShader 软件渲染（模拟很弱的 GPU）
// node tools/weak.mjs cpu|swift
import { launch } from './cdp.mjs';
import { MIDGAME } from './bench-lib.mjs';
import { writeFileSync } from 'node:fs';

const mode = process.argv[2] || 'cpu';
const base = 'file:///C:/Users/pc/muyu-meadow/dist/index.html';
const out = {};
for (const variant of ['noperf', 'perf']) {
  const page = await launch({
    width: mode === 'swift' ? 960 : 1600,
    height: mode === 'swift' ? 540 : 900,
    dpr: mode === 'swift' ? 1.5 : 2,
    extra: mode === 'swift' ? ['--use-angle=swiftshader', '--use-gl=angle'] : [],
  });
  try {
    const url = `${base}?${variant}`;
    await page.goto(url);
    await page.evalJs(MIDGAME);
    await page.goto(url);
    await page.evalJs(`(() => { const { world, camera, controls } = __game; world.tod.t = 0.3; camera.position.set(0, 12.5, 31); controls.update(); return 1; })()`);
    if (mode === 'cpu') await page.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    // 每 2 秒记一次帧率与档位，共 30 秒
    const timeline = await page.evalJs(`(async () => {
      const MODE = '${mode}'; const rows = []; let n = 0, last = performance.now(), t0 = last;
      await new Promise((res) => {
        const f = () => { n++; const now = performance.now();
          if (now - last >= 2000) { const q = __game.quality; rows.push({ s: Math.round((now - t0) / 1000), fps: +(n * 1000 / (now - last)).toFixed(1), pr: q.pr, lvl: q.level, cpuBound: !!q.cpuBound }); n = 0; last = now; }
          if (now - t0 < (MODE === 'swift' ? 60000 : 30000)) requestAnimationFrame(f); else res(); };
        requestAnimationFrame(f);
      });
      return rows;
    })()`);
    const gpu = await page.evalJs(`(() => { const gl = __game.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`);
    const log = await page.evalJs('__game.quality.log');
    console.log('governor:', log.join(' | '));
    out[variant] = { gpu, timeline, log };
    console.log(variant, gpu);
    console.log(timeline.map((r) => `${r.s}s:${r.fps}fps@${r.pr}${r.cpuBound ? '(cpu)' : ''}`).join('  '));
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    await page.close();
  }
}
writeFileSync(`tools/weak-${mode}.json`, JSON.stringify(out, null, 2));
