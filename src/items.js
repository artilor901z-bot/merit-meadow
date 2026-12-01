// 可种下/建造的东西：夜光野花、圆冠树、樱花、石灯笼、经幡、月洞门、放生锦鲤（直接放进池里）、石塔
import * as THREE from 'three';
import {
  world, onUpdate, soft, glow, box, rbox, cyl, sph, ico, plane, group, tube, lathe, canvasTex, text, flag, glyphRow, applyLayers, hitProxy,
  clothMaterial, capeGeometry, rand, rr, pick, damp, smooth, clamp, TAU, haloTex, LAYER, ATMO, clothU,
} from './core.js';
import { petals } from './fx.js';
import { bush } from './world.js';
import { t } from './i18n.js';

export const ITEMS = [
  { id: 'flowers', name: t('夜光花丛', 'Glowflowers'), cost: { merit: 20 }, income: 0.05, r: 0.6, tip: t('白天是小花，夜里会发光', 'Small flowers by day, glowing at night') },
  { id: 'tree', name: t('圆冠树', 'Round Tree'), cost: { sheep: 1 }, income: 0.3, r: 1.0, tip: t('小羊化作一棵圆滚滚的树', 'A sheep becomes a round, plump tree') },
  { id: 'sakura', name: t('樱花树', 'Cherry Tree'), cost: { sheep: 1, chick: 1 }, income: 0.6, r: 1.05, tip: t('花瓣会随风飘落', 'Petals drift down on the wind') },
  { id: 'lantern', name: t('石灯笼', 'Stone Lantern'), cost: { cow: 1 }, income: 0.8, r: 0.5, tip: t('入夜后点亮', 'Lights up after dark') },
  { id: 'flags', name: t('经幡', 'Prayer Flags'), cost: { chick: 2, merit: 60 }, income: 1.0, r: 1.25, tip: t('风吹一次，便是诵经一遍', 'Each gust of wind is one recited sutra') },
  { id: 'koi', name: t('放生锦鲤', 'Released Koi'), cost: { rabbit: 1, chick: 1 }, income: 1.2, r: 0, pond: true, tip: t('不用放置，直接放进碧池', 'No placing needed. They go straight into the pond') },
  { id: 'moongate', name: t('月洞门', 'Moon Gate'), cost: { cow: 2, rabbit: 1 }, income: 2.0, r: 1.3, tip: t('圆圆的门，框住一片风景', 'A round gate that frames the view') },
  { id: 'pagoda', name: t('石塔', 'Pagoda'), cost: { deer: 1, cow: 2, sheep: 2 }, income: 6.0, r: 1.2, tip: t('据说会引来巨大的光鳐', 'Said to draw a giant sky manta') },
];
export const ITEM = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// 夜晚的地面暖光
function groundGlow(g, size, color = '#ffb347') {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: haloTex(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.position.y = 0.05;
  m.userData.fx = true;
  g.add(m);
  return m;
}

const M = {
  flowers(g) {
    const cols = ['#c9a2e8', '#e8a8d0', '#ffffff', '#b090e0', '#ffd8a0'];
    const stem = soft('#5f9a48');
    const heads = group(g);
    const mats = cols.map((c) => soft(c, { rim: 1.5, emissive: c, ei: 0, unique: true }));
    for (let i = 0; i < 14; i++) {
      const a = rand() * TAU, d = Math.sqrt(rand()) * 0.5, h = rr(0.25, 0.5);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      cyl(0.008, 0.01, h, stem, x, 0, z, g, 5);
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.08, 12, 1, true), pick(mats));
      bell.position.set(x, h, z);
      bell.rotation.x = Math.PI;
      bell.material.side = THREE.DoubleSide;
      heads.add(bell);
    }
    bush(g, 0.1, -0.1, 0.1, 0.35, ['#6fa040', '#88b44a']);
    const pool = groundGlow(g, 1.6, '#d8b0ff');
    return (dt, t) => {
      heads.rotation.z = Math.sin(t * 1.6 + g.position.x) * 0.05;
      const n = world.tod.night;
      mats.forEach((m) => (m.emissiveIntensity = n * 1.6));
      pool.material.opacity = n * 0.35;
    };
  },
  tree(g) {
    const bark = soft('#7a5a48', { rim: 0.8, hard: true });
    cyl(0.13, 0.2, 1.7, bark, 0, 0, 0, g, 12);
    tube([new THREE.Vector3(0, 1.1, 0), new THREE.Vector3(0.35, 1.5, 0.1), new THREE.Vector3(0.55, 1.8, 0.15)], 0.07, bark, g, 10, 6);
    tube([new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(-0.3, 1.6, -0.1), new THREE.Vector3(-0.5, 1.95, -0.1)], 0.06, bark, g, 10, 6);
    const crown = group(g);
    const pal = ['#5f9a48', '#7ab04c', '#8cbc52', '#4f8a46'];
    [[0, 2.2, 0, 0.85], [0.55, 1.95, 0.2, 0.62], [-0.55, 2.0, -0.15, 0.62], [0.1, 2.0, 0.55, 0.55], [-0.1, 2.0, -0.55, 0.55]].forEach(([x, y, z, r]) => {
      for (let k = 0; k < 3; k++) ico(r * rr(0.55, 0.75), soft(pick(pal), { rim: 1.6, hard: true, leafy: true }), x + rr(-0.3, 0.3) * r, y + rr(-0.2, 0.25) * r, z + rr(-0.3, 0.3) * r, crown, 2).scale.y = 0.85;
      ico(r * 0.45, soft('#b8d468', { rim: 1.8, hard: true, leafy: true }), x + r * 0.2, y + r * 0.45, z + r * 0.2, crown, 2).scale.y = 0.7;
    });
    return (dt, t) => {
      crown.rotation.z = Math.sin(t * 1.1 + g.position.x * 0.7) * 0.025;
      crown.rotation.x = Math.cos(t * 0.9 + g.position.z * 0.7) * 0.02;
    };
  },
  sakura(g) {
    const bark = soft('#5a3e38', { rim: 0.8, hard: true });
    cyl(0.12, 0.2, 1.4, bark, 0, 0, 0, g, 12);
    tube([new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(0.45, 1.3, 0.1), new THREE.Vector3(0.75, 1.55, 0.2)], 0.07, bark, g, 10, 6);
    tube([new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(-0.4, 1.4, -0.2), new THREE.Vector3(-0.65, 1.7, -0.25)], 0.065, bark, g, 10, 6);
    const crown = group(g);
    const pal = ['#ffb3c9', '#ffc8d8', '#f59ab8', '#ffd8e4'];
    [[0, 1.95, 0, 0.75], [0.7, 1.75, 0.2, 0.55], [-0.65, 1.85, -0.2, 0.55], [0.15, 1.8, 0.6, 0.5], [-0.15, 1.85, -0.6, 0.5], [0.3, 2.35, -0.2, 0.45]].forEach(([x, y, z, r]) => {
      for (let k = 0; k < 3; k++) ico(r * rr(0.55, 0.75), soft(pick(pal), { rim: 1.7, hard: true, leafy: true }), x + rr(-0.3, 0.3) * r, y + rr(-0.2, 0.25) * r, z + rr(-0.3, 0.3) * r, crown, 2).scale.y = 0.82;
    });
    let acc = rand() * 2;
    return (dt, t) => {
      crown.rotation.z = Math.sin(t * 1.2 + g.position.x) * 0.025;
      acc += dt;
      if (acc > 0.45 && g.scale.x > 0.95) {
        acc = 0;
        const p = g.position;
        petals({ x: p.x + rr(-0.8, 0.8), y: p.y + rr(1.6, 2.2), z: p.z + rr(-0.8, 0.8) }, 1, { color: ['#ffc6d9', '#ffe0ea', '#ff9fbf'], speed: 0.3, up: 0.1, life: 4, grav: 0.25, flutter: 2 });
      }
    };
  },
  lantern(g) {
    const stone = soft('#c8bcae', { rim: 1.2, hard: true }), dark = soft('#9a9088', { rim: 1.0, hard: true });
    cyl(0.32, 0.36, 0.12, dark, 0, 0, 0, g, 6);
    cyl(0.1, 0.12, 0.65, stone, 0, 0.12, 0, g, 10);
    box(0.5, 0.1, 0.5, stone, 0, 0.77, 0, g);
    const win = glow('#ffcf7a', 0.2);
    box(0.34, 0.32, 0.34, stone, 0, 0.87, 0, g);
    [[0, 0.176, 0], [0, -0.176, Math.PI], [0.176, 0, Math.PI / 2], [-0.176, 0, -Math.PI / 2]].forEach(([x, z, ry]) => {
      const w = plane(0.17, 0.17, win, g);
      w.position.set(x, 1.03, z);
      w.rotation.y = ry;
    });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.3, 4), dark);
    roof.position.y = 1.34;
    roof.rotation.y = Math.PI / 4;
    g.add(roof);
    sph(0.07, stone, 0, 1.52, 0, g, 10, 8);
    ico(0.3, soft('#7aa64a', { rim: 1, hard: true }), 0.25, 0.05, 0.2, g, 2).scale.set(1, 0.4, 1);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: new THREE.Color('#ffb347'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
    halo.position.y = 1.03;
    halo.scale.setScalar(1.8);
    halo.userData.fx = true;
    g.add(halo);
    const pool = groundGlow(g, 1.8);
    return (dt, t) => {
      const n = world.tod.night;
      const f = 0.92 + Math.sin(t * 7 + g.position.x) * 0.05 + Math.sin(t * 13) * 0.03;
      win.color.set('#ffcf7a').multiplyScalar(0.25 + n * 2.6 * f);
      halo.material.opacity = n * 0.75 * f;
      pool.material.opacity = n * 0.55;
    };
  },
  flags(g) {
    const wood = soft('#8a6a50', { rim: 1.0 });
    cyl(0.05, 0.06, 2.2, wood, -1.05, 0, 0, g, 10);
    cyl(0.05, 0.06, 2.2, wood, 1.05, 0, 0, g, 10);
    sph(0.07, soft('#e8be62', { rim: 1.5 }), -1.05, 2.22, 0, g, 10, 8);
    sph(0.07, soft('#e8be62', { rim: 1.5 }), 1.05, 2.22, 0, g, 10, 8);
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      pts.push(new THREE.Vector3(-1.05 + k * 2.1, 2.1 - Math.sin(k * Math.PI) * 0.3, 0));
    }
    tube(pts, 0.01, soft('#4a3a30'), g, 24, 4);
    const cols = ['#3a6ac8', '#f4f0e6', '#c8483e', '#4a9a5a', '#e8be42'];
    for (let i = 0; i < 9; i++) {
      const k = (i + 0.5) / 9;
      const m = new THREE.Mesh(capeGeometry(0.18, 0.32, 0.0, 0.02, 2, 6), clothMaterial(cols[i % 5], { trim: '#ffffff', glyph: true, amp: 1.4 }));
      m.position.set(-1.05 + k * 2.1, 2.1 - Math.sin(k * Math.PI) * 0.3, 0);
      m.rotation.x = -Math.PI / 2;
      g.add(m);
    }
    return null;
  },
  moongate(g) {
    const wall = soft('#f2ece2', { rim: 1.0, hard: true }), tileM = soft('#6f7c86', { rim: 1.2 }), stone = soft('#c8b8a4', { rim: 1.0, hard: true });
    const shape = new THREE.Shape();
    shape.moveTo(-1.4, 0);
    shape.lineTo(1.4, 0);
    shape.lineTo(1.4, 2.2);
    shape.lineTo(-1.4, 2.2);
    shape.lineTo(-1.4, 0);
    const hole = new THREE.Path();
    hole.absarc(0, 1.05, 0.82, 0, TAU, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 48 });
    geo.translate(0, 0, -0.12);
    const w = new THREE.Mesh(geo, wall);
    g.add(w);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.05, 10, 64), stone);
    rim.position.y = 1.05;
    g.add(rim);
    // 瓦顶
    const cap = box(3.1, 0.12, 0.5, tileM, 0, 2.2, 0, g);
    const ridge = box(3.2, 0.08, 0.14, soft('#4c5560'), 0, 2.32, 0, g);
    [-1, 1].forEach((s) => {
      const tip = box(0.35, 0.08, 0.5, tileM, s * 1.65, 2.25, 0, g);
      tip.rotation.z = s * 0.3;
    });
    box(3.0, 0.14, 0.4, stone, 0, 0, 0, g);
    bush(g, 1.6, 0, 0.5, 0.6);
    bush(g, -1.7, 0, -0.4, 0.55);
    return null;
  },
  pagoda(g) {
    const stone = soft('#cfc2b0', { rim: 1.2, hard: true }), dark = soft('#a49686', { rim: 1.1, hard: true });
    rbox(1.6, 0.3, 1.6, 0.05, dark, 0, 0, 0, g);
    let y = 0.3;
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const s = 1 - i * 0.14;
      box(0.8 * s, 0.55 * s, 0.8 * s, stone, 0, y, 0, g);
      y += 0.55 * s;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.85 * s, 0.18 * s, 4, 1), dark);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = y + 0.09 * s;
      g.add(roof);
      y += 0.18 * s;
    }
    const finial = lathe([[0, 0], [0.08, 0], [0.12, 0.08], [0.06, 0.2], [0.1, 0.3], [0.04, 0.45], [0, 0.6]], soft('#e0b85a', { rim: 1.6 }), g, 16);
    finial.position.y = y;
    const jewel = sph(0.12, glow('#fff0c0', 2.0), 0, y + 0.7, 0, g, 16, 12);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#fff2c8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4, fog: false }));
    halo.position.y = y + 0.7;
    halo.scale.setScalar(2.4);
    halo.userData.fx = true;
    g.add(halo);
    // 夜里升起的光柱（风之旅人）
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.35, 60, 16, 1, true).translate(0, 30, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uTime: clothU.uTime, uNight: ATMO.uNight },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uTime, uNight; varying vec2 vUv;
          void main(){ float a = (1.0 - vUv.y) * (0.6 + 0.4 * sin(uTime * 1.2 + vUv.y * 20.0)) * (0.15 + uNight * 0.85);
            gl_FragColor = vec4(vec3(1.0, 0.94, 0.78) * a, a); }`,
      })
    );
    beam.position.y = y + 0.7;
    beam.userData.fx = true;
    g.add(beam);
    bush(g, 0.9, 0, 0.6, 0.55);
    bush(g, -0.9, 0, -0.5, 0.5);
    return (dt, t) => {
      halo.scale.setScalar(2.2 + Math.sin(t * 2) * 0.2 + world.tod.night * 1.5);
      jewel.material.color.set('#fff0c0').multiplyScalar(1.6 + world.tod.night * 1.6);
    };
  },
};

// ---------- 放置的物件 ----------
export const placed = [];
export const buildModel = (id, g) => M[id]?.(g);
export function createItem(scene, id, x, y, z, ry, instant) {
  const g = group(scene, x, y, z, ry);
  const anim = M[id](g);
  hitProxy(g, Math.max(0.7, ITEM[id].r), () => world.openFigure?.(id), 0, 0.9, 0);
  applyLayers(g);
  const it = { id, g, anim, grow: instant ? 1 : 0, x, z, ry };
  g.scale.setScalar(instant ? 1 : 0.001);
  placed.push(it);
  return it;
}
onUpdate((dt, t) => {
  for (const it of placed) {
    if (it.wait) continue;
    if (it.grow < 1) {
      it.grow = Math.min(1, it.grow + dt / 1.1);
      const k = it.grow;
      const s = k < 0.6 ? smooth(k / 0.6) * 1.15 : 1.15 - Math.sin(((k - 0.6) / 0.4) * Math.PI * 0.5) * 0.15;
      it.g.scale.set(s, Math.max(0.001, k < 0.6 ? smooth(k / 0.6) * 1.2 : 1.2 - ((k - 0.6) / 0.4) * 0.2), s);
    }
    it.anim?.(dt, t);
  }
});

// 半透明预览
const ghostOk = new THREE.MeshBasicMaterial({ color: '#e8fff0', transparent: true, opacity: 0.42, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: '#ffb0a0', transparent: true, opacity: 0.42, depthWrite: false });
export function createGhost(scene, id) {
  const g = group(scene);
  M[id](g);
  const meshes = [];
  g.traverse((o) => {
    const wasFx = o.userData.fx;
    o.userData.fx = true;
    if (o.isMesh && wasFx) o.visible = false;
    else if (o.isMesh) {
      o.material = ghostOk;
      o.castShadow = false;
      meshes.push(o);
    }
    if (o.isSprite) o.visible = false;
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(ITEM[id].r - 0.06, ITEM[id].r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }));
  ring.position.y = 0.06;
  g.add(ring);
  g.traverse((o) => (o.layers.mask = 1 << LAYER.MAIN));
  return {
    g,
    set(ok) {
      meshes.forEach((m) => (m.material = ok ? ghostOk : ghostBad));
      ring.material.color.set(ok ? '#ffffff' : '#ff9a8a');
    },
    dispose() {
      scene.remove(g);
    },
  };
}
