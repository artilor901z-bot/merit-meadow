// 性能：静态合批（运行时验证哪些网格不动）+ 自适应分辨率
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { world, onUpdate } from './core.js';

const NOOP_BEFORE = THREE.Object3D.prototype.onBeforeRender;
// ?noperf 关掉全部优化，用来做 A/B 对比
export const PERF_OFF = /[?&#]noperf(?![a-z])/.test(location.href);

// 能合并的网格：普通不透明网格，不是特效/点击代理/布料/实例化
function mergeable(o) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return false;
  const m = o.material;
  if (!m || Array.isArray(m) || m.transparent || m.userData?.cloth || m.visible === false) return false;
  const u = o.userData;
  if (u.fx || u.onClick || u.noBatch) return false;
  if (o.onBeforeRender !== NOOP_BEFORE || o.morphTargetInfluences) return false;
  return !!o.geometry?.attributes?.position;
}

const snap = (o) => [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale.x, o.scale.y, o.scale.z, o.visible ? 1 : 0];
const same = (a, b) => a.every((v, i) => v === b[i]);

function geoKey(g) {
  const names = Object.keys(g.attributes).sort();
  return names.map((n) => `${n}:${g.attributes[n].itemSize}:${g.attributes[n].array.constructor.name}:${g.attributes[n].normalized ? 1 : 0}`).join(',') + (g.index ? '|i' : '|n') + (Object.keys(g.morphAttributes).length ? '|m' : '');
}

const pending = [];
export const batchStats = { before: 0, after: 0, runs: 0 };

/**
 * 观察 roots 下所有节点 secs 秒；位置/旋转/缩放/可见性有变化的节点算"会动"。
 * 之后把不动的网格按材质合并，合并结果挂在最近的"会动"祖先下（全不动就挂在场景上），
 * 这样整体的摇摆、生长等动画仍然成立。
 */
export function autoBatch(roots, { secs = 1.5, onDone } = {}) {
  if (PERF_OFF) return;
  const nodes = new Map();
  for (const r of roots) r.traverse((o) => nodes.set(o, { s: snap(o), dyn: false }));
  pending.push({ nodes, roots, until: performance.now() + secs * 1000, onDone });
}

// 用真实时间计时：机器很慢时游戏时间被截断（每帧最多 1/20 秒），按游戏时间会拖很久才合批
onUpdate(() => {
  const now = performance.now();
  for (let i = pending.length - 1; i >= 0; i--) {
    const job = pending[i];
    for (const [o, rec] of job.nodes) {
      if (rec.dyn) continue;
      const s = snap(o);
      if (!same(s, rec.s)) rec.dyn = true;
    }
    if (now < job.until) continue;
    pending.splice(i, 1);
    merge(job);
    job.onDone?.();
  }
});

