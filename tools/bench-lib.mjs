export const MIDGAME = `(() => {
  const g = __game.game;
  const want = ['pagoda','moongate','moongate','flags','flags','lantern','lantern','lantern','sakura','sakura','sakura','sakura','tree','tree','tree','tree','tree','flowers','flowers','flowers','flowers','flowers'];
  const items = [];
  let k = 0;
  for (const id of want) {
    for (let tries = 0; tries < 400; tries++, k++) {
      const a = k * 2.399, r = 3.2 + (k % 37) * 0.17;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (g.canPlace(id, x, z) && !items.some(o => Math.hypot(o.x - x, o.z - z) < 2.2)) { items.push({ id, x: +x.toFixed(2), z: +z.toFixed(2), ry: +(a % 6.28).toFixed(2) }); break; }
    }
  }
  items.push({ id: 'koi', x: 0, z: 0, ry: 0 }, { id: 'koi', x: 0, z: 0, ry: 0 });
  const save = { v: 1, merit: 5000, total: 90000, taps: 900, guest: 40, prevAt: 80000, nextAt: 99000, items,
    animals: ['sheep','sheep','sheep','chick','chick','cow','cow','rabbit','rabbit','deer','sheep','cow'],
    flags: { firstGuest: true, firstBuild: true, seen: { muyu: 1, manta: 1, sheep: 1, chick: 1, cow: 1, rabbit: 1, deer: 1, flowers: 1, tree: 1, sakura: 1, lantern: 1, flags: 1, koi: 1, moongate: 1, pagoda: 1 } },
    tod: 0.18, last: Date.now() };
  localStorage.setItem('muyu-meadow-v2', JSON.stringify(save));
  Storage.prototype.setItem = function () {}; // 防止 beforeunload 自动存档把它覆盖掉
  return items.length;
})()`;

// 截图用的存档：建筑数量和 MIDGAME 一样，但中间留空（石塔放在后方），化身和木鱼不被挡住
export const SHOWCASE = `(() => {
  const g = __game.game;
  const want = [['pagoda', -2.4], ['moongate', 2.2], ['moongate', -1.0], ['flags', 0.9], ['flags', -0.6], ['lantern', 1.6], ['lantern', -2.1], ['lantern', 0.3],
    ['sakura', 2.7], ['sakura', -2.8], ['sakura', 1.2], ['sakura', -1.6], ['tree', 3.0], ['tree', -3.1], ['tree', 2.0], ['tree', -0.2], ['tree', 0.6],
    ['flowers', 1.9], ['flowers', -1.3], ['flowers', 2.5], ['flowers', -2.6], ['flowers', 0.0]];
  const items = [];
  for (const [id, a0] of want) {
    let done = false;
    for (let r = 5.0; r < 10.5 && !done; r += 0.35)
      for (let da = 0; da < 0.9 && !done; da += 0.12) for (const s of [1, -1]) {
        const a = a0 + s * da - Math.PI / 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        // 镜头前方（z>3、|x|<3）留给石板路和来客
        if (z > 2.5 && Math.abs(x) < 3.2) continue;
        if (g.canPlace(id, x, z) && !items.some(o => Math.hypot(o.x - x, o.z - z) < 2.3)) { items.push({ id, x: +x.toFixed(2), z: +z.toFixed(2), ry: +a.toFixed(2) }); done = true; break; }
      }
  }
  items.push({ id: 'koi', x: 0, z: 0, ry: 0 }, { id: 'koi', x: 0, z: 0, ry: 0 });
  const save = { v: 1, merit: 5000, total: 90000, taps: 900, guest: 40, prevAt: 80000, nextAt: 99000, items,
    animals: ['sheep','sheep','sheep','chick','chick','cow','cow','rabbit','rabbit','deer','sheep','cow'],
    flags: { firstGuest: true, firstBuild: true, seen: { muyu: 1, manta: 1, sheep: 1, chick: 1, cow: 1, rabbit: 1, deer: 1, flowers: 1, tree: 1, sakura: 1, lantern: 1, flags: 1, koi: 1, moongate: 1, pagoda: 1 } },
    tod: 0.18, last: Date.now() };
  localStorage.setItem('muyu-meadow-v2', JSON.stringify(save));
  Storage.prototype.setItem = function () {};
  return items.length;
})()`;
