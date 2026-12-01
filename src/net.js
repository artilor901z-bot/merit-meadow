// 联机 v6：化身小生灵，在自己或别人的草原上走动；凭「岛屿码」去别人的岛
//
// 三种房间（全走 presence，只读观众也能玩，什么都不落盘）：
// ─ 大厅（room 本身）：每个在家的玩家挂一张很小的名片（岛屿码、功德、草木数），公开的岛才挂码
// ─ 岛屋 live  join('isle-<code>')     ：岛主和来客的实时状态——化身位置/速度、敲木鱼次数、表情。每人 <300 字节
// ─ 岛图 map   join('isle-<code>.map') ：岛主一个人挂岛屿快照（约 2–3 KB），只在岛上新建东西时才变
//
// v5 卡顿的原因（tools/netbench.mjs 量过）：快照和实时状态放在同一个 presence 里，
// presence 每次变化都整包重发（约 2.6 KB），岛主每敲一下木鱼、每 2.5 秒报一次时间，来客都要收一整张岛图并重新解析；
// 来客自己 10 Hz 推位置，远端化身拿到坐标后再"走过去"，于是一顿一顿、慢半拍。
// v6：快照单独一间房；实时状态限流到 10 Hz 且只在变化时发；位置带速度，远端做航位推测 + 平滑校正。
import * as THREE from 'three';
import { world, onUpdate, emote, rand, damp } from './core.js';
import { inIsland, obstacles, pondDist } from './world.js';
import { ANIMALS, Animal, Herd } from './animals.js';
import { ITEMS } from './items.js';
import { t } from './i18n.js';
import { p2pRoom } from './p2p.js';

