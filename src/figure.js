// 图鉴：手绘描线的等距小图（Colorfigures 式）——操作按钮、透视、标注、描线抖动、换色、正视/转台
import * as THREE from 'three';
import { world, onUpdate, clamp, damp, TAU } from './core.js';
import { t } from './i18n.js';

const PAPER = '#f1ede4';
const INK = '#1d1b1a';
const SHADOW = '#3d4a9c';

// 两段式平涂
const INK_RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([150, 150, 255, 255]), 4, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();
const inkCache = new Map();
function inkMaterial(m) {
  if (!m || m.isMeshBasicMaterial || m.isShaderMaterial || m.userData?.ribbon || m.userData?.cloth || m.userData?.flap || m.userData?.keep) return m;
  if (inkCache.has(m.uuid)) return inkCache.get(m.uuid);
  const n = new THREE.MeshToonMaterial({
    color: m.color ? m.color.clone() : new THREE.Color('#ffffff'),
    map: m.map ?? null,
    gradientMap: INK_RAMP,
    side: m.side,
    transparent: m.transparent,
    opacity: m.opacity,
    vertexColors: m.vertexColors,
  });
  if (m.emissive) {
    n.emissive = m.emissive.clone();
    n.emissiveIntensity = Math.min(m.emissiveIntensity ?? 0, 0.6);
    n.emissiveMap = m.emissiveMap ?? null;
  }
  inkCache.set(m.uuid, n);
  return n;
}
export function inkify(root) {
  const drop = [];
  root.traverse((o) => {
    if ((o.isSprite && !o.userData.keep) || (o.userData.fx && o.isMesh && !o.userData.inner && !o.userData.keep)) {
      drop.push(o);
      return;
    }
    // 粒子、光晕、光柱不参与描线
    if (o.isSprite || (o.userData.fx && o.userData.keep)) {
      o.layers.set(1);
      return;
    }
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(inkMaterial) : inkMaterial(o.material);
    o.castShadow = true;
    o.receiveShadow = false;
    o.layers.set(0);
  });
  drop.forEach((o) => o.parent?.remove(o));
  return root;
}

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createFigureViewer(defs, hooks) {
  const $ = (id) => document.getElementById(id);
  const modal = $('codex'), list = $('fig-list'), stage = $('fig-stage'), titleEl = $('fig-title'), descEl = $('fig-desc');
  const actionsEl = $('fig-actions'), colorsEl = $('fig-colors'), labelsEl = $('fig-labels-layer'), svg = $('fig-leaders');
  const btnSee = $('fig-see'), btnLabels = $('fig-labels'), wob = $('fig-wobble'), btnFront = $('fig-front'), btnTurn = $('fig-turn');
  const zoomLbl = $('fig-zoom-val');

  let renderer = null, ready = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAPER);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  cam.layers.enableAll();
  scene.add(new THREE.AmbientLight('#ffffff', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.0);
  sun.position.set(-6, 10, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 40 });
  sun.shadow.bias = -0.0008;
  sun.shadow.camera.layers.enableAll();
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: SHADOW, opacity: 1 }));
  ground.receiveShadow = true;
  ground.layers.set(1);
  scene.add(ground);
  const holder = new THREE.Group();
  scene.add(holder);

  // 法线 + 深度（墨线）
  const ndMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `#include <common>
      varying vec3 vN; varying float vD;
      void main(){
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        vN = transformedNormal; vD = -mvPosition.z; }`,
    fragmentShader: `varying vec3 vN; varying float vD;
      void main(){ vec3 n = vN / max(length(vN), 1e-5) * (gl_FrontFacing ? 1.0 : -1.0); gl_FragColor = vec4(n, vD); }`,
  });
  const comp = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tCol: { value: null },
      tND: { value: null },
      texel: { value: new THREE.Vector2() },
      uWob: { value: 0.35 },
      uTime: { value: 0 },
      uThick: { value: 1.6 },
      uInk: { value: new THREE.Color(INK) },
    },
    vertexShader: VS,
    fragmentShader: /* glsl */ `
      uniform sampler2D tCol, tND; uniform vec2 texel; uniform float uWob, uTime, uThick; uniform vec3 uInk;
      varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float boil = floor(uTime * 7.0);
        vec2 px = vUv / texel;
        vec2 wob = (vec2(vn(px * 0.035 + boil * 3.1), vn(px * 0.035 + 17.0 + boil * 1.7)) - 0.5) * uWob * 7.0 * texel;
        vec2 uv = vUv + wob;
        vec4 c = texture2D(tND, uv);
        float d0 = c.a <= 0.0 ? 1e4 : c.a;
        float edge = 0.0;
        vec2 o = texel * uThick * (0.85 + 0.3 * vn(px * 0.02 + boil));
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7853982;
          vec4 s = texture2D(tND, uv + vec2(cos(a), sin(a)) * o);
          float ds = s.a <= 0.0 ? 1e4 : s.a;
          if (ds > d0) edge = max(edge, smoothstep(0.004, 0.012, (ds - d0) / max(d0, 1.0)));
          if (s.a > 0.0 && c.a > 0.0) edge = max(edge, smoothstep(0.25, 0.5, 1.0 - dot(s.xyz, c.xyz)));
        }
        vec3 col = texture2D(tCol, vUv + wob * 0.35).rgb;
        // 颗粒印刷质感
        float g = h(floor(px)) * 0.6 + h(floor(px * 0.5) + 7.0) * 0.4;
        col *= 0.92 + g * 0.11;
        col = mix(col, uInk, edge * 0.95);
        if (any(isnan(col))) col = uInk;
        gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), comp);
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let rtCol, rtND;

  function ensure() {
    if (ready) return;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    stage.prepend(renderer.domElement);
    rtCol = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    rtND = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    comp.uniforms.tCol.value = rtCol.texture;
    comp.uniforms.tND.value = rtND.texture;
    new ResizeObserver(resize).observe(stage);
    // 拖拽转动
    let drag = null;
    renderer.domElement.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, yaw: st.yaw };
      st.turn = false;
      btnTurn.classList.remove('on');
      renderer.domElement.setPointerCapture(e.pointerId);
    });
    renderer.domElement.addEventListener('pointermove', (e) => {
      if (drag) st.yaw = drag.yaw + (e.clientX - drag.x) * 0.01;
    });
    renderer.domElement.addEventListener('pointerup', () => (drag = null));
    ready = true;
  }
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    const pr = renderer.getPixelRatio();
    rtCol.setSize(w * pr, h * pr);
    rtND.setSize(w * pr, h * pr);
    comp.uniforms.texel.value.set(1 / (w * pr), 1 / (h * pr));
    comp.uniforms.uThick.value = 1.5 * pr;
    frame();
  }

  // ---------- 状态 ----------
  const st = { key: null, def: null, model: null, parts: null, see: false, labels: true, turn: false, front: false, zoom: 1, yaw: 0.0, fit: 1.6, center: new THREE.Vector3(), anims: [] };
  let open = false;

  function frame() {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1, a = w / h;
    const s = st.fit / st.zoom;
    cam.left = -s * a;
    cam.right = s * a;
    cam.top = s;
    cam.bottom = -s;
    const dir = st.front ? new THREE.Vector3(0, 0.32, 1) : new THREE.Vector3(1, 0.85, 1);
    cam.position.copy(st.center).addScaledVector(dir.normalize(), 30);
    cam.lookAt(st.center);
    cam.updateProjectionMatrix();
  }

  function buildList(seen) {
    list.innerHTML = '';
    defs.forEach((d, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fig-item' + (st.key === d.key ? ' on' : '');
      const n = String(i + 1).padStart(2, '0');
      const known = seen[d.key];
      b.innerHTML = `<small>Fig. ${n}</small><span>${known ? d.name : t('未发现', 'Undiscovered')}</span>`;
      b.disabled = !known;
      b.addEventListener('click', () => show(d.key));
      list.appendChild(b);
    });
  }

  function setSee(v) {
    st.see = v;
    btnSee.classList.toggle('on', v);
    st.model?.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.inner) o.visible = v;
      if (o.userData.shell) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          m.transparent = v;
          m.opacity = v ? 0.22 : 1;
          m.depthWrite = !v;
          m.needsUpdate = true;
        });
        o.layers.set(v ? 1 : 0);
        o.castShadow = !v;
      }
    });
  }

  function show(key) {
    ensure();
    const def = defs.find((d) => d.key === key);
    if (!def) return;
    if (st.model) holder.remove(st.model);
    st.anims.forEach((a) => a.stop?.());
    st.anims = [];
    st.key = key;
    st.def = def;
    const g = new THREE.Group();
    st.parts = def.build(g) ?? {};
    inkify(g);
    // 让材质在本图里独立（换色、透视不影响别的图）
    g.traverse((o) => {
      const u = o.material?.userData;
      if (o.isMesh && !Array.isArray(o.material) && !o.material.isShaderMaterial && !u?.ribbon && !u?.cloth && !u?.flap) o.material = o.material.clone();
      if (o.isMesh && o.userData.inner) o.visible = false;
    });
    holder.add(g);
    st.model = g;
    st.yaw = def.yaw ?? -0.5;
    // 适配取景
    g.updateMatrixWorld(true);
    const box = new THREE.Box3();
    g.traverse((o) => o.isMesh && !o.userData.inner && box.expandByObject(o));
    const size = box.getSize(new THREE.Vector3());
    box.getCenter(st.center);
    st.fit = Math.max(size.y * 0.72, Math.max(size.x, size.z) * 0.62, 0.5) * 1.05;
    sun.target.position.copy(st.center);
    sun.position.copy(st.center).add(new THREE.Vector3(-6, 10, 4));
    Object.assign(sun.shadow.camera, { left: -st.fit * 3, right: st.fit * 3, top: st.fit * 3, bottom: -st.fit * 3 });
    sun.shadow.camera.updateProjectionMatrix();
    st.zoom = 1;
    zoomLbl.textContent = '100%';
    frame();
    const i = defs.indexOf(def);
    titleEl.textContent = `Fig. ${String(i + 1).padStart(2, '0')} — ${def.name}`;
    descEl.textContent = def.desc ?? '';
    // 操作按钮
    actionsEl.innerHTML = '';
    const ctx = makeCtx();
    (def.actions ?? []).forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fig-btn';
      b.textContent = a.label;
      b.addEventListener('click', () => {
        const r = a.run(ctx, b);
        if (typeof r === 'string') b.textContent = r;
      });
      actionsEl.appendChild(b);
    });
    // 色板
    colorsEl.innerHTML = '';
    (def.colors ?? []).forEach((c, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (k === (def.colorIndex?.() ?? 0) ? ' on' : '');
      b.style.background = Array.isArray(c.c) ? `linear-gradient(135deg, ${c.c.join(',')})` : c.c;
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.addEventListener('click', () => {
        colorsEl.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        def.applyColor?.(ctx, c, k);
      });
      colorsEl.appendChild(b);
    });
    $('fig-colors-wrap').hidden = !(def.colors ?? []).length;
    setSee(false);
    btnSee.hidden = !def.seeThrough;
    buildLabels();
    buildList(hooks.seen());
  }

  function makeCtx() {
    return {
      get parts() {
        return st.parts;
      },
      get model() {
        return st.model;
      },
      anim(fn, dur) {
        const a = { t: 0, fn, dur };
        st.anims.push(a);
        return a;
      },
      pop(text, anchor) {
        const el = document.createElement('div');
        el.className = 'fig-pop';
        el.textContent = text;
        const p = project(anchor ?? st.center);
        el.style.left = p.x + 'px';
        el.style.top = p.y + 'px';
        stage.appendChild(el);
        setTimeout(() => el.remove(), 1200);
      },
      hooks,
    };
  }

  // ---------- 标注 ----------
  let labelEls = [];
  function buildLabels() {
    labelsEl.innerHTML = '';
    svg.innerHTML = '';
    labelEls = (st.def.labels ?? []).map((l) => {
      const el = document.createElement('div');
      el.className = 'fig-label';
      el.textContent = l.text;
      labelsEl.appendChild(el);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '2.6');
      svg.append(line, dot);
      return { l, el, line, dot };
    });
  }
  const tmp = new THREE.Vector3();
  function project(v) {
    tmp.copy(v).project(cam);
    return { x: (tmp.x * 0.5 + 0.5) * stage.clientWidth, y: (-tmp.y * 0.5 + 0.5) * stage.clientHeight };
  }
  function updateLabels() {
    const show = st.labels;
    labelsEl.hidden = svg.hidden = !show;
    if (!show) return;
    const cx = stage.clientWidth / 2;
    labelEls.forEach((L, i) => {
      const vis = !L.l.inner || st.see;
      L.el.hidden = !vis;
      L.line.style.display = L.dot.style.display = vis ? '' : 'none';
      if (!vis) return;
      const wp = L.l.at(st.parts, st.model);
      const p = project(wp);
      const right = L.l.side ? L.l.side > 0 : p.x >= cx;
      const W = stage.clientWidth, lw = L.el.offsetWidth;
      let lx = right ? Math.max(p.x + 50, cx + W * 0.22) : Math.min(p.x - 50, cx - W * 0.22);
      lx = right ? Math.min(lx, W - lw - 4) : Math.max(lx, lw + 4);
      const ly = p.y + (L.l.dy ?? 0);
      L.el.style.transform = `translate(${right ? lx : lx - lw}px, ${ly - 10}px)`;
      L.line.setAttribute('x1', p.x);
      L.line.setAttribute('y1', p.y);
      L.line.setAttribute('x2', right ? lx - 4 : lx + 4);
      L.line.setAttribute('y2', ly);
      L.dot.setAttribute('cx', p.x);
      L.dot.setAttribute('cy', p.y);
    });
  }

  // ---------- 渲染循环（只在打开时） ----------
  onUpdate((dt, t) => {
    if (!open || !ready) return;
    if (st.turn) st.yaw += dt * 0.6;
    st.model.rotation.y = damp(st.model.rotation.y, st.yaw, 10, dt);
    for (let i = st.anims.length - 1; i >= 0; i--) {
      const a = st.anims[i];
      a.t += dt;
      const k = a.dur ? Math.min(1, a.t / a.dur) : 0;
      const keep = a.fn(dt, a.t, k);
      if ((a.dur && k >= 1) || keep === false) st.anims.splice(i, 1);
    }
    st.def.idle?.(st.parts, dt, t);
    comp.uniforms.uTime.value = t;
    comp.uniforms.uWob.value = +wob.value;
    // 色彩
    renderer.setRenderTarget(rtCol);
    renderer.render(scene, cam);
    // 墨线
    const bg = scene.background;
    scene.background = null;
    scene.overrideMaterial = ndMat;
    cam.layers.set(0);
    renderer.setRenderTarget(rtND);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    cam.layers.enableAll();
    scene.overrideMaterial = null;
    scene.background = bg;
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
    updateLabels();
  });

  // ---------- 控件 ----------
  btnSee.addEventListener('click', () => setSee(!st.see));
  btnLabels.addEventListener('click', () => {
    st.labels = !st.labels;
    btnLabels.classList.toggle('on', st.labels);
  });
  btnFront.addEventListener('click', () => {
    st.front = !st.front;
    btnFront.textContent = st.front ? t('等距视角', 'Isometric') : t('正视', 'Front');
    frame();
  });
  btnTurn.addEventListener('click', () => {
    st.turn = !st.turn;
    btnTurn.classList.toggle('on', st.turn);
  });
  $('fig-zoom-in').addEventListener('click', () => {
    st.zoom = clamp(st.zoom + 0.2, 0.6, 2);
    zoomLbl.textContent = Math.round(st.zoom * 100) + '%';
    frame();
  });
  $('fig-zoom-out').addEventListener('click', () => {
    st.zoom = clamp(st.zoom - 0.2, 0.6, 2);
    zoomLbl.textContent = Math.round(st.zoom * 100) + '%';
    frame();
  });
  $('fig-close').addEventListener('click', () => api.close());
  modal.addEventListener('pointerdown', (e) => e.stopPropagation());
  addEventListener('keydown', (e) => e.key === 'Escape' && open && api.close());

  const api = {
    get open() {
      return open;
    },
    show(key) {
      modal.hidden = false;
      open = true;
      btnLabels.classList.toggle('on', st.labels);
      requestAnimationFrame(() => {
        show(key ?? st.key ?? defs[0].key);
        resize();
      });
      world.sfx('ui');
    },
    close() {
      modal.hidden = true;
      open = false;
    },
  };
  return api;
}
