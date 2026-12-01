// 图鉴条目：每件东西的模型、操作、标注、色板
import * as THREE from 'three';
import { world, soft, glow, rbox, cyl, sph, box, lathe, group, haloTex, rand, rr, damp, TAU } from './core.js';
import { buildAnimalModel, ANIMALS } from './animals.js';
import { buildModel } from './items.js';
import { lacquerTex } from './muyu.js';
import { buildMantaModel } from './life.js';
import { t } from './i18n.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const at = (obj, x, y, z) => obj.localToWorld(V(x, y, z));
const ease = (k) => 1 - Math.pow(1 - k, 3);
const wiggle = (ctx, obj, amp = 0.08) =>
  ctx.anim((dt, t, k) => {
    obj.rotation.z = Math.sin(k * Math.PI * 6) * amp * (1 - k);
  }, 1.2);

// ---------- 木鱼 ----------
export const LACQUER = [
  { c: '#a8442c', name: t('朱漆', 'Vermilion') },
  { c: '#4e3528', name: t('乌木', 'Ebony') },
  { c: '#5f9a8a', name: t('青瓷', 'Celadon') },
  { c: '#c49a3c', name: t('金漆', 'Gold') },
  { c: '#c47f92', name: t('藕荷', 'Lotus Pink') },
];
function smokeSprites(parent, n = 6) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#cfd2dc', transparent: true, depthWrite: false, opacity: 0 }));
    s.userData.keep = true;
    s.userData.fx = true;
    parent.add(s);
    list.push({ s, ph: i / n });
  }
  return list;
}
const muyu = {
  key: 'muyu',
  name: t('木鱼', 'Wooden Fish'),
  desc: t('木鱼是空心的。木槌落下，声音在共鸣腔里转一圈，再从鱼口出来。', 'A wooden fish is hollow. When the mallet falls, the sound circles once inside the chamber, then leaves through the mouth.'),
  seeThrough: true,
  yaw: -0.4,
  build(g) {
    rbox(1.15, 0.16, 1.15, 0.07, soft('#a8382e'), 0, 0, 0, g);
    rbox(1.0, 0.03, 1.0, 0.02, soft('#e0b25a'), 0, 0.16, 0, g);
    const fish = group(g, 0, 0.19, 0);
    const lac = soft('#ffffff', { map: lacquerTex(LACQUER[world.flags?.muyuColor ?? 0]?.c), unique: true });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 48, 32), lac);
    body.scale.set(1.2, 0.86, 1.02);
    body.position.y = 0.36;
    body.userData.shell = true;
    fish.add(body);
    const cav = sph(0.33, soft('#3a1c12'), 0, 0.36, 0, fish, 32, 20);
    cav.scale.set(1.2, 0.8, 1.0);
    cav.userData.inner = true;
    const wave = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.012, 6, 40), glow('#ffd890', 1.6));
    wave.rotation.x = Math.PI / 2;
    wave.position.y = 0.36;
    wave.userData.inner = true;
    fish.add(wave);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 10, 24, Math.PI), soft('#8a3020'));
    handle.position.set(0, 0.7, -0.08);
    handle.rotation.y = Math.PI / 2;
    fish.add(handle);
    sph(0.06, soft('#e8be62'), 0, 0.78, -0.08, fish, 12, 10);
    // 木槌
    const mp = group(g, 0.95, 1.05, 0.55);
    g.updateMatrixWorld(true);
    mp.lookAt(g.localToWorld(V(0.12, 0.92, 0.12)));
    const arm = group(mp);
    const len = V(0.95, 1.05, 0.55).distanceTo(V(0.12, 0.92, 0.12));
    const stick = cyl(0.022, 0.026, len, soft('#c99a62'), 0, 0, 0, arm, 10);
    stick.rotation.x = Math.PI / 2;
    stick.position.set(0, 0, len / 2);
    const head = sph(0.085, soft('#efe2c8'), 0, 0, len, arm, 16, 12);
    head.scale.set(1, 1, 1.2);
    arm.rotation.x = -0.85;
    // 香炉
    const burner = group(g, -0.9, 0, 0.45);
    lathe([[0, 0], [0.12, 0], [0.17, 0.08], [0.16, 0.18], [0.18, 0.2], [0, 0.2]], soft('#8a7650'), burner, 20);
    const incense = cyl(0.008, 0.008, 0.34, soft('#7a4a2a'), 0, 0.18, 0, burner, 6);
    incense.visible = false;
    const ember = sph(0.014, glow('#ff7a3a', 3), 0, 0.52, 0, burner, 6, 4);
    ember.visible = false;
    ember.userData.keep = true;
    const smoke = smokeSprites(burner);
    return { g, fish, body, arm, head, handle, burner, incense, ember, smoke, lac, cav, wave, flipped: false, incenseT: 0 };
  },
  idle(p, dt, t) {
    p.wave.scale.setScalar(1 + ((t * 0.8) % 1) * 0.5);
    p.incenseT = Math.max(0, p.incenseT - dt);
    const on = p.incenseT > 0;
    p.incense.visible = p.ember.visible = on;
    p.smoke.forEach((o) => {
      const k = (t * 0.15 + o.ph) % 1;
      o.s.position.set(Math.sin(t * 0.7 + o.ph * 9) * 0.22 * k, 0.55 + k * 1.4, Math.cos(t * 0.5 + o.ph * 6) * 0.12 * k);
      o.s.scale.setScalar(0.1 + k * 0.4);
      o.s.material.opacity = on ? Math.sin(k * Math.PI) * 0.5 : 0;
    });
  },
  actions: [
    { label: t('敲一下', 'Strike'), run: (ctx) => strike(ctx) },
    {
      label: t('连敲十下', 'Strike ten'),
      run: (ctx) => {
        let n = 0;
        ctx.anim((dt, t) => {
          if (t > n * 0.22) {
            strike(ctx);
            n++;
          }
          return n < 10;
        });
      },
    },
    { label: t('点一炷香', 'Light incense'), run: (ctx) => void (ctx.parts.incenseT = 14) },
    {
      label: t('翻过来看看', 'Turn it over'),
      run: (ctx) => {
        const p = ctx.parts;
        p.flipped = !p.flipped;
        const from = p.fish.rotation.z, to = p.flipped ? Math.PI : 0;
        const y0 = p.fish.position.y, y1 = p.flipped ? 0.92 : 0.19;
        ctx.anim((dt, t, k) => {
          const e = ease(k);
          p.fish.rotation.z = from + (to - from) * e;
          p.fish.position.y = y0 + (y1 - y0) * e + Math.sin(k * Math.PI) * 0.4;
        }, 0.7);
        return p.flipped ? t('翻回来', 'Turn it back') : t('翻过来看看', 'Turn it over');
      },
    },
  ],
  labels: [
    { text: t('鱼口', 'Mouth'), at: (p) => at(p.body, 0, -0.18, 0.95) },
    { text: t('双鱼提手', 'Twin-fish Handle'), at: (p) => at(p.handle, 0, 0.15, 0) },
    { text: t('木槌', 'Mallet'), at: (p) => at(p.head, 0, 0, 0), side: 1 },
    { text: t('坐垫', 'Cushion'), at: (p) => at(p.g, 0.5, 0.1, 0.5), side: 1, dy: 20 },
    { text: t('香炉', 'Censer'), at: (p) => at(p.burner, 0, 0.18, 0), side: -1 },
    { text: t('共鸣腔', 'Sound Chamber'), at: (p) => at(p.cav, 0, 0, 0), inner: true, side: -1, dy: -70 },
  ],
  colors: LACQUER,
  colorIndex: () => world.flags?.muyuColor ?? 0,
  applyColor(ctx, c, k) {
    ctx.parts.lac.map = lacquerTex(c.c);
    ctx.parts.lac.needsUpdate = true;
    ctx.hooks.setMuyuColor(c.c, k);
  },
};
function strike(ctx) {
  const p = ctx.parts;
  world.sfx('knock', 1 + rr(-0.02, 0.02));
  ctx.hooks.tap();
  ctx.pop(t('功德 +1', 'Merit +1'), at(p.body, 0, 0.6, 0));
  ctx.anim((dt, t, k) => {
    p.arm.rotation.x = k < 0.25 ? -0.85 + (k / 0.25) * 0.89 : 0.04 - ease((k - 0.25) / 0.75) * 0.89;
    const s = k < 0.25 ? 0 : Math.sin((k - 0.25) * 18) * 0.06 * (1 - k);
    p.body.scale.set(1.2 * (1 + s * 0.6), 0.86 * (1 - s), 1.02 * (1 + s * 0.6));
  }, 0.38);
}

