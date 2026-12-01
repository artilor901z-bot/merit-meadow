// 浮空庭院：岩石与灌木围出的草地、碧色水池与瀑布、岩台上的小亭、御神木、远山光柱、柔云与昼夜大气
import * as THREE from 'three';
import {
  world, onUpdate, soft, glow, box, rbox, cyl, sph, ico, plane, group, tube, lathe, canvasTex, text, flag, glyphRow,
  clothMaterial, capeGeometry, rand, rr, pick, noise2, clamp, lerp, smooth, haloTex, TAU, ATMO, ATMO_GLSL, patchAtmo, RAMP, clothU,
} from './core.js';

// ---------- 地形 ----------
export const ISLAND_R = 12;
export const POND = { x: 4.3, z: -2.4 };
export const LEDGE = { x: 7.4, z: -6.9, r: 2.9, h: 1.6 };
export const WATER_Y = -0.12;
export function rimR(theta) {
  return ISLAND_R + 1.0 * (noise2(Math.cos(theta) * 1.6 + 5, Math.sin(theta) * 1.6 + 5) - 0.5) * 2 + 0.4 * Math.sin(theta * 5 + 1.3);
}
export function pondR(th) {
  return 2.5 + 0.35 * Math.sin(3 * th + 1) + 0.2 * Math.sin(5 * th + 2);
}
export function pondDist(x, z) {
  const dx = x - POND.x, dz = z - POND.z;
  return Math.hypot(dx, dz) - pondR(Math.atan2(dz, dx));
}
export function inPond(x, z, margin = 0) {
  return pondDist(x, z) < margin;
}
export function H(x, z) {
  const r = Math.hypot(x, z);
  const R = rimR(Math.atan2(z, x));
  const hills = (noise2(x * 0.15 + 10, z * 0.15 + 3) - 0.5) * 1.2 + (noise2(x * 0.4, z * 0.4) - 0.5) * 0.15;
  const flat = smooth(clamp((r - 2.6) / 3.5, 0, 1));
  const pd = pondDist(x, z);
  const nearPond = smooth(clamp((1.8 - pd) / 1.4, 0, 1));
  const dip = smooth(clamp(-pd / 0.7, 0, 1)) * 0.55;
  const ld = Math.hypot(x - LEDGE.x, z - LEDGE.z);
  const ledge = smooth(clamp((LEDGE.r + 0.5 - ld) / 0.8, 0, 1)) * (LEDGE.h + (noise2(x * 0.6, z * 0.6) - 0.5) * 0.25) * (1 - smooth(clamp(-pd / 0.5, 0, 1)));
  const lip = smooth(clamp((r - (R - 1.2)) / 1.2, 0, 1)) * 0.55;
  return hills * flat * (1 - nearPond) + ledge - dip - lip;
}
export function inIsland(x, z, margin = 0.8) {
  return Math.hypot(x, z) < rimR(Math.atan2(z, x)) - margin;
}

export const obstacles = [];
export function addObstacle(x, z, r, id) {
  const o = { x, z, r, id };
  obstacles.push(o);
  return o;
}
export function isFree(x, z, r, margin = 0.15) {
  if (!inIsland(x, z, r + 0.4)) return false;
  if (pondDist(x, z) < r + 0.3) return false;
  for (const o of obstacles) if (Math.hypot(o.x - x, o.z - z) < o.r + r + margin) return false;
  return true;
}
export const pathStones = [];

// ---------- 昼夜色板：暖阳 + 青蓝色阴影 ----------
// Daygo 式的天：清晨粉紫→蜜桃，白天淡蓝紫，黄昏橙粉，夜里深靛蓝
const KEYS = [
  { t: 0.0, top: '#a3aee6', mid: '#e3c2d8', hor: '#ffcfae', sun: '#ffc896', si: 2.4, hs: '#b6b4e6', hg: '#3c4656', hi: 0.85, fa: '#d2c8e6', fb: '#ffd6b6', cl: '#fff2ee', cs: '#bcb2e0' },
  { t: 0.12, top: '#8aa6ec', mid: '#bccdf4', hor: '#f4dcd8', sun: '#ffe6bc', si: 3.2, hs: '#9cb4e4', hg: '#26463e', hi: 0.75, fa: '#c8d2f0', fb: '#ffe6cc', cl: '#ffffff', cs: '#c4c2ea' },
  { t: 0.45, top: '#86a2ea', mid: '#bccef4', hor: '#f6ded8', sun: '#ffe6b8', si: 3.2, hs: '#9cb4e4', hg: '#26463e', hi: 0.75, fa: '#c8d2f0', fb: '#ffe4c8', cl: '#ffffff', cs: '#c4c2ea' },
  { t: 0.55, top: '#a19fe0', mid: '#f0b9c8', hor: '#ffc49a', sun: '#ffb878', si: 2.8, hs: '#d2b0d4', hg: '#3a3a44', hi: 0.8, fa: '#e0c2d4', fb: '#ffc898', cl: '#ffe6dc', cs: '#c0a6cc' },
  { t: 0.62, top: '#5f5aae', mid: '#d888a8', hor: '#ff9e82', sun: '#ff8c62', si: 1.4, hs: '#a48cc0', hg: '#2c2638', hi: 0.75, fa: '#9484b8', fb: '#ffac8a', cl: '#ffbcb0', cs: '#8274b0' },
  { t: 0.7, top: '#10133a', mid: '#1c2052', hor: '#2c3068', sun: '#c4c8ff', si: 0.75, hs: '#5058a8', hg: '#121630', hi: 0.7, fa: '#20244e', fb: '#363a70', cl: '#5a60a8', cs: '#262a5c' },
  { t: 0.92, top: '#10133a', mid: '#1c2052', hor: '#2c3068', sun: '#c4c8ff', si: 0.75, hs: '#5058a8', hg: '#121630', hi: 0.7, fa: '#20244e', fb: '#363a70', cl: '#5a60a8', cs: '#262a5c' },
  { t: 1.0, top: '#a3aee6', mid: '#e3c2d8', hor: '#ffcfae', sun: '#ffc896', si: 2.4, hs: '#b6b4e6', hg: '#3c4656', hi: 0.85, fa: '#d2c8e6', fb: '#ffd6b6', cl: '#fff2ee', cs: '#bcb2e0' },
];
const _ca = new THREE.Color(), _cb = new THREE.Color();
function sample(t, key, out) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i], b = KEYS[i + 1];
    if (t >= a.t && t <= b.t) {
      const k = smooth((t - a.t) / (b.t - a.t));
      if (out) return out.copy(_ca.set(a[key])).lerp(_cb.set(b[key]), k);
      return lerp(a[key], b[key], k);
    }
  }
  return out ? out.set(KEYS[0][key]) : KEYS[0][key];
}
export const DAY_LENGTH = 420;

