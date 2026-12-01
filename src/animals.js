// 小生灵（禅意）：象牙白的瓷灵，闭目安详，额点朱砂，耳角尾尖蘸墨，身后拖着飞天飘带，悬浮而行
// 小羊、小牛、小鸡、小兔、九色鹿 —— 自主行为、听经打坐、化作草木
import * as THREE from 'three';
import {
  world, onUpdate, soft, glow, cyl, sph, ico, group, canvasTex, hitProxy, removeHits, emote, applyLayers, patchAtmo, RAMP, clothU,
  rand, rr, pick, damp, clamp, smooth, angDiff, dampAng, yawTo, TAU, haloTex, ATMO,
} from './core.js';
import { H, isFree, inIsland, obstacles, pondDist } from './world.js';
import { sparkle, pillar, orb, ring } from './fx.js';
import { t } from './i18n.js';

export const ANIMALS = {
  sheep: { name: t('小羊', 'Sheep'), speed: 0.5, r: 0.42, say: t('咩', 'Baa'), note: 0, ribbon: ['#d26a5a', '#f2c2a8'] },
  cow: { name: t('小牛', 'Cow'), speed: 0.42, r: 0.55, say: t('哞', 'Moo'), note: 1, ribbon: ['#6fa894', '#cfe6d6'] },
  chick: { name: t('小鸡', 'Chick'), speed: 0.7, r: 0.25, say: t('啾', 'Cheep'), note: 2, ribbon: ['#d8a04a', '#f6e2a8'] },
  rabbit: { name: t('小兔', 'Rabbit'), speed: 0.75, r: 0.3, say: '♪', note: 3, ribbon: ['#8a96d0', '#dfe2f6'] },
  deer: { name: t('九色鹿', 'Nine-colour Deer'), speed: 0.55, r: 0.5, say: t('呦呦', 'Yoo-yoo'), note: 4, ribbon: ['#f2a0a0', '#f6c890', '#f2e69a', '#a8dca0', '#98d4e0', '#a8b0ec', '#d0a8e8'] },
};

// ---------- 材质 ----------
const IVORY = '#f4efe5';
const porcelain = (c = IVORY, k = 0.07) => soft(c, { rim: 1.35, emissive: c, ei: k });
const inkM = () => soft('#3a3f4e', { rim: 1.2, emissive: '#3a3f4e', ei: 0.04 });
const goldM = () => soft('#e2bc6a', { rim: 1.8, emissive: '#ffd890', ei: 0.35 });

