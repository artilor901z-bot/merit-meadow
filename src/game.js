// 游戏逻辑与界面：功德、连击、来客、建造、存档、提示
import * as THREE from 'three';
import { world, onUpdate, group, applyLayers, rand, rr, clamp, TAU } from './core.js';
import { H, isFree, addObstacle, pondApi } from './world.js';
import { ITEMS, ITEM, createItem, createGhost, buildModel } from './items.js';
import { ANIMALS, buildAnimalModel } from './animals.js';
import { sparkle, ring } from './fx.js';
import { trimTiny, autoBatch } from './perf.js';
import { t, EN } from './i18n.js';

const SAVE_KEY = 'muyu-meadow-v2';
const GUEST_SEQ = ['sheep', 'chick', 'sheep', 'cow', 'rabbit', 'sheep', 'chick', 'cow', 'sheep', 'deer', 'chick', 'rabbit', 'cow', 'sheep', 'deer', 'sheep', 'cow', 'chick', 'rabbit', 'deer'];
const MAX_HERD = 16;
const guestStep = (k) => Math.round(20 * Math.pow(1.13, k));
const CLEAR_R = { flowers: 0.5, tree: 0.5, sakura: 0.5, lantern: 0.45, flags: 0, moongate: 0.3, pagoda: 0.95 };
const FACE_CENTER = new Set(['moongate', 'flags', 'lantern', 'pagoda']);
const TYPES = Object.keys(ANIMALS);
const DOT = { sheep: '#eb5635', cow: '#78ccea', chick: '#f3b292', rabbit: '#6e7df7', deer: '#a15df6' };
const FIG_NAMES = { sheep: t('小羊', 'Sheep'), chick: t('小鸡', 'Chick'), cow: t('小牛', 'Cow'), rabbit: t('小兔', 'Rabbit'), deer: t('九色鹿', 'Nine-colour Deer'), flowers: t('夜光花丛', 'Glowflowers'), tree: t('圆冠树', 'Round Tree'), sakura: t('樱花树', 'Cherry Tree'), lantern: t('石灯笼', 'Stone Lantern'), flags: t('经幡', 'Prayer Flags'), koi: t('锦鲤', 'Koi'), moongate: t('月洞门', 'Moon Gate'), pagoda: t('石塔', 'Pagoda') };

const fmtZh = (n) => (n >= 1e8 ? (n / 1e8).toFixed(2) + '亿' : n >= 1e4 ? (n / 1e4).toFixed(n >= 1e5 ? 1 : 2) + '万' : Math.floor(n).toLocaleString('zh-CN'));
const fmtEn = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K' : Math.floor(n).toLocaleString('en-US'));
export const fmt = EN ? fmtEn : fmtZh;
const $ = (id) => document.getElementById(id);

// ---------- 缩略图（离屏渲染真实模型） ----------
function makeThumbs() {
  const out = {};
  let r;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (e) {
    return out;
  }
  r.setSize(160, 160);
  r.setPixelRatio(1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const shoot = (key, build) => {
    const g = new THREE.Group();
    build(g);
    const drop = [];
    g.traverse((o) => {
      if (o.isSprite || o.userData.fx) drop.push(o);
      else if (o.isMesh) o.material = white;
    });
    drop.forEach((o) => o.parent?.remove(o));
    scene.add(g);
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()).length();
    cam.position.copy(c).add(new THREE.Vector3(0.9, 0.55, 1.3).normalize().multiplyScalar(s * 1.55));
    cam.lookAt(c);
    r.render(scene, cam);
    out[key] = r.domElement.toDataURL('image/png');
    scene.remove(g);
  };
  ITEMS.forEach((it) =>
    shoot(it.id, (g) => {
      if (it.id !== 'koi') return buildModel(it.id, g);
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.4, 6, 12).rotateZ(Math.PI / 2), white);
      b.scale.set(1, 0.7, 0.5);
      g.add(b);
      const tl = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 3).rotateZ(Math.PI / 2), white);
      tl.position.x = -0.42;
      tl.scale.z = 0.3;
      g.add(tl);
      g.rotation.y = Math.PI / 2;
    })
  );
  TYPES.forEach((ty) => shoot(ty, (g) => buildAnimalModel(ty, g)));
  r.dispose();
  r.forceContextLoss?.();
  return out;
}