// ---------- 天空穹顶 ----------
function buildSky(scene) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uHor: { value: new THREE.Color() },
      uSun: ATMO.uSunDir,
      uSunCol: ATMO.uSunCol,
      uNight: ATMO.uNight,
      uTime: clothU.uTime,
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uHor, uSunCol, uSun; uniform float uNight, uTime;
      varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += n(p) * a; p *= 2.03; a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 sd = normalize(uSun);
        vec3 col = mix(uHor, uMid, smoothstep(-0.02, 0.22, y));
        col = mix(col, uTop, smoothstep(0.18, 0.85, y));
        col = mix(col, uHor * 0.92, smoothstep(0.0, -0.3, y));
        float s = max(dot(d, sd), 0.0);
        col += uSunCol * (pow(s, 6.0) * 0.3 + pow(s, 60.0) * 0.6 + smoothstep(0.9993, 0.9998, s) * 3.0) * (1.0 - uNight * 0.5);
        if (y > 0.02) {
          vec2 uv = d.xz / (y + 0.25) * 1.6 + vec2(uTime * 0.004, uTime * 0.002);
          float c = fbm(uv * 1.3) * fbm(uv * 0.45 + 3.0);
          c = smoothstep(0.22, 0.5, c) * smoothstep(0.02, 0.25, y);
          vec3 cc = mix(vec3(1.0), uSunCol, 0.45) * (1.0 - uNight * 0.75) + vec3(0.05, 0.06, 0.1) * uNight;
          col = mix(col, cc, c * 0.5);
        }
        if (uNight > 0.01 && y > 0.0) {
          vec2 sp = d.xz / (y + 0.6) * 160.0;
          vec2 cell = floor(sp);
          float r = h(cell);
          vec2 f = fract(sp) - 0.5 - (vec2(h(cell + 1.7), h(cell + 3.1)) - 0.5) * 0.6;
          float star = step(0.93, r) * smoothstep(0.12, 0.0, length(f)) * (0.6 + 0.4 * sin(uTime * 2.0 + r * 50.0));
          col += vec3(0.9, 0.95, 1.0) * star * uNight * 1.6;
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), mat);
  sky.userData.fx = true;
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  const moonTex = canvasTex(256, 256, (g, w, h) => {
    const glowG = g.createRadialGradient(128, 128, 40, 128, 128, 128);
    glowG.addColorStop(0, 'rgba(255, 246, 220, 0.55)');
    glowG.addColorStop(1, 'rgba(255, 246, 220, 0)');
    g.fillStyle = glowG;
    g.fillRect(0, 0, w, h);
    const disk = g.createRadialGradient(112, 108, 10, 128, 128, 52);
    disk.addColorStop(0, '#fbf7ea');
    disk.addColorStop(0.75, '#efe8d2');
    disk.addColorStop(1, '#d9d0b6');
    g.fillStyle = disk;
    g.beginPath();
    g.arc(128, 128, 50, 0, Math.PI * 2);
    g.fill();
  });
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, color: new THREE.Color('#ffffff').multiplyScalar(1.3), transparent: true, depthWrite: false, fog: false }));
  moon.scale.setScalar(70);
  moon.userData.fx = true;
  scene.add(moon);
  return { mat, moon };
}

