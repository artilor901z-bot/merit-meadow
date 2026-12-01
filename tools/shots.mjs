// 截图：node tools/shots.mjs <outDir> <variant> [tod] [cam x,y,z] [w] [h]
import { launch } from './cdp.mjs';
import { MIDGAME, SHOWCASE } from './bench-lib.mjs';
import { mkdirSync } from 'node:fs';

const [outDir = 'shots', variant = 'perf', tod = '0.3', cam = '0,12.5,31', w = '1600', h = '900', fresh = ''] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const page = await launch({ width: +w, height: +h, dpr: 1 });
try {
  const url = `file:///C:/Users/pc/muyu-meadow/dist/index.html?${variant}`;
  await page.goto(url);
  if (!fresh) {
    await page.evalJs(process.env.SAVE === 'showcase' ? SHOWCASE : MIDGAME);
    await page.goto(url);
  }
  await page.wait(6500); // 等开场标题淡出、合批完成
  await page.evalJs(`(() => { const { world, camera, controls, quality } = __game; quality.force(0); world.tod.t = ${tod}; camera.position.set(${cam}); controls.update(); return 1; })()`);
  await page.wait(1500);
  const name = `${outDir}/${variant}-${tod}-${cam.replace(/,/g, '_')}.png`;
  await page.shot(name);
  console.log('saved', name, JSON.stringify(await page.evalJs('__game.batchStats')));
} catch (e) {
  console.error('ERR', e.message);
} finally {
  if (page.logs.length) console.log('--- console ---\n' + page.logs.slice(-12).join('\n'));
  await page.close();
}