// ---------- 瓷灵 ----------
export const RIBBONS = [
  { c: ['#d26a5a', '#f2c2a8'], name: t('朱红', 'Vermilion') },
  { c: ['#6fa894', '#cfe6d6'], name: t('青瓷', 'Celadon') },
  { c: ['#d8a04a', '#f6e2a8'], name: t('赭金', 'Ochre Gold') },
  { c: ['#8a96d0', '#dfe2f6'], name: t('月白蓝', 'Moon Blue') },
  { c: ['#f2a0a0', '#f6c890', '#f2e69a', '#a8dca0', '#98d4e0', '#a8b0ec', '#d0a8e8'], name: t('九色', 'Nine Colours') },
];
const DEFAULT_RIBBON = { sheep: 0, cow: 1, chick: 2, rabbit: 3, deer: 4 };
function spiritDef(type, desc, labels) {
  return {
    key: type,
    name: ANIMALS[type].name,
    desc,
    seeThrough: true,
    yaw: -0.7,
    build(g) {
      const inner = group(g, 0, 0.16, 0);
      const p = buildAnimalModel(type, inner);
      p.inner = inner;
      p.g = g;
      // 瓷身作为外壳，透视时能看到里面的灵核
      p.body.traverse((o) => {
        if (o.isMesh && !o.material.userData?.ribbon && !o.userData.eyeOpen && !o.userData.eyeClosed) o.userData.shell = true;
      });
      p.head.traverse((o) => o.isMesh && (o.userData.shell = false));
      const core = sph(0.07, glow('#ffe6a0', 2.2), 0, 0, 0, p.body, 16, 12);
      core.userData.inner = true;
      p.core = core;
      p.lift = 0;
      p.sit = 0;
      p.eyes = 0;
      return p;
    },
    idle(p, dt, t) {
      p.inner.position.y = (0.16 + Math.sin(t * 1.4) * 0.05) * (1 - p.sit * 0.85);
      p.ribbon.userData.ribbon.uLift.value = damp(p.ribbon.userData.ribbon.uLift.value, p.lift - p.sit * 0.2, 2, dt);
      p.lift = Math.max(0, p.lift - dt * 0.25);
      p.eyes = Math.max(0, p.eyes - dt);
      p.head.traverse((o) => {
        if (o.userData.eyeOpen) o.visible = p.eyes > 0;
        if (o.userData.eyeClosed) o.visible = p.eyes <= 0;
      });
      p.core.scale.setScalar(1 + Math.sin(t * 2) * 0.12);
    },
    actions: [
      {
        label: t('摸摸头', 'Pat head'),
        run: (ctx) => {
          const p = ctx.parts;
          world.sfx('call', ANIMALS[type].note);
          ctx.pop('♥', at(p.head, 0, 0.25, 0));
          ctx.anim((dt, t, k) => {
            p.headP.rotation.x = Math.sin(k * Math.PI * 3) * 0.25 * (1 - k);
          }, 1.0);
        },
      },
      {
        label: t('打坐', 'Meditate'),
        run: (ctx) => {
          const p = ctx.parts;
          const to = p.sit > 0.5 ? 0 : 1;
          const from = p.sit;
          ctx.anim((dt, t, k) => void (p.sit = from + (to - from) * ease(k)), 0.9);
          return to ? t('起身', 'Stand up') : t('打坐', 'Meditate');
        },
      },
      { label: t('放飞飘带', 'Fly ribbon'), run: (ctx) => void (ctx.parts.lift = 1.8) },
      {
        label: t('睁开眼', 'Open eyes'),
        run: (ctx) => {
          ctx.parts.eyes = 2.2;
          ctx.pop('…!', at(ctx.parts.head, 0, 0.3, 0));
        },
      },
      {
        label: t('转一圈', 'Spin around'),
        run: (ctx) => {
          const p = ctx.parts;
          ctx.anim((dt, t, k) => void (p.inner.rotation.y = ease(k) * TAU), 1.2);
        },
      },
    ],
    labels: [...labels, { text: t('灵核', 'Spirit Core'), at: (p) => at(p.core, 0, 0, 0), inner: true, side: -1, dy: 26 }],
    colors: RIBBONS,
    colorIndex: () => world.flags?.ribbons?.[type] ?? DEFAULT_RIBBON[type],
    applyColor(ctx, c, k) {
      const rb = ctx.parts.ribbon;
      ctx.hooks.setRibbon(type, c.c, k, rb);
    },
  };
}
const ribbonAt = (p, k = 0.5) => {
  const m = p.ribbon.userData.mesh;
  return at(m, 0, 0.15 * k + 0.05, -m.userData.len * k);
};

