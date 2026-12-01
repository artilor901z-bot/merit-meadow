// 入口：渲染器、相机、搭建世界、输入、主循环
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { world, applyLayers, LAYER } from './core.js';
import { buildWorld } from './world.js';
import { buildGrass } from './grass.js';
import { initFx } from './fx.js';
import { buildMuyu } from './muyu.js';
import { Herd } from './animals.js';
import { buildLife } from './life.js';
import { clothU } from './core.js';
import { createPipeline } from './post.js';
import { initAudio } from './audio.js';
import { createGame } from './game.js';
import { createFigureViewer } from './figure.js';
import { FIGURES, LACQUER, RIBBONS } from './figdefs.js';
import { autoBatch, trimTiny, createGovernor, batchStats } from './perf.js';
import { placed } from './items.js';
import { readVisit, initNet } from './net.js';
import { applyStatic, t } from './i18n.js';

async function fontsReady() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load('700 52px "Noto Serif SC"', '功德草原'), document.fonts.load('500 16px "Noto Serif SC"', '功德')]),
      new Promise((r) => setTimeout(r, 3500)),
    ]);
  } catch (e) {}
}

async function main(hot) {
  applyStatic(); // 中英：静态文字与语言按钮（要在各模块生成界面之前）
  await fontsReady();
  const stage = document.getElementById('stage');
  const vw = () => stage.clientWidth || innerWidth;
  const vh = () => stage.clientHeight || innerHeight;

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(vw(), vh());
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  stage.appendChild(renderer.domElement);
  world.renderer = renderer;
  world.maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  world.scene = scene;
  const camera = new THREE.PerspectiveCamera(35, vw() / vh(), 0.3, 1200);
  const narrow = vw() < 700;
  camera.position.set(0, narrow ? 17 : 12.5, narrow ? 38 : 31);
  camera.layers.mask = 1 << LAYER.MAIN;
  world.camera = camera;
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.2, 0.6);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 7;
  controls.maxDistance = 46;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = 1.45;
  controls.rotateSpeed = 0.55;
  controls.panSpeed = 0.6;
  controls.screenSpacePanning = true;
  controls.addEventListener('change', () => {
    const t = controls.target;
    const r = Math.hypot(t.x, t.z);
    if (r > 8) t.multiplyScalar(8 / r);
    t.y = THREE.MathUtils.clamp(t.y, -1, 5);
  });
  controls.update();

  const k0 = scene.children.length;
  buildWorld(scene);
  const worldRoots = scene.children.slice(k0);
  initFx(scene);
  const grass = buildGrass(scene);
  const muyu = buildMuyu(scene);
  const herd = new Herd(scene);
  const life = buildLife(scene);
  applyLayers(scene);
  trimTiny(scene);
  const audio = initAudio();
  const pipe = createPipeline(renderer, scene, camera);
  const visit = readVisit();
  const game = createGame({ scene, camera, renderer, muyu, herd, grass, life, audio, save: visit?.island ?? hot?.save, visit });
  // 世界与开局就有的建筑：观察 1.5 秒，把不动的网格按材质合批
  autoBatch([...worldRoots, ...placed.map((p) => p.g)]);
  const quality = createGovernor({ renderer, pipe, cap: renderer.getPixelRatio() });
  window.claude?.hot?.snapshot?.(() => ({ save: game.serialize() }));
  game.hooks.lacquer = LACQUER.map((c) => c.c);
  game.hooks.ribbons = RIBBONS.map((c) => c.c);
  game.applyLooks();
  const codex = createFigureViewer(FIGURES, game.hooks);
  world.openFigure = (key) => {
    if (!game.hooks.seen()[key]) return;
    game.cancel();
    codex.show(key);
  };
  document.getElementById('btn-codex').addEventListener('click', () => codex.show());

  // ---------- 输入 ----------
  const ray = new THREE.Raycaster();
  ray.layers.enableAll();
  const ndc = new THREE.Vector2();
  const toNdc = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    return ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const pick = (e) => {
    ray.setFromCamera(toNdc(e), camera);
    return ray.intersectObjects(world.hits, false)[0]?.object;
  };
  let down = null;
  const cv = renderer.domElement;
  cv.addEventListener(
    'pointerdown',
    (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), fish: false };
      if (game.building || e.button !== 0) return;
      const hit = pick(e);
      if (hit?.userData.isFish) {
        down.fish = true;
        controls.enabled = false;
        game.tap();
      }
    },
    { capture: true }
  );
  addEventListener('pointerup', (e) => {
    controls.enabled = true;
    if (!down) return;
    const click = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7 && performance.now() - down.t < 650 && e.target === cv;
    if (click && !down.fish) {
      if (game.building) game.placeClick(toNdc(e));
      else {
        const hit = pick(e);
        if (hit) hit.userData.onClick?.();
        else net.moveTo(game.groundAt(toNdc(e)));
      }
    }
    down = null;
  });
  let hoverT = 0;
  cv.addEventListener('pointermove', (e) => {
    if (game.building) {
      game.hover(toNdc(e));
      cv.style.cursor = 'crosshair';
      return;
    }
    const now = performance.now();
    if (e.buttons || now - hoverT < 60) return;
    hoverT = now;
    cv.style.cursor = pick(e) ? 'pointer' : 'grab';
  });
  cv.addEventListener('contextmenu', (e) => {
    if (game.building) {
      e.preventDefault();
      game.cancel();
    }
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      game.cancel();
      document.getElementById('help').hidden = true;
    }
    if ((e.code === 'Space' || e.key === 'Enter') && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      game.tap();
    }
  });

  // ---------- 界面按钮 ----------
  const btnSound = document.getElementById('btn-sound');
  btnSound.addEventListener('click', () => {
    const m = audio.toggle();
    btnSound.classList.toggle('off', m);
    btnSound.setAttribute('aria-pressed', String(!m));
  });
  const help = document.getElementById('help');
  document.getElementById('btn-help').addEventListener('click', () => (help.hidden = !help.hidden));
  document.getElementById('btn-close').addEventListener('click', () => (help.hidden = true));
  document.getElementById('btn-cancel').addEventListener('click', () => game.cancel());
  const resetBtn = document.getElementById('btn-reset');
  let armed = false;
  resetBtn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      resetBtn.textContent = t('再点一次，清空草原', 'Tap again to clear the meadow');
      resetBtn.classList.add('armed');
      setTimeout(() => {
        armed = false;
        resetBtn.textContent = t('重新开始', 'Start over');
        resetBtn.classList.remove('armed');
      }, 3500);
      return;
    }
    game.reset();
  });

  // ---------- 尺寸 ----------
  let lastW = vw(), lastH = vh();
  const onResize = () => {
    const w = vw(), h = vh();
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    pipe.resize();
  };
  addEventListener('resize', onResize);
  new ResizeObserver(onResize).observe(stage);

  // ---------- 联机 ----------
  let net = { moveTo: () => {} };
  initNet({ game, herd, muyu, scene, camera, renderer, controls, visit })
    .then((n) => (net = n))
    .catch((e) => console.warn('net off', e));

  // ---------- 性能面板（Shift+P） ----------
  const hud = document.createElement('div');
  hud.id = 'perf-hud';
  hud.hidden = true;
  document.body.appendChild(hud);
  addEventListener('keydown', (e) => {
    if (e.key === 'P' && e.shiftKey) hud.hidden = !hud.hidden;
  });
  let hudT = 0;
  const hudTick = (dt) => {
    if (hud.hidden || (hudT -= dt) > 0) return;
    hudT = 0.5;
    const i = renderer.info.render;
    const m = net.meter;
    const up = (m?.upRate / 1024).toFixed(2), down = (m?.downRate / 1024).toFixed(2), peers = net.others?.size ?? 0;
    const nt = m ? t(` · 联机 ↑${up} ↓${down} KB/s · 来客 ${peers}`, ` · net ↑${up} ↓${down} KB/s · visitors ${peers}`) : '';
    const tris = (i.triangles / 1000).toFixed(0);
    hud.textContent = t(
      `${quality.fps} fps · 像素比 ${quality.pr} (档 ${quality.level}) · draw ${i.calls} · 三角形 ${tris}k · 合批 ${batchStats.before}→${batchStats.after}${nt}`,
      `${quality.fps} fps · pixel ratio ${quality.pr} (tier ${quality.level}) · draw ${i.calls} · tris ${tris}k · batched ${batchStats.before}→${batchStats.after}${nt}`
    );
  };

  // ---------- 主循环 ----------
  const clock = new THREE.Clock();
  const tick = () => {
    const raw = clock.getDelta();
    quality.sample(raw);
    const dt = Math.min(raw, 1 / 20);
    hudTick(dt);
    world.t += dt;
    clothU.uTime.value = world.t;
    for (const f of world.updaters) f(dt, world.t);
    controls.update();
    renderer.toneMappingExposure = 0.98 + world.tod.night * 0.3;
    pipe.render(dt, world.t, world.tod.night);
    requestAnimationFrame(tick);
  };
  tick();
  document.documentElement.dataset.ready = '1';
  window.__game = { scene, camera, controls, world, game, herd, life, muyu, renderer, pipe, quality, batchStats, get net() { return net; } };
}

const boot = (data) => main(data ?? {});
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? {});