// 飞天飘带
export function ribbonTexture(colors) {
  return canvasTex(64, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, h, 0, 0);
    colors.forEach((c, i) => gr.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), c));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255, 236, 190, 0.95)';
    g.fillRect(0, 0, 5, h);
    g.fillRect(w - 5, 0, 5, h);
  });
}
function ribbonMaterial(colors, glowy) {
  const tex = ribbonTexture(colors);
  const m = new THREE.MeshToonMaterial({ color: '#ffffff', map: tex, gradientMap: RAMP, side: THREE.DoubleSide, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: glowy ? 0.25 : 0.08 });
  const local = { uPhase: { value: rand() * 10 }, uLift: { value: 0 } };
  m.userData.ribbon = local;
  m.userData.glowy = glowy;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, clothU, local);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uPhase, uLift;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float v = uv.y;
        float tw = sin(uTime * 1.5 + uPhase + v * 4.0) * 1.2 * v;
        float x0 = transformed.x;
        transformed.x = x0 * cos(tw);
        transformed.y += x0 * sin(tw);
        float ph = uTime * 1.9 + uPhase - v * 5.5;
        transformed.y += sin(ph) * 0.13 * v + v * v * (0.22 + uLift * 0.25);
        transformed.x += sin(ph * 0.8 + 1.7) * 0.22 * v;
        transformed.z *= 1.0 + uLift * 0.18;`
      );
    patchAtmo(sh, { rim: 1.2 });
  };
  m.customProgramCacheKey = () => 'ribbon';
  return m;
}
function ribbonGeometry(len, w, n = 28) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= n; j++) {
    const v = j / n;
    const ww = w * (1 - 0.6 * v);
    pos.push(-ww / 2, 0, -v * len, ww / 2, 0, -v * len);
    uv.push(0, v, 1, v);
  }
  for (let j = 0; j < n; j++) {
    const a = j * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}
function ribbon(parent, cfg, x, y, z, len, w) {
  const mat = ribbonMaterial(cfg.ribbon, cfg.ribbon.length > 2);
  const m = new THREE.Mesh(ribbonGeometry(len, w), mat);
  m.position.set(x, y, z);
  m.userData.noShadow = true;
  m.userData.len = len;
  parent.add(m);
  mat.userData.mesh = m;
  return mat;
}
// 闭着的眼睛 ‿ ‿ 与额头的朱砂
function serene(head, x, y, z, r = 0.03, seal = true) {
  const ink = inkM();
  [-1, 1].forEach((s) => {
    const e = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.22, 6, 14, Math.PI), ink);
    e.position.set(s * x, y, z);
    e.rotation.z = Math.PI;
    e.userData.eyeClosed = true;
    head.add(e);
    const o = sph(r * 0.72, ink, s * x, y - r * 0.3, z, head, 12, 10);
    o.scale.set(0.85, 1.1, 0.5);
    o.visible = false;
    o.userData.eyeOpen = true;
    const hl = sph(r * 0.22, glow('#ffffff', 1.2), s * x - r * 0.2, y - r * 0.05, z + r * 0.3, head, 6, 4);
    hl.visible = false;
    hl.userData.eyeOpen = true;
  });
  if (seal) {
    const d = sph(r * 0.45, soft('#d8483a', { rim: 1.0, emissive: '#d8483a', ei: 0.4 }), 0, y + r * 2.2, z + r * 0.1, head, 10, 8);
    d.scale.z = 0.5;
  }
}
// 墨染尖端：一节墨色的小球/胶囊
function inkTip(parent, x, y, z, r, sy = 1) {
  const m = sph(r, inkM(), x, y, z, parent, 14, 10);
  m.scale.y = sy;
  return m;
}

const BUILD = {
  sheep(g, cfg) {
    const body = group(g, 0, 0.36, 0);
    const ivory = porcelain();
    sph(0.3, ivory, 0, 0, 0, body, 32, 24).scale.set(1.0, 0.82, 1.18);
    [[0.12, 0.17, 0.1], [-0.12, 0.17, 0.05], [0, 0.2, -0.12]].forEach(([x, y, z]) => sph(0.16, ivory, x, y, z, body, 24, 16));
    const headP = group(body, 0, 0.06, 0.32);
    const head = group(headP);
    sph(0.13, ivory, 0, 0, 0.05, head, 24, 18).scale.set(0.95, 0.95, 1.1);
    serene(head, 0.05, 0.0, 0.17, 0.025);
    // 墨色的卷角
    [-1, 1].forEach((s) => {
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 8, 18, Math.PI * 1.6), inkM());
      horn.position.set(s * 0.11, 0.06, 0.02);
      horn.rotation.set(0, s * Math.PI / 2, 0.6);
      head.add(horn);
    });
    inkTip(body, 0, 0.05, -0.36, 0.06);
    const rb = ribbon(body, cfg, 0, 0.2, 0.18, 1.15, 0.2);
    return { body, headP, head, bodyY: 0.36, ribbon: rb };
  },
  cow(g, cfg) {
    const body = group(g, 0, 0.42, 0);
    const ivory = porcelain();
    sph(0.36, ivory, 0, 0, 0, body, 32, 24).scale.set(1.12, 0.74, 1.3);
    // 背上一抹墨晕
    const wash = sph(0.26, soft('#8a90a0', { rim: 1.2, emissive: '#8a90a0', ei: 0.05 }), 0.08, 0.19, -0.1, body, 24, 16);
    wash.scale.set(0.75, 0.22, 0.9);
    const headP = group(body, 0, 0.06, 0.44);
    const head = group(headP);
    sph(0.17, ivory, 0, 0, 0.03, head, 24, 18).scale.set(1.05, 0.92, 1.05);
    sph(0.09, porcelain('#f2e2da'), 0, -0.06, 0.15, head, 18, 12).scale.set(1.3, 0.75, 0.8);
    serene(head, 0.07, 0.03, 0.17, 0.03);
    [-1, 1].forEach((s) => {
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 18, Math.PI * 0.7), goldM());
      horn.position.set(s * 0.12, 0.12, 0);
      horn.rotation.set(0, 0, s > 0 ? 0.2 : Math.PI - 0.2 - Math.PI * 0.7);
      head.add(horn);
      const ear = sph(0.05, ivory, s * 0.18, 0.02, -0.02, head, 14, 10);
      ear.scale.set(1.5, 0.45, 0.8);
    });
    inkTip(body, 0, 0.02, -0.46, 0.06);
    const rb = ribbon(body, cfg, 0, 0.24, 0.26, 1.4, 0.24);
    return { body, headP, head, bodyY: 0.42, ribbon: rb };
  },
  chick(g, cfg) {
    const body = group(g, 0, 0.24, 0);
    const cream = porcelain('#f6ead0');
    sph(0.16, cream, 0, 0, 0, body, 28, 20).scale.set(1, 0.95, 1.15);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 16).rotateX(-Math.PI / 2 - 0.5), inkM());
    tail.position.set(0, 0.06, -0.18);
    body.add(tail);
    const headP = group(body, 0, 0.13, 0.07);
    const head = group(headP);
    sph(0.11, cream, 0, 0, 0, head, 24, 18);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 12).rotateX(Math.PI / 2), goldM());
    beak.position.set(0, -0.01, 0.12);
    head.add(beak);
    serene(head, 0.045, 0.02, 0.095, 0.018);
    const rb = ribbon(body, cfg, 0, 0.1, 0.02, 0.75, 0.13);
    return { body, headP, head, bodyY: 0.24, ribbon: rb };
  },
  rabbit(g, cfg) {
    const body = group(g, 0, 0.24, 0);
    const ivory = porcelain();
    sph(0.18, ivory, 0, 0, 0, body, 28, 20).scale.set(1, 0.85, 1.15);
    const headP = group(body, 0, 0.13, 0.13);
    const head = group(headP);
    sph(0.13, ivory, 0, 0, 0, head, 24, 18).scale.set(1, 0.95, 1.02);
    serene(head, 0.05, 0.0, 0.115, 0.022);
    const ears = [-1, 1].map((s) => {
      const e = group(head, s * 0.05, 0.09, -0.03);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 8, 14), ivory);
      m.position.y = 0.11;
      m.scale.z = 0.55;
      e.add(m);
      inkTip(e, 0, 0.22, 0, 0.034, 1.4).scale.z = 0.55;
      e.rotation.z = -s * 0.18;
      e.rotation.x = -0.2;
      return e;
    });
    inkTip(body, 0, 0.02, -0.2, 0.05);
    const rb = ribbon(body, cfg, 0, 0.12, 0.08, 0.85, 0.15);
    return { body, headP, head, bodyY: 0.24, ears, hopper: true, ribbon: rb };
  },
  deer(g, cfg) {
    // 九色鹿：身上有极淡的彩虹光泽
    const sheen = canvasTex(256, 64, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, w, 0);
      cfg.ribbon.forEach((col, i) => gr.addColorStop(i / (cfg.ribbon.length - 1), col));
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    });
    const ivory = soft('#f2eee6', { rim: 1.4, emissive: '#ffffff', ei: 0.16, unique: true });
    ivory.emissiveMap = sheen;
    const body = group(g, 0, 0.62, 0);
    body.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.38, 12, 24).rotateX(Math.PI / 2), ivory));
    const neck = cyl(0.07, 0.1, 0.36, ivory, 0, 0.05, 0.28, body, 20);
    neck.rotation.x = 0.55;
    const headP = group(body, 0, 0.36, 0.43);
    const head = group(headP);
    sph(0.11, ivory, 0, 0, 0, head, 24, 18).scale.set(0.9, 0.95, 1.3);
    inkTip(head, 0, -0.02, 0.15, 0.022);
    serene(head, 0.055, 0.03, 0.09, 0.022);
    const gold = goldM();
    const tip = glow('#fff0c0', 2.2);
    [-1, 1].forEach((s) => {
      const ear = sph(0.055, ivory, s * 0.11, 0.07, -0.04, head, 14, 10);
      ear.scale.set(1.6, 0.5, 0.7);
      const pts = [new THREE.Vector3(s * 0.04, 0.08, -0.03), new THREE.Vector3(s * 0.08, 0.2, -0.06), new THREE.Vector3(s * 0.12, 0.33, -0.03)];
      head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.014, 6), gold));
      head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([pts[1], new THREE.Vector3(s * 0.16, 0.24, 0.0), new THREE.Vector3(s * 0.2, 0.3, 0.03)]), 8, 0.011, 6), gold));
      sph(0.022, tip, s * 0.12, 0.34, -0.03, head, 8, 6);
      sph(0.018, tip, s * 0.2, 0.31, 0.03, head, 8, 6);
    });
    // 细长的腿，悬空时轻轻摆动
    const legs = [[0.1, 0.2], [-0.1, 0.2], [0.1, -0.2], [-0.1, -0.2]].map(([x, z]) => {
      const p = group(g, x, 0.52, z);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.012, 0.44, 10).translate(0, -0.22, 0), ivory);
      p.add(m);
      inkTip(p, 0, -0.44, 0, 0.016);
      return p;
    });
    inkTip(body, 0, 0.08, -0.38, 0.05);
    const rb = ribbon(body, cfg, 0, 0.18, 0.28, 1.7, 0.22);
    return { body, headP, head, bodyY: 0.62, legs, ribbon: rb };
  },
};
export const buildAnimalModel = (type, g) => BUILD[type](g, ANIMALS[type]);

// 软阴影
let _blob;
function blobTex() {
  if (_blob) return _blob;
  _blob = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(20,30,40,0.55)');
    gr.addColorStop(1, 'rgba(20,30,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  });
  return _blob;
}

// ---------- 单只生灵 ----------
export class Animal {
  constructor(herd, type, x, z, arrive) {
    this.herd = herd;
    this.type = type;
    this.cfg = ANIMALS[type];
    this.g = group(herd.scene, x, H(x, z), z, rand() * TAU);
    this.inner = group(this.g);
    this.parts = BUILD[type](this.inner, this.cfg);
    this.pos = new THREE.Vector3(x, H(x, z), z);
    this.yaw = this.g.rotation.y;
    this.state = 'idle';
    this.timer = rr(1, 4);
    this.walk = 0;
    this.ph = rand() * 10;
    this.reserved = false;
    this.lookYaw = 0;
    this.headPitch = 0;
    this.y = 0;
    this.lift = 0;
    this.scaleK = 1;
    this.reactT = 0;
    this.turn = 0;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, fog: false }));
    this.shadow.scale.setScalar(this.cfg.r * 2.4);
    this.shadow.position.y = 0.03;
    this.shadow.userData.fx = true;
    this.g.add(this.shadow);
    this.spirit = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#fff2d0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
    this.spirit.position.y = this.parts.bodyY;
    this.spirit.scale.setScalar(this.cfg.r * 3.2);
    this.spirit.userData.fx = true;
    this.inner.add(this.spirit);
    hitProxy(this.inner, this.cfg.r + 0.18, () => this.click(), 0, this.parts.bodyY, 0, 0.9);
    applyLayers(this.g);
    if (arrive) {
      this.state = 'arrive';
      this.at = 0;
      this.scaleK = 0;
      pillar(this.pos);
      ring(this.pos, { size: 2, dur: 1.2, color: '#fff2c4' });
    }
  }
  click() {
    if (this.state === 'summoned' || this.state === 'vanish' || this.state === 'gone') return;
    // 双击打开图鉴
    if (world.t - (this.lastClick ?? -9) < 0.45) {
      this.lastClick = -9;
      world.openFigure?.(this.type);
      return;
    }
    this.lastClick = world.t;
    world.sfx('call', this.cfg.note);
    this.react = this.type === 'deer' ? 1.8 : 1.3;
    this.reactT = this.react;
    this.lookYaw = clamp(angDiff(this.yaw, yawTo(this.pos, world.camera.position)), -1.3, 1.3);
    emote(this.parts.head, this.type === 'deer' && rand() < 0.5 ? t('鞠躬', 'Bow') : this.cfg.say, { h: 0.5, size: 0.55 });
    this.herd.onPet?.(this);
  }
  pickTarget() {
    for (let i = 0; i < 12; i++) {
      const a = rand() * TAU, d = rr(1.5, 5);
      const x = this.pos.x + Math.cos(a) * d, z = this.pos.z + Math.sin(a) * d;
      if (isFree(x, z, this.cfg.r)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  }
  steer(target, dt, speedMul = 1) {
    const d = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    const dist = d.length();
    if (dist < 0.08) return true;
    d.normalize();
    const push = new THREE.Vector3();
    for (const o of obstacles) {
      const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
      const dd = Math.hypot(dx, dz), lim = o.r + this.cfg.r + 0.3;
      if (dd < lim && dd > 1e-3 && !(this.state === 'summoned' && dist < 1.2)) push.add(new THREE.Vector3(dx / dd, 0, dz / dd).multiplyScalar((lim - dd) * 2.5));
    }
    const pd = pondDist(this.pos.x, this.pos.z);
    if (pd < 0.6 && this.state !== 'summoned') {
      const e = 0.05, gx = pondDist(this.pos.x + e, this.pos.z) - pd, gz = pondDist(this.pos.x, this.pos.z + e) - pd;
      push.add(new THREE.Vector3(gx, 0, gz).normalize().multiplyScalar((0.6 - pd) * 3));
    }
    for (const a of this.herd.list) {
      if (a === this) continue;
      const dx = this.pos.x - a.pos.x, dz = this.pos.z - a.pos.z, dd = Math.hypot(dx, dz), lim = this.cfg.r + a.cfg.r;
      if (dd < lim && dd > 1e-3) push.add(new THREE.Vector3(dx / dd, 0, dz / dd).multiplyScalar((lim - dd) * 1.5));
    }
    d.add(push).normalize();
    const want = Math.atan2(d.x, d.z);
    const before = this.yaw;
    this.yaw = dampAng(this.yaw, want, 4, dt);
    this.turn = damp(this.turn, angDiff(before, this.yaw) / Math.max(dt, 1e-3), 4, dt);
    const sp = this.cfg.speed * speedMul;
    const step = Math.min(dist, sp * dt * clamp(1.3 - Math.abs(angDiff(this.yaw, want)) * 0.6, 0.25, 1));
    const nx = this.pos.x + Math.sin(this.yaw) * step, nz = this.pos.z + Math.cos(this.yaw) * step;
    if (inIsland(nx, nz, this.cfg.r + 0.3)) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else if (this.state !== 'summoned') return true;
    return false;
  }
  update(dt, t) {
    const P = this.parts;
    let moving = false, sit = 0, headPitch = 0;
    if (this.reactT > 0) this.reactT -= dt;
    switch (this.state) {
      case 'arrive': {
        this.at += dt;
        this.scaleK = smooth(clamp(this.at / 0.8, 0, 1));
        this.y = Math.max(0, 2.6 * (1 - this.at / 1.2));
        this.spirit.material.opacity = Math.max(0, 1 - this.at / 1.6) * 0.9;
        if (this.at > 1.2 && !this.landed) {
          this.landed = true;
          sparkle(this.pos, 16, { speed: 1.4, color: '#fff2c4' });
          world.sfx('call', this.cfg.note);
          emote(P.head, this.cfg.say, { h: 0.5, size: 0.55 });
        }
        if (this.at > 1.6) {
          this.state = 'idle';
          this.y = 0;
        }
        break;
      }
      case 'idle':
        this.timer -= dt;
        if (this.timer < 0) {
          const r = rand();
          if (r < 0.42) {
            this.target = this.pickTarget();
            if (this.target) this.state = 'walk';
            else this.timer = rr(1, 3);
          } else if (r < 0.75) {
            this.state = 'graze';
            this.timer = rr(3, 7);
          } else if (r < 0.9) {
            this.state = 'sit';
            this.timer = rr(5, 10);
          } else {
            this.timer = rr(2, 4);
            this.lookYaw = rr(-1, 1);
          }
        }
        break;
      case 'walk':
        moving = true;
        if (this.steer(this.target, dt)) {
          this.state = 'idle';
          this.timer = rr(1.5, 5);
        }
        break;
      case 'graze':
        this.timer -= dt;
        headPitch = 0.55 + Math.sin(t * 1.5 + this.ph) * 0.08;
        if (this.timer < 0) {
          this.state = 'idle';
          this.timer = rr(1, 3);
        }
        break;
      case 'sit':
        this.timer -= dt;
        sit = 1;
        headPitch = 0.15;
        if (this.timer < 0) {
          this.state = 'idle';
          this.timer = rr(1, 3);
        }
        break;
      case 'listen':
        this.timer -= dt;
        this.yaw = dampAng(this.yaw, yawTo(this.pos, this.herd.center), 3, dt);
        sit = 1;
        headPitch = 0.08 + Math.sin(t * 1.2 + this.pos.x) * 0.04;
        if (this.timer < 0) {
          this.state = 'idle';
          this.timer = rr(1, 3);
        }
        break;
      case 'puppet': {
        // 玩家化身：走向玩家点的位置，或者网络同步来的位置（离太远就直接瞬移过去）
        const tg = this.target;
        if (tg) {
          const far = Math.hypot(tg.x - this.pos.x, tg.z - this.pos.z);
          if (far > 6) {
            this.pos.x = tg.x;
            this.pos.z = tg.z;
          } else if (far > 0.12) {
            moving = true;
            if (this.steer(tg, dt, far > 2 ? 2.4 : 1.7)) this.target = null;
          }
        }
        if (!moving && this.faceTo != null) this.yaw = dampAng(this.yaw, this.faceTo, 4, dt);
        break;
      }
      case 'driven': {
        // 玩家化身（联机 v6）：位置由键盘或网络插值直接给出，这里只负责姿态
        moving = !!this.drvMoving;
        const want = this.drvYaw ?? this.faceTo;
        if (want != null) {
          const before = this.yaw;
          this.yaw = dampAng(this.yaw, want, moving ? 9 : 5, dt);
          this.turn = damp(this.turn, angDiff(before, this.yaw) / Math.max(dt, 1e-3), 4, dt);
        }
        break;
      }
      case 'summoned':
        moving = true;
        if (this.steer(this.target, dt, 2.2) || this.pos.distanceTo(this.target) < 0.9 || (this.st += dt) > 6) {
          this.state = 'vanish';
          this.vt = 0;
          world.sfx('call', this.cfg.note);
        }
        break;
      case 'vanish':
        this.vt += dt;
        this.scaleK = Math.max(0, 1 - smooth(clamp((this.vt - 0.7) / 0.6, 0, 1)));
        this.y = smooth(clamp(this.vt / 1.3, 0, 1)) * 0.9;
        this.spirit.material.opacity = Math.min(1, this.vt * 1.5);
        this.spirit.scale.setScalar(this.cfg.r * 3.2 * (1 + this.vt * 1.5));
        this.yaw += dt * this.vt * 4;
        if (this.vt > 1.3) {
          const from = this.pos.clone();
          from.y += 1.0;
          sparkle(from, 18, { speed: 1.4, color: '#fff2c4' });
          this.herd.remove(this);
          orb(from, this.target.clone().setY(H(this.target.x, this.target.z) + 0.3), 0.9, this.onDone, 1.2);
        }
        break;
    }
    // ---------- 悬浮与姿态 ----------
    const hover = 0.16 + Math.sin(t * 1.4 + this.ph) * 0.05;
    this.sitK = damp(this.sitK ?? 0, sit, 2.5, dt);
    let lift = 0;
    if (this.reactT > 0) {
      const k = 1 - this.reactT / this.react;
      if (this.type === 'deer') headPitch = Math.sin(k * Math.PI * 2) > 0 ? 0.8 * Math.sin(k * Math.PI * 2) : 0;
      else lift = Math.sin(k * Math.PI) * 0.35;
    }
    const moveK = (this.moveK = damp(this.moveK ?? 0, moving ? 1 : 0, 3, dt));
    if (moving) this.walk += dt * 6;
    const hop = P.hopper ? Math.abs(Math.sin(this.walk)) * 0.14 * moveK : 0;
    if (this.state !== 'arrive' && this.state !== 'vanish') this.y = damp(this.y, hover * (1 - this.sitK * 0.85) + lift + hop, 8, dt);
    this.inner.rotation.x = moveK * 0.12 + Math.sin(t * 1.4 + this.ph + 1) * 0.02;
    this.inner.rotation.z = clamp(-this.turn * 0.12, -0.3, 0.3);
    if (this.reactT > 0 && this.type !== 'deer') this.inner.rotation.y = (1 - this.reactT / this.react) * TAU;
    else this.inner.rotation.y = 0;
    // 呼吸
    const br = 1 + Math.sin(t * 1.1 + this.ph) * 0.02 * (1 + this.sitK);
    P.body.scale.set(1, br * (1 - this.sitK * 0.06), 1);
    this.headPitch = damp(this.headPitch, headPitch, 4, dt);
    P.headP.rotation.x = this.headPitch;
    const ly = this.reactT > 0 || this.state === 'idle' ? this.lookYaw : 0;
    P.head.rotation.y = damp(P.head.rotation.y, ly, 4, dt);
    if (P.ears) P.ears.forEach((e, i) => (e.rotation.x = -0.2 + Math.sin(t * 1.3 + i + this.ph) * 0.08 - moveK * 0.35));
    if (P.legs) P.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 3 + i * 1.6) * 0.25 * moveK + (i < 2 ? -0.15 : 0.2) * moveK));
    const rb = P.ribbon;
    rb.userData.ribbon.uLift.value = damp(rb.userData.ribbon.uLift.value, moving ? (this.state === 'summoned' ? 1.4 : 0.9) : -0.2 * this.sitK, 2, dt);
    const n = world.tod.night;
    rb.emissiveIntensity = (rb.userData.glowy ? 0.25 : 0.06) + n * 0.6;
    if (this.state !== 'arrive' && this.state !== 'vanish') this.spirit.material.opacity = 0.04 + n * 0.3 + (this.state === 'listen' ? 0.2 : 0) + (this.state === 'puppet' || this.state === 'driven' ? 0.32 : 0);
    this.shadow.material.opacity = clamp(1 - this.y * 1.2, 0.2, 1);
    this.pos.y = H(this.pos.x, this.pos.z);
    this.g.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.inner.position.y = this.y;
    this.g.rotation.y = this.yaw;
    this.g.scale.setScalar(Math.max(0.001, this.scaleK));
  }
}

// ---------- 兽群 ----------
export class Herd {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.center = new THREE.Vector3(0, 0, 0.2);
    onUpdate((dt, t) => this.list.slice().forEach((a) => a.update(dt, t)));
  }
  spawn(type, arrive = true) {
    for (let i = 0; i < 40; i++) {
      const a = rand() * TAU, d = rr(3.5, 9.5);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (isFree(x, z, ANIMALS[type].r + 0.3)) {
        const an = new Animal(this, type, x, z, arrive);
        this.list.push(an);
        return an;
      }
    }
    const an = new Animal(this, type, rr(-2, 2), rr(4, 6), arrive);
    this.list.push(an);
    return an;
  }
  remove(a) {
    const i = this.list.indexOf(a);
    if (i >= 0) this.list.splice(i, 1);
    removeHits(a.g);
    this.scene.remove(a.g);
    a.state = 'gone';
  }
  counts() {
    const c = { sheep: 0, cow: 0, chick: 0, rabbit: 0, deer: 0 };
    this.list.forEach((a) => !a.reserved && c[a.type]++);
    return c;
  }
  get size() {
    return this.list.filter((a) => !a.reserved).length;
  }
  summon(cost, target, done) {
    const chosen = [];
    for (const [type, n] of Object.entries(cost)) {
      if (!ANIMALS[type]) continue;
      const pool = this.list.filter((a) => a.type === type && !a.reserved && a.state !== 'arrive').sort((a, b) => a.pos.distanceTo(target) - b.pos.distanceTo(target));
      chosen.push(...pool.slice(0, n));
    }
    if (!chosen.length) {
      done();
      return;
    }
    let left = chosen.length;
    chosen.forEach((a) => {
      a.reserved = true;
      a.state = 'summoned';
      a.st = 0;
      a.target = target.clone();
      a.reactT = 0;
      a.onDone = () => {
        left--;
        if (left === 0) done();
      };
    });
  }
  ribbonTex(colors) {
    return ribbonTexture(colors);
  }
  setRibbon(type, colors) {
    ANIMALS[type].ribbon = colors;
    this.list.forEach((a) => {
      if (a.type !== type) return;
      const rb = a.parts.ribbon;
      rb.map = rb.emissiveMap = ribbonTexture(colors);
    });
  }
  setChant(level) {
    if (level < 0.5) return;
    this.list.forEach((a) => {
      if (a.reserved || a.state === 'arrive' || a.state === 'vanish') return;
      if (a.pos.distanceTo(this.center) < 8.5 && ['idle', 'graze', 'sit', 'listen'].includes(a.state)) {
        if (a.state !== 'listen' && rand() < 0.3) emote(a.parts.head, '♪', { h: 0.5, size: 0.45 });
        a.state = 'listen';
        a.timer = 3;
      }
    });
  }
}
