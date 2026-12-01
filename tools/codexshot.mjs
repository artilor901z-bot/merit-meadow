import { SHOWCASE } from './bench-lib.mjs';
export default async (page) => {
  await page.evalJs(SHOWCASE);
  await page.goto('file:///C:/Users/pc/muyu-meadow/dist/index.html');
  await page.wait(6500);
  await page.evalJs(`(() => { __game.world.openFigure('deer'); return 1; })()`);
  await page.wait(2500);
  await page.shot(process.env.OUT + '/codex.png');
};