// ---------- 柔软的云 ----------
export const cloudU = { uLit: { value: new THREE.Color('#ffffff') }, uShade: { value: new THREE.Color('#b4c6e6') } };
function buildClouds(scene) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...ATMO, ...cloudU },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vW;
      void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLit, uShade;
      ${ATMO_GLSL}
      varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 n = normalize(vN);
        vec3 sd = normalize(uSunDir);
        float l = dot(n, sd) * 0.5 + 0.5;
        vec3 col = mix(uShade, uLit, smoothstep(0.2, 0.9, l));
        col = mix(col, uShade * 0.92, smoothstep(0.1, -0.6, n.y) * 0.5);
        vec3 V = normalize(cameraPosition - vW);
        float ndv = clamp(dot(n, V), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.2);
        float back = pow(max(dot(-V, sd), 0.0), 3.0);
        col += uSunCol * rim * (0.18 + back * 1.3);
        col = atmoFog(col, vW);
        gl_FragColor = vec4(col, smoothstep(0.0, 0.45, ndv));
      }`,
  });
  const clouds = [];
  const puff = (x, y, z, s, n = 10, flat = 0.45) => {
    const g = group(scene, x, y, z);
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU, d = rr(0, 1.25) * s;
      const r = rr(0.5, 1.0) * s * (1 - d / (2.2 * s));
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), mat);
      m.position.set(Math.cos(a) * d * 1.5, rr(0, 0.6) * s * (1 - d / (1.4 * s)), Math.sin(a) * d * 0.9);
      m.scale.y = 0.82;
      m.renderOrder = 5;
      g.add(m);
    }
    const base = new THREE.Mesh(new THREE.IcosahedronGeometry(s * 1.7, 3), mat);
    base.scale.set(1.3, flat * 0.45, 0.8);
    base.position.y = -s * 0.2;
    base.renderOrder = 5;
    g.add(base);
    flag(g, { noShadow: true, noReceive: true });
    clouds.push({ g, speed: rr(0.15, 0.4), r: Math.hypot(x, z), a: Math.atan2(z, x), y, fixed: Math.hypot(x, z) < 30 && y > 0 });
    return g;
  };
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU + rr(-0.1, 0.1), r = rr(18, 38);
    puff(Math.cos(a) * r, rr(-13, -8), Math.sin(a) * r, rr(3, 5.5), 9, 0.35);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + rr(-0.2, 0.2), r = rr(80, 140);
    const g = puff(Math.cos(a) * r, rr(-6, 14), Math.sin(a) * r, rr(9, 16), 12, 0.5);
    g.scale.y = rr(1.0, 1.5);
  }
  // 岛后方的几朵小云（避开默认镜头的方向）
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + rr(-1.1, 1.1), r = rr(20, 28);
    puff(Math.cos(a) * r, rr(3, 8), Math.sin(a) * r, rr(1.2, 2.0), 7, 0.5);
  }
  onUpdate((dt) => {
    clouds.forEach((c) => {
      c.a += c.fixed ? 0 : (dt * c.speed) / Math.max(c.r, 10) * 0.6;
      c.g.position.set(Math.cos(c.a) * c.r, c.y + Math.sin(world.t * 0.2 + c.r) * 0.2, Math.sin(c.a) * c.r);
    });
  });
}

// ---------- 远方：光柱雪山与漂浮小岛 ----------
function buildDistant(scene) {
  const g = group(scene, 40, -30, -300);
  const prof = [];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    prof.push([Math.max(0.5, 120 * Math.pow(1 - k, 1.6) + Math.sin(k * 20) * 3), k * 190]);
  }
  lathe(prof, soft('#c8b8d0', { rim: 1.2 }), g, 9).rotation.y = 0.3;
  lathe(prof.filter(([, y]) => y > 120).map(([x, y]) => [x * 1.04, y]), soft('#f8f2f4', { rim: 1.5 }), g, 9).rotation.y = 0.3;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(3, 6, 900, 24, 1, true).translate(0, 450 + 185, 0),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: clothU.uTime, uNight: ATMO.uNight },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uTime, uNight; varying vec2 vUv;
        void main(){ float a = smoothstep(0.0, 0.05, vUv.y) * (1.0 - vUv.y) * (0.75 + 0.25 * sin(uTime * 0.8 + vUv.y * 9.0));
          a *= 0.5 + 0.5 * pow(abs(sin(vUv.x * 3.14159)), 0.5);
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * a * (0.9 + uNight), a); }`,
    })
  );
  beam.userData.fx = true;
  g.add(beam);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: new THREE.Color('#fff2d0').multiplyScalar(1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.position.y = 190;
  halo.scale.setScalar(70);
  halo.userData.fx = true;
  g.add(halo);
  const rockM = soft('#b89a8e'), capM = soft('#8fbf6a');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.6, r = rr(70, 120);
    const ig = group(scene, Math.cos(a) * r, rr(-4, 18), Math.sin(a) * r);
    const s = rr(3, 7);
    const body = new THREE.Mesh(new THREE.ConeGeometry(s, s * 2.2, 9, 3), rockM);
    body.rotation.x = Math.PI;
    body.position.y = -s * 1.1;
    ig.add(body);
    ig.add(new THREE.Mesh(new THREE.CylinderGeometry(s * 1.05, s, s * 0.35, 12), capM));
    for (let k = 0; k < 3; k++) ico(s * rr(0.25, 0.4), soft('#6fa85a'), rr(-s * 0.6, s * 0.6), s * 0.3, rr(-s * 0.6, s * 0.6), ig, 2);
    flag(ig, { noShadow: true, noReceive: true });
  }
  flag(g, { noShadow: true, noReceive: true });
}

// ---------- 岩石与灌木（手绘感的主要来源） ----------
export const rockMat = () => soft('#d6b48a', { rim: 0.9, hard: true });
const mossMat = () => soft('#7aa64a', { rim: 1.0, hard: true, leafy: true });
// 不规则的大石块：位移过的二十面体
export function boulder(parent, x, y, z, s, o = {}) {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const p = geo.attributes.position;
  const seed = rand() * 100;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const n = noise2(vx * 1.7 + seed, vz * 1.7 + vy * 1.3) * 0.38 + noise2(vx * 4 + seed, vy * 4) * 0.1;
    const k = 0.78 + n;
    p.setXYZ(i, vx * k, vy * k * (vy > 0 ? 0.85 : 0.6), vz * k);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, o.mat ?? rockMat());
  m.position.set(x, y, z);
  m.scale.set(s * (o.sx ?? 1.2), s * (o.sy ?? 0.8), s);
  m.rotation.y = rand() * TAU;
  parent.add(m);
  if (o.moss !== false && rand() < 0.65) {
    const cap = ico(1, mossMat(), x, y + s * (o.sy ?? 0.8) * 0.62, z, parent, 2);
    cap.scale.set(s * 0.95, s * 0.22, s * 0.8);
    cap.rotation.y = m.rotation.y;
  }
  return m;
}
const BUSH = ['#6fa040', '#88b44a', '#5c9442', '#a2c45a', '#4f8a4a'];
export function bush(parent, x, y, z, s, palette = BUSH) {
  const g = group(parent, x, y, z);
  const n = 5 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, d = rr(0, 0.75) * s;
    const r = rr(0.45, 0.75) * s;
    const m = ico(r, soft(pick(palette), { rim: 1.5, hard: true, leafy: true }), Math.cos(a) * d, r * 0.75 + rr(0, 0.4) * s, Math.sin(a) * d, g, 2);
    m.scale.y = rr(0.75, 0.95);
  }
  ico(s * 0.45, soft('#c2dc72', { rim: 1.6, hard: true, leafy: true }), rr(-0.2, 0.2) * s, s * 1.15, rr(-0.2, 0.2) * s, g, 2).scale.y = 0.75;
  return g;
}
function spire(parent, x, z, h, r) {
  const g = group(parent, x, H(x, z) - 0.3, z, rand() * TAU);
  const geo = new THREE.CylinderGeometry(r * 0.45, r, h, 9, 6);
  const p = geo.attributes.position;
  const seed = rand() * 50;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const k = 1 + (noise2(vx * 2 + seed, vy * 0.9) - 0.5) * 0.5 + (noise2(vz * 3, vy * 2 + seed) - 0.5) * 0.25;
    p.setXYZ(i, vx * k, vy, vz * k);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, rockMat());
  m.position.y = h / 2;
  m.rotation.z = rr(-0.08, 0.08);
  g.add(m);
  bush(g, r * 0.6, 0, r * 0.5, 0.8);
  bush(g, -r * 0.7, 0, -r * 0.2, 0.6);
  const cap = ico(r * 0.5, mossMat(), 0, h - 0.1, 0, g, 2);
  cap.scale.y = 0.35;
  addObstacle(x, z, r + 0.2, 'spire');
}