const IDS = ITEMS.map((i) => i.id);
const SP = ['sheep', 'cow', 'chick', 'rabbit', 'deer'];
const SP_DOT = { sheep: '#eb5635', cow: '#78ccea', chick: '#f3b292', rabbit: '#6e7df7', deer: '#a15df6' };
const SPEED = { sheep: 2.2, cow: 2.0, chick: 2.5, rabbit: 2.8, deer: 2.7 };
const VISIT_KEY = 'muyu-visit';
const CODE_KEY = 'muyu-isle-code';
const OPEN_KEY = 'muyu-isle-open';
const AVATAR_KEY = 'muyu-avatar';
const EMOTES = ['♡', '♪', '善'];
const PROTO = 'mm6';
// 码表去掉了容易看错的 0 O 1 I L
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// 发送节奏（秒）
export const RATE = { move: 0.1, hostLive: 2, map: 3, lobby: 6 };
const $ = (id) => document.getElementById(id);
const isMock = () => /[?&#]mock\b/.test(location.href);
const store = {
  get(k, session) {
    try {
      return (session ? sessionStorage : localStorage).getItem(k);
    } catch (e) {
      return null;
    }
  },
  set(k, v, session) {
    try {
      (session ? sessionStorage : localStorage).setItem(k, v);
      return true;
    } catch (e) {
      return false;
    }
  },
  del(k, session) {
    try {
      (session ? sessionStorage : localStorage).removeItem(k);
    } catch (e) {}
  },
};
const int = (v) => (Number.isFinite(+v) ? Math.max(0, Math.floor(+v)) : 0);
const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
const r2 = (v) => Math.round(v * 100) / 100;
const bytes = (o) => {
  try {
    return JSON.stringify(o).length;
  } catch (e) {
    return 0;
  }
};

// ---------- 岛屿码 ----------
export function parseCode(s) {
  const c = String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 6 && [...c].every((ch) => ABC.includes(ch)) ? c : null;
}
export const fmtCode = (c) => (c ? c.slice(0, 3) + ' ' + c.slice(3) : '');
const liveName = (c) => 'isle-' + c.toLowerCase();
const mapName = (c) => 'isle-' + c.toLowerCase() + '.map';
function newCode() {
  const buf = new Uint32Array(6);
  try {
    crypto.getRandomValues(buf);
  } catch (e) {
    buf.forEach((_, i) => (buf[i] = Math.floor(Math.random() * 1e9)));
  }
  return [...buf].map((v) => ABC[v % ABC.length]).join('');
}
function myCode() {
  // 本地联调：同源标签页共用 localStorage，用 ?mock&code=XXXXXX 给每个标签页一座独立的岛
  if (isMock() || /[?&#]p2p\b/.test(location.href)) {
    const m = location.href.match(/[?&#](?:code|isle)=([A-Za-z0-9-]{6,8})/);
    const c = m && parseCode(m[1]);
    if (c) return c;
  }
  let c = parseCode(store.get(CODE_KEY));
  if (!c) {
    c = newCode();
    store.set(CODE_KEY, c);
  }
  return c;
}

// ---------- 快照压缩（presence 上限 4 KiB） ----------
export function packIsland(save, maxBytes = 3300) {
  const i = [];
  for (const r of save.items) {
    const t = IDS.indexOf(r.id);
    if (t < 0) continue;
    i.push(t, Math.round(r.x * 10), Math.round(r.z * 10), Math.round(r.ry * 10));
  }
  const snap = { i, a: save.animals.map((t) => SP.indexOf(t)).filter((k) => k >= 0), c: save.flags?.muyuColor ?? null, r: save.flags?.ribbons ?? null };
  while (bytes(snap) > maxBytes && snap.i.length) snap.i.length -= 4;
  return snap;
}
export function unpackIsland(p, live = {}) {
  const items = [];
  const arr = Array.isArray(p?.i) ? p.i : [];
  for (let k = 0; k + 3 < arr.length; k += 4) {
    const id = IDS[arr[k]];
    const x = +arr[k + 1] / 10, z = +arr[k + 2] / 10, ry = +arr[k + 3] / 10;
    if (!id || ![x, z, ry].every(Number.isFinite) || Math.hypot(x, z) > 14) continue;
    items.push({ id, x, z, ry });
  }
  const animals = (Array.isArray(p?.a) ? p.a : []).map((k) => SP[k]).filter(Boolean).slice(0, 16);
  const flags = { firstGuest: true, firstBuild: true, seen: { muyu: 1, manta: 1 } };
  if (Number.isInteger(p?.c)) flags.muyuColor = p.c;
  if (p?.r && typeof p.r === 'object') {
    flags.ribbons = {};
    for (const [k, v] of Object.entries(p.r)) if (SP.includes(k) && Number.isInteger(v)) flags.ribbons[k] = v;
  }
  const m = int(live.m);
  return { v: 1, merit: m, total: m, taps: 0, guest: 0, prevAt: 0, nextAt: 1e12, items, animals, flags, tod: num(live.t, 0, 999, 200) / 1000, last: Date.now() };
}

export function readVisit() {
  let raw = store.get(VISIT_KEY, true);
  if (!raw) {
    // sessionStorage 不可用时的退路：localStorage 里 30 秒内写下的
    raw = store.get(VISIT_KEY);
    store.del(VISIT_KEY);
    try {
      const d = JSON.parse(raw || 'null');
      if (!d || Date.now() - d.at > 30000) return null;
    } catch (e) {
      return null;
    }
  }
  try {
    const d = JSON.parse(raw);
    const code = parseCode(d?.code);
    if (!code || !d.snap) return null;
    return { code, name: String(d.name || '').slice(0, 24), sp: SP.includes(d.sp) ? d.sp : 'sheep', island: unpackIsland(d.snap, d) };
  } catch (e) {
    return null;
  }
}
function goVisit(d) {
  const raw = JSON.stringify({ ...d, at: Date.now() });
  if (!store.set(VISIT_KEY, raw, true)) store.set(VISIT_KEY, raw);
  location.reload();
}
function goHome() {
  store.del(VISIT_KEY, true);
  store.del(VISIT_KEY);
  location.reload();
}

// ---------- 本地联调用的假 room（?mock）：同源标签页之间用 BroadcastChannel 互通 ----------
// 和真的一样：presence 合并后约 30 次/秒整包发出、只在变化时发；?lag=毫秒 模拟延迟与抖动（保序），?loss=0.1 模拟丢包
function mockRoom() {
  if (typeof BroadcastChannel === 'undefined') return null;
  const q = (k) => +(location.href.match(new RegExp(`[?&]${k}=([\\d.]+)`))?.[1] ?? 0);
  const lag = q('lag'), loss = q('loss');
  const me = Math.random().toString(36).slice(2, 10);
  const ch = new BroadcastChannel('mm-mock-room');
  const rooms = new Map();
  let lastDeliver = 0;
  const mk = (name) => {
    const st = { name, mine: {}, others: new Map(), subs: new Set(), conn: new Set(), snap: [], sent: '', timer: 0, lastFlush: 0 };
    const peerOf = (o) => ({ peer: o.peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.t });
    let mineFrozen = Object.freeze({});
    const rebuild = () => {
      st.snap = Object.freeze([{ peer: me, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: mineFrozen, updatedAt: Date.now() }, ...[...st.others.values()].map(peerOf)]);
    };
    st.rebuild = () => rebuild();
    const notify = (joined = [], left = [], updated = []) => {
      rebuild();
      st.subs.forEach((f) => f({ peers: st.snap, joined, left, updated }));
    };
    const post = (keep) => ch.postMessage({ type: 'p', room: name, peer: me, presence: st.mine, keep });
    const flush = () => {
      st.timer = 0;
      st.lastFlush = performance.now();
      const s = JSON.stringify(st.mine);
      if (s === st.sent) return;
      st.sent = s;
      post(false);
    };
    st.beat = setInterval(() => {
      post(true);
      const now = Date.now();
      const gone = [...st.others.values()].filter((o) => now - o.seen > 4000);
      gone.forEach((o) => st.others.delete(o.peer));
      if (gone.length) notify([], gone.map(peerOf));
    }, 1000);
    const api = {
      name,
      presence: async (patch) => {
        if (bytes({ ...st.mine, ...patch }) > 4096) throw Object.assign(new Error('presence over 4 KiB'), { code: 'invalid_argument' });
        for (const [k, v] of Object.entries(patch)) v === null ? delete st.mine[k] : (st.mine[k] = v);
        mineFrozen = Object.freeze({ ...st.mine });
        notify([], [], []);
        const wait = 33 - (performance.now() - st.lastFlush);
        if (wait <= 0) flush();
        else if (!st.timer) st.timer = setTimeout(flush, wait);
      },
      peers: () => st.snap,
      onPeers: (fn) => {
        st.subs.add(fn);
        queueMicrotask(() => fn({ peers: st.snap, joined: st.snap, left: [], updated: [] }));
        return () => st.subs.delete(fn);
      },
      on: () => () => {},
      emit: async () => {},
      connected: () => true,
      onConnection: (fn) => (queueMicrotask(() => fn(true)), () => {}),
      leave: async () => {
        clearInterval(st.beat);
        clearTimeout(st.timer);
        ch.postMessage({ type: 'bye', room: name, peer: me });
        rooms.delete(name);
        st.subs.clear();
      },
      _st: st,
    };
    rooms.set(name, api);
    rebuild();
    return api;
  };
  const receive = (m) => {
    const r = rooms.get(m.room);
    if (!r || m.peer === me) return;
    const st = r._st;
    if (m.type === 'bye') {
      const o = st.others.get(m.peer);
      if (o && st.others.delete(m.peer)) {
        st.rebuild();
        st.subs.forEach((f) => f({ peers: st.snap, joined: [], left: [{ peer: m.peer }], updated: [] }));
      }
      return;
    }
    const prev = st.others.get(m.peer);
    const changed = !prev || JSON.stringify(prev.presence) !== JSON.stringify(m.presence);
    const o = { peer: m.peer, presence: changed ? Object.freeze(m.presence) : prev.presence, seen: Date.now(), t: changed ? Date.now() : prev.t };
    st.others.set(m.peer, o);
    if (changed) {
      st.rebuild();
      const p = st.snap.find((x) => x.peer === m.peer);
      st.subs.forEach((f) => f({ peers: st.snap, joined: prev ? [] : [p], left: [], updated: prev ? [p] : [] }));
    }
  };
  ch.onmessage = (ev) => {
    if (!lag && !loss) return receive(ev.data);
    if (loss && !ev.data.keep && Math.random() < loss) return;
    // 延迟 + 抖动，但保序（像一条拥堵的 websocket）
    const at = Math.max(lastDeliver, performance.now() + lag * (0.6 + Math.random() * 0.8));
    lastDeliver = at;
    setTimeout(() => receive(ev.data), at - performance.now());
  };
  addEventListener('beforeunload', () => rooms.forEach((r) => ch.postMessage({ type: 'bye', room: r.name, peer: me })));
  const lobby = mk('lobby');
  return Object.assign(lobby, { join: async (name) => rooms.get(name) ?? mk(name), mock: true, lag, loss });
}

// ---------- 名字 ----------
function namer(user) {
  const cache = new Map();
  let wanted = new Set(), timer = 0;
  const flush = async () => {
    timer = 0;
    const ids = [...wanted].filter((id) => !cache.has(id));
    wanted = new Set();
    if (!ids.length || !user?.profiles) return;
    try {
      const ps = await user.profiles(ids);
      ids.forEach((id) => cache.set(id, (ps?.[id]?.name || '').trim()));
    } catch (e) {
      ids.forEach((id) => cache.set(id, ''));
    }
  };
  return (peer) => {
    const nick = typeof peer.presence?.nick === 'string' ? peer.presence.nick.slice(0, 16) : '';
    if (peer.by) {
      if (cache.has(peer.by)) return cache.get(peer.by) || nick || t('一位旅人', 'A traveller');
      wanted.add(peer.by);
      if (!timer) timer = setTimeout(flush, 30);
    }
    return nick || t('一位旅人', 'A traveller');
  };
}

// ---------- 流量表（Shift+P 面板里看）----------
function makeMeter() {
  const m = { up: 0, down: 0, upN: 0, downN: 0, upRate: 0, downRate: 0, t0: performance.now() };
  m.tick = () => {
    const dt = (performance.now() - m.t0) / 1000;
    if (dt < 2) return;
    m.upRate = m.up / dt;
    m.downRate = m.down / dt;
    m.up = m.down = 0;
    m.t0 = performance.now();
  };
  return m;
}
// presence 限流：合并补丁，最快 gap 秒发一次；只记真正发出去的整包大小
function sender(r, meter, gap = RATE.move) {
  let pending = null, last = 0, timer = 0;
  const mine = {};
  const flush = () => {
    timer = 0;
    if (!pending) return;
    const p = pending;
    pending = null;
    last = performance.now();
    for (const [k, v] of Object.entries(p)) v === null ? delete mine[k] : (mine[k] = v);
    meter.up += bytes(mine);
    meter.upN++;
    r.presence(p).catch(() => {});
  };
  return (patch, now) => {
    pending = Object.assign(pending || {}, patch);
    const wait = gap * 1000 - (performance.now() - last);
    if (now || wait <= 0) flush();
    else if (!timer) timer = setTimeout(flush, wait);
  };
}

// ---------- 化身移动：键盘/点地 + 碰撞 ----------
function blocked(x, z, r) {
  return !inIsland(x, z, r + 0.35) || pondDist(x, z) < r * 0.5;
}
function moveWithCollide(a, vx, vz, dt) {
  const r = a.cfg.r;
  const x0 = a.pos.x, z0 = a.pos.z;
  let nx = x0 + vx * dt, nz = z0 + vz * dt;
  // 从障碍物里推出来（障碍半径是摆放用的，留一点余量好贴着走）
  for (const o of obstacles) {
    const dx = nx - o.x, dz = nz - o.z, d = Math.hypot(dx, dz), lim = o.r * 0.82 + r;
    if (d < lim && d > 1e-4) {
      nx = o.x + (dx / d) * lim;
      nz = o.z + (dz / d) * lim;
    }
  }
  if (!blocked(nx, nz, r)) return a.pos.set(nx, a.pos.y, nz);
  if (!blocked(nx, z0, r)) return a.pos.set(nx, a.pos.y, z0);
  if (!blocked(x0, nz, r)) return a.pos.set(x0, a.pos.y, nz);
  return a.pos;
}
// 网络上传的化身状态：{ s 物种, x z 位置, vx vz 速度, f 朝向 }
function readAv(av) {
  if (!av || typeof av !== 'object' || !SP[av.s]) return null;
  return { sp: SP[av.s], x: num(av.x, -12, 12), z: num(av.z, -12, 12), vx: num(av.vx, -4, 4), vz: num(av.vz, -4, 4), f: num(av.f, -7, 7) };
}

// ---------- 主体 ----------
export async function initNet({ game, herd, scene, camera, renderer, controls, visit }) {
  const mock = isMock();
  const code = myCode();
  let sp = SP.includes(store.get(AVATAR_KEY)) ? store.get(AVATAR_KEY) : 'sheep';
  let open = store.get(OPEN_KEY) !== '0';
  const ui = buildUi(visit, code);
  const meter = makeMeter();
  const nick = t('旅人·', 'Traveller·') + code.slice(0, 3);
  let sendLive = () => {}; // 联网后换成真正的发送
  let publishLobby = () => {};
  let nameOf = (p) => (typeof p.presence?.nick === 'string' ? p.presence.nick.slice(0, 16) : '') || t('一位旅人', 'A traveller');

  // ================= 化身（单机也能用：在自己的草原上化作小羊走走） =================
  const avatars = new Herd(scene);
  const labelsEl = $('net-labels');
  let rect = renderer.domElement.getBoundingClientRect();
  const fixRect = () => (rect = renderer.domElement.getBoundingClientRect());
  addEventListener('resize', fixRect);
  setInterval(fixRect, 1500);
  const tmp = new THREE.Vector3();
  const tag = (text, me) => {
    const el = document.createElement('div');
    el.className = 'net-tag' + (me ? ' me' : '');
    el.textContent = text;
    labelsEl.appendChild(el);
    return el;
  };
  const spawn = (type, x, z) => {
    const a = new Animal(avatars, type, x, z, true);
    a.after = 'driven';
    a.drvMoving = false;
    avatars.list.push(a);
    return a;
  };
  onUpdate(() => {
    for (const a of avatars.list) if (a.after && a.state === 'idle') {
      a.state = a.after;
      a.after = null;
    }
  });

  const me = { a: null, label: null, goal: null, vx: 0, vz: 0, knocks: 0, pets: 0, emoN: 0, e: null, sentMoving: false };
  const keys = new Set();
  const KEYMAP = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  addEventListener('keydown', (e) => {
    if (!me.a || typing(e)) return;
    const k = KEYMAP[e.code];
    if (k) {
      keys.add(k);
      e.preventDefault();
    }
    const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
    if (n >= 0 && !e.repeat) doEmote(EMOTES[n]);
  });
  addEventListener('keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) keys.delete(k);
  });
  addEventListener('blur', () => keys.clear());

  let pushAv = () => {}; // 联网后换成真正的发送
  const avState = () => (me.a ? { s: SP.indexOf(me.a.type), x: r2(me.a.pos.x), z: r2(me.a.pos.z), vx: r2(me.vx), vz: r2(me.vz), f: r2(me.a.yaw) } : null);

  function embody(type) {
    const keep = me.a ? { x: me.a.pos.x, z: me.a.pos.z } : null;
    if (me.a) avatars.remove(me.a);
    me.label?.remove();
    const sx = keep ? keep.x : (rand() - 0.5) * 2, sz = keep ? keep.z : 7.6;
    me.a = spawn(type, sx, sz);
    me.label = tag(visit ? t('你', 'You') : t('你（岛主）', 'You (host)'), true);
    me.goal = keep ? null : { x: sx * 0.4, z: 4.6 };
    me.vx = me.vz = 0;
    ui.setEmbodied(true, type);
    if (!keep) game.hint(matchMedia('(pointer: coarse)').matches ? t('点草地走过去 · 点木鱼敲一下', 'Tap the grass to walk · tap the wooden fish to knock') : t('WASD / 方向键走动 · 也可以点草地 · 空格敲木鱼 · 1 2 3 发表情', 'WASD / arrows to walk · or click the grass · Space to knock · 1 2 3 to emote'));
    pushAv(true);
  }
  function disembody() {
    if (!me.a) return;
    avatars.remove(me.a);
    me.label?.remove();
    me.a = me.label = null;
    keys.clear();
    ui.setEmbodied(false, sp);
    game.hint('');
    pushAv(true);
  }
  // 每帧：读输入 → 速度 → 碰撞移动 → 镜头跟随 → 按需发送
  const fwd = new THREE.Vector3();
  let sendT = 0;
  onUpdate((dt) => {
    const a = me.a;
    if (!a) return;
    let dx = 0, dz = 0;
    const ix = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), iy = (keys.has('u') ? 1 : 0) - (keys.has('d') ? 1 : 0);
    if (ix || iy) {
      me.goal = null;
      fwd.subVectors(controls.target, camera.position).setY(0).normalize();
      dx = fwd.x * iy - fwd.z * ix;
      dz = fwd.z * iy + fwd.x * ix;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
    } else if (me.goal) {
      const gx = me.goal.x - a.pos.x, gz = me.goal.z - a.pos.z, d = Math.hypot(gx, gz);
      if (d < 0.15) me.goal = null;
      else {
        const k = Math.min(1, d / 0.7);
        dx = (gx / d) * k;
        dz = (gz / d) * k;
      }
    }
    const top = SPEED[a.type] ?? 2.2;
    me.vx = damp(me.vx, dx * top, 10, dt);
    me.vz = damp(me.vz, dz * top, 10, dt);
    if (Math.hypot(me.vx, me.vz) < 0.03 && !dx && !dz) me.vx = me.vz = 0;
    const px = a.pos.x, pz = a.pos.z;
    if (a.state === 'driven' || a.state === 'arrive') moveWithCollide(a, me.vx, me.vz, dt);
    // 撞墙时把速度改成实际位移，远端推测才不会穿模
    if (dt > 0) {
      me.vx = (a.pos.x - px) / dt;
      me.vz = (a.pos.z - pz) / dt;
    }
    const moving = Math.hypot(me.vx, me.vz) > 0.2;
    a.drvMoving = moving;
    if (moving) a.drvYaw = Math.atan2(me.vx, me.vz);
    // 镜头：目标点和相机一起平移，保持视角
    const t = controls.target;
    const mx = (a.pos.x * 0.8 - t.x) * Math.min(1, dt * 2.2), mz = (a.pos.z * 0.8 + 0.4 - t.z) * Math.min(1, dt * 2.2);
    t.x += mx;
    t.z += mz;
    camera.position.x += mx;
    camera.position.z += mz;
    // 走动时 10 Hz；停下的那一刻补一包
    sendT -= dt;
    if (moving && sendT <= 0) {
      sendT = RATE.move;
      pushAv();
    } else if (!moving && me.sentMoving) pushAv();
    me.sentMoving = moving;
  });

  function doEmote(e) {
    if (!me.a) return;
    me.e = e;
    me.emoN++;
    emote(me.a.parts.head, e, { h: 0.55, size: 0.6 });
    sendLive({ e, en: me.emoN });
  }
  // 远端化身：航位推测 + 平滑校正
  const others = new Map(); // peer -> rec
  function remoteAvatar(rec, av, label) {
    if (!av) {
      if (rec.a) {
        avatars.remove(rec.a);
        rec.label?.remove();
        rec.a = rec.label = null;
      }
      return;
    }
    if (!rec.a || rec.a.type !== av.sp) {
      if (rec.a) avatars.remove(rec.a);
      rec.label?.remove();
      rec.a = spawn(av.sp, av.x, av.z);
      rec.label = tag(label);
    }
    if (rec.label.textContent !== label) rec.label.textContent = label;
    rec.av = av;
    rec.at = performance.now();
  }
  onUpdate((dt) => {
    for (const rec of others.values()) {
      const a = rec.a, s = rec.av;
      if (!a || !s) continue;
      const age = Math.min(0.45, (performance.now() - rec.at) / 1000);
      const px = s.x + s.vx * age, pz = s.z + s.vz * age;
      const err = Math.hypot(px - a.pos.x, pz - a.pos.z);
      if (err > 5) a.pos.set(px, a.pos.y, pz);
      else {
        a.pos.x = damp(a.pos.x, px, 9, dt);
        a.pos.z = damp(a.pos.z, pz, 9, dt);
      }
      const v = Math.hypot(s.vx, s.vz);
      a.drvMoving = v > 0.2 || err > 0.35;
      a.drvYaw = v > 0.2 ? Math.atan2(s.vx, s.vz) : err > 0.35 ? Math.atan2(px - a.pos.x, pz - a.pos.z) : s.f;
    }
  });
  // 名牌跟着化身走（rect 缓存，不在每帧触发布局）
  onUpdate(() => {
    const place = (a, el) => {
      if (!a || !el) return;
      a.inner.getWorldPosition(tmp);
      tmp.y += (a.parts.bodyY ?? 0.5) + a.cfg.r + 0.55;
      tmp.project(camera);
      const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      el.style.opacity = vis ? '1' : '0';
      el.style.transform = `translate(${(rect.left + (tmp.x * 0.5 + 0.5) * rect.width).toFixed(1)}px, ${(rect.top + (-tmp.y * 0.5 + 0.5) * rect.height).toFixed(1)}px) translate(-50%, -100%)`;
    };
    for (const o of others.values()) place(o.a, o.label);
    place(me.a, me.label);
  });

  ui.onEmbody = () => (me.a ? disembody() : embody(sp));
  ui.onEmote = doEmote;
  ui.onSpecies = (s) => {
    sp = s;
    store.set(AVATAR_KEY, s);
    if (me.a) embody(s);
  };
  ui.setSpecies(sp);
  ui.onHome = goHome;
  ui.onOpen = (v) => {
    open = v;
    store.set(OPEN_KEY, v ? '1' : '0');
    publishLobby(true);
  };
  // 敲木鱼：化身转向木鱼、蹦一下
  const onTapLocal = () => {
    me.knocks++;
    if (me.a) {
      me.a.drvYaw = Math.atan2(-me.a.pos.x, -me.a.pos.z);
      me.a.react = 0.6;
      me.a.reactT = 0.6;
    }
  };

  const api = {
    moveTo(p) {
      if (!me.a || !p) return false;
      me.goal = { x: p.x, z: p.z };
      game.hint('');
      return true;
    },
    embodied: () => !!me.a,
    embody: (t) => embody(t ?? sp),
    disembody,
    meter,
    code,
    get others() {
      return others;
    },
    me,
  };
  // 做客时一进门就化身
  if (visit) embody(visit.sp);

  // ================= 联网 =================
  let room = null, user = null;
  try {
    if (window.claude?.use) [room, user] = await Promise.all([window.claude.use('room'), window.claude.use('user').catch(() => null)]);
  } catch (e) {
    room = null;
  }
  if (!room && mock) room = mockRoom();
  // 不在 claude.ai 上（比如 GitHub Pages）：点对点联机
  else if (!room && !window.claude?.use) room = await p2pRoom();
  game.hooks.onTap = onTapLocal;
  if (!room) {
    ui.setOffline();
    return api;
  }
  nameOf = namer(user);
  api.room = room;
  setInterval(meter.tick, 1000);
  // 连接状态：掉线超过 2 秒才提示
  let downT = 0;
  room.onConnection?.((ok) => {
    clearTimeout(downT);
    if (ok) ui.setLink(true);
    else downT = setTimeout(() => ui.setLink(false), 2000);
  });
  const countDown = (c) => {
    for (const p of c.joined) if (!p.sameTab) meter.down += bytes(p.presence);
    for (const p of c.updated) if (!p.sameTab) meter.down += bytes(p.presence);
    meter.downN += c.updated.length + c.joined.length;
  };

  // ---------- 岛屋：处理岛主与来客的实时状态 ----------
  const hostState = { seen: false, k: null, pres: null };
  function handleLive(c, hostMode) {
    countDown(c);
    const seen = new Set();
    for (const p of c.peers) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const pr = p.presence || {};
      if (pr.k !== PROTO) continue;
      if (pr.role === 'host') {
        if (!visit || pr.code !== visit.code) continue;
        seen.add(p.peer);
        onHost(p, pr);
        continue;
      }
      if (pr.role !== 'guest') continue;
      seen.add(p.peer);
      let o = others.get(p.peer);
      const nm = nameOf(p);
      if (!o) {
        o = { a: null, label: null, knocks: int(pr.kn), pets: int(pr.pt), emoN: int(pr.en), name: nm, pres: null };
        others.set(p.peer, o);
        if (hostMode) {
          const spName = ANIMALS[readAv(pr.av)?.sp ?? 'sheep'].name;
          game.toast(t(`${nm}化作${spName}，来你的草原做客了`, `${nm} has come to your meadow as a ${spName.toLowerCase()}`));
          world.sfx('chime');
        }
      }
      o.name = nm;
      if (o.pres === pr) continue; // 没变就跳过（presence 不变时是同一个冻结对象）
      o.pres = pr;
      remoteAvatar(o, readAv(pr.av), nm);
      // 敲木鱼：计数是绝对值，只认增量；单次最多算 20，防止有人乱发
      const kn = int(pr.kn);
      if (kn > o.knocks) game.remoteKnock(Math.min(20, kn - o.knocks), nm);
      o.knocks = kn;
      const pt = int(pr.pt);
      if (pt > o.pets && hostMode) game.remoteGift(Math.min(10, pt - o.pets) * 2, nm);
      o.pets = pt;
      const en = int(pr.en);
      if (en > o.emoN && EMOTES.includes(pr.e) && o.a) emote(o.a.parts.head, pr.e, { h: 0.55, size: 0.6 });
      o.emoN = en;
    }
    for (const [peer, o] of others) {
      if (seen.has(peer)) continue;
      remoteAvatar(o, null);
      others.delete(peer);
      if (peer === hostState.peer) continue;
      if (hostMode) game.toast(t(`${o.name}回自己的草原去了`, `${o.name} has gone back to their own meadow`));
    }
    if (visit && hostState.seen && !c.peers.some((p) => p.peer === hostState.peer)) {
      hostState.seen = false;
      ui.setHost(null);
      game.toast(t('岛主暂时离开了，草原还在', 'The host has stepped away. The meadow is still here.'));
    }
    ui.setGuests([...others.keys()].filter((k) => k !== hostState.peer).length);
  }
  function onHost(p, pr) {
    const nm = nameOf(p);
    hostState.peer = p.peer;
    if (!hostState.seen) {
      hostState.seen = true;
      ui.setHost(nm);
    }
    let o = others.get(p.peer);
    if (!o) others.set(p.peer, (o = { a: null, label: null, name: nm, pres: null, host: true }));
    o.name = nm;
    if (o.pres === pr) return;
    o.pres = pr;
    ui.setHost(nm);
    game.setMerit(int(pr.m));
    // 昼夜：差得多就跳，差一点就慢慢追
    if (Number.isFinite(+pr.t)) {
      const d = ((num(pr.t, 0, 1000) / 1000 - world.tod.t + 1.5) % 1) - 0.5;
      if (Math.abs(d) > 0.05) world.tod.t = (world.tod.t + d + 1) % 1;
      else world.tod.t = (world.tod.t + d * 0.5 + 1) % 1;
    }
    const k = int(pr.kn);
    if (hostState.k != null && k > hostState.k) game.remoteKnock(Math.min(20, k - hostState.k), t('岛主', 'Host'));
    hostState.k = k;
    remoteAvatar(o, readAv(pr.av), t(nm + '（岛主）', nm + ' (host)'));
    if (int(pr.en) > (o.emoN ?? 0) && EMOTES.includes(pr.e) && o.a) emote(o.a.parts.head, pr.e, { h: 0.55, size: 0.6 });
    o.emoN = int(pr.en);
  }

  // ---------- 凭码取岛：加入对方的岛图房间，等岛主的快照 ----------
  async function fetchIsland(c) {
    let r;
    try {
      r = await room.join(mapName(c), { noHub: true }); // 只是来取岛图：岛主不在时别把自己变成枢纽
    } catch (e) {
      return { err: t('连不上这座岛，稍后再试', 'Couldn’t reach this island. Try again in a moment.') };
    }
    return new Promise((res) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        unsub?.();
        if (c !== visit?.code) r.leave().catch(() => {});
        res(v);
      };
      const timer = setTimeout(() => finish({ err: t('没有找到这座岛：岛主可能不在线，或者码输错了', 'Island not found. The host may be offline, or the code is wrong.') }), 8000);
      const unsub = r.onPeers((ch) => {
        const h = ch.peers.find((p) => !p.sameTab && p.presence?.k === PROTO && p.presence?.role === 'map' && p.presence?.code === c && p.presence?.snap);
        if (h) finish({ snap: h.presence.snap, m: int(h.presence.m), t: int(h.presence.t), name: nameOf(h) });
      });
    });
  }
  async function visitCode(raw) {
    const c = parseCode(raw);
    if (!c) return ui.codeMsg(t('岛屿码是 6 位字母和数字，比如 K7Q 2MX', 'An island code is 6 letters and digits, like K7Q 2MX'));
    if (c === code) return ui.codeMsg(visit ? t('那是你自己的草原——点「回家」就到了', 'That’s your own meadow. Press “Go home” to get there.') : t('这就是你的草原呀', 'This is your meadow.'));
    if (visit && c === visit.code) return ui.codeMsg(t('你已经在这座岛上了', 'You’re already on this island.'));
    ui.codeMsg(t('正在寻找这座岛…', 'Looking for the island…'), true);
    const d = await fetchIsland(c);
    if (d.err) return ui.codeMsg(d.err);
    ui.codeMsg(t(`找到了 ${d.name} 的草原，出发！`, `Found ${d.name}’s meadow. Off you go!`), true);
    goVisit({ code: c, name: d.name, snap: d.snap, m: d.m, t: d.t, sp });
  }
  ui.onCode = visitCode;
  ui.onVisit = (d) => visitCode(d.code);

  // ================= 在家：开门迎客 =================
  if (!visit) {
    // 大厅名片：很小，只在内容变了时发，最多 6 秒一次
    let lastCard = '';
    publishLobby = (force) => {
      const card = open
        ? { k: PROTO, mode: 'home', open: true, code, sp, nick, m: Math.floor(game.S.total), n: game.S.items.length, h: herd.size, g: others.size }
        : { k: PROTO, mode: 'home', open: false, nick };
      // 功德只按三位有效数字比较，避免每秒都在变
      const key = JSON.stringify({ ...card, m: card.m ? +card.m.toPrecision(3) : 0 });
      if (key === lastCard && !force) return;
      lastCard = key;
      meter.up += bytes(card);
      meter.upN++;
      room.presence(card).catch(() => {});
    };
    publishLobby(true);
    setInterval(publishLobby, RATE.lobby * 1000);
    try {
      const [live, map] = await Promise.all([room.join(liveName(code)), room.join(mapName(code))]);
      const send = sender(live, meter);
      sendLive = send;
      const liveTick = () => send({ m: Math.floor(game.S.total), t: Math.round(world.tod.t * 1000) });
      send({ k: PROTO, role: 'host', code, nick, kn: game.S.taps, en: 0, e: null, av: avState() }, true);
      liveTick();
      setInterval(liveTick, RATE.hostLive * 1000);
      pushAv = (now) => send({ av: avState() }, now);
      game.hooks.onTap = () => {
        onTapLocal();
        send({ kn: game.S.taps });
      };
      live.onPeers((c) => handleLive(c, true));
      // 岛图：只在岛上的东西变了时才发
      let lastSnap = '';
      const pushMap = () => {
        const snap = packIsland(game.serialize());
        const s = JSON.stringify(snap);
        if (s === lastSnap) return;
        lastSnap = s;
        const body = { k: PROTO, role: 'map', code, nick, snap, m: Math.floor(game.S.total), t: Math.round(world.tod.t * 1000) };
        meter.up += bytes(body);
        meter.upN++;
        map.presence(body).catch(() => {});
      };
      pushMap();
      setInterval(pushMap, RATE.map * 1000);
      api.live = live;
      api.map = map;
    } catch (e) {
      console.warn('isle rooms', e);
    }
  }

  // ================= 做客 =================
  if (visit) {
    room.presence({ k: PROTO, mode: 'visit', nick }).catch(() => {});
    try {
      const [live, map] = await Promise.all([room.join(liveName(visit.code)), room.join(mapName(visit.code))]);
      const send = sender(live, meter);
      sendLive = send;
      pushAv = (now) => send({ av: avState() }, now);
      send({ k: PROTO, role: 'guest', nick, kn: 0, pt: 0, en: 0, e: null, av: avState() }, true);
      game.hooks.onTap = () => {
        onTapLocal();
        send({ kn: me.knocks });
      };
      game.hooks.onPet = () => {
        me.pets++;
        send({ pt: me.pets });
      };
      live.onPeers((c) => handleLive(c, false));
      // 岛主新建了东西：岛图房间里的快照对象换了才解析
      let lastMap = null;
      map.onPeers((c) => {
        countDown(c);
        const h = c.peers.find((p) => !p.sameTab && p.presence?.role === 'map' && p.presence?.code === visit.code);
        if (!h || h.presence === lastMap) return;
        lastMap = h.presence;
        game.syncItems(unpackIsland(h.presence.snap).items);
      });
      api.live = live;
      api.map = map;
    } catch (e) {
      console.warn('isle rooms', e);
    }
  }

  // ================= 大厅：看看谁开着门 =================
  let listT = 0;
  room.onPeers((c) => {
    countDown(c);
    clearTimeout(listT);
    listT = setTimeout(() => {
      const isles = new Map();
      for (const p of room.peers()) {
        const pr = p.presence || {};
        if (p.sameTab || pr.k !== PROTO || pr.mode !== 'home' || !pr.open) continue;
        const c2 = parseCode(pr.code);
        if (!c2 || c2 === code) continue;
        const prev = isles.get(c2);
        if (!prev || p.updatedAt > prev.updatedAt) isles.set(c2, p);
      }
      ui.setIsles([...isles.values()].map((p) => ({ code: parseCode(p.presence.code), name: nameOf(p), merit: int(p.presence.m), n: int(p.presence.n), h: int(p.presence.h), g: int(p.presence.g), here: visit?.code === parseCode(p.presence.code) })));
    }, 250);
  });
  ui.ready(room.mock ? 'mock' : room.p2p ? 'p2p' : '', open);
  return api;
}

