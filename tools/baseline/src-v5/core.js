// 共享工具：柔光材质（半兰伯特 + 逆光边缘光 + 大气雾）、几何、画布贴图、点击注册、气泡、数学
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 图层：0 = 参与体积光遮挡，1 = 主画面
export const LAYER = { OCCLUDE: 0, MAIN: 1 };

export const world = {
  scene: null,
  camera: null,
  renderer: null,
  updaters: [],
  hits: [],
  t: 0,
  maxAniso: 4,
  tod: { t: 0.2, night: 0, dusk: 0, sunDir: new THREE.Vector3(0, 1, 0) },
  sfx: () => {},
};
export const onUpdate = (fn) => world.updaters.push(fn);

// ---------- 随机与数学 ----------
let _seed = 20261026;
export function rand() {
  _seed = (_seed + 0x6d2b79f5) | 0;
  let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rr = (a, b) => a + (b - a) * rand();
export const pick = (arr) => arr[Math.floor(rand() * arr.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smooth = (k) => k * k * (3 - 2 * k);
export const TAU = Math.PI * 2;
export const angDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
export const dampAng = (a, b, l, dt) => a + angDiff(a, b) * (1 - Math.exp(-l * dt));
export const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const hash2 = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const FONT_TITLE = '"Noto Sans SC", "Figtree", "PingFang SC", "Microsoft YaHei", sans-serif';

// ---------- 大气（所有柔光材质共享） ----------
export const ATMO = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunView: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color('#fff1d8') },
  uRimK: { value: 1 },
  uFogA: { value: new THREE.Color('#bcd6f0') },
  uFogB: { value: new THREE.Color('#ffe2b8') },
  uFogDensity: { value: 0.011 },
  uFogStart: { value: 40 },
  uNight: { value: 0 },
};
export const ATMO_GLSL = /* glsl */ `
  uniform vec3 uSunDir, uSunView, uSunCol, uFogA, uFogB;
  uniform float uRimK, uFogDensity, uFogStart, uNight;
  vec3 atmoFog(vec3 col, vec3 wpos) {
    vec3 toF = wpos - cameraPosition;
    float dist = length(toF);
    vec3 vd = toF / max(dist, 1e-4);
    float sunAmt = pow(max(dot(vd, normalize(uSunDir)), 0.0), 5.0);
    vec3 fogC = mix(uFogA, uFogB, sunAmt);
    float f = 1.0 - exp(-max(dist - uFogStart, 0.0) * uFogDensity);
    f = clamp(f + smoothstep(-3.0, -16.0, wpos.y) * 0.5, 0.0, 1.0);
    return mix(col, fogC, f);
  }`;

// 半兰伯特渐变：阴影面保留柔和的亮度
export const RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 104, 150, 196, 232, 255]), 6, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