// ---------- 碧色水池、瀑布 ----------
export const pondApi = { koi: [], addKoi: null };
function buildPond(scene) {
  const N = 64, pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU, r = pondR(a) + 0.15;
    pts.push(new THREE.Vector2(POND.x + Math.cos(a) * r, -(POND.z + Math.sin(a) * r)));
  }
  const wgeo = new THREE.ShapeGeometry(new THREE.Shape(pts), 6).rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(
    wgeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...ATMO, uTime: clothU.uTime, uC: { value: new THREE.Vector2(POND.x, POND.z) } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec2 uC;
        ${ATMO_GLSL}
        varying vec3 vW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 p = vW.xz - uC;
          float r = length(p) / 2.6;
          vec3 shallow = vec3(0.32, 0.86, 0.82), mid = vec3(0.07, 0.62, 0.72), deep = vec3(0.03, 0.3, 0.45);
          vec3 col = mix(shallow, mid, smoothstep(1.05, 0.7, r));
          col = mix(col, deep, smoothstep(0.75, 0.15, r) * 0.8);
          // 倒映的暗影（树丛）
          float sh = n(vW.xz * 0.9 + 4.0) * 0.7 + n(vW.xz * 2.2) * 0.3;
          col *= mix(1.0, 0.55, smoothstep(0.55, 0.75, sh));
          // 水波与日光碎闪
          float w = n(vW.xz * 3.0 + vec2(uTime * 0.4, uTime * 0.25)) - n(vW.xz * 3.4 - vec2(uTime * 0.3, -uTime * 0.2));
          vec3 V = normalize(cameraPosition - vW);
          float sun = pow(max(dot(reflect(-V, normalize(vec3(w * 0.5, 1.0, w * 0.4))), normalize(uSunDir)), 0.0), 60.0);
          col += uSunCol * sun * 1.4;
          float glint = step(0.985, h(floor(vW.xz * 14.0) + floor(uTime * 3.0))) * smoothstep(0.2, 0.6, w + 0.5);
          col += vec3(1.0) * glint * 0.8 * (1.0 - uNight);
          col = mix(col, col * vec3(0.35, 0.45, 0.75), uNight * 0.6);
          col = atmoFog(col, vW);
          gl_FragColor = vec4(col, 0.86);
        }`,
    })
  );
  water.position.y = WATER_Y;
  water.renderOrder = 3;
  water.userData.noShadow = true;
  water.userData.noOcclude = true;
  scene.add(water);
  // 池沿石块
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU + rr(-0.05, 0.05);
    const r = pondR(a) + rr(0.1, 0.45);
    const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
    boulder(scene, x, H(x, z) - 0.05, z, rr(0.3, 0.6), { sy: 0.7, moss: rand() < 0.4 });
  }
  // 睡莲
  const pad = soft('#6aac4a', { rim: 1.2, hard: true });
  const padGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.02, 16, 1, false, 0.35, TAU - 0.7);
  for (let i = 0; i < 30; i++) {
    const cl = pick([[-0.9, -0.6], [0.8, 0.9], [-0.2, 1.3], [1.2, -0.7]]);
    const x = POND.x + cl[0] + rr(-0.6, 0.6), z = POND.z + cl[1] + rr(-0.6, 0.6);
    if (pondDist(x, z) > -0.25) continue;
    const m = new THREE.Mesh(padGeo, pad);
    m.position.set(x, WATER_Y + 0.02, z);
    m.rotation.y = rand() * TAU;
    m.scale.setScalar(rr(0.6, 1.2));
    scene.add(m);
  }
  const lotus = soft('#ffb4cc', { rim: 1.5 }), lotusC = soft('#ffe07a');
  [[POND.x - 0.8, POND.z - 0.4], [POND.x + 1.0, POND.z + 0.8]].forEach(([x, z]) => {
    const fl = group(scene, x, WATER_Y + 0.05, z);
    for (let k = 0; k < 8; k++) {
      const pt = sph(0.07, lotus, Math.cos((k / 8) * TAU) * 0.06, 0.06, Math.sin((k / 8) * TAU) * 0.06, fl, 10, 8);
      pt.scale.set(0.55, 1.4, 0.55);
      pt.rotation.set(Math.sin((k / 8) * TAU) * 0.6, 0, -Math.cos((k / 8) * TAU) * 0.6);
    }
    sph(0.04, lotusC, 0, 0.08, 0, fl, 8, 6);
  });
  // 锦鲤
  const koiGroup = group(scene);
  pondApi.addKoi = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const [a, b] = pick([['#ff7a2a', '#ffffff'], ['#ffffff', '#ff5a2a'], ['#ffc93a', '#ff7a2a'], ['#ffffff', '#2a2a2a']]);
      const k = group(koiGroup);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 6, 10).rotateX(Math.PI / 2), soft(a));
      body.scale.set(0.9, 0.6, 1);
      k.add(body);
      sph(0.045, soft(b), 0, 0.02, 0.03, k, 10, 8).scale.set(1, 0.5, 1.4);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 4).rotateX(-Math.PI / 2), soft(a));
      tail.scale.y = 0.3;
      tail.position.z = -0.18;
      k.add(tail);
      flag(k, { noShadow: true, noOcclude: true });
      pondApi.koi.push({ k, tail, r: rr(0.5, 1.8), sp: rr(0.25, 0.5) * (rand() < 0.5 ? 1 : -1), ph: rand() * TAU, wob: rr(0.1, 0.4) });
    }
  };
  pondApi.addKoi(3);
  onUpdate((dt, t) => {
    pondApi.koi.forEach((f) => {
      const a = t * f.sp + f.ph;
      const r = f.r + Math.sin(t * 0.3 + f.ph) * f.wob;
      const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r * 0.85;
      f.k.position.set(x, WATER_Y - 0.14, z);
      f.k.rotation.y = -a + (f.sp > 0 ? 0 : Math.PI);
      f.tail.rotation.y = Math.sin(t * 9 + f.ph) * 0.5;
    });
  });
  pondApi.point = (i = 0) => {
    const a = rand() * TAU, r = pondR(a) + 0.3;
    return new THREE.Vector3(POND.x + Math.cos(a) * r, 0, POND.z + Math.sin(a) * r);
  };

  // 瀑布：从岩台边缘落进池子
  const dx = POND.x - LEDGE.x, dz = POND.z - LEDGE.z, dl = Math.hypot(dx, dz);
  const ux = dx / dl, uz = dz / dl;
  const lipX = LEDGE.x + ux * (LEDGE.r - 0.25), lipZ = LEDGE.z + uz * (LEDGE.r - 0.25);
  const topY = H(lipX - ux * 0.4, lipZ - uz * 0.4);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(lipX - ux * 0.6, topY + 0.02, lipZ - uz * 0.6),
    new THREE.Vector3(lipX, topY - 0.05, lipZ),
    new THREE.Vector3(lipX + ux * 0.35, topY - 0.6, lipZ + uz * 0.35),
    new THREE.Vector3(lipX + ux * 0.5, WATER_Y + 0.02, lipZ + uz * 0.5),
  ]);
  const W = 0.8, SEGS = 24;
  const fp = [], fuv = [], fi = [];
  for (let i = 0; i <= SEGS; i++) {
    const k = i / SEGS;
    const c = curve.getPoint(k);
    for (let j = 0; j <= 1; j++) {
      const s = (j - 0.5) * W * (1 + k * 0.25);
      fp.push(c.x - uz * s, c.y, c.z + ux * s);
      fuv.push(j, k);
    }
  }
  for (let i = 0; i < SEGS; i++) {
    const a = i * 2;
    fi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
  fg.setIndex(fi);
  const fall = new THREE.Mesh(
    fg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: clothU.uTime, uNight: ATMO.uNight },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uTime, uNight; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          float x = vUv.x;
          float col = floor(x * 14.0);
          float streak = fract(vUv.y * 3.0 - uTime * (1.6 + h(vec2(col, 1.0)) * 0.8) + h(vec2(col, 2.0)));
          float s = smoothstep(0.0, 0.25, streak) * smoothstep(1.0, 0.6, streak);
          float edge = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
          vec3 c = mix(vec3(0.55, 0.9, 0.95), vec3(1.0), s * 0.8);
          c *= mix(1.0, 0.45, uNight);
          gl_FragColor = vec4(c, (0.45 + 0.45 * s) * edge);
        }`,
    })
  );
  fall.renderOrder = 4;
  fall.userData.fx = true;
  scene.add(fall);
  const foamAt = curve.getPoint(1);
  const mist = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffffff', transparent: true, depthWrite: false, opacity: 0, fog: false }));
    s.userData.fx = true;
    scene.add(s);
    mist.push({ s, ph: i / 6 });
  }
  const foam = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.55, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
  foam.position.set(foamAt.x, WATER_Y + 0.03, foamAt.z);
  foam.userData.fx = true;
  scene.add(foam);
  onUpdate((dt, t) => {
    mist.forEach((o) => {
      const k = (t * 0.35 + o.ph) % 1;
      o.s.position.set(foamAt.x + Math.sin(o.ph * 20) * 0.4 * k, WATER_Y + 0.1 + k * 0.9, foamAt.z + Math.cos(o.ph * 13) * 0.4 * k);
      o.s.scale.setScalar(0.4 + k * 1.2);
      o.s.material.opacity = Math.sin(k * Math.PI) * 0.35 * (1 - world.tod.night * 0.6);
    });
    foam.scale.setScalar(1 + Math.sin(t * 6) * 0.06);
  });
}