export function createGame({ scene, camera, renderer, muyu, herd, grass, life, audio, save: initial, visit }) {
  // visit：在别人的草原上做客——不存档、不来新客、不能建造，敲木鱼的功德记在岛主名下
  let booted = false;
  const S = { merit: 0, total: 0, taps: 0, guest: 0, prevAt: 0, nextAt: 15, combo: 0, lastTap: -9, items: [], flags: {} };
  const thumbs = makeThumbs();

  // ---------- 界面 ----------
  const meritEl = $('merit'), rateEl = $('rate'), clockEl = $('clock'), clockIcon = $('clock-icon'), guestBar = $('guest-fill'), guestLbl = $('guest-label');
  const herdEl = $('herd'), trayEl = $('tray'), toastEl = $('toast'), hintEl = $('hint'), comboEl = $('combo'), floaters = $('floaters'), modeEl = $('mode');
  const cards = {};
  const trayH = () => document.documentElement.style.setProperty('--tray-h', trayEl.offsetHeight + 'px');
  new ResizeObserver(trayH).observe(trayEl);
  ITEMS.forEach((it) => {
    const b = document.createElement('button');
    b.className = 'card';
    b.id = 'card-' + it.id;
    b.type = 'button';
    const costHtml = Object.entries(it.cost)
      .map(([k, n]) => (k === 'merit' ? t(`<span class="cost merit">功德 ${n}</span>`, `<span class="cost merit">${n} merit</span>`) : `<span class="cost"><img alt="" src="${thumbs[k] ?? ''}">${t(ANIMALS[k].name, k === 'deer' ? 'Deer' : ANIMALS[k].name)}×${n}</span>`))
      .join('');
    b.innerHTML = `<span class="orb"><img class="thumb" alt="" src="${thumbs[it.id] ?? ''}"></span><span class="name">${it.name}</span><span class="costs">${costHtml}</span><span class="inc">${t(`每秒 +${it.income}`, `+${it.income}/s`)}</span>`;
    b.title = it.tip;
    b.addEventListener('click', () => select(it.id));
    trayEl.appendChild(b);
    cards[it.id] = b;
  });
  const chips = {};
  TYPES.forEach((ty) => {
    const c = document.createElement('span');
    c.className = 'chip glass';
    c.innerHTML = `<i style="background:${DOT[ty]}"></i>${ANIMALS[ty].name}<b>0</b>`;
    herdEl.appendChild(c);
    chips[ty] = c.querySelector('b');
  });

  // 提示条
  const toasts = [];
  let toastT = 0;
  function toast(msg) {
    toasts.push(msg);
  }
  function hint(msg) {
    hintEl.textContent = msg;
    hintEl.hidden = !msg;
  }

  // 飘字
  const tmpV = new THREE.Vector3();
  function screenOf(p) {
    tmpV.copy(p).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (tmpV.x * 0.5 + 0.5) * r.width, y: r.top + (-tmpV.y * 0.5 + 0.5) * r.height, ok: tmpV.z < 1 };
  }
  function floatText(str, at, big, cls = '') {
    if (floaters.childElementCount > 26) floaters.firstChild.remove();
    const s = screenOf(at);
    if (!s.ok) return;
    const el = document.createElement('div');
    el.className = 'floater' + (big ? ' big' : '') + (cls ? ' ' + cls : '');
    el.textContent = str;
    el.style.left = s.x + rr(-34, 34) + 'px';
    el.style.top = s.y + rr(-10, 6) + 'px';
    floaters.appendChild(el);
    setTimeout(() => el.remove(), big ? 1600 : 1000);
  }

  // ---------- 图鉴解锁 ----------
  function discover(key) {
    S.flags.seen ??= { muyu: 1, manta: 1 };
    if (S.flags.seen[key]) return;
    S.flags.seen[key] = 1;
    setTimeout(() => toast(t(`图鉴新增：${FIG_NAMES[key] ?? key}`, `New in Codex: ${FIG_NAMES[key] ?? key}`)), 1400);
  }

  // ---------- 经济 ----------
  const income = () => S.items.reduce((a, r) => a + (r.grown ? ITEM[r.id].income : 0), 0);
  function add(n) {
    S.merit += n;
    S.total += n;
  }
  function canAfford(cost) {
    const c = herd.counts();
    if ((cost.merit ?? 0) > S.merit) return false;
    for (const [k, n] of Object.entries(cost)) if (k !== 'merit' && c[k] < n) return false;
    return true;
  }
  function missing(cost) {
    const c = herd.counts(), parts = [];
    for (const [k, n] of Object.entries(cost)) {
      if (k === 'merit') {
        if (S.merit < n) parts.push(t(`${Math.ceil(n - S.merit)} 功德`, `${Math.ceil(n - S.merit)} merit`));
      } else if (c[k] < n) parts.push(t(`${n - c[k]} 只${ANIMALS[k].name}`, `${ANIMALS[k].name} ×${n - c[k]}`));
    }
    return parts.join(t('、', ', '));
  }

  // ---------- 敲木鱼 ----------
  function tap() {
    const now = world.t;
    S.combo = now - S.lastTap < 0.75 ? S.combo + 1 : 1;
    S.lastTap = now;
    const mult = Math.min(3, 1 + Math.floor(S.combo / 25));
    const crit = S.taps > 6 && rand() < 0.04;
    const gain = mult * (crit ? 10 : 1);
    if (!visit) add(gain);
    S.taps++;
    hooks.onTap?.(gain);
    muyu.strike(crit);
    grass.pulse(0, 0.2, crit ? 2.2 : 0.8 + Math.min(1, S.combo / 30));
    world.sfx('knock', 1 + Math.min(S.combo, 40) * 0.002);
    if (crit) world.sfx('bowl');
    floatText(visit ? t(`替岛主积德 +${gain}`, `Merit for the host +${gain}`) : crit ? t(`大功德 +${gain}`, `Great merit +${gain}`) : t(`功德 +${gain}`, `Merit +${gain}`), muyu.topWorld(), crit);
    if (S.combo >= 10) herd.setChant(1);
    if (S.taps >= 3 && !S.flags.firstGuest && !hintEl.hidden) hint('');
  }

  // ---------- 来客 ----------
  function checkGuests() {
    if (visit) return;
    while (S.total >= S.nextAt) {
      if (herd.size >= MAX_HERD) return;
      const type = GUEST_SEQ[S.guest % GUEST_SEQ.length];
      herd.spawn(type, true);
      discover(type);
      S.guest++;
      S.prevAt = S.nextAt;
      S.nextAt += guestStep(S.guest);
      world.sfx('chime');
      toast(t(`一只${ANIMALS[type].name}循着木鱼声来了`, `A ${ANIMALS[type].name.toLowerCase()} followed the sound of the wooden fish`));
      if (!S.flags.firstGuest) {
        S.flags.firstGuest = true;
        setTimeout(() => hint(t('在下方挑一样，请小生灵化作草木', 'Pick something below for your spirit animals to become')), 1800);
      }
    }
  }

  // ---------- 建造 ----------
  let sel = null, ghost = null, gx = 0, gz = 0, gOk = false;
  function select(id) {
    if (visit) return;
    world.sfx('ui');
    if (sel === id) return cancel();
    const it = ITEM[id];
    if (!canAfford(it.cost)) {
      world.sfx('deny');
      toast(t(`还差 ${missing(it.cost)}`, `Still need ${missing(it.cost)}`));
      return;
    }
    cancel(true);
    if (it.pond) return releaseKoi();
    sel = id;
    ghost = createGhost(scene, id);
    ghost.g.visible = false;
    cards[id].classList.add('on');
    modeEl.hidden = false;
    modeEl.querySelector('b').textContent = it.name;
  }
  function cancel(silent) {
    if (ghost) ghost.dispose();
    ghost = null;
    if (sel) cards[sel].classList.remove('on');
    sel = null;
    modeEl.hidden = true;
  }
  const ray = new THREE.Raycaster();
  function groundAt(ndc) {
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y > -0.01) return null;
    let y = 0, p = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const k = (y - o.y) / d.y;
      p.copy(o).addScaledVector(d, k);
      y = H(p.x, p.z);
    }
    return p;
  }
  function canPlace(id, x, z) {
    const r = ITEM[id].r;
    return Math.hypot(x, z) > 2.3 + r && isFree(x, z, r);
  }
  function hover(ndc) {
    if (!ghost) return false;
    const p = groundAt(ndc);
    if (!p) {
      ghost.g.visible = false;
      return true;
    }
    gx = p.x;
    gz = p.z;
    gOk = canPlace(sel, gx, gz);
    ghost.g.visible = true;
    ghost.g.position.set(gx, H(gx, gz), gz);
    ghost.g.rotation.y = FACE_CENTER.has(sel) ? Math.atan2(-gx, -gz) : 0;
    ghost.set(gOk);
    return true;
  }
  function placeClick(ndc) {
    if (!sel) return false;
    hover(ndc);
    if (!gOk || !ghost?.g.visible) {
      world.sfx('deny');
      toast(t('这里放不下，换个空旷的地方吧', 'No room here. Try an open spot.'));
      return true;
    }
    const id = sel;
    cancel();
    placeAt(id, gx, gz);
    return true;
  }
  function placeAt(id, x, z) {
    const it = ITEM[id];
    if (!canAfford(it.cost)) {
      toast(t(`还差 ${missing(it.cost)}`, `Still need ${missing(it.cost)}`));
      return false;
    }
    if (it.pond) {
      releaseKoi();
      return true;
    }
    S.merit -= it.cost.merit ?? 0;
    const rec = { id, x, z, ry: FACE_CENTER.has(id) ? Math.atan2(-x, -z) : rand() * TAU, grown: false };
    S.items.push(rec);
    spawnItem(rec, false);
    world.sfx('place');
    save();
    return true;
  }
  function releaseKoi() {
    const it = ITEM.koi;
    S.merit -= it.cost.merit ?? 0;
    const rec = { id: 'koi', x: 0, z: 0, ry: 0, grown: false };
    S.items.push(rec);
    const target = pondApi.point();
    const animalCost = Object.fromEntries(Object.entries(it.cost).filter(([k]) => k !== 'merit'));
    herd.summon(animalCost, target, () => {
      rec.grown = true;
      discover('koi');
      pondApi.addKoi(3);
      world.sfx('grow');
      sparkle(target.clone().setY(0.2), 20, { speed: 2, color: '#c8f8ff' });
      ring(target.clone().setY(-0.08), { size: 3, dur: 1.2, color: '#c8f8ff' });
      toast(t('三尾锦鲤游进了碧池', 'Three koi swam into the pond'));
      save();
    });
    world.sfx('place');
    save();
  }
  function spawnItem(rec, instant) {
    if (rec.id === 'koi') {
      if (instant) pondApi.addKoi(3);
      return;
    }
    const it = ITEM[rec.id];
    const y = H(rec.x, rec.z);
    const obj = createItem(scene, rec.id, rec.x, y, rec.z, rec.ry, instant);
    trimTiny(obj.g);
    addObstacle(rec.x, rec.z, it.r, rec.id);
    if (booted && instant) autoBatch([obj.g]);
    const finish = () => {
      if (CLEAR_R[rec.id]) grass.clearCircle(rec.x, rec.z, CLEAR_R[rec.id]);
      if (rec.id === 'pagoda') life.summonGiant();
    };
    if (instant) {
      finish();
      return;
    }
    obj.wait = true;
    const target = new THREE.Vector3(rec.x, y, rec.z);
    sparkle(target, 10, { speed: 1, color: '#c8ffb0' });
    ring(target, { size: it.r * 1.6, dur: 1.2, color: '#c8ffb0' });
    const animalCost = Object.fromEntries(Object.entries(it.cost).filter(([k]) => k !== 'merit'));
    herd.summon(animalCost, target, () => {
      obj.wait = false;
      rec.grown = true;
      discover(rec.id);
      finish();
      world.sfx('grow');
      sparkle(target.clone().setY(y + 0.5), 24, { speed: 2.4, color: '#fff2b0' });
      ring(target, { size: it.r * 3, dur: 1, color: '#fff2c4' });
      grass.pulse(rec.x, rec.z, 1.4);
      if (!S.flags.firstBuild) {
        S.flags.firstBuild = true;
        hint('');
        toast(t('种下的草木会自己慢慢积攒功德', 'What you plant slowly gathers merit on its own'));
      }
      if (rec.id === 'pagoda') setTimeout(() => toast(t('云层里传来低沉的歌声……巨大的光鳐来了', 'A low song from the clouds… a giant sky manta arrives')), 1500);
      autoBatch([obj.g], { secs: 1.6 }); // 观察期覆盖生长动画（1.1 秒），外层会被认作“会动”，零件合并在它下面
      save();
    });
  }

  // 动物被抚摸
  herd.onPet = (a) => {
    hooks.onPet?.(a);
    if (visit) return;
    add(2);
    floatText(t('善缘 +2', 'Kindness +2'), a.pos.clone().setY(a.pos.y + 1), false, 'soft');
  };
  life.onBless = () => {
    const g = Math.round(60 + income() * 45);
    add(g);
    toast(t(`光鳐赐福：功德 +${fmt(g)}`, `Sky manta blessing: merit +${fmt(g)}`));
  };

  // ---------- 存档 ----------
  function serialize() {
    return {
      v: 1,
      merit: S.merit,
      total: S.total,
      taps: S.taps,
      guest: S.guest,
      prevAt: S.prevAt,
      nextAt: S.nextAt,
      items: S.items.map((r) => ({ id: r.id, x: +r.x.toFixed(2), z: +r.z.toFixed(2), ry: +r.ry.toFixed(2) })),
      animals: herd.list.filter((a) => !a.reserved).map((a) => a.type),
      flags: S.flags,
      tod: world.tod.t,
      last: Date.now(),
    };
  }
  function save() {
    if (visit) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(serialize()));
    } catch (e) {}
  }
  function load(data) {
    let d = data;
    if (!d) {
      try {
        d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      } catch (e) {
        d = null;
      }
    }
    if (!d || d.v !== 1) return false;
    Object.assign(S, { merit: d.merit, total: d.total, taps: d.taps, guest: d.guest, prevAt: d.prevAt, nextAt: d.nextAt, flags: d.flags ?? {} });
    world.tod.t = d.tod ?? world.tod.t;
    world.flags = S.flags;
    applyLooks();
    d.items.forEach((r) => {
      const rec = { ...r, grown: true };
      S.items.push(rec);
      spawnItem(rec, true);
    });
    d.animals.forEach((ty) => herd.spawn(ty, false));
    const away = (Date.now() - (d.last ?? Date.now())) / 1000;
    const inc = income();
    if (away > 60 && inc > 0 && !visit) {
      const g = Math.round(inc * Math.min(away, 6 * 3600) * 0.5);
      add(g);
      setTimeout(() => toast(t(`你不在的时候，草原为你攒下了 ${fmt(g)} 功德`, `While you were away, the meadow gathered ${fmt(g)} merit`)), 1200);
    }
    return true;
  }
  function applyLooks() {
    if (S.flags.muyuColor != null && hooks.lacquer) muyu.setColor(hooks.lacquer[S.flags.muyuColor]);
    for (const [type, k] of Object.entries(S.flags.ribbons ?? {})) if (hooks.ribbons?.[k]) herd.setRibbon(type, hooks.ribbons[k]);
  }
  const hooks = {
    lacquer: null,
    ribbons: null,
    seen: () => (S.flags.seen ??= { muyu: 1, manta: 1 }),
    tap: () => tap(),
    setMuyuColor(c, k) {
      S.flags.muyuColor = k;
      muyu.setColor(c);
      save();
    },
    setRibbon(type, colors, k, figRibbon) {
      (S.flags.ribbons ??= {})[type] = k;
      herd.setRibbon(type, colors);
      if (figRibbon) figRibbon.map = figRibbon.emissiveMap = herd.ribbonTex(colors);
      save();
    },
  };
  function reset() {
    if (visit) return;
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch (e) {}
    location.reload();
  }

  // ---------- 每帧 ----------
  let uiT = 0, saveT = 0;
  const shown = { merit: -1 };
  onUpdate((dt, now) => {
    const inc = income();
    add(inc * dt);
    checkGuests();
    // 连击
    const since = now - S.lastTap;
    if (since > 1.2) S.combo = 0;
    muyu.setAura(clamp(S.combo / 40, 0, 1));
    if (S.combo >= 5) {
      const s = screenOf(muyu.topWorld().add(new THREE.Vector3(0, 0.55, 0)));
      comboEl.hidden = false;
      comboEl.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      comboEl.querySelector('b').textContent = S.combo;
      comboEl.querySelector('i').textContent = S.combo >= 25 ? t(`功德 ×${Math.min(3, 1 + Math.floor(S.combo / 25))}`, `Merit ×${Math.min(3, 1 + Math.floor(S.combo / 25))}`) : '';
    } else comboEl.hidden = true;
    // 提示条
    toastT -= dt;
    if (toastT <= 0) {
      if (toasts.length) {
        toastEl.textContent = toasts.shift();
        toastEl.classList.add('show');
        toastT = 2.8;
      } else toastEl.classList.remove('show');
    }
    // 数值
    const m = Math.floor(S.merit);
    if (m !== shown.merit) {
      meritEl.textContent = fmt(m);
      shown.merit = m;
    }
    uiT -= dt;
    if (uiT <= 0) {
      uiT = 0.2;
      rateEl.textContent = t(`+${inc.toFixed(inc < 10 ? 2 : 1)}/秒`, `+${inc.toFixed(inc < 10 ? 2 : 1)}/s`);
      const mins = Math.floor((5.5 * 60 + world.tod.t * 1440) % 1440);
      clockEl.textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      const dark = world.tod.night > 0.45;
      if ((document.documentElement.dataset.appearance === 'dark') !== dark) {
        document.documentElement.dataset.appearance = dark ? 'dark' : 'light';
        clockIcon.innerHTML = dark ? '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="#f3d58a" stroke="none"/>' : '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>';
      }
      const full = herd.size >= MAX_HERD;
      const k = full ? 1 : clamp((S.total - S.prevAt) / (S.nextAt - S.prevAt), 0, 1);
      guestBar.style.width = (k * 100).toFixed(1) + '%';
      guestBar.parentElement.classList.toggle('full', full);
      const nextName = ANIMALS[GUEST_SEQ[S.guest % GUEST_SEQ.length]].name, need = fmt(Math.max(0, Math.ceil(S.nextAt - S.total)));
      guestLbl.textContent = full ? t(`草原住满了（${MAX_HERD}），先请它们化作草木吧`, `Meadow full (${MAX_HERD}). Let some become plants first`) : t(`下一位来客：${nextName} · 还需 ${need} 功德`, `Next arrival: ${nextName} · ${need} merit to go`);
      const c = herd.counts();
      TYPES.forEach((ty) => {
        chips[ty].textContent = c[ty];
        chips[ty].parentElement.classList.toggle('zero', c[ty] === 0);
      });
      ITEMS.forEach((it) => cards[it.id].classList.toggle('dim', !canAfford(it.cost)));
      muyu.setLit(Math.min(9, 1 + Math.floor(S.guest / 2)));
    }
    saveT += dt;
    if (saveT > 4) {
      saveT = 0;
      save();
    }
  });

  world.flags = S.flags;
  S.flags.seen ??= { muyu: 1, manta: 1 };
  const loaded = load(initial);
  if (visit) hint(t('点草地走过去 · 点木鱼替岛主积功德', 'Tap grass to walk · Tap the wooden fish for the host'));
  else if (!loaded) {
    hint(t('敲一敲木鱼，积攒功德', 'Tap the wooden fish to gather merit'));
  }
  addEventListener('beforeunload', save);
  document.addEventListener('visibilitychange', () => document.hidden && save());

  // ---------- 联机：别人替你敲木鱼 / 拜访时同步岛主新建的东西 ----------
  function remoteKnock(n, label, crit) {
    if (!visit) add(n);
    muyu.strike(!!crit);
    grass.pulse(0, 0.2, 0.7);
    world.sfx('knock', 0.94 + rand() * 0.04);
    floatText(`${label} +${n}`, muyu.topWorld(), false, 'soft');
  }
  function remoteGift(n, label) {
    if (!visit) add(n);
  }
  function syncItems(list) {
    if (!visit) return;
    for (let i = S.items.length; i < list.length; i++) {
      const rec = { ...list[i], grown: true };
      S.items.push(rec);
      spawnItem(rec, rec.id !== 'koi');
      if (rec.id === 'koi') pondApi.addKoi(3);
      sparkle(new THREE.Vector3(rec.x, H(rec.x, rec.z) + 0.6, rec.z), 20, { speed: 2, color: '#fff2b0' });
    }
  }
  function setMerit(total) {
    if (visit && Number.isFinite(total)) S.merit = total;
  }
  booted = true;
  return { tap, hover, placeClick, placeAt, canPlace, cancel, hooks, applyLooks, get building() { return !!sel; }, reset, serialize, toast, hint, S, groundAt, remoteKnock, remoteGift, syncItems, setMerit, floatText, screenOf, income, visit };
}
