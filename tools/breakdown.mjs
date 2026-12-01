// 拆分：每个顶层组的网格数 / 三角形，以及各 pass 的 draw call
export default async (page) => {
  const r = await page.evalJs(`(() => {
    const { scene, renderer, pipe, world, camera } = __game;
    const rows = [];
    scene.children.forEach((c, i) => {
      let meshes = 0, tris = 0, shadow = 0, occ = 0, inst = 0;
      c.traverse(o => {
        if (!(o.isMesh || o.isPoints || o.isSprite) || !o.visible) return;
        meshes++;
        if (o.isInstancedMesh) inst++;
        const g = o.geometry; const n = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
        tris += n * (o.isInstancedMesh ? o.count : 1);
        if (o.castShadow) shadow++;
        if (o.layers.mask & 1) occ++;
      });
      rows.push({ i, name: c.name || c.type, kids: c.children.length, meshes, inst, shadow, occ, tris: Math.round(tris) });
    });
    rows.sort((a, b) => b.meshes - a.meshes);
    const info = renderer.info; info.autoReset = false;
    const measure = (fn) => { info.reset(); fn(); return info.render.calls; };
    const main = measure(() => { renderer.shadowMap.needsUpdate = false; renderer.shadowMap.autoUpdate = false; renderer.render(scene, camera); });
    const withShadow = measure(() => { renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); });
    info.autoReset = true;
    let mats = new Set(), progs = renderer.info.programs?.length;
    scene.traverse(o => o.material && mats.add(o.material));
    return { rows: rows.slice(0, 18), main, shadowPass: withShadow - main, materials: mats.size, programs: progs };
  })()`);
  console.log('main-pass calls', r.main, 'shadow-pass calls', r.shadowPass, 'materials', r.materials, 'programs', r.programs);
  console.table(r.rows);
};