// ---------- 岩台上的小亭 ----------
function roofGeometry(half, height, flare) {
  const RING = 10, PER = 64;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= RING; i++) {
    const s = i / RING;
    for (let j = 0; j <= PER; j++) {
      const a = (j / PER) * TAU;
      const c = Math.cos(a), sn = Math.sin(a);
      const m = Math.max(Math.abs(c), Math.abs(sn));
      const px = (c / m) * half * s, pz = (sn / m) * half * s;
      const corner = Math.pow(Math.min(Math.abs(c), Math.abs(sn)) / m, 3);
      const y = height * Math.pow(1 - s, 1.7) + flare * Math.pow(s, 4) * corner;
      pos.push(px * (1 + corner * s * 0.12), y, pz * (1 + corner * s * 0.12));
      uv.push(j / PER * 16, s);
    }
  }
  for (let i = 0; i < RING; i++)
    for (let j = 0; j < PER; j++) {
      const a = i * (PER + 1) + j, b = a + 1, c = a + PER + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export const pavilionLamps = [];
function buildPavilion(scene) {
  const x = LEDGE.x + 0.4, z = LEDGE.z - 0.3;
  const g = group(scene, x, H(x, z) - 0.05, z, Math.atan2(-x, -z) + 0.2);
  const stone = soft('#cbb59a', { rim: 1.0, hard: true });
  rbox(2.6, 0.3, 2.6, 0.06, stone, 0, 0, 0, g);
  const wood = soft('#7a4636', { rim: 1.0 });
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    cyl(0.08, 0.09, 2.0, wood, sx * 1.05, 0.3, sz * 1.05, g, 12);
    cyl(0.14, 0.14, 0.12, stone, sx * 1.05, 0.3, sz * 1.05, g, 12);
  });
  [[0, -1.05, 0], [0, 1.05, 0], [-1.05, 0, Math.PI / 2], [1.05, 0, Math.PI / 2]].forEach(([bx, bz, ry]) => {
    const b = box(2.2, 0.12, 0.1, wood, 0, 0, 0, g);
    b.position.set(bx, 2.24, bz);
    b.rotation.y = ry;
  });
  // 栏杆
  const rail = soft('#8a5a42');
  [[-1.05, 0, Math.PI / 2], [1.05, 0, Math.PI / 2], [0, -1.05, 0]].forEach(([bx, bz, ry]) => {
    const r = group(g, bx, 0.3, bz, ry);
    box(2.1, 0.05, 0.05, rail, 0, 0.55, 0, r);
    box(2.1, 0.05, 0.05, rail, 0, 0.25, 0, r);
    for (let i = -2; i <= 2; i++) box(0.04, 0.6, 0.04, rail, i * 0.45, 0, 0, r);
  });
  // 屋顶：灰蓝筒瓦，四角起翘
  const tiles = canvasTex(256, 64, (c, w, h) => {
    c.fillStyle = '#6f7d88';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 16) {
      const gr = c.createLinearGradient(i, 0, i + 16, 0);
      gr.addColorStop(0, '#59646e');
      gr.addColorStop(0.5, '#8f9ca6');
      gr.addColorStop(1, '#59646e');
      c.fillStyle = gr;
      c.fillRect(i, 0, 16, h);
    }
  }, { repeat: true });
  const roofM = soft('#ffffff', { map: tiles, rim: 1.2, side: THREE.DoubleSide, unique: true });
  const roof = new THREE.Mesh(roofGeometry(1.75, 1.0, 0.45), roofM);
  roof.position.y = 2.3;
  g.add(roof);
  const ridge = soft('#4c5560');
  [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].forEach((a) => {
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const s = k / 6;
      const px = Math.cos(a) * 1.75 * s * Math.SQRT2, pz = Math.sin(a) * 1.75 * s * Math.SQRT2;
      pts.push(new THREE.Vector3(px * (1 + s * 0.12), 2.3 + 1.0 * Math.pow(1 - s, 1.7) + 0.45 * Math.pow(s, 4) + 0.05, pz * (1 + s * 0.12)));
    }
    tube(pts, 0.05, ridge, g, 16, 6);
  });
  lathe([[0.0, 0], [0.12, 0.05], [0.08, 0.2], [0.14, 0.32], [0.02, 0.5], [0, 0.52]], soft('#c9a24a', { rim: 1.5 }), g, 14).position.y = 3.28;
  // 檐角挂灯
  [[-1, 1], [1, 1]].forEach(([sx, sz]) => {
    const lg = group(g, sx * 1.5, 2.55, sz * 1.5);
    cyl(0.004, 0.004, 0.3, wood, 0, -0.3, 0, lg, 4);
    const lamp = sph(0.12, soft('#f2e2c0', { emissive: '#ffb860', ei: 0.2, unique: true }), 0, -0.42, 0, lg, 14, 10);
    lamp.scale.y = 1.3;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffb860', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
    halo.position.y = -0.42;
    halo.scale.setScalar(1.3);
    halo.userData.fx = true;
    lg.add(halo);
    pavilionLamps.push({ lg, lamp, halo });
  });
  // 亭中的矮几与茶具
  rbox(0.9, 0.35, 0.6, 0.04, soft('#9a6a4a'), 0, 0.3, -0.2, g);
  cyl(0.08, 0.06, 0.1, soft('#e8e0d0'), 0.15, 0.65, -0.2, g, 12);
  sph(0.09, soft('#5a7a6a'), -0.15, 0.72, -0.2, g, 12, 8).scale.y = 0.8;
  onUpdate((dt, t) => {
    const n = world.tod.night;
    pavilionLamps.forEach((p, i) => {
      p.lg.rotation.z = Math.sin(t * 1.3 + i) * 0.05;
      p.lamp.material.emissiveIntensity = 0.2 + n * 2.2;
      p.halo.material.opacity = n * 0.8;
    });
  });
}