// 植物与岩石用更"硬"的明暗：亮面暖、暗面冷，像手绘背景
export const RAMP2 = (() => {
  const t = new THREE.DataTexture(new Uint8Array([46, 58, 92, 200, 246, 255]), 6, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

export function patchAtmo(sh, o = {}) {
  Object.assign(sh.uniforms, ATMO, { uRimMul: { value: o.rim ?? 1 } });
  if (!o.customVertex) {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAtmoW;')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        #ifdef USE_INSTANCING
          vAtmoW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vAtmoW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`
      );
  }
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vAtmoW;\nuniform float uRimMul;\n${ATMO_GLSL}\n${LEAF_GLSL}`)
    .replace(
      '#include <opaque_fragment>',
      `{
        vec3 Vv = normalize(vViewPosition);
        float ndv = clamp(dot(normal, Vv), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.6);
        float back = 0.3 + 0.7 * pow(max(dot(-Vv, normalize(uSunView)), 0.0), 2.0);
        outgoingLight += uSunCol * rim * back * uRimK * uRimMul * (diffuseColor.rgb * 0.9 + 0.12);
      }
      #include <opaque_fragment>`
    )
    .replace('#include <fog_fragment>', 'gl_FragColor.rgb = atmoFog(gl_FragColor.rgb, vAtmoW);');
  // 叶团：用三维噪声扰动法线，让树冠的明暗碎成一簇簇
  if (o.leafy)
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        vec3 q = vAtmoW * 3.4;
        vec3 nn = vec3(vn3(q), vn3(q + 17.1), vn3(q + 31.7)) - 0.5;
        nn += (vec3(vn3(q * 2.3 + 5.0), vn3(q * 2.3 + 9.0), vn3(q * 2.3 + 3.0)) - 0.5) * 0.5;
        vec3 nb = normal + nn * 1.2;
        float nl = length(nb);
        if (nl > 1e-3) normal = nb / nl;
      }`
    );
}
const LEAF_GLSL = /* glsl */ `
  float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

const _mats = new Map();
export function soft(color, o = {}) {
  const key = o.unique ? null : `${color}|${o.emissive ?? ''}|${o.ei ?? ''}|${o.side ?? ''}|${o.map?.uuid ?? ''}|${o.opacity ?? ''}|${o.rim ?? ''}|${o.hard ?? ''}|${o.leafy ?? ''}`;
  if (key && _mats.has(key)) return _mats.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: o.hard ? RAMP2 : RAMP });
  if (o.map) m.map = o.map;
  if (o.emissive !== undefined) {
    m.emissive = new THREE.Color(o.emissive);
    m.emissiveIntensity = o.ei ?? 1;
  }
  if (o.emissiveMap) m.emissiveMap = o.emissiveMap;
  if (o.side) m.side = o.side;
  if (o.opacity !== undefined) {
    m.transparent = true;
    m.opacity = o.opacity;
    m.depthWrite = false;
  }
  m.onBeforeCompile = (sh) => patchAtmo(sh, { rim: o.rim, leafy: o.leafy });
  m.customProgramCacheKey = () => (o.leafy ? 'softLeaf' : 'soft');
  if (key) _mats.set(key, m);
  return m;
}
export const toon = soft;

export function glow(color, k = 1.5, o = {}) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), fog: false });
  if (o.map) m.map = o.map;
  if (o.transparent || o.opacity !== undefined) {
    m.transparent = true;
    m.opacity = o.opacity ?? 1;
    m.depthWrite = false;
  }
  if (o.additive) {
    m.blending = THREE.AdditiveBlending;
    m.transparent = true;
    m.depthWrite = false;
  }
  if (o.side) m.side = o.side;
  return m;
}