// ---------- 石灯笼（部件名是真实的称呼） ----------
const STONES = [
  { c: '#c9bfb0', name: t('花岗', 'Granite') },
  { c: '#b4b2ac', name: t('青石', 'Bluestone') },
  { c: '#a7b094', name: t('苔石', 'Mossy') },
  { c: '#c8a284', name: t('赭石', 'Ochre') },
];
const lantern = {
  key: 'lantern',
  name: t('石灯笼', 'Stone Lantern'),
  desc: t('自下而上：基础、竿、中台、火袋、笠、宝珠。灯火放在火袋里。', 'From the bottom up: base, pole, platform, firebox, roof, jewel. The flame sits in the firebox.'),
  seeThrough: true,
  yaw: -0.6,
  build(g) {
    const stone = soft('#c9bfb0', { unique: true }), dark = soft('#a49a8e', { unique: true });
    const base = cyl(0.34, 0.38, 0.14, dark, 0, 0, 0, g, 6);
    const pole = cyl(0.11, 0.13, 0.7, stone, 0, 0.14, 0, g, 12);
    const mid = box(0.56, 0.12, 0.56, stone, 0, 0.84, 0, g);
    const fire = box(0.38, 0.36, 0.38, stone, 0, 0.96, 0, g);
    fire.userData.shell = true;
    const winM = glow('#ffcf7a', 0.25);
    [[0, 0.195, 0], [0, -0.195, Math.PI], [0.195, 0, Math.PI / 2], [-0.195, 0, -Math.PI / 2]].forEach(([x, z, ry]) => {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), winM);
      w.position.set(x, 1.14, z);
      w.rotation.y = ry;
      g.add(w);
    });
    const flame = sph(0.05, glow('#ffd27a', 2.6), 0, 1.12, 0, g, 12, 8);
    flame.scale.y = 1.5;
    flame.userData.inner = true;
    flame.userData.keep = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.32, 4), dark);
    roof.position.y = 1.48;
    roof.rotation.y = Math.PI / 4;
    g.add(roof);
    const jewel = sph(0.08, stone, 0, 1.7, 0, g, 14, 10);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffb347', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    halo.position.y = 1.14;
    halo.scale.setScalar(1.4);
    halo.userData.keep = true;
    g.add(halo);
    return { g, base, pole, mid, fire, roof, jewel, winM, halo, flame, lit: false, k: 0, mats: [stone, dark] };
  },
  idle(p, dt, t) {
    p.k = damp(p.k, p.lit ? 1 : 0, 4, dt);
    const f = 0.9 + Math.sin(t * 9) * 0.06;
    p.winM.color.set('#ffcf7a').multiplyScalar(0.25 + p.k * 2.4 * f);
    p.halo.material.opacity = p.k * 0.8 * f;
    p.flame.scale.set(1, 1.5 + Math.sin(t * 12) * 0.15, 1);
  },
  actions: [
    { label: t('点灯', 'Light'), run: (ctx) => ((ctx.parts.lit = !ctx.parts.lit) ? t('熄灯', 'Put out') : t('点灯', 'Light')) },
    { label: t('摇一摇', 'Shake'), run: (ctx) => wiggle(ctx, ctx.parts.g, 0.06) },
  ],
  labels: [
    { text: t('宝珠', 'Jewel'), at: (p) => at(p.jewel, 0, 0, 0), side: 1 },
    { text: t('笠', 'Roof'), at: (p) => at(p.roof, 0.25, 0, 0), side: -1 },
    { text: t('火袋', 'Firebox'), at: (p) => at(p.fire, 0.19, 0.05, 0), side: 1 },
    { text: t('中台', 'Platform'), at: (p) => at(p.mid, -0.25, 0, 0), side: -1 },
    { text: t('竿', 'Pole'), at: (p) => at(p.pole, 0.1, 0, 0), side: 1 },
    { text: t('基础', 'Base'), at: (p) => at(p.base, -0.3, 0, 0), side: -1 },
  ],
  colors: STONES,
  applyColor: (ctx, c) => ctx.parts.mats.forEach((m, i) => m.color.set(c.c).offsetHSL(0, 0, i ? -0.08 : 0)),
};