// ---------- 岛体 ----------
function buildIsland(scene) {
  const root = group(scene);
  const SEG = 144, RINGS = 30;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color(), gA = new THREE.Color('#9cc85a'), gB = new THREE.Color('#5f9a4a'), dirt = new THREE.Color('#9c8a64'), rock = new THREE.Color('#c8a888');
  for (let i = 0; i <= RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const th = (j / SEG) * TAU;
      const R = rimR(th) * Math.max(i / RINGS, 0.004);
      const x = Math.cos(th) * R, z = Math.sin(th) * R;
      const y = H(x, z);
      pos.push(x, y, z);
      const n = noise2(x * 0.3, z * 0.3);
      c.copy(gA).lerp(gB, n);
      const pd = pondDist(x, z);
      if (pd < 0.3) c.lerp(dirt, smooth(clamp((0.3 - pd) / 0.5, 0, 1)));
      const ld = Math.hypot(x - LEDGE.x, z - LEDGE.z);
      if (ld < LEDGE.r + 0.7 && ld > LEDGE.r - 0.4) c.lerp(rock, 0.7);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < SEG; j++) {
      const a = i * SEG + j, b = i * SEG + ((j + 1) % SEG), cc = (i + 1) * SEG + j, d = (i + 1) * SEG + ((j + 1) % SEG);
      idx.push(a, b, cc, b, d, cc);
    }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  tg.setIndex(idx);
  tg.computeVertexNormals();
  const nrm = tg.attributes.normal;
  for (let i = 0; i < nrm.count; i++) if (Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i)) < 1e-4) nrm.setXYZ(i, 0, 1, 0);
  const topMat = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: RAMP });
  topMat.onBeforeCompile = (sh) => patchAtmo(sh, { rim: 0.3 });
  topMat.customProgramCacheKey = () => 'soft';
  const top = new THREE.Mesh(tg, topMat);
  top.userData.noShadow = true;
  root.add(top);

  // 侧面岩壁
  const DEPTH = 10, LV = 24;
  const sp = [], sc = [], si = [];
  const strata = ['#7a9a4a', '#c8a07c', '#c08c72', '#a87a70', '#927078', '#7c6a82', '#68608a', '#585880'];
  const cc = new THREE.Color();
  for (let i = 0; i <= LV; i++) {
    const d = i / LV;
    for (let j = 0; j <= SEG; j++) {
      const th = (j / SEG) * TAU;
      const R0 = rimR(th);
      const bump = (noise2(Math.cos(th) * 3 + d * 4, Math.sin(th) * 3 + d * 6) - 0.5) * 1.6 * Math.sin(d * Math.PI);
      const R = Math.max(0.05, R0 * (1 - Math.pow(d, 1.3) * 0.97) + bump * (1 - d * 0.6) + (i === 1 ? 0.2 : 0));
      const yTop = H(Math.cos(th) * R0 * 0.999, Math.sin(th) * R0 * 0.999);
      const y = i === 0 ? yTop : yTop - 0.12 - d * DEPTH - (noise2(th * 3, 1) - 0.5) * 1.4 * d;
      sp.push(Math.cos(th) * R, y, Math.sin(th) * R);
      const k = clamp(d + (noise2(th * 6, d * 8) - 0.5) * 0.1, 0, 0.999);
      const f = k * (strata.length - 1);
      cc.set(strata[Math.floor(f)]).lerp(_cb.set(strata[Math.min(strata.length - 1, Math.floor(f) + 1)]), f - Math.floor(f));
      sc.push(cc.r, cc.g, cc.b);
    }
  }
  for (let i = 0; i < LV; i++)
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j, b = a + 1, c2 = a + SEG + 1, d = c2 + 1;
      si.push(a, b, c2, b, d, c2);
    }
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sgeo.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  sgeo.setIndex(si);
  sgeo.computeVertexNormals();
  const sn = sgeo.attributes.normal;
  for (let i = 0; i < sn.count; i++) if (Math.hypot(sn.getX(i), sn.getY(i), sn.getZ(i)) < 1e-4) sn.setXYZ(i, 0, -1, 0);
  const sideMat = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: RAMP });
  sideMat.onBeforeCompile = (sh) => patchAtmo(sh, { rim: 1.1 });
  sideMat.customProgramCacheKey = () => 'soft';
  const side = new THREE.Mesh(sgeo, sideMat);
  side.userData.noShadow = true;
  root.add(side);

  // 垂藤与发光小果
  const vineM = soft('#6a9a5a');
  for (let i = 0; i < 20; i++) {
    const th = rand() * TAU;
    const R = rimR(th) * rr(0.95, 0.99);
    const y0 = H(Math.cos(th) * R, Math.sin(th) * R) - rr(0.4, 1.5);
    const len = rr(2, 5);
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const d = k / 4;
      const r2 = R + 0.3 + Math.sin(d * 3 + i) * 0.25;
      pts.push(new THREE.Vector3(Math.cos(th) * r2, y0 - d * len, Math.sin(th) * r2));
    }
    tube(pts, rr(0.03, 0.06), vineM, root, 14, 5).userData.noShadow = true;
    const tip = pts[4];
    sph(0.08, glow('#ffe9a8', 1.6), tip.x, tip.y - 0.05, tip.z, root, 8, 6).userData.noOcclude = true;
  }

  // 边缘的岩石与灌木（正前方留出小路）
  for (let i = 0; i < 40; i++) {
    const th = (i / 40) * TAU + rr(-0.04, 0.04);
    if (Math.abs(angleDiff(th, Math.PI / 2)) < 0.32) continue;
    const R = rimR(th);
    const r = R - rr(0.3, 1.0);
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    if (Math.hypot(x - LEDGE.x, z - LEDGE.z) < LEDGE.r + 0.4) continue;
    if (i % 3 === 0) boulder(root, x, H(x, z) - 0.15, z, rr(0.7, 1.3));
    else bush(root, x, H(x, z) - 0.2, z, rr(0.7, 1.2));
    addObstacle(x, z, 0.9, 'rim');
  }
  // 岩台的岩壁
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const x = LEDGE.x + Math.cos(a) * (LEDGE.r + 0.1), z = LEDGE.z + Math.sin(a) * (LEDGE.r + 0.1);
    if (!inIsland(x, z, 0.2)) continue;
    boulder(root, x, H(x, z) - 0.35, z, rr(0.7, 1.05), { sy: 1.1 });
  }
  for (let i = 0; i < 4; i++) {
    const a = rand() * TAU, d = rr(0.6, 1.6);
    bush(root, LEDGE.x + Math.cos(a) * d * 1.3, LEDGE.h - 0.1, LEDGE.z + Math.sin(a) * d * 1.3 - 0.8, rr(0.5, 0.8));
  }
  addObstacle(LEDGE.x, LEDGE.z, LEDGE.r + 0.3, 'ledge');
  return { root };
}
const angleDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

