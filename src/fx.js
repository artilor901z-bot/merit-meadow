// 粒子与特效：金色光点、花瓣/叶子、光环、光球、光柱
import * as THREE from 'three';
import { world, onUpdate, rand, rr, TAU, LAYER } from './core.js';

function makeTex(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const STAR = makeTex((g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, r = i % 2 ? 4 : 30;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.fill();
});
const PETAL = makeTex((g) => {
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.ellipse(32, 34, 16, 26, 0, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.moveTo(26, 4);
  g.lineTo(32, 16);
  g.lineTo(38, 4);
  g.fill();
});

class Particles {
  constructor(scene, max, tex, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.p = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uMap: { value: tex }, uScale: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute float aSize, aAlpha, aRot;
        uniform float uScale; varying vec3 vCol; varying float vA, vR;
        void main() {
          vCol = aCol; vA = aAlpha; vR = aRot;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aAlpha > 0.0 ? aSize * uScale / -mv.z : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying vec3 vCol; varying float vA, vR;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float s = sin(vR), co = cos(vR);
          c = vec2(c.x * co - c.y * s, c.x * s + c.y * co) + 0.5;
          vec4 t = texture2D(uMap, c);
          float a = t.a * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vCol * t.rgb${additive ? ' * a' : ''}, a);
        }`,
    });
    const pts = new THREE.Points(g, this.mat);
    pts.frustumCulled = false;
    pts.userData.fx = true;
    pts.renderOrder = 20;
    pts.layers.mask = 1 << LAYER.MAIN;
    scene.add(pts);
    this.cursor = 0;
    onUpdate((dt) => this.update(dt));
  }
  spawn(o) {
    for (let k = 0; k < this.max; k++) {
      const i = (this.cursor + k) % this.max;
      if (this.p[i].life > 0) continue;
      this.cursor = (i + 1) % this.max;
      const p = this.p[i];
      p.x = o.pos.x;
      p.y = o.pos.y;
      p.z = o.pos.z;
      p.vx = o.vel?.x ?? 0;
      p.vy = o.vel?.y ?? 0;
      p.vz = o.vel?.z ?? 0;
      p.life = p.max = o.life ?? 1;
      p.size = o.size ?? 0.2;
      p.grav = o.grav ?? 0;
      p.drag = o.drag ?? 1.5;
      p.spin = o.spin ?? 0;
      p.rot = o.rot ?? rand() * TAU;
      p.flut = o.flutter ?? 0;
      p.c = new THREE.Color(o.color ?? '#ffe28a');
      if (o.k) p.c.multiplyScalar(o.k);
      return p;
    }
  }
  update(dt) {
    this.mat.uniforms.uScale.value = (world.renderer?.domElement.height ?? 900) * 1.5;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (p.life <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      p.life -= dt;
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr;
      p.vz *= dr;
      p.vy = p.vy * dr - p.grav * dt;
      if (p.flut) {
        p.vx += Math.sin(world.t * 3 + i) * p.flut * dt;
        p.vz += Math.cos(world.t * 2.6 + i * 1.7) * p.flut * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.spin * dt;
      const k = p.life / p.max;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.c.r;
      this.col[i * 3 + 1] = p.c.g;
      this.col[i * 3 + 2] = p.c.b;
      this.size[i] = p.size * (0.6 + 0.4 * Math.min(1, (1 - k) * 6));
      this.alpha[i] = Math.min(1, k * 3);
      this.rot[i] = p.rot;
    }
    for (const n of ['position', 'aCol', 'aSize', 'aAlpha', 'aRot']) this.geo.attributes[n].needsUpdate = true;
  }
}

let glowP, petalP;
const rings = [];
const orbs = [];
const pillars = [];

export function initFx(scene) {
  glowP = new Particles(scene, 700, STAR, true);
  petalP = new Particles(scene, 500, PETAL, false);
  const rg = new THREE.RingGeometry(0.85, 1.0, 48).rotateX(-Math.PI / 2);
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: '#ffd77a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    m.visible = false;
    m.userData.fx = true;
    m.layers.mask = 1 << LAYER.MAIN;
    scene.add(m);
    rings.push({ m, t: 1 });
  }
  // 光柱
  const pm = () =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color('#fff2c4') } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uA; uniform vec3 uCol; varying vec2 vUv;
        void main(){ float a = (1.0 - vUv.y) * smoothstep(0.0, 0.1, vUv.y) * uA * (0.6 + 0.4 * sin(vUv.x * 40.0)); gl_FragColor = vec4(uCol * a * 1.6, a); }`,
    });
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 14, 24, 1, true).translate(0, 7, 0), pm());
    m.visible = false;
    m.userData.fx = true;
    m.layers.mask = 1 << LAYER.MAIN;
    scene.add(m);
    pillars.push({ m, t: 1 });
  }
  const orbMat = new THREE.SpriteMaterial({ map: STAR, color: new THREE.Color('#fff0b0').multiplyScalar(2.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(orbMat);
    s.visible = false;
    s.scale.setScalar(0.6);
    s.userData.fx = true;
    s.layers.mask = 1 << LAYER.MAIN;
    scene.add(s);
    orbs.push({ s, t: 1 });
  }
  onUpdate((dt, t) => {
    for (const r of rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / r.dur);
      r.m.scale.setScalar(0.1 + r.t * r.size);
      r.m.material.opacity = (1 - r.t) * r.k;
      if (r.t >= 1) r.m.visible = false;
    }
    for (const p of pillars) {
      if (p.t >= 1) continue;
      p.t = Math.min(1, p.t + dt / 2.2);
      p.m.material.uniforms.uA.value = Math.sin(p.t * Math.PI) * 0.8;
      p.m.scale.set(1 - p.t * 0.5, 1, 1 - p.t * 0.5);
      if (p.t >= 1) p.m.visible = false;
    }
    for (const o of orbs) {
      if (o.t >= 1) continue;
      o.t = Math.min(1, o.t + dt / o.dur);
      const k = o.t, e = k * k * (3 - 2 * k);
      const a = o.from, b = o.to;
      o.s.position.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e + Math.sin(k * Math.PI) * o.arc, a.z + (b.z - a.z) * e);
      o.s.scale.setScalar(0.45 + Math.sin(t * 20) * 0.05);
      if (rand() < 0.7) sparkle(o.s.position, 1, { color: '#fff0b0', speed: 0.3, size: 0.18, life: 0.6 });
      if (o.t >= 1) {
        o.s.visible = false;
        o.done?.();
      }
    }
  });
}