// ---------- 石塔 ----------
const pagoda = {
  key: 'pagoda',
  name: t('石塔', 'Pagoda'),
  desc: t('基坛上叠五层塔身与塔檐，顶上是相轮和宝珠。入夜会升起一道光柱。', 'Five storeys and five eaves stacked on a plinth, crowned with spire rings and a jewel. At night it raises a pillar of light.'),
  yaw: -0.5,
  build(g) {
    const stone = soft('#cfc2b0', { unique: true }), dark = soft('#a49686', { unique: true });
    const base = rbox(1.6, 0.3, 1.6, 0.05, dark, 0, 0, 0, g);
    let y = 0.3;
    const tiers = [];
    for (let i = 0; i < 5; i++) {
      const s = 1 - i * 0.14;
      tiers.push(box(0.8 * s, 0.55 * s, 0.8 * s, stone, 0, y, 0, g));
      y += 0.55 * s;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.85 * s, 0.18 * s, 4, 1), dark);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = y + 0.09 * s;
      g.add(roof);
      tiers.push(roof);
      y += 0.18 * s;
    }
    const rings = group(g, 0, y, 0);
    cyl(0.03, 0.03, 0.6, soft('#c9a24a'), 0, 0, 0, rings, 8);
    for (let i = 0; i < 5; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.11 - i * 0.012, 0.02, 6, 20), soft('#c9a24a'));
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.1 + i * 0.09;
      rings.add(r);
    }
    const jewel = sph(0.1, glow('#fff0c0', 1.4), 0, y + 0.72, 0, g, 16, 12);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 8, 16, 1, true).translate(0, 4, 0), new THREE.MeshBasicMaterial({ color: '#ffe9b0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = y + 0.72;
    beam.userData.keep = true;
    beam.userData.fx = true;
    g.add(beam);
    return { g, base, tiers, rings, jewel, beam, on: false, k: 0, mats: [stone, dark] };
  },
  idle(p, dt) {
    p.k = damp(p.k, p.on ? 1 : 0, 3, dt);
    p.beam.material.opacity = p.k * 0.55;
    p.beam.scale.set(1, Math.max(0.01, p.k), 1);
  },
  actions: [
    { label: t('升起光柱', 'Raise the light'), run: (ctx) => ((ctx.parts.on = !ctx.parts.on) ? t('收起光柱', 'Lower the light') : t('升起光柱', 'Raise the light')) },
    { label: t('摇一摇', 'Shake'), run: (ctx) => wiggle(ctx, ctx.parts.g, 0.04) },
  ],
  labels: [
    { text: t('宝珠', 'Jewel'), at: (p) => at(p.jewel, 0, 0, 0), side: 1 },
    { text: t('相轮', 'Spire Rings'), at: (p) => at(p.rings, 0.1, 0.3, 0), side: -1 },
    { text: t('塔檐', 'Eaves'), at: (p) => at(p.tiers[3], 0.5, 0, 0), side: 1 },
    { text: t('塔身', 'Storey'), at: (p) => at(p.tiers[0], -0.4, 0, 0), side: -1 },
    { text: t('基坛', 'Plinth'), at: (p) => at(p.base, 0.7, 0, 0.3), side: 1 },
  ],
  colors: STONES,
  applyColor: (ctx, c) => ctx.parts.mats.forEach((m, i) => m.color.set(c.c).offsetHSL(0, 0, i ? -0.08 : 0)),
};