// ---------- 界面 ----------
function buildUi(visit, code) {
  const fmt = (n) =>
    t(
      n >= 1e8 ? (n / 1e8).toFixed(2) + '亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + '万' : String(Math.floor(n)),
      n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : String(Math.floor(n)),
    );
  const ui = { onVisit: null, onHome: null, onSpecies: null, onEmote: null, onEmbody: null, onCode: null, onOpen: null };
  const nav = $('nav');
  const btn = document.createElement('button');
  btn.id = 'btn-net';
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.setAttribute('aria-label', t('邻岛', 'Neighbours'));
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 15.5c2-1.6 4.5-1.6 6.5 0"/><path d="M15 17.5c2-1.6 4.5-1.6 6.5 0"/><path d="M5.7 15V9.5"/><path d="M3.6 10.6c.6-1.8 3.6-1.8 4.2 0"/><path d="M18.2 17V11"/><path d="M16.1 12.1c.6-1.8 3.6-1.8 4.2 0"/><path d="M9.5 6.5h5"/><path d="M12.8 5l1.7 1.5L12.8 8"/></svg><span>${t('邻岛', 'Neighbours')}</span><b id="net-count" hidden>0</b>`;
  nav.insertBefore(btn, $('btn-sound'));
  // 化身开关（在家时）
  const ava = document.createElement('button');
  ava.id = 'btn-avatar';
  ava.type = 'button';
  ava.className = 'icon-btn';
  ava.setAttribute('aria-pressed', 'false');
  ava.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="13.5" rx="7" ry="5.2"/><circle cx="7.6" cy="9.4" r="2.2"/><circle cx="12" cy="8.2" r="2.4"/><circle cx="16.4" cy="9.4" r="2.2"/><path d="M9 18.6v2M15 18.6v2"/></svg><span>${t('化身', 'Avatar')}</span>`;
  ava.setAttribute('aria-label', t('化作小生灵，下草原走走', 'Become a spirit animal and walk the meadow'));
  if (!visit) nav.insertBefore(ava, $('btn-sound'));
  ava.addEventListener('click', () => ui.onEmbody?.());

  const panel = $('net');
  const list = $('net-list');
  const spWrap = $('net-species');
  SP.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip glass sp';
    b.dataset.sp = s;
    b.innerHTML = `<i style="background:${SP_DOT[s]}"></i>${ANIMALS[s].name}`;
    b.addEventListener('click', () => {
      ui.setSpecies(s);
      ui.onSpecies?.(s);
    });
    spWrap.appendChild(b);
  });
  ui.setSpecies = (s) => spWrap.querySelectorAll('.sp').forEach((b) => b.classList.toggle('on', b.dataset.sp === s));

  // 我的岛屿码
  $('my-code').textContent = fmtCode(code);
  const copyBtn = $('btn-copy-code');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(fmtCode(code));
      copyBtn.textContent = t('已复制', 'Copied');
    } catch (e) {
      copyBtn.textContent = t('请手动抄下', 'Copy it by hand');
    }
    setTimeout(() => (copyBtn.textContent = t('复制', 'Copy')), 1600);
  });
  const openBox = $('isle-open');
  openBox.addEventListener('change', () => ui.onOpen?.(openBox.checked));
  // 输入别人的码
  const inp = $('code-input');
  inp.addEventListener('input', () => {
    const c = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const shown = c.length > 3 ? c.slice(0, 3) + ' ' + c.slice(3) : c;
    if (inp.value !== shown) inp.value = shown;
    $('btn-code-go').disabled = c.length !== 6;
  });
  $('code-form').addEventListener('submit', (e) => {
    e.preventDefault();
    ui.onCode?.(inp.value);
  });
  const msg = $('code-msg');
  ui.codeMsg = (s, ok) => {
    msg.textContent = s;
    msg.classList.toggle('ok', !!ok);
  };

  const toggle = (show) => {
    panel.hidden = show === undefined ? !panel.hidden : !show;
    if (!panel.hidden) setTimeout(() => inp.focus({ preventScroll: true }), 60);
  };
  btn.addEventListener('click', () => toggle());
  $('net-close').addEventListener('click', () => toggle(false));
  addEventListener('keydown', (e) => e.key === 'Escape' && toggle(false));
  let offline = false;
  ui.setOffline = () => {
    offline = true;
    $('net-state').textContent = t('现在连不上联机服务，先单机玩：草原照常运转，也可以化身下去走走。', 'Multiplayer isn’t available right now, so you’re playing solo: the meadow runs as usual, and you can still walk it as an avatar.');
    list.innerHTML = '';
    $('code-form').hidden = true;
  };
  ui.ready = (m, open) => {
    openBox.checked = open;
    if (!offline) $('net-state').textContent = m === 'mock' ? t('本地联调模式（同一浏览器的其他标签页）', 'Local test mode (other tabs in this browser)') : m === 'p2p' ? t('点对点联机：把岛屿码发给朋友，就能互相拜访。', 'Peer-to-peer: send your island code to a friend and visit each other.') : '';
  };
  ui.setLink = (ok) => {
    document.documentElement.classList.toggle('net-down', !ok);
    $('link-dot').title = ok ? t('已连接', 'Connected') : t('正在重新连接…', 'Reconnecting…');
  };
  ui.setIsles = (isles) => {
    const cnt = $('net-count');
    cnt.hidden = !isles.length;
    cnt.textContent = isles.length;
    list.innerHTML = '';
    if (!isles.length) {
      const e = document.createElement('p');
      e.className = 'net-empty';
      e.textContent = t('此刻没有公开的草原在线。把你的岛屿码发给朋友，或者问他们要码。', 'No open meadows online right now. Send your island code to a friend, or ask for theirs.');
      list.appendChild(e);
      return;
    }
    isles.sort((a, b) => b.merit - a.merit).forEach((d) => {
      const row = document.createElement('div');
      row.className = 'net-row';
      const info = document.createElement('div');
      const nm = document.createElement('b');
      nm.textContent = t(d.name + ' 的草原', d.name + '’s meadow');
      const meta = document.createElement('small');
      meta.textContent = t(
        `${fmtCode(d.code)} · 功德 ${fmt(d.merit)} · 草木 ${d.n} · 生灵 ${d.h}${d.g ? ` · 来客 ${d.g}` : ''}`,
        `${fmtCode(d.code)} · Merit ${fmt(d.merit)} · Plants ${d.n} · Animals ${d.h}${d.g ? ` · Visitors ${d.g}` : ''}`,
      );
      info.append(nm, meta);
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'net-go';
      go.textContent = d.here ? t('你在这里', 'You’re here') : t('去拜访', 'Visit');
      go.disabled = d.here;
      go.addEventListener('click', () => {
        go.disabled = true;
        go.textContent = t('出发…', 'Going…');
        ui.onVisit?.(d);
      });
      row.append(info, go);
      list.appendChild(row);
    });
  };
  ui.setGuests = (n) => {
    const pill = $('net-guests');
    if (!pill) return;
    pill.hidden = !n || !!visit;
    pill.querySelector('b').textContent = n;
  };
  // 底栏：做客时 / 在家化身时
  const bar = $('visit-bar');
  EMOTES.forEach((e, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emo';
    b.textContent = e;
    b.title = t(`表情（按 ${i + 1}）`, `Emote (press ${i + 1})`);
    b.setAttribute('aria-label', t('表情 ' + e, 'Emote ' + e));
    b.addEventListener('click', () => ui.onEmote?.(e));
    $('visit-emotes').appendChild(b);
  });
  if (visit) {
    document.documentElement.classList.add('visiting');
    bar.hidden = false;
    $('visit-host').textContent = visit.name || t('邻居', 'Neighbour');
    $('visit-code').textContent = fmtCode(visit.code);
    $('btn-home').addEventListener('click', () => ui.onHome?.());
  } else {
    $('btn-home').textContent = t('收起化身', 'Leave avatar');
    $('btn-home').addEventListener('click', () => ui.onEmbody?.());
  }
  ui.setEmbodied = (on, s) => {
    $('visit-me').textContent = ANIMALS[s].name;
    ava.classList.toggle('on', on);
    ava.setAttribute('aria-pressed', String(on));
    document.documentElement.classList.toggle('embodied', on);
    if (!visit) {
      bar.hidden = !on;
      $('visit-where').textContent = t('在自己的草原上', 'On your own meadow');
    }
  };
  ui.setHost = (nm) => {
    if (!visit) return;
    $('visit-host').textContent = nm || visit.name || t('邻居', 'Neighbour');
    $('visit-away').hidden = !!nm;
  };
  return ui;
}
