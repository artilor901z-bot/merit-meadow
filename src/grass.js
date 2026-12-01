// 风吹草浪（实例化草叶，逆光时草尖透亮）、敲击涟漪、野花、光蝶、萤火虫、光尘
import * as THREE from 'three';
import { world, onUpdate, soft, RAMP, patchAtmo, rand, rr, pick, clamp, TAU, haloTex, LAYER, ATMO } from './core.js';
import { H, rimR, obstacles, pathStones, pondDist, LEDGE } from './world.js';

const BLADE_H = 0.36;

function bladeGeometry() {
  const hs = [0, 0.3, 0.62, 1], ws = [1, 0.82, 0.5, 0];
  const pos = [], idx = [];
  hs.forEach((h, i) => {
    const w = ws[i] * 0.03;
    const bend = h * h * 0.1;
    if (i < 3) pos.push(-w, h * BLADE_H, bend, w, h * BLADE_H, bend);
    else pos.push(0, h * BLADE_H, bend);
  });
  for (let i = 0; i < 2; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  idx.push(4, 5, 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

export const grassU = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector3(0.8, 0, 0.6).normalize() },
  uPulse: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)) },
};

function grassMaterial() {
  const m = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: RAMP, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, grassU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime; uniform vec3 uWind; uniform vec4 uPulse[4];\nvarying float vH; varying float vWave; varying vec3 vAtmoW;`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec2 base = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
          float sy = length(instanceMatrix[1].xyz);
        #else
          vec2 base = vec2(0.0);
          float sy = 1.0;
        #endif
        vec4 wp = modelMatrix * mvPosition;
        vH = clamp(position.y / ${BLADE_H.toFixed(3)}, 0.0, 1.0);
        float wave = sin(dot(base, uWind.xz) * 0.42 - uTime * 1.5) * 0.5 + 0.5;
        wave *= wave;
        wave *= 0.65 + 0.35 * sin(dot(base, vec2(0.21, -0.17)) * 1.3 + uTime * 0.5);
        vec2 bend = uWind.xz * (0.12 + 0.6 * wave) + vec2(sin(uTime * 2.1 + base.x * 1.7), cos(uTime * 1.8 + base.y * 1.3)) * 0.06;
        for (int i = 0; i < 4; i++) {
          vec4 P = uPulse[i];
          float age = uTime - P.z;
          if (age > 0.0 && age < 2.2) {
            vec2 d = base - P.xy;
            float dist = length(d) + 1e-3;
            float ring = exp(-pow((dist - age * 6.5) / 1.1, 2.0)) * P.w * (1.0 - age / 2.2);
            bend += d / dist * ring * 1.1;
          }
        }
        float hh = vH * vH;
        wp.xz += bend * hh * ${BLADE_H.toFixed(3)} * sy;
        wp.y -= dot(bend, bend) * hh * 0.08 * sy;
        vWave = wave;
        vAtmoW = wp.xyz;
        mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`
      );
    patchAtmo(sh, { rim: 0.0, customVertex: true });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH; varying float vWave;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= mix(0.5, 1.12, vH);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.2, 1.15, 0.7) + vec3(0.04, 0.05, 0.0), vWave * vH * 0.55);`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 Vw = normalize(cameraPosition - vAtmoW);
          float trans = pow(max(dot(-Vw, normalize(uSunDir)), 0.0), 3.0);
          outgoingLight += uSunCol * diffuseColor.rgb * trans * vH * vH * 1.6 * (1.0 - uNight);
        }
        #include <opaque_fragment>`
      );
  };
  m.customProgramCacheKey = () => 'grass';
  return m;
}