export function sparkle(pos, n = 10, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, up = rr(0.3, 1);
    const sp = (o.speed ?? 2) * rr(0.4, 1);
    glowP.spawn({
      pos: { x: pos.x + rr(-0.05, 0.05), y: pos.y, z: pos.z + rr(-0.05, 0.05) },
      vel: { x: Math.cos(a) * sp, y: up * sp * (o.up ?? 1.2), z: Math.sin(a) * sp },
      color: o.color ?? '#ffd56a',
      k: o.k ?? 1.6,
      size: (o.size ?? 0.3) * rr(0.6, 1.2),
      life: (o.life ?? 0.9) * rr(0.7, 1.2),
      grav: o.grav ?? 1.5,
      drag: o.drag ?? 2.2,
      spin: rr(-3, 3),
    });
  }
}
export function petals(pos, n = 8, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, sp = (o.speed ?? 1) * rr(0.3, 1);
    petalP.spawn({
      pos: { x: pos.x + rr(-(o.spread ?? 0.3), o.spread ?? 0.3), y: pos.y + rr(-0.2, 0.2), z: pos.z + rr(-(o.spread ?? 0.3), o.spread ?? 0.3) },
      vel: { x: Math.cos(a) * sp, y: (o.up ?? 1) * rr(0.3, 1.2), z: Math.sin(a) * sp },
      color: Array.isArray(o.color) ? o.color[Math.floor(rand() * o.color.length)] : o.color ?? '#ffc6d9',
      size: (o.size ?? 0.16) * rr(0.7, 1.2),
      life: (o.life ?? 3) * rr(0.7, 1.2),
      grav: o.grav ?? 0.5,
      drag: o.drag ?? 1.2,
      spin: rr(-4, 4),
      flutter: o.flutter ?? 1.5,
    });
  }
}
export function ring(pos, o = {}) {
  const r = rings.find((x) => x.t >= 1);
  if (!r) return;
  r.t = 0;
  r.dur = o.dur ?? 0.7;
  r.size = o.size ?? 2.5;
  r.k = o.k ?? 0.9;
  r.m.material.color.set(o.color ?? '#ffd77a');
  r.m.position.set(pos.x, pos.y + 0.03, pos.z);
  r.m.visible = true;
}
export function pillar(pos, color = '#fff2c4') {
  const p = pillars.find((x) => x.t >= 1);
  if (!p) return;
  p.t = 0;
  p.m.material.uniforms.uCol.value.set(color);
  p.m.position.set(pos.x, pos.y, pos.z);
  p.m.visible = true;
}
export function orb(from, to, dur = 1.2, done, arc = 1.5) {
  const o = orbs.find((x) => x.t >= 1);
  if (!o) {
    done?.();
    return;
  }
  Object.assign(o, { t: 0, from: from.clone(), to: to.clone(), dur, done, arc });
  o.s.position.copy(from);
  o.s.visible = true;
}