// ---------- 直接沿用场景模型的条目 ----------
function itemDef(key, name, desc, labels, extra = {}) {
  return {
    key,
    name,
    desc,
    yaw: -0.5,
    build(g) {
      const inner = group(g);
      buildModel(key, inner);
      return { g, inner };
    },
    actions: extra.actions ?? [{ label: t('摇一摇', 'Shake'), run: (ctx) => wiggle(ctx, ctx.parts.inner, 0.07) }],
    labels,
    ...extra,
  };
}
const flags = itemDef(
  'flags',
  t('经幡', 'Prayer Flags'),
  t('五色依次是蓝、白、红、绿、黄，代表天、云、火、水、土。风吹过一次，便当作诵经一遍。', 'Blue, white, red, green, yellow: sky, cloud, fire, water, earth. Each time the wind passes through, it counts as one reading of the sutra.'),
  [t('蓝 · 天', 'Blue · Sky'), t('白 · 云', 'White · Cloud'), t('红 · 火', 'Red · Fire'), t('绿 · 水', 'Green · Water'), t('黄 · 土', 'Yellow · Earth')].map((text, i) => ({
    text,
    side: i < 2 ? -1 : i > 2 ? 1 : 0,
    dy: i === 2 ? -40 : 0,
    at: (p) => {
      const k = (i + 0.5) / 9;
      return at(p.inner, -1.05 + k * 2.1, 2.1 - Math.sin(k * Math.PI) * 0.3 - 0.18, 0);
    },
  })),
  {
    actions: [
      {
        label: t('起一阵风', 'Send a breeze'),
        run: (ctx) => {
          const mats = [];
          ctx.parts.inner.traverse((o) => o.isMesh && o.material.userData?.cloth && mats.push(o.material.userData.cloth));
          ctx.anim((dt, t, k) => mats.forEach((c) => (c.uAmp.value = 1.4 + Math.sin(k * Math.PI) * 3)), 4);
        },
      },
    ],
  }
);
const KOI = [{ c: '#ff7a2a', name: t('红白', 'Red & White') }, { c: '#ffc93a', name: t('黄金', 'Gold') }, { c: '#f4f0e8', name: t('白写', 'White') }, { c: '#3a3a44', name: t('墨衣', 'Ink') }];
const koi = {
  key: 'koi',
  name: t('锦鲤', 'Koi'),
  desc: t('放生进碧池的锦鲤。绕着池子慢慢游，喂一粒鱼食会转身过来。', 'A koi released into the jade pond. It circles slowly, and turns toward you when you feed it a pellet.'),
  yaw: -1.2,
  build(g) {
    const dish = lathe([[0, 0], [0.9, 0], [1.0, 0.12], [0.95, 0.16], [0.85, 0.06], [0, 0.06]], soft('#e8e2d6'), g, 40);
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.86, 40).rotateX(-Math.PI / 2), soft('#6fc8c4', { opacity: 0.55 }));
    water.position.y = 0.11;
    water.userData.keep = true;
    g.add(water);
    const fish = group(g, 0, 0.2, 0);
    const bodyM = soft('#ff7a2a', { unique: true });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.36, 8, 16).rotateX(Math.PI / 2), bodyM);
    body.scale.set(0.9, 0.62, 1);
    fish.add(body);
    const patch = sph(0.08, soft('#f8f4ec'), 0, 0.04, 0.06, fish, 14, 10);
    patch.scale.set(1, 0.45, 1.6);
    const tailP = group(fish, 0, 0, -0.26);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.2, 4).rotateX(-Math.PI / 2), bodyM);
    tail.scale.y = 0.25;
    tail.position.z = -0.08;
    tailP.add(tail);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 3), bodyM);
    fin.position.set(0, 0.07, 0.02);
    fin.rotation.x = -0.6;
    fish.add(fin);
    return { g, fish, tailP, body, fin, bodyM, feed: 0 };
  },
  idle(p, dt, t) {
    p.tailP.rotation.y = Math.sin(t * (6 + p.feed * 8)) * 0.4;
    p.feed = Math.max(0, p.feed - dt * 0.5);
    p.fish.position.y = 0.2 + Math.sin(t * 1.3) * 0.02;
  },
  actions: [
    { label: t('摆尾', 'Flick tail'), run: (ctx) => void (ctx.parts.feed = 1) },
    {
      label: t('喂一粒', 'Feed one'),
      run: (ctx) => {
        const p = ctx.parts;
        ctx.pop(t('啵', 'plip'), at(p.fish, 0, 0.2, 0.3));
        ctx.anim((dt, t, k) => void (p.fish.rotation.y = Math.sin(k * Math.PI) * 1.2), 1.4);
        p.feed = 1;
      },
    },
  ],
  labels: [
    { text: t('背鳍', 'Dorsal Fin'), at: (p) => at(p.fin, 0, 0.05, 0), side: -1 },
    { text: t('尾鳍', 'Tail Fin'), at: (p) => at(p.tailP, 0, 0, -0.1), side: 1 },
    { text: t('锦纹', 'Pattern'), at: (p) => at(p.fish, 0, 0.06, 0.08), side: 1, dy: -30 },
  ],
  colors: KOI,
  applyColor: (ctx, c) => ctx.parts.bodyM.color.set(c.c),
};
const manta = {
  key: 'manta',
  name: t('光鳐', 'Sky Manta'),
  desc: t('在云里游的光鳐。身上的光纹入夜更亮；石塔建成后，会来一只很大的。', 'A sky manta swimming through the clouds. Its light lines glow brighter at night; once the Pagoda is built, a very large one arrives.'),
  yaw: -0.8,
  build(g) {
    const inner = group(g, 0, 0.6, 0);
    const m = buildMantaModel(inner);
    m.body.rotation.x = -0.15;
    return { g, inner, ...m };
  },
  idle(p, dt, t) {
    p.inner.position.y = 0.6 + Math.sin(t * 1.2) * 0.08;
  },
  actions: [
    { label: t('振翅', 'Flap'), run: (ctx) => ctx.anim((dt, t, k) => void (ctx.parts.mat.userData.flap.uAmp.value = 0.35 + Math.sin(k * Math.PI) * 0.5), 2) },
    { label: t('点亮光纹', 'Light the lines'), run: (ctx) => ((ctx.parts.mat.emissiveIntensity = ctx.parts.mat.emissiveIntensity > 0.7 ? 0.3 : 1.6) > 1 ? t('熄灭光纹', 'Dim the lines') : t('点亮光纹', 'Light the lines')) },
  ],
  labels: [
    { text: t('胸鳍', 'Wing Fin'), at: (p) => at(p.body, 1.0, 0, -0.1), side: 1 },
    { text: t('光纹', 'Light Lines'), at: (p) => at(p.body, 0, 0.15, 0.2), side: -1, dy: -30 },
    { text: t('长尾', 'Long Tail'), at: (p) => at(p.body, 0, 0.08, -2.0), side: -1 },
  ],
};