export function buildGrass(scene) {
  const N = 38000;
  const mesh = new THREE.InstancedMesh(bladeGeometry(), grassMaterial(), N);
  mesh.userData.noOcclude = true;
  mesh.userData.noShadow = true;
  mesh.frustumCulled = false;
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  const greens = ['#86bc4a', '#98c656', '#72ae44', '#aed060', '#64a244', '#7cb44c'];
  const bx = new Float32Array(N), bz = new Float32Array(N);
  const grid = new Map();
  const blocked = (x, z) => {
    if (Math.hypot(x, z) < 2.5) return true;
    if (pondDist(x, z) < 0.25) return true;
    const ld = Math.hypot(x - LEDGE.x, z - LEDGE.z);
    if (ld > LEDGE.r - 0.5 && ld < LEDGE.r + 0.8) return true;
    for (const p of pathStones) if (Math.hypot(p.x - x, p.z - z) < p.r) return true;
    for (const ob of obstacles) if (ob.id !== 'platform' && ob.id !== 'ledge' && ob.id !== 'rim' && Math.hypot(ob.x - x, ob.z - z) < ob.r * 0.6) return true;
    return false;
  };
  let i = 0, guard = 0;
  while (i < N && guard++ < N * 6) {
    const a = rand() * TAU;
    const r = Math.sqrt(rand()) * 12.6;
    const R = rimR(a) - 0.3;
    if (r > R) continue;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z)) continue;
    const s = rr(0.7, 1.5) * (r > R - 1.5 ? 0.8 : 1);
    o.position.set(x, H(x, z) - 0.02, z);
    o.rotation.set(rr(-0.15, 0.15), rand() * TAU, rr(-0.15, 0.15));
    o.scale.set(rr(0.8, 1.3), s, 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, col.set(pick(greens)).offsetHSL(rr(-0.02, 0.02), 0, rr(-0.04, 0.04)));
    bx[i] = x;
    bz[i] = z;
    const key = `${Math.floor(x)}|${Math.floor(z)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
    i++;
  }
  mesh.count = i;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  // 小野花：紫、粉、白
  const FN = 300;
  const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 1), soft('#ffffff', { rim: 1.2 }), FN);
  fl.userData.noOcclude = true;
  fl.userData.noShadow = true;
  const fcols = ['#c9a2e8', '#e8a8d0', '#ffffff', '#b090e0', '#ffe8a0'];
  const flowers = [];
  for (let k = 0; k < FN; k++) {
    let x, z, r, tries = 0;
    do {
      const a = rand() * TAU;
      r = Math.sqrt(rand()) * 11;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } while ((blocked(x, z) || r > rimR(Math.atan2(z, x)) - 0.6) && tries++ < 50);
    o.position.set(x + rr(-0.2, 0.2), H(x, z) + rr(0.25, 0.42), z + rr(-0.2, 0.2));
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 0.7, 1);
    o.updateMatrix();
    fl.setMatrixAt(k, o.matrix);
    fl.setColorAt(k, col.set(pick(fcols)));
    flowers.push([x, z]);
  }
  fl.instanceMatrix.needsUpdate = true;
  scene.add(fl);

  onUpdate((dt, t) => (grassU.uTime.value = t));

  let pi = 0;
  const api = {
    mesh,
    pulse(x, z, strength = 1) {
      grassU.uPulse.value[pi].set(x, z, grassU.uTime.value, strength);
      pi = (pi + 1) % 4;
    },
    clearCircle(x, z, r) {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let gx = Math.floor(x - r); gx <= Math.floor(x + r); gx++)
        for (let gz = Math.floor(z - r); gz <= Math.floor(z + r); gz++) {
          const list = grid.get(`${gx}|${gz}`);
          if (!list) continue;
          for (const id of list) if (Math.hypot(bx[id] - x, bz[id] - z) < r) mesh.setMatrixAt(id, zero);
        }
      mesh.instanceMatrix.needsUpdate = true;
      flowers.forEach(([fx, fz], k) => {
        if (Math.hypot(fx - x, fz - z) < r) {
          fl.setMatrixAt(k, zero);
          fl.instanceMatrix.needsUpdate = true;
        }
      });
    },
  };
  buildLightButterflies(scene);
  buildFireflies(scene);
  buildMotes(scene);
  return api;
}

// ---------- 光蝶 ----------
function buildLightButterflies(scene) {
  const wing = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(24, 26, 2, 24, 26, 30);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,240,200,0.8)');
    gr.addColorStop(1, 'rgba(255,220,160,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(28, 24, 26, 20, -0.4, 0, TAU);
    g.ellipse(26, 48, 18, 14, 0.4, 0, TAU);
    g.fill();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const m = new THREE.MeshBasicMaterial({ map: wing, color: new THREE.Color('#fff4d8').multiplyScalar(1.6), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  const list = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    const wings = [1, -1].map((s) => {
      const p = new THREE.Group();
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), m);
      w.position.x = s * 0.1;
      w.scale.x = s;
      w.rotation.x = -Math.PI / 2;
      p.add(w);
      g.add(p);
      return p;
    });
    g.traverse((o) => (o.userData.fx = true));
    scene.add(g);
    list.push({ g, wings, ph: rand() * 100, cx: rr(-7, 7), cz: rr(-7, 7), r: rr(1.5, 4), sp: rr(0.2, 0.45) });
  }
  onUpdate((dt, t) => {
    list.forEach((b) => {
      const a = t * b.sp + b.ph;
      const x = b.cx + Math.cos(a) * b.r + Math.sin(a * 2.3) * 0.6;
      const z = b.cz + Math.sin(a * 0.8) * b.r;
      const y = H(x, z) + 0.9 + Math.sin(a * 3.1) * 0.4 + Math.sin(t * 6 + b.ph) * 0.06;
      const nx = b.cx + Math.cos(a + 0.05) * b.r + Math.sin((a + 0.05) * 2.3) * 0.6;
      const nz = b.cz + Math.sin((a + 0.05) * 0.8) * b.r;
      b.g.position.set(x, y, z);
      b.g.rotation.y = Math.atan2(nx - x, nz - z);
      const f = Math.sin(t * 14 + b.ph) * 0.9;
      b.wings[0].rotation.z = f;
      b.wings[1].rotation.z = -f;
    });
  });
}

// ---------- 萤火虫（夜晚） ----------
function buildFireflies(scene) {
  const N = 180;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = rand() * TAU, r = Math.sqrt(rand()) * 10.5;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.set([x, H(x, z) + rr(0.3, 1.8), z], i * 3);
    seed[i] = rand() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: grassU.uTime, uNight: ATMO.uNight, uMap: { value: haloTex() }, uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime, uScale; varying float vA;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.31 + aSeed) * 0.6 + sin(uTime * 0.9 + aSeed * 2.0) * 0.15;
        p.z += cos(uTime * 0.27 + aSeed * 1.3) * 0.6;
        p.y += sin(uTime * 0.5 + aSeed * 0.7) * 0.25;
        vA = pow(0.5 + 0.5 * sin(uTime * 2.2 + aSeed * 5.0), 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uScale * 0.16 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uNight; varying float vA;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vA * uNight;
        gl_FragColor = vec4(vec3(0.75, 1.0, 0.45) * 2.2 * a, a);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.userData.fx = true;
  pts.frustumCulled = false;
  scene.add(pts);
  onUpdate(() => (m.uniforms.uScale.value = (world.renderer?.domElement.height ?? 900) * 1.5));
}

// ---------- 阳光里的浮尘 ----------
function buildMotes(scene) {
  const N = 420;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = rand() * TAU, r = Math.sqrt(rand()) * 14;
    pos.set([Math.cos(a) * r, rr(0.2, 9), Math.sin(a) * r], i * 3);
    seed[i] = rand() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: grassU.uTime, uNight: ATMO.uNight, uSunCol: ATMO.uSunCol, uMap: { value: haloTex() }, uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime, uScale; varying float vA;
      void main() {
        vec3 p = position;
        float t = uTime * 0.12 + aSeed;
        p.x += sin(t * 1.3) * 1.2 + uTime * 0.05;
        p.z += cos(t * 1.1) * 1.2;
        p.y += mod(uTime * 0.08 + aSeed * 0.3, 3.0) - 1.5;
        vA = 0.5 + 0.5 * sin(uTime * 1.5 + aSeed * 7.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uScale * 0.07 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uNight; uniform vec3 uSunCol; varying float vA;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vA * 0.55;
        vec3 c = mix(uSunCol * 1.4, vec3(0.6, 0.75, 1.2), uNight);
        gl_FragColor = vec4(c * a, a);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.userData.fx = true;
  pts.frustumCulled = false;
  scene.add(pts);
  onUpdate(() => (m.uniforms.uScale.value = (world.renderer?.domElement.height ?? 900) * 1.5));
}