function merge(job) {
  const scene = world.scene;
  scene.updateMatrixWorld(true);
  const isDyn = (o) => job.nodes.get(o)?.dyn ?? true; // 观察范围之外的祖先一律当作会动
  const buckets = new Map();
  let before = 0;
  for (const [o, rec] of job.nodes) {
    if (rec.dyn || !mergeable(o)) continue;
    // 自己和到锚点之间的祖先都必须不动；锚点 = 最近的会动祖先，或场景
    let anchor = o.parent, hidden = !o.visible;
    while (anchor && anchor !== scene && !isDyn(anchor)) {
      if (!anchor.visible) hidden = true;
      anchor = anchor.parent;
    }
    if (!anchor || hidden) continue;
    const rel = new THREE.Matrix4().copy(anchor.matrixWorld).invert().multiply(o.matrixWorld);
    if (rel.determinant() <= 0) continue;
    const u = o.userData;
    const key = [anchor.uuid, o.material.uuid, geoKey(o.geometry), o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder, u.noShadow ? 1 : 0, u.noReceive ? 1 : 0, u.noOcclude ? 1 : 0].join('|');
    if (!buckets.has(key)) buckets.set(key, { anchor, list: [] });
    buckets.get(key).list.push({ o, rel });
    before++;
  }
  let after = 0;
  for (const { anchor, list } of buckets.values()) {
    if (list.length < 2) {
      after += list.length;
      continue;
    }
    const geos = list.map(({ o, rel }) => {
      const g = o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (g.attributes[k].isInterleavedBufferAttribute) g.setAttribute(k, g.attributes[k].clone());
      g.clearGroups();
      g.applyMatrix4(rel);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) {
      after += list.length;
      continue;
    }
    merged.computeBoundingSphere();
    const src = list[0].o;
    const mesh = new THREE.Mesh(merged, src.material);
    mesh.castShadow = src.castShadow;
    mesh.receiveShadow = src.receiveShadow;
    mesh.layers.mask = src.layers.mask;
    mesh.renderOrder = src.renderOrder;
    for (const k of ['noShadow', 'noReceive', 'noOcclude']) if (src.userData[k]) mesh.userData[k] = true;
    mesh.userData.batched = list.length;
    mesh.name = 'batch';
    anchor.add(mesh);
    for (const { o } of list) o.parent?.remove(o);
    after++;
  }
  batchStats.before += before;
  batchStats.after += after;
  batchStats.runs++;
}

// 很小的零件（眼睛、铃铛、花蕊…）不投影、不参与体积光遮挡：看不出差别，省一大截 draw call
export function trimTiny(root, minR = 0.07) {
  if (PERF_OFF) return;
  const scene = world.scene;
  root.traverse((o) => {
    if (!(o.isMesh && !o.isInstancedMesh) || o.userData.fx) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    let s = 1, p = o;
    // 不计最外层容器的缩放（物件生长时外层会从 0.001 放大）
    while (p && p.parent && p.parent !== scene) {
      s *= Math.max(Math.abs(p.scale.x), Math.abs(p.scale.y), Math.abs(p.scale.z));
      p = p.parent;
    }
    if (g.boundingSphere.radius * s < minR) {
      o.castShadow = false;
      o.layers.disable(0);
      o.userData.noShadow = true;
      o.userData.noOcclude = true;
    }
  });
}

// ---------- 自适应分辨率 ----------
// 连续 2 秒平均帧时 > 21ms（低于 ~48fps）就降一档像素比；降了没变快就退回并停止下降；稳定 6 秒以上再试着升回去
export function createGovernor({ renderer, pipe, cap }) {
  const steps = [cap, 1.5, 1.25, 1.0, 0.85, 0.7].filter((v, i, a) => v <= cap && a.indexOf(v) === i).sort((a, b) => b - a);
  const q = { level: 0, pr: steps[0], fps: 60, steps, shadowEvery: 2, locked: false };
  world.quality = q;
  if (PERF_OFF) {
    q.shadowEvery = 1;
    q.locked = true;
  }
  let skip = 0, acc = 0, good = 0, cool = 3, floor = 0, judge = null, maxLevel = steps.length - 1;
  const win = [];
  const fails = {};
  q.log = [];
  const note = (m) => q.log.length < 60 && q.log.push(`${(performance.now() / 1000).toFixed(1)}s ${m}`);
  const set = (lvl) => {
    note(`set ${q.level}->${lvl}`);
    q.level = lvl;
    q.pr = steps[lvl];
    q.shadowEvery = lvl >= 3 ? 3 : 2;
    renderer.setPixelRatio(q.pr);
    pipe.resize();
    // 换分辨率后头两帧要重新分配缓冲，会卡一下：清空窗口、跳过它们
    acc = 0;
    win.length = 0;
    skip = 2;
  };
  q.force = (lvl) => {
    q.locked = lvl != null;
    if (lvl != null) set(Math.max(0, Math.min(steps.length - 1, lvl)));
  };
  document.addEventListener('visibilitychange', () => (skip = 2));
  q.sample = (rawDt) => {
    // 切后台回来的头两帧不算
    if (document.hidden || skip > 0) {
      skip--;
      return;
    }
    const d = Math.min(rawDt, 5);
    acc += d;
    win.push(d);
    if (acc < 2 || win.length < 3) return;
    // 用中位数：换分辨率后那一帧会卡一下，平均值会被它带偏（慢机器上一个窗口只有几帧）
    win.sort((a, b) => a - b);
    const avg = win[win.length >> 1];
    q.fps = Math.round(win.length / acc);
    acc = 0;
    win.length = 0;
    if (q.locked) return;
    // 开场合批还没做完时不判断：否则会把合批带来的提速误算成降分辨率的功劳
    if (pending.length) return;
    if (cool > 0) {
      cool--;
      return;
    }
    // 降档之后检查有没有用：卡在 CPU（draw call、脚本）上的机器降分辨率没意义，白白变糊——退回去，不再往下降
    if (judge) note(`judge median ${(avg * 1000).toFixed(0)}ms vs ${(judge.avg * 1000).toFixed(0)}ms`);
    if (judge) {
      const helped = avg < judge.avg * 0.8; // 真正卡在 GPU 时，像素减半通常能快 1.5 倍以上
      const from = judge.from;
      judge = null;
      if (!helped) {
        set(from);
        maxLevel = q.level;
        q.cpuBound = true;
        return;
      }
    }
    if (avg > 0.021 && q.level < maxLevel) {
      // 同一档掉帧两次，就不再升回这一档（防止来回抖动）
      fails[q.level] = (fails[q.level] ?? 0) + 1;
      if (fails[q.level] >= 2) floor = Math.max(floor, q.level + 1);
      judge = { avg, from: q.level };
      set(Math.min(maxLevel, q.level + (avg > 0.06 ? 2 : 1))); // 慢得离谱（< 16fps）就一次降两档
      good = 0;
    } else if (avg < 0.0175) {
      good++;
      if (good >= 3 && q.level > floor) {
        set(q.level - 1);
        good = 0;
        cool = 2;
      }
    } else good = 0;
  };
  return q;
}