export const FIGURES = [
  muyu,
  spiritDef('sheep', t('云团一样的瓷灵。墨色卷角，额点朱砂，平日闭目，偶尔会睁眼看你。', 'A spirit animal like a puff of cloud. Ink-dark curled horns and a cinnabar dot on the brow. Its eyes are usually closed, but now and then it opens them to look at you.'), [
    { text: t('墨角', 'Ink Horns'), at: (p) => at(p.head, 0.12, 0.06, 0.02), side: 1 },
    { text: t('朱砂', 'Cinnabar'), at: (p) => at(p.head, 0, 0.055, 0.18), side: -1, dy: -24 },
    { text: t('瓷身', 'Porcelain'), at: (p) => at(p.body, -0.28, 0.05, -0.05), side: -1 },
    { text: t('飞天飘带', 'Flying Ribbon'), at: (p) => ribbonAt(p), side: 1, dy: 20 },
  ]),
  spiritDef('chick', t('最小的瓷灵，金喙墨尾，走起路来一蹦一蹦。', 'The smallest spirit animal: a gold beak, an ink tail, and a hopping walk.'), [
    { text: t('金喙', 'Gold Beak'), at: (p) => at(p.head, 0, -0.01, 0.13), side: 1 },
    { text: t('墨尾', 'Ink Tail'), at: (p) => at(p.body, 0, 0.08, -0.2), side: -1 },
    { text: t('飘带', 'Ribbon'), at: (p) => ribbonAt(p), side: 1, dy: 20 },
  ]),
  spiritDef('cow', t('身形最宽的瓷灵，背上一抹墨晕，头顶金色月牙角。', 'The broadest spirit animal, with a wash of ink across its back and golden crescent horns.'), [
    { text: t('金月角', 'Crescent Horns'), at: (p) => at(p.head, 0.18, 0.16, 0), side: 1 },
    { text: t('墨晕', 'Ink Wash'), at: (p) => at(p.body, 0.08, 0.26, -0.1), side: -1, dy: -20 },
    { text: t('朱砂', 'Cinnabar'), at: (p) => at(p.head, 0, 0.1, 0.19), side: 1, dy: 24 },
    { text: t('飘带', 'Ribbon'), at: (p) => ribbonAt(p), side: -1, dy: 30 },
  ]),
  spiritDef('rabbit', t('耳尖像在墨里蘸过。移动时会轻轻地一蹦一蹦。', 'Its ear tips look dipped in ink. It moves in light little hops.'), [
    { text: t('墨耳尖', 'Ink Ear-tips'), at: (p) => at(p.head, 0.06, 0.32, -0.03), side: 1 },
    { text: t('朱砂', 'Cinnabar'), at: (p) => at(p.head, 0, 0.05, 0.13), side: -1 },
    { text: t('飘带', 'Ribbon'), at: (p) => ribbonAt(p), side: 1, dy: 20 },
  ]),
  spiritDef('deer', t('取自敦煌壁画里的九色鹿。金角会发光，身上有极淡的七彩。', 'The Nine-colour Deer from the Dunhuang murals. Its golden antlers glow, and its body carries the faintest rainbow.'), [
    { text: t('金角', 'Gold Antlers'), at: (p) => at(p.head, 0.12, 0.34, -0.03), side: 1 },
    { text: t('九色光泽', 'Nine-colour Sheen'), at: (p) => at(p.body, -0.2, 0.1, 0), side: -1 },
    { text: t('七彩飘带', 'Rainbow Ribbon'), at: (p) => ribbonAt(p), side: 1, dy: 24 },
  ]),
  itemDef('flowers', t('夜光花丛', 'Glowflowers'), t('白天是一丛小小的铃形花，入夜会自己发光。', 'By day, a clump of tiny bell-shaped flowers. At night they light up on their own.'), [
    { text: t('铃形花', 'Bell Flowers'), at: (p) => at(p.inner, 0.2, 0.42, 0.1), side: 1 },
    { text: t('叶丛', 'Leaves'), at: (p) => at(p.inner, -0.2, 0.15, 0), side: -1 },
  ]),
  itemDef('tree', t('圆冠树', 'Round Tree'), t('一只小羊化成的树。树冠是一团一团的。', 'A tree that one Sheep became. Its crown grows in soft round clumps.'), [
    { text: t('树冠', 'Crown'), at: (p) => at(p.inner, 0.5, 2.3, 0), side: 1 },
    { text: t('枝', 'Branch'), at: (p) => at(p.inner, -0.4, 1.7, -0.1), side: -1 },
    { text: t('干', 'Trunk'), at: (p) => at(p.inner, 0.15, 0.7, 0), side: 1 },
  ]),
  itemDef('sakura', t('樱花树', 'Cherry Tree'), t('小羊和小鸡一起化成的樱花，花瓣会随风飘到草地上。', 'A cherry tree that a Sheep and a Chick became together. Its petals drift on the wind onto the grass.'), [
    { text: t('花冠', 'Blossoms'), at: (p) => at(p.inner, 0.6, 2.0, 0.2), side: 1 },
    { text: t('枝', 'Branch'), at: (p) => at(p.inner, -0.55, 1.6, -0.2), side: -1 },
  ]),
  lantern,
  flags,
  koi,
  itemDef('moongate', t('月洞门', 'Moon Gate'), t('粉墙上开一个满月形的洞，穿过去是另一片风景。', 'A full-moon opening in a whitewashed wall. Step through, and there is another view.'), [
    { text: t('圆洞', 'Opening'), at: (p) => at(p.inner, 0.6, 1.05, 0), side: 1 },
    { text: t('瓦顶', 'Tiled Roof'), at: (p) => at(p.inner, -1.0, 2.28, 0), side: -1 },
    { text: t('粉墙', 'White Wall'), at: (p) => at(p.inner, 1.2, 0.5, 0.12), side: 1 },
  ]),
  pagoda,
  manta,
];