// ---------- 几何 ----------
const _geo = new Map();
const cached = (key, make) => {
  if (!_geo.has(key)) _geo.set(key, make());
  return _geo.get(key);
};
export const boxGeo = (w, h, d) => cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d));
export const rboxGeo = (w, h, d, r) => cached(`rb${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 3, r));
export const cylGeo = (rt, rb, h, s = 20) => cached(`c${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
export const sphGeo = (r, w = 24, h = 16) => cached(`s${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
export const icoGeo = (r, d = 3) => cached(`i${r}|${d}`, () => new THREE.IcosahedronGeometry(r, d));

export function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(boxGeo(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  parent?.add(m);
  return m;
}
export function rbox(w, h, d, r, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(rboxGeo(w, h, d, r), mat);
  m.position.set(x, y + h / 2, z);
  parent?.add(m);
  return m;
}
export function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, parent, seg = 20) {
  const m = new THREE.Mesh(cylGeo(rt, rb, h, seg), mat);
  m.position.set(x, y + h / 2, z);
  parent?.add(m);
  return m;
}
export function sph(r, mat, x = 0, y = 0, z = 0, parent, w = 24, h = 16) {
  const m = new THREE.Mesh(sphGeo(r, w, h), mat);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
}
export function ico(r, mat, x = 0, y = 0, z = 0, parent, d = 3) {
  const m = new THREE.Mesh(icoGeo(r, d), mat);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
}
export function plane(w, h, mat, parent) {
  const m = new THREE.Mesh(cached(`p${w}|${h}`, () => new THREE.PlaneGeometry(w, h)), mat);
  parent?.add(m);
  return m;
}
export function tube(points, r, mat, parent, seg = 24, radial = 8) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, radial, false), mat);
  parent?.add(m);
  return m;
}
export function group(parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent?.add(g);
  return g;
}
// 用车削做柔和的有机形体（瓶、塔、烛）
export function lathe(profile, mat, parent, seg = 28) {
  const m = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);
  parent?.add(m);
  return m;
}

// ---------- 画布贴图 ----------
export function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, world.maxAniso);
  if (o.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}
export function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
export function text(g, str, x, y, size, color, o = {}) {
  g.save();
  g.font = `${o.weight ?? 500} ${size}px ${o.font ?? FONT_TITLE}`;
  g.fillStyle = color;
  g.textAlign = o.align ?? 'center';
  g.textBaseline = o.base ?? 'middle';
  if (o.vertical) [...str].forEach((ch, i) => g.fillText(ch, x, y + i * size * 1.05));
  else g.fillText(str, x, y);
  g.restore();
}
// 风之旅人式的菱形纹样
export function glyphRow(g, x0, y, w, h, color) {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1.5, h * 0.08);
  const n = Math.max(1, Math.floor(w / (h * 1.4)));
  const step = w / n;
  for (let i = 0; i < n; i++) {
    const cx = x0 + step * (i + 0.5);
    g.beginPath();
    g.moveTo(cx, y - h / 2);
    g.lineTo(cx + h * 0.42, y);
    g.lineTo(cx, y + h / 2);
    g.lineTo(cx - h * 0.42, y);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(cx, y, h * 0.1, 0, TAU);
    g.fill();
  }
  g.restore();
}

// ---------- 图层与阴影 ----------
export const flag = (obj, f) => {
  obj.traverse((o) => Object.assign(o.userData, f));
  return obj;
};
export function applyLayers(root) {
  root.traverse((o) => {
    if (o.isLight) {
      o.layers.mask = 0b11;
      return;
    }
    const u = o.userData;
    let mask = 1 << LAYER.MAIN;
    if (!u.noOcclude && !u.fx && (o.isMesh || o.isInstancedMesh)) mask |= 1 << LAYER.OCCLUDE;
    o.layers.mask = mask;
    if (o.isMesh && !u.fx) {
      o.castShadow = !u.noShadow;
      o.receiveShadow = !u.noReceive;
    }
  });
  return root;
}

// ---------- 点击 ----------
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
export function hitProxy(parent, r, handler, x = 0, y = 0, z = 0, sy = 1) {
  const m = new THREE.Mesh(sphGeo(r, 8, 6), proxyMat);
  m.position.set(x, y, z);
  m.scale.y = sy;
  m.visible = false;
  m.userData.onClick = handler;
  m.userData.fx = true;
  parent.add(m);
  world.hits.push(m);
  return m;
}
export function removeHits(root) {
  root.traverse((o) => {
    const i = world.hits.indexOf(o);
    if (i >= 0) world.hits.splice(i, 1);
  });
}

// ---------- 气泡（光遇式：白色发光的小符号） ----------
const bubbleCache = new Map();
function bubbleTex(str) {
  if (bubbleCache.has(str)) return bubbleCache.get(str);
  const t = canvasTex(256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const len = [...str].length;
    const size = len <= 1 ? 84 : len <= 2 ? 64 : len <= 3 ? 52 : 42;
    g.shadowColor = 'rgba(255, 236, 200, 0.9)';
    g.shadowBlur = 18;
    text(g, str, w / 2, h / 2 + 4, size, '#ffffff', { weight: 500 });
    g.shadowBlur = 6;
    text(g, str, w / 2, h / 2 + 4, size, '#ffffff', { weight: 500 });
  });
  bubbleCache.set(str, t);
  return t;
}
const bubbles = [];
export function emote(target, str, o = {}) {
  const mat = new THREE.SpriteMaterial({ map: bubbleTex(str), depthTest: false, depthWrite: false, transparent: true, fog: false });
  mat.color.setScalar(1.15);
  const s = new THREE.Sprite(mat);
  s.renderOrder = 999;
  s.userData.fx = true;
  s.layers.mask = 1 << LAYER.MAIN;
  world.scene.add(s);
  bubbles.push({ s, base: new THREE.Vector3(), t: 0, life: o.life ?? 1.7, size: o.size ?? 0.7, follow: target, h: o.h ?? 0.8 });
}
onUpdate((dt) => {
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.t += dt;
    const k = b.t / b.life;
    if (k >= 1 || !b.follow.parent) {
      world.scene.remove(b.s);
      b.s.material.dispose();
      bubbles.splice(i, 1);
      continue;
    }
    b.follow.getWorldPosition(b.base);
    const sc = b.size * (0.85 + 0.15 * Math.min(1, k * 5));
    b.s.scale.set(sc * 2, sc, 1);
    b.s.position.set(b.base.x, b.base.y + b.h + k * 0.5, b.base.z);
    b.s.material.opacity = Math.min(1, k * 6) * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
  }
});

let _halo;
export function haloTex() {
  if (_halo) return _halo;
  _halo = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.22, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
  return _halo;
}

// ---------- 斗篷 / 布料（顶点着色器里随风飘） ----------
export const clothU = { uTime: { value: 0 } };
export function clothMaterial(color, o = {}) {
  const tex = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0.12)');
    gr.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const trim = o.trim ?? '#f1c66a';
    g.fillStyle = trim;
    g.fillRect(0, h - 22, w, 8);
    g.fillRect(0, 0, 6, h);
    g.fillRect(w - 6, 0, 6, h);
    glyphRow(g, 8, h - 46, w - 16, 22, trim);
    if (o.glyph !== false) glyphRow(g, 20, h * 0.42, w - 40, 26, trim);
  });
  const m = new THREE.MeshToonMaterial({ color: '#ffffff', map: tex, gradientMap: RAMP, side: THREE.DoubleSide });
  if (o.glow) {
    m.emissive = new THREE.Color(o.trim ?? '#f1c66a');
    m.emissiveMap = canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.fillRect(0, h - 22, w, 8);
      glyphRow(g, 8, h - 46, w - 16, 22, '#fff');
      glyphRow(g, 20, h * 0.42, w - 40, 26, '#fff');
    });
    m.emissiveIntensity = 0.0;
  }
  const local = { uPhase: { value: rand() * 10 }, uLift: { value: 0 }, uAmp: { value: o.amp ?? 1 } };
  m.userData.cloth = local;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, clothU, local);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uPhase, uLift, uAmp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float k = pow(uv.y, 1.4);
        float wv = sin(uTime * 3.2 + uv.y * 7.0 + uPhase) * 0.6 + sin(uTime * 5.1 + uv.y * 11.0 + uv.x * 3.0 + uPhase) * 0.4;
        transformed.y += (wv * 0.05 * uAmp + uLift * 0.18) * k;
        transformed.x += sin(uTime * 2.3 + uv.y * 5.0 + uPhase * 1.7) * 0.035 * k * uAmp;
        transformed.z += uLift * 0.05 * k;`
      );
    patchAtmo(sh, { rim: 0.8 });
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}
// 一块斗篷：从脖颈处铺到背上，宽度渐宽，末端垂下
export function capeGeometry(width, len, arch = 0.06, drop = 0.18, nx = 6, ny = 10) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= ny; j++) {
    const v = j / ny;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const w = width * (0.5 + 0.5 * Math.pow(v, 0.6));
      const x = (u - 0.5) * w;
      const curve = Math.cos((u - 0.5) * Math.PI) * arch;
      pos.push(x, curve - v * v * drop - Math.abs(u - 0.5) * 0.06 * v, -v * len);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