// ---------- 御神木 ----------
function buildSpiritTree(scene) {
  const x = -1.4, z = -5.8;
  const g = group(scene, x, H(x, z), z);
  const bark = soft('#7a5a4c', { rim: 0.8, hard: true });
  const prof = [];
  for (let i = 0; i <= 12; i++) {
    const k = i / 12;
    prof.push([1.3 * Math.pow(1 - k, 2.2) + 0.55 * (1 - k * 0.4), k * 5.6]);
  }
  lathe(prof, bark, g, 18).rotation.y = 0.4;
  [[1.7, 4.6, 0.6], [-1.8, 5.0, -0.3], [0.3, 5.6, 1.5], [-0.4, 5.8, -1.5]].forEach(([bx, by, bz]) => {
    tube([new THREE.Vector3(0, 4.0, 0), new THREE.Vector3(bx * 0.6, by - 0.2, bz * 0.6), new THREE.Vector3(bx, by + 0.5, bz)], 0.24, bark, g, 12, 8);
  });
  const pal = ['#4f8a52', '#6aa04a', '#7cb050', '#5a9448'];
  [
    [0, 6.9, 0, 2.7], [2.3, 6.2, 0.8, 2.0], [-2.4, 6.4, -0.2, 2.1], [0.6, 6.6, 2.1, 1.9], [-0.6, 6.7, -2.2, 2.0],
    [1.4, 7.9, -0.8, 1.7], [-1.3, 8.0, 0.9, 1.7], [0.2, 8.8, 0.1, 1.6],
  ].forEach(([cx, cy, cz, r]) => {
    for (let k = 0; k < 4; k++) {
      const m = ico(r * rr(0.45, 0.65), soft(pick(pal), { rim: 1.6, hard: true, leafy: true }), cx + rr(-0.5, 0.5) * r, cy + rr(-0.2, 0.3) * r, cz + rr(-0.5, 0.5) * r, g, 2);
      m.scale.y = 0.8;
    }
    ico(r * 0.45, soft('#b6d468', { rim: 1.8, hard: true, leafy: true }), cx + r * 0.15, cy + r * 0.45, cz + r * 0.1, g, 2).scale.y = 0.7;
  });
  const rope = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.12, 10, 36), soft('#e8c97a', { rim: 1.2 }));
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 2.2;
  g.add(rope);
  const banner = clothMaterial('#f4ece0', { trim: '#d9a54e', glyph: false, amp: 0.6 });
  [0.5, 2.1, 3.7, 5.3].forEach((a) => {
    const m = new THREE.Mesh(capeGeometry(0.22, 0.7, 0.0, 0.05, 2, 6), banner);
    m.position.set(Math.cos(a) * 1.18, 2.2, Math.sin(a) * 1.18);
    m.rotation.set(-Math.PI / 2, 0, 0);
    m.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2);
    g.add(m);
  });
  bush(g, 1.6, 0, 1.0, 0.7);
  bush(g, -1.8, 0, 0.6, 0.8);
  addObstacle(x, z, 2.3, 'tree');
  return g;
}

