// 天空里的生命：光鳐（光遇）、巨型光鳐（建成石塔后出现，点它赐福）、白鸟群
import * as THREE from 'three';
import { world, onUpdate, soft, RAMP, patchAtmo, canvasTex, glyphRow, sph, group, hitProxy, emote, applyLayers, rand, rr, TAU, clothU, LAYER } from './core.js';
import { sparkle } from './fx.js';
import { t } from './i18n.js';

function mantaGeometry() {
  const NU = 16, NV = 18, L = 2.0;
  const pos = [], uv = [], idx = [];
  const surf = (sign) => {
    const base = pos.length / 3;
    for (let j = 0; j <= NV; j++) {
      const v = j / NV;
      const w = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.2)), 0.85) * 1.15 + 0.02;
      for (let i = 0; i <= NU; i++) {
        const u = (i / NU) * 2 - 1;
        const th = 0.16 * (1 - u * u) * Math.sin(Math.PI * Math.min(1, v * 1.1));
        const sweep = Math.pow(Math.abs(u), 2) * 0.35;
        pos.push(u * w, sign > 0 ? th : -th * 0.55, (0.45 - v) * L - sweep);
        uv.push(i / NU, v);
      }
    }
    for (let j = 0; j < NV; j++)
      for (let i = 0; i < NU; i++) {
        const a = base + j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
        if (sign > 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
  };
  surf(1);
  surf(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const GEO = mantaGeometry();

function mantaMaterial(color, glowCol) {
  const pattern = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(w / 2, 20);
    g.lineTo(w / 2, h * 0.75);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      const y = 60 + i * 34;
      g.beginPath();
      g.moveTo(w / 2, y);
      g.quadraticCurveTo(w * 0.25, y + 12, w * 0.06, y + 40);
      g.moveTo(w / 2, y);
      g.quadraticCurveTo(w * 0.75, y + 12, w * 0.94, y + 40);
      g.stroke();
    }
    glyphRow(g, 40, h * 0.62, w - 80, 18, '#fff');
  });
  const m = new THREE.MeshToonMaterial({ color, gradientMap: RAMP, side: THREE.DoubleSide, emissive: new THREE.Color(glowCol), emissiveMap: pattern, emissiveIntensity: 0.6 });
  const local = { uPhase: { value: rand() * 10 }, uAmp: { value: 0.35 }, uSpeed: { value: 1.6 } };
  m.userData.flap = local;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, clothU, local);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uPhase, uAmp, uSpeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float uu = uv.x * 2.0 - 1.0;
        transformed.y += sin(uTime * uSpeed + uPhase - uv.y * 2.2) * pow(abs(uu), 1.5) * uAmp;
        transformed.y += sin(uTime * uSpeed * 0.5 + uPhase + uv.y * 3.0) * 0.04;`
      );
    patchAtmo(sh, { rim: 1.8 });
  };
  m.customProgramCacheKey = () => 'manta';
  return m;
}

function makeManta(scene, scale, color, glowCol) {
  const g = group(scene);
  const mat = mantaMaterial(color, glowCol);
  const body = new THREE.Mesh(GEO, mat);
  g.add(body);
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, -0.55), new THREE.Vector3(0, 0.05, -1.4), new THREE.Vector3(0, 0.1, -2.4)]), 12, 0.03, 6), soft(color, { rim: 1.5 }));
  g.add(tail);
  [-1, 1].forEach((s) => {
    const lobe = sph(0.09, soft(color, { rim: 1.5 }), s * 0.18, 0.02, 0.92, g, 10, 8);
    lobe.scale.set(0.6, 0.5, 1.4);
  });
  g.scale.setScalar(scale);
  g.traverse((o) => {
    o.userData.noShadow = true;
  });
  applyLayers(g);
  return { g, mat };
}

export function buildMantaModel(g) {
  const m = makeManta(g, 1, '#6f8cc0', '#c8fbff');
  return { body: m.g, mat: m.mat };
}

export function buildLife(scene) {
  // ---------- 小光鳐 ----------
  const mantas = [];
  for (let i = 0; i < 3; i++) {
    const m = makeManta(scene, rr(0.9, 1.3), '#6f8cc0', '#c8fbff');
    mantas.push({ ...m, r: rr(17, 24), h: rr(6, 11), sp: rr(0.05, 0.08) * (i % 2 ? 1 : -1), ph: rand() * TAU, bob: rand() * 10 });
  }
  // ---------- 巨型光鳐 ----------
  const giant = makeManta(scene, 4.2, '#7f96c8', '#ffe9b0');
  giant.g.visible = false;
  let giantOn = false, cool = 0, gu = 0;
  const api = {
    onBless: null,
    get giant() {
      return giantOn;
    },
    summonGiant() {
      if (giantOn) return;
      giantOn = true;
      giant.g.visible = true;
      world.sfx('whale');
    },
  };
  hitProxy(giant.g, 1.3, () => {
    if (cool > 0) {
      emote(giant.g, '…', { h: 1.5, size: 1.1 });
      return;
    }
    cool = 25;
    const p = new THREE.Vector3();
    giant.g.getWorldPosition(p);
    sparkle(p, 40, { speed: 4, color: '#fff2c8', size: 0.5, life: 1.4 });
    emote(giant.g, t('赐福', 'Blessing'), { h: 1.5, size: 1.4 });
    world.sfx('whale');
    api.onBless?.();
  });
  // ---------- 白鸟 ----------
  const birds = [];
  const birdM = soft('#f8f6f2', { rim: 1.6 });
  for (let i = 0; i < 8; i++) {
    const b = group(scene);
    sph(0.06, birdM, 0, 0, 0, b, 10, 8).scale.set(0.7, 0.6, 1.8);
    const wings = [-1, 1].map((s) => {
      const p = group(b, s * 0.03, 0, 0);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.12), birdM);
      w.rotation.x = -Math.PI / 2;
      w.position.x = s * 0.16;
      p.add(w);
      return p;
    });
    birdM.side = THREE.DoubleSide;
    applyLayers(b);
    birds.push({ b, wings, off: new THREE.Vector3(rr(-1.5, 1.5), rr(-0.6, 0.6), rr(-1.5, 1.5)), ph: rand() * 10 });
  }
  const tmp = new THREE.Vector3(), nxt = new THREE.Vector3();
  const flock = (k) => new THREE.Vector3(Math.cos(k) * 13, 7 + Math.sin(k * 2.3) * 1.5, Math.sin(k) * 11);
  onUpdate((dt, t) => {
    cool = Math.max(0, cool - dt);
    mantas.forEach((m) => {
      const a = t * m.sp + m.ph;
      const y = m.h + Math.sin(t * 0.4 + m.bob) * 1.2;
      m.g.position.set(Math.cos(a) * m.r, y, Math.sin(a) * m.r);
      nxt.set(Math.cos(a + m.sp * 0.5) * m.r, y + Math.cos(t * 0.4 + m.bob) * 0.2, Math.sin(a + m.sp * 0.5) * m.r);
      m.g.lookAt(nxt);
      m.g.rotateZ(-Math.sign(m.sp) * 0.25);
      m.mat.emissiveIntensity = 1.1 + world.tod.night * 1.4;
      if (rand() < 0.08) {
        tmp.set(rr(-1, 1), 0, -0.3).applyMatrix4(m.g.matrixWorld);
        sparkle(tmp, 1, { speed: 0.2, color: '#c8f8ff', size: 0.16, life: 1.2, grav: -0.1 });
      }
    });
    if (giantOn) {
      gu += dt * 0.045;
      const r = 27 + Math.sin(gu * 1.7) * 3;
      const y = 11 + Math.sin(gu * 2.3) * 2.5;
      giant.g.position.set(Math.cos(gu) * r, y, Math.sin(gu) * r);
      nxt.set(Math.cos(gu + 0.02) * r, y, Math.sin(gu + 0.02) * r);
      giant.g.lookAt(nxt);
      giant.g.rotateZ(-0.2);
      giant.mat.userData.flap.uSpeed.value = 0.9;
      giant.mat.emissiveIntensity = 1.2 + world.tod.night * 1.4;
      if (rand() < 0.3) {
        tmp.set(rr(-1, 1), 0, -0.4).applyMatrix4(giant.g.matrixWorld);
        sparkle(tmp, 1, { speed: 0.3, color: '#fff0c8', size: 0.35, life: 1.6, grav: -0.1 });
      }
    }
    const fk = t * 0.09;
    const c = flock(fk);
    birds.forEach((b, i) => {
      const p = tmp.copy(flock(fk - i * 0.012)).add(b.off);
      p.y += Math.sin(t * 1.3 + b.ph) * 0.3;
      b.b.position.copy(p);
      b.b.lookAt(nxt.copy(flock(fk - i * 0.012 + 0.02)).add(b.off));
      const f = Math.sin(t * 9 + b.ph) * 0.7;
      b.wings[0].rotation.z = -f;
      b.wings[1].rotation.z = f;
      b.b.visible = world.tod.night < 0.6;
    });
  });
  return api;
}
