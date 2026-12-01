// 中央古石台：木鱼、木槌、坐垫、香炉、磬、一圈供烛与发光纹样
import * as THREE from 'three';
import { world, onUpdate, soft, glow, box, rbox, cyl, sph, lathe, group, canvasTex, glyphRow, hitProxy, damp, rr, rand, TAU, haloTex, LAYER } from './core.js';
import { sparkle, ring } from './fx.js';

export function lacquerTex(base = '#a8442c') {
  const c = new THREE.Color(base);
  const hi = '#' + c.clone().offsetHSL(0, 0, 0.1).getHexString(), lo = '#' + c.clone().offsetHSL(0, 0, -0.14).getHexString();
  return canvasTex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, hi);
    gr.addColorStop(0.5, base);
    gr.addColorStop(1, lo);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(240,200,120,0.85)';
    g.lineWidth = 4;
    for (let row = 0; row < 5; row++) {
      const y = 60 + row * 34;
      for (let x = (row % 2) * 24; x < w; x += 48) {
        if (Math.abs(x / w - 0.25) < 0.17 && row > 2) continue;
        g.beginPath();
        g.arc(x, y, 22, 0.15 * Math.PI, 0.85 * Math.PI);
        g.stroke();
      }
    }
    g.fillStyle = '#e2b25a';
    g.fillRect(0, h * 0.8, w, 10);
    g.fillRect(0, h * 0.84, w, 4);
    const cx = w * 0.25;
    g.fillStyle = '#2a0e08';
    g.beginPath();
    g.ellipse(cx, h * 0.6, w * 0.12, 16, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#ecc070';
    g.lineWidth = 5;
    g.beginPath();
    g.ellipse(cx, h * 0.6, w * 0.125, 21, 0, 0, TAU);
    g.stroke();
    [-1, 1].forEach((s) => {
      const ex = cx + s * w * 0.085, ey = h * 0.42;
      g.fillStyle = '#ecc070';
      g.beginPath();
      g.arc(ex, ey, 20, 0, TAU);
      g.fill();
      g.fillStyle = '#3a140c';
      g.beginPath();
      g.arc(ex, ey, 11, 0, TAU);
      g.fill();
    });
  });
}