// ---------- 地藏 ----------
function buildJizo(scene) {
  const x = -3.9, z = -2.4;
  const g = group(scene, x, H(x, z), z, 0.6);
  const stone = soft('#bcb2b0', { rim: 1.2, hard: true });
  cyl(0.42, 0.46, 0.18, soft('#a49ca4'), 0, 0, 0, g, 24);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.38, 10, 20), stone);
  body.position.y = 0.58;
  g.add(body);
  sph(0.22, stone, 0, 1.06, 0, g);
  const scarf = new THREE.Mesh(capeGeometry(0.42, 0.55, 0.04, 0.25), clothMaterial('#c8483e', { trim: '#f1c66a' }));
  scarf.position.set(0, 0.86, 0.05);
  scarf.rotation.y = Math.PI;
  g.add(scarf);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 20), soft('#c8483e'));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.86;
  g.add(ring);
  bush(g, -0.6, 0, -0.4, 0.5, ['#7aa44a', '#a8c45a']);
  addObstacle(x, z, 0.7, 'jizo');
}

// ---------- 石碑、路石、尖岩 ----------
export const glyphMats = [];
function buildStones(scene) {
  const stone = soft('#d6c2aa', { rim: 1.2, hard: true });
  const sx = 1.8, sz = 9.0;
  const sg = group(scene, sx, H(sx, sz), sz, -0.25);
  const tab = canvasTex(256, 384, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.shadowColor = '#fff';
    c.shadowBlur = 10;
    text(c, '功德草原', w / 2, 70, 52, '#fff', { vertical: true, weight: 700 });
  });
  const tm = soft('#d4c2ae', { rim: 1.2, emissive: '#ffe2a8', ei: 0.8, unique: true });
  tm.emissiveMap = tab;
  glyphMats.push(tm);
  const slab = rbox(0.9, 1.5, 0.28, 0.08, tm, 0, 0.1, 0, sg);
  slab.material = [stone, stone, stone, stone, tm, stone];
  rbox(1.2, 0.2, 0.5, 0.06, stone, 0, 0, 0, sg);
  bush(sg, 0.8, 0, -0.2, 0.5);
  addObstacle(sx, sz, 0.8, 'tablet');
  const ps = soft('#e2d0b8', { rim: 0.8, hard: true });
  for (let i = 0; i < 8; i++) {
    const z = 3.4 + i * 0.95;
    const x = Math.sin(i * 0.7) * 0.5;
    const s = cyl(0.42, 0.46, 0.12, ps, x, H(x, z) - 0.06, z, scene, 18);
    s.scale.set(rr(0.85, 1.15), 1, rr(0.75, 0.95));
    s.rotation.y = rand() * TAU;
    pathStones.push({ x, z, r: 0.55 });
  }
  spire(scene, -8.4, -3.4, 5.2, 1.1);
  spire(scene, -7.0, 4.6, 2.8, 0.9);
  spire(scene, 8.8, 2.8, 3.6, 0.95);
  [[-5.4, -0.6, 0.6], [5.6, 4.8, 0.55], [-4.4, -8.4, 0.8]].forEach(([x, z, r]) => {
    boulder(scene, x, H(x, z) + r * 0.2, z, r);
    addObstacle(x, z, r * 1.2, 'rock');
  });
}

export function buildWorld(scene) {
  const sky = buildSky(scene);
  buildClouds(scene);
  buildDistant(scene);
  buildIsland(scene);
  buildPond(scene);
  buildPavilion(scene);
  buildSpiritTree(scene);
  buildJizo(scene);
  buildStones(scene);
  addObstacle(0, 0, 2.4, 'platform');

  const hemi = new THREE.HemisphereLight('#88bed8', '#2e5a4c', 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe6b4', 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -18;
  sc.right = sc.top = 18;
  sc.near = 1;
  sc.far = 110;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  sun.shadow.camera.layers.mask = 0b11;
  scene.add(sun, sun.target);

  const tod = world.tod;
  const tmp = new THREE.Vector3();
  onUpdate((dt) => {
    tod.t = (tod.t + dt / DAY_LENGTH) % 1;
    const t = tod.t;
    let el, az;
    if (t < 0.68) {
      const k = t / 0.68;
      el = Math.sin(k * Math.PI) * 0.72 + 0.12;
      az = lerp(1.3, -1.3, k);
    } else {
      const k = (t - 0.68) / 0.32;
      el = Math.sin(k * Math.PI) * 0.8 + 0.15;
      az = lerp(1.2, -1.2, k);
    }
    // 太阳在岛的后上方偏侧：顶面受光、正面带逆光边缘，体积光朝镜头斜射
    tod.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    tod.night = t > 0.6 && t < 0.97 ? smooth(clamp((t - 0.6) / 0.1, 0, 1)) * smooth(clamp((0.97 - t) / 0.06, 0, 1)) : 0;
    sun.position.copy(tod.sunDir).multiplyScalar(55);
    sample(t, 'sun', sun.color);
    sun.intensity = sample(t, 'si');
    sample(t, 'hs', hemi.color);
    sample(t, 'hg', hemi.groundColor);
    hemi.intensity = sample(t, 'hi');
    sample(t, 'top', sky.mat.uniforms.uTop.value);
    sample(t, 'mid', sky.mat.uniforms.uMid.value);
    sample(t, 'hor', sky.mat.uniforms.uHor.value);
    ATMO.uSunDir.value.copy(tod.sunDir);
    ATMO.uSunCol.value.copy(sun.color).multiplyScalar(0.45 + sun.intensity * 0.15);
    sample(t, 'fa', ATMO.uFogA.value);
    sample(t, 'fb', ATMO.uFogB.value);
    ATMO.uNight.value = tod.night;
    sample(t, 'cl', cloudU.uLit.value);
    sample(t, 'cs', cloudU.uShade.value);
    sky.moon.position.copy(tod.sunDir).multiplyScalar(450);
    sky.moon.material.opacity = tod.night;
    glyphMats.forEach((m) => (m.emissiveIntensity = 0.2 + tod.night * 1.4));
    if (world.camera) ATMO.uSunView.value.copy(tmp.copy(tod.sunDir).transformDirection(world.camera.matrixWorldInverse));
  });
  return { sun, hemi, sky };
}