export function buildMuyu(scene) {
  // ---------- 古石台 ----------
  const base = group(scene);
  const stone = soft('#d8c6ae', { rim: 1.0, hard: true });
  const stone2 = soft('#c8b49a', { rim: 1.0, hard: true });
  cyl(2.35, 2.5, 0.28, stone2, 0, -0.14, 0, base, 48);
  cyl(1.95, 2.05, 0.2, stone, 0, 0.14, 0, base, 48);
  rbox(1.4, 0.16, 0.6, 0.05, stone2, 0, -0.04, 2.55, base);
  // 台面上的发光纹样环
  const ringTex = canvasTex(1024, 64, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    glyphRow(g, 0, h / 2, w, 40, '#fff');
  });
  ringTex.wrapS = THREE.RepeatWrapping;
  const glyphRingM = new THREE.MeshBasicMaterial({ map: ringTex, color: new THREE.Color('#ffd27a'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.35, fog: false });
  const glyphRing = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 96, 1), glyphRingM);
  const uv = glyphRing.geometry.attributes.uv, gp = glyphRing.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const a = Math.atan2(gp.getY(i), gp.getX(i));
    const r = Math.hypot(gp.getX(i), gp.getY(i));
    uv.setXY(i, ((a / TAU) + 0.5) * 6, (r - 1.5) / 0.35);
  }
  glyphRing.rotation.x = -Math.PI / 2;
  glyphRing.position.y = 0.345;
  glyphRing.userData.fx = true;
  base.add(glyphRing);

  // ---------- 供烛 ----------
  const flameTex = canvasTex(64, 128, (g, w, h) => {
    const gr = g.createRadialGradient(32, 84, 2, 32, 76, 40);
    gr.addColorStop(0, 'rgba(255,255,240,1)');
    gr.addColorStop(0.35, 'rgba(255,214,140,0.95)');
    gr.addColorStop(1, 'rgba(255,150,60,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(32, 6);
    g.bezierCurveTo(52, 50, 58, 90, 32, 120);
    g.bezierCurveTo(6, 90, 12, 50, 32, 6);
    g.fill();
  });
  const wax = soft('#f6ecd8', { rim: 1.3, emissive: '#ffcf8a', ei: 0.12 });
  const candles = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + Math.PI / 2 + 0.35;
    const x = Math.cos(a) * 1.68, z = Math.sin(a) * 1.68;
    const h = rr(0.18, 0.42);
    const cg = group(base, x, 0.34, z);
    lathe([[0, 0], [0.075, 0], [0.075, h], [0.065, h + 0.02], [0.02, h + 0.035], [0, h + 0.035]], wax, cg, 16);
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: new THREE.Color('#ffffff').multiplyScalar(1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    fl.position.y = h + 0.12;
    fl.scale.set(0.001, 0.001, 1);
    fl.userData.fx = true;
    cg.add(fl);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffb860', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
    halo.position.y = h + 0.1;
    halo.scale.setScalar(0.9);
    halo.userData.fx = true;
    cg.add(halo);
    candles.push({ fl, halo, k: 0, on: false, ph: rand() * 10 });
  }

  // ---------- 木鱼 ----------
  const g = group(scene, 0, 0.34, 0.2);
  g.scale.setScalar(1.65);
  rbox(1.15, 0.16, 1.15, 0.07, soft('#a8382e', { rim: 1.0 }), 0, 0, 0, g);
  rbox(1.0, 0.03, 1.0, 0.02, soft('#e0b25a', { rim: 1.2 }), 0, 0.16, 0, g);
  const gold = soft('#e8be62', { rim: 1.4 });
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    sph(0.04, gold, sx * 0.55, 0.1, sz * 0.55, g, 10, 8);
    cyl(0.025, 0.04, 0.12, gold, sx * 0.6, -0.02, sz * 0.6, g, 8);
  });
  const fish = group(g, 0, 0.19, 0);
  const bodyM = soft('#ffffff', { map: lacquerTex(), rim: 1.3, emissive: '#ffb860', ei: 0, unique: true });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 48, 32), bodyM);
  body.scale.set(1.2, 0.86, 1.02);
  body.position.y = 0.36;
  fish.add(body);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 10, 24, Math.PI), soft('#8a3020', { rim: 1.2 }));
  handle.position.set(0, 0.7, -0.08);
  handle.rotation.y = Math.PI / 2;
  fish.add(handle);
  sph(0.06, gold, 0, 0.78, -0.08, fish, 12, 10);
  // 木槌
  const pivot = new THREE.Vector3(0.95, 1.05, 0.55);
  const hitPt = new THREE.Vector3(0.12, 0.92, 0.12);
  const mp = group(g, pivot.x, pivot.y, pivot.z);
  g.updateMatrixWorld(true);
  mp.lookAt(g.localToWorld(hitPt.clone()));
  const arm = group(mp);
  const len = pivot.distanceTo(hitPt);
  const stick = cyl(0.022, 0.026, len, soft('#c99a62'), 0, 0, 0, arm, 10);
  stick.rotation.x = Math.PI / 2;
  stick.position.set(0, 0, len / 2);
  sph(0.085, soft('#efe2c8', { rim: 1.2 }), 0, 0, len, arm, 16, 12).scale.set(1, 1, 1.2);
  const REST = -0.85;
  arm.rotation.x = REST;
  // 香炉
  const burner = group(g, -0.95, 0.0, 0.35);
  const bronze = soft('#8a7650', { rim: 1.3 });
  lathe([[0, 0], [0.12, 0], [0.17, 0.08], [0.16, 0.18], [0.18, 0.2], [0, 0.2]], bronze, burner, 20);
  const tips = [];
  [-0.04, 0.0, 0.05].forEach((dx, i) => {
    const st = cyl(0.007, 0.007, 0.32, soft('#7a4a2a'), dx, 0.18, (i - 1) * 0.03, burner, 4);
    st.rotation.z = dx * 2;
    tips.push(sph(0.012, glow('#ff7a3a', 3), dx * 1.6, 0.5, (i - 1) * 0.03, burner, 6, 4));
  });
  const smoke = [];
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#f0ecf4', transparent: true, depthWrite: false, opacity: 0, fog: false }));
    s.userData.fx = true;
    s.layers.mask = 1 << LAYER.MAIN;
    burner.add(s);
    smoke.push({ s, ph: i / 7 });
  }
  // 磬
  const bowlG = group(g, 0.98, 0.0, -0.3);
  rbox(0.42, 0.08, 0.42, 0.04, soft('#3a5a8a'), 0, 0, 0, bowlG);
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const k = i / 10;
    pts.push([0.08 + Math.sin(k * Math.PI * 0.5) * 0.12, k * 0.16]);
  }
  const bowlM = soft('#d8aa50', { rim: 1.6, emissive: '#ffcf6a', ei: 0, unique: true, side: THREE.DoubleSide });
  lathe(pts, bowlM, bowlG, 28).position.y = 0.08;
  // 光晕
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: new THREE.Color('#ffd77a'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }));
  aura.position.set(0, 0.55, 0);
  aura.scale.setScalar(2.4);
  aura.userData.fx = true;
  aura.layers.mask = 1 << LAYER.MAIN;
  fish.add(aura);

  let squash = 0, vel = 0, bowlGlow = 0, auraK = 0, flash = 0, ringK = 0.35;
  const top = new THREE.Vector3();
  const api = {
    group: g,
    candles,
    topWorld() {
      return body.getWorldPosition(top).add(new THREE.Vector3(0, 0.45, 0));
    },
    strike(crit = false) {
      arm.rotation.x = 0.04;
      vel -= crit ? 5.5 : 3.6;
      flash = crit ? 1.4 : 0.6;
      ringK = Math.min(1.4, ringK + (crit ? 0.8 : 0.12));
      const p = new THREE.Vector3();
      body.getWorldPosition(p);
      p.y += 0.3;
      sparkle(p, crit ? 30 : 8, { speed: crit ? 3.2 : 1.8, size: crit ? 0.34 : 0.22, color: crit ? '#fff0b8' : '#ffd88a' });
      ring({ x: 0, y: 0.36, z: 0.2 }, { size: crit ? 6 : 3.2, dur: crit ? 1.1 : 0.7, k: crit ? 1 : 0.55 });
      if (crit) {
        bowlGlow = 1;
        ring({ x: 0, y: 0.36, z: 0.2 }, { size: 12, dur: 1.8, k: 0.6, color: '#fff2c8' });
      }
    },
    setAura(k) {
      auraK = k;
    },
    setLit(n) {
      candles.forEach((c, i) => (c.on = i < n));
    },
    setColor(c) {
      bodyM.map = lacquerTex(c);
    },
  };
  api.proxy = hitProxy(g, 0.8, null, 0, 0.6, 0);
  api.proxy.userData.isFish = true;

  onUpdate((dt, t) => {
    arm.rotation.x = damp(arm.rotation.x, REST, 7, dt);
    vel += (-squash * 140 - vel * 9) * dt;
    squash += vel * dt;
    const s = Math.max(-0.25, Math.min(0.25, squash * 0.18));
    body.scale.set(1.2 * (1 - s * 0.6), 0.86 * (1 + s), 1.02 * (1 - s * 0.6));
    flash = Math.max(0, flash - dt * 3);
    bodyM.emissiveIntensity = 0.08 + flash * 0.5 + auraK * 0.25;
    bowlGlow = Math.max(0, bowlGlow - dt * 0.6);
    bowlM.emissiveIntensity = bowlGlow * 1.4;
    aura.material.opacity = damp(aura.material.opacity, auraK * 0.5, 4, dt);
    aura.scale.setScalar(2.2 + auraK * 1.2 + Math.sin(t * 3) * 0.1);
    ringK = damp(ringK, 0.3 + world.tod.night * 0.5, 0.8, dt);
    glyphRingM.opacity = ringK;
    glyphRing.rotation.z += dt * 0.03;
    tips.forEach((tp, i) => tp.material.color.setRGB(2.8 + Math.sin(t * 3 + i) * 0.4, 0.9, 0.3));
    smoke.forEach((o) => {
      const k = (t * 0.12 + o.ph) % 1;
      o.s.position.set(Math.sin(t * 0.7 + o.ph * 9) * 0.24 * k, 0.55 + k * 1.6, Math.cos(t * 0.5 + o.ph * 6) * 0.15 * k);
      o.s.scale.setScalar(0.12 + k * 0.5);
      o.s.material.opacity = Math.sin(k * Math.PI) * 0.22;
    });
    candles.forEach((c) => {
      c.k = damp(c.k, c.on ? 1 : 0, 3, dt);
      const f = 1 + Math.sin(t * 11 + c.ph) * 0.06 + Math.sin(t * 23 + c.ph * 2) * 0.04;
      c.fl.scale.set(0.11 * c.k * f, 0.2 * c.k * f, 1);
      c.halo.material.opacity = c.k * (0.35 + world.tod.night * 0.5) * f;
    });
  });
  return api;
}
