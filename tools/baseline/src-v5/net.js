// 联机：别的玩家化作小动物，来你的草原做客
// ─ 大厅（room 本身）：每个在家的玩家把自己草原的压缩快照放在 presence 里，大家互相看得到
// ─ 岛屋（join('isle-<id>')）：岛主和来客在这里同步位置、敲木鱼次数、表情
// 全部走 presence（不用 emit），所以只读权限的观众也能来做客；什么都不落盘
import * as THREE from 'three';
import { world, onUpdate, emote, rand } from './core.js';
import { H } from './world.js';
import { ANIMALS, Animal, Herd } from './animals.js';
import { ITEMS } from './items.js';

const IDS = ITEMS.map((i) => i.id);
const SP = ['sheep', 'cow', 'chick', 'rabbit', 'deer'];
const SP_DOT = { sheep: '#eb5635', cow: '#78ccea', chick: '#f3b292', rabbit: '#6e7df7', deer: '#a15df6' };
const VISIT_KEY = 'muyu-visit';
const ISLE_KEY = 'muyu-isle-id';
const AVATAR_KEY = 'muyu-avatar';
const EMOTES = ['♡', '♪', '善'];
const $ = (id) => document.getElementById(id);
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

// ---------- 快照压缩（presence 上限 4 KiB） ----------
export function packIsland(save, max = 3000) {
  const i = [];
  for (const r of save.items) {
    const t = IDS.indexOf(r.id);
    if (t < 0) continue;
    i.push(t, Math.round(r.x * 10), Math.round(r.z * 10), Math.round(r.ry * 10));
    if (i.length * 4.5 > max) break; // 粗估：每个数字约 4.5 字节
  }
  return {
    i,
    a: save.animals.map((t) => SP.indexOf(t)).filter((k) => k >= 0),
    c: save.flags?.muyuColor ?? null,
    r: save.flags?.ribbons ?? null,
    t: Math.round((save.tod ?? 0.2) * 1000),
    m: Math.floor(save.total ?? 0),
  };
}
export function unpackIsland(p) {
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
  return { v: 1, merit: +p?.m || 0, total: +p?.m || 0, taps: 0, guest: 0, prevAt: 0, nextAt: 1e12, items, animals, flags, tod: (+p?.t || 200) / 1000, last: Date.now() };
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
    if (!d?.isle || !d.snap) return null;
    return { isle: String(d.isle), name: String(d.name || ''), sp: SP.includes(d.sp) ? d.sp : 'sheep', island: unpackIsland(d.snap) };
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

function islandId() {
  // 本地联调：同源标签页共用 localStorage，用 ?mock&isle=xxx 给第二个标签页一个独立的岛
  const forced = /[?&#]mock\b/.test(location.href) && location.href.match(/[?&#]isle=([a-z0-9]{6,12})/);
  if (forced) return forced[1];
  let id = store.get(ISLE_KEY);
  if (!id || !/^[a-z0-9]{6,12}$/.test(id)) {
    id = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
    store.set(ISLE_KEY, id);
  }
  return id;
}

// ---------- 本地联调用的假 room（?mock）：同源多个标签页之间用 BroadcastChannel 互通 ----------
function mockRoom() {
  if (typeof BroadcastChannel === 'undefined') return null;
  const me = Math.random().toString(36).slice(2, 10);
  const ch = new BroadcastChannel('mm-mock-room');
  const rooms = new Map();
  const mk = (name) => {
    const st = { name, mine: {}, others: new Map(), subs: new Set(), snap: [] };
    const rebuild = () => {
      const now = Date.now();
      st.snap = Object.freeze([
        { peer: me, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze({ ...st.mine }), updatedAt: now },
        ...[...st.others.values()].map((o) => ({ peer: o.peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.t })),
      ]);
    };
    const notify = (joined = [], left = []) => {
      rebuild();
      st.subs.forEach((f) => f({ peers: st.snap, joined, left, updated: [] }));
    };
    const beat = () => ch.postMessage({ type: 'p', room: name, peer: me, presence: st.mine });
    st.timer = setInterval(() => {
      beat();
      const now = Date.now();
      const gone = [...st.others.values()].filter((o) => now - o.seen > 3500);
      gone.forEach((o) => st.others.delete(o.peer));
      if (gone.length) notify([], gone);
    }, 900);
    const api = {
      name,
      presence: async (patch) => {
        for (const [k, v] of Object.entries(patch)) v === null ? delete st.mine[k] : (st.mine[k] = v);
        beat();
        notify();
      },
      peers: () => st.snap,
      onPeers: (fn) => {
        st.subs.add(fn);
        queueMicrotask(() => notify(st.snap, []));
        return () => st.subs.delete(fn);
      },
      on: () => () => {},
      emit: async () => {},
      connected: () => true,
      onConnection: (fn) => (queueMicrotask(() => fn(true)), () => {}),
      leave: async () => {
        clearInterval(st.timer);
        ch.postMessage({ type: 'bye', room: name, peer: me });
        rooms.delete(name);
      },
      _st: st,
    };
    rooms.set(name, api);
    rebuild();
    return api;
  };
  ch.onmessage = (ev) => {
    const m = ev.data;
    const r = rooms.get(m.room);
    if (!r || m.peer === me) return;
    const st = r._st;
    if (m.type === 'bye') {
      if (st.others.delete(m.peer)) {
        st.subs.forEach((f) => f({ peers: (st.snap = st.snap.filter((p) => p.peer !== m.peer)), joined: [], left: [{ peer: m.peer }], updated: [] }));
      }
      return;
    }
    const prev = st.others.get(m.peer);
    const changed = !prev || JSON.stringify(prev.presence) !== JSON.stringify(m.presence);
    st.others.set(m.peer, { peer: m.peer, presence: Object.freeze(m.presence), seen: Date.now(), t: changed ? Date.now() : prev.t });
    if (changed) {
      const now = Date.now();
      const snap = [st.snap[0], ...[...st.others.values()].map((o) => ({ peer: o.peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.t }))];
      st.snap = Object.freeze(snap);
      st.subs.forEach((f) => f({ peers: st.snap, joined: prev ? [] : [m.peer], left: [], updated: prev ? [m.peer] : [] }));
    }
  };
  addEventListener('beforeunload', () => rooms.forEach((r) => ch.postMessage({ type: 'bye', room: r.name, peer: me })));
  const lobby = mk('lobby');
  return Object.assign(lobby, { join: async (name) => rooms.get(name) ?? mk(name), mock: true });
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
      if (cache.has(peer.by)) return cache.get(peer.by) || nick || '一位旅人';
      wanted.add(peer.by);
      if (!timer) timer = setTimeout(flush, 30);
    }
    return nick || '一位旅人';
  };
}

// ---------- 主体 ----------
export async function initNet({ game, herd, muyu, scene, camera, renderer, controls, visit }) {
  const isle = islandId();
  let sp = SP.includes(store.get(AVATAR_KEY)) ? store.get(AVATAR_KEY) : 'sheep';
  const mock = /[?&#]mock\b/.test(location.href);
  const ui = buildUi(visit);

  let room = null, user = null;
  try {
    if (window.claude?.use) {
      [room, user] = await Promise.all([window.claude.use('room'), window.claude.use('user').catch(() => null)]);
    }
  } catch (e) {
    room = null;
  }
  if (!room && mock) room = mockRoom();
  if (!room) {
    ui.setOffline();
    return { moveTo: () => {} };
  }
  const nameOf = namer(user);
  const nick = '旅人·' + isle.slice(0, 3).toUpperCase();

  // 化身们
  const me = { a: null, label: null, knocks: 0, pets: 0, emoN: 0, e: null, hostK: null };
  const avatars = new Herd(scene);
  const others = new Map(); // peer -> { a, label, knocks, pets, emoN, sp }
  const labels = $('net-labels');
  const tmp = new THREE.Vector3();
  function spawnAvatar(type, x, z) {
    const a = new Animal(avatars, type, x, z, true);
    a.state = 'arrive';
    a.puppetAfter = true;
    avatars.list.push(a);
    return a;
  }
  // arrive 结束后转为 puppet
  onUpdate(() => {
    for (const a of avatars.list) if (a.puppetAfter && a.state === 'idle') {
      a.state = 'puppet';
      a.puppetAfter = false;
    }
  });
  function dropAvatar(rec) {
    avatars.remove(rec.a);
    rec.label?.remove();
  }
  function label(text, me) {
    const el = document.createElement('div');
    el.className = 'net-tag' + (me ? ' me' : '');
    el.textContent = text;
    labels.appendChild(el);
    return el;
  }
  // 名牌跟着化身走
  onUpdate(() => {
    const r = renderer.domElement.getBoundingClientRect();
    const place = (a, el) => {
      if (!a || !el) return;
      a.inner.getWorldPosition(tmp);
      tmp.y += (a.parts.bodyY ?? 0.5) + a.cfg.r + 0.55;
      tmp.project(camera);
      const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      el.style.opacity = vis ? '1' : '0';
      el.style.transform = `translate(${r.left + (tmp.x * 0.5 + 0.5) * r.width}px, ${r.top + (-tmp.y * 0.5 + 0.5) * r.height}px) translate(-50%, -100%)`;
    };
    for (const o of others.values()) place(o.a, o.label);
    if (me.a) place(me.a, me.label);
  });

  // ================= 在家：开放自己的草原 =================
  let isleRoom = null;
  const sanitizeInt = (v) => (Number.isFinite(+v) ? Math.max(0, Math.floor(+v)) : 0);

  function handleGuests(peers, hostMode) {
    const seen = new Set();
    for (const p of peers) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const pr = p.presence || {};
      if (pr.role !== 'guest' || !SP.includes(pr.sp)) continue;
      seen.add(p.peer);
      let o = others.get(p.peer);
      const x = Math.max(-11, Math.min(11, +pr.x || 0)), z = Math.max(-11, Math.min(11, +pr.z || 0));
      const nm = nameOf(p);
      if (!o || o.sp !== pr.sp) {
        if (o) dropAvatar(o);
        o = { a: spawnAvatar(pr.sp, x, z), label: label(nm), knocks: sanitizeInt(pr.k), pets: sanitizeInt(pr.pt), emoN: sanitizeInt(pr.en), sp: pr.sp, name: nm };
        others.set(p.peer, o);
        if (hostMode) {
          game.toast(`${nm}化作${ANIMALS[pr.sp].name}，来你的草原做客了`);
          world.sfx('chime');
        }
      }
      if (o.label.textContent !== nm) o.label.textContent = o.name = nm;
      o.a.target = new THREE.Vector3(x, 0, z);
      if (Number.isFinite(+pr.f)) o.a.faceTo = +pr.f;
      // 敲木鱼：计数是绝对值，只认增量；单次最多算 20，防止有人乱发
      const k = sanitizeInt(pr.k);
      if (k > o.knocks) {
        const d = Math.min(20, k - o.knocks);
        game.remoteKnock(d, nm);
      }
      o.knocks = k;
      const pt = sanitizeInt(pr.pt);
      if (pt > o.pets && hostMode) game.remoteGift(Math.min(10, pt - o.pets) * 2, nm);
      o.pets = pt;
      const en = sanitizeInt(pr.en);
      if (en > o.emoN && EMOTES.includes(pr.e)) emote(o.a.parts.head, pr.e, { h: 0.55, size: 0.6 });
      o.emoN = en;
    }
    for (const [peer, o] of others) {
      if (seen.has(peer)) continue;
      dropAvatar(o);
      others.delete(peer);
      if (hostMode) game.toast(`${o.name}回自己的草原去了`);
    }
    ui.setGuests(others.size);
  }

  if (!visit) {
    // 大厅里挂出自己的草原
    let lastPack = '';
    const publishLobby = () => {
      const snap = packIsland(game.serialize());
      const body = { k: 'mm', isle, mode: 'home', sp, nick, n: game.S.items.length, h: herd.size, g: others.size, snap };
      let s = JSON.stringify(body);
      // presence 上限 4 KiB：超了就从后往前丢建筑
      while (new TextEncoder().encode(s).length > 3800 && snap.i.length) {
        snap.i.length -= 4;
        s = JSON.stringify(body);
      }
      if (s === lastPack) return;
      lastPack = s;
      room.presence(body).catch(() => {});
    };
    publishLobby();
    setInterval(publishLobby, 3000);
    try {
      isleRoom = await room.join('isle-' + isle);
      let lastK = 0;
      const pushHost = () => isleRoom.presence({ role: 'host', isle, nick, k: game.S.taps, m: Math.floor(game.S.total), t: Math.round(world.tod.t * 1000), snap: packIsland(game.serialize(), 2400) }).catch(() => {});
      pushHost();
      setInterval(pushHost, 2500);
      game.hooks.onTap = () => {
        if (game.S.taps - lastK >= 1) {
          lastK = game.S.taps;
          isleRoom.presence({ k: game.S.taps }).catch(() => {});
        }
      };
      isleRoom.onPeers((c) => handleGuests(c.peers, true), () => ui.setGuests(0));
    } catch (e) {
      isleRoom = null;
    }
  }

  // ================= 做客 =================
  let hostSeen = false;
  if (visit) {
    room.presence({ k: 'mm', isle, mode: 'visit', at: visit.isle, sp, nick }).catch(() => {});
    try {
      isleRoom = await room.join('isle-' + visit.isle);
    } catch (e) {
      isleRoom = null;
    }
    // 自己的化身从石板路尽头走上来
    const sx = (rand() - 0.5) * 2, sz = 7.6;
    me.a = spawnAvatar(visit.sp, sx, sz);
    me.label = label('你', true);
    me.a.target = new THREE.Vector3(sx * 0.4, 0, 4.4);
    const pushMe = () => {
      if (!isleRoom || !me.a) return;
      isleRoom.presence({ role: 'guest', sp: visit.sp, nick, x: +me.a.pos.x.toFixed(2), z: +me.a.pos.z.toFixed(2), f: +me.a.yaw.toFixed(2), k: me.knocks, pt: me.pets, e: me.e ?? null, en: me.emoN }).catch(() => {});
    };
    let pushT = 0;
    onUpdate((dt) => {
      pushT -= dt;
      if (pushT <= 0) {
        pushT = 0.1;
        pushMe();
      }
      // 镜头轻轻跟着自己
      if (me.a && controls) {
        const t = controls.target;
        t.x += (me.a.pos.x * 0.6 - t.x) * Math.min(1, dt * 1.5);
        t.z += (me.a.pos.z * 0.6 + 0.6 - t.z) * Math.min(1, dt * 1.5);
      }
    });
    game.hooks.onTap = () => {
      me.knocks++;
      // 化身转向木鱼、蹦一下
      if (me.a) {
        me.a.faceTo = Math.atan2(-me.a.pos.x, -me.a.pos.z);
        me.a.react = 0.6;
        me.a.reactT = 0.6;
      }
      pushMe();
    };
    game.hooks.onPet = () => {
      me.pets++;
      pushMe();
    };
    ui.onEmote = (e) => {
      me.e = e;
      me.emoN++;
      if (me.a) emote(me.a.parts.head, e, { h: 0.55, size: 0.6 });
      pushMe();
    };
    if (isleRoom) {
      isleRoom.onPeers((c) => {
        const host = c.peers.find((p) => p.presence?.role === 'host' && p.presence?.isle === visit.isle);
        if (host) {
          hostSeen = true;
          const pr = host.presence;
          const nm = nameOf(host);
          ui.setHost(nm);
          game.setMerit(+pr.m);
          if (Number.isFinite(+pr.t) && Math.abs(world.tod.t - pr.t / 1000) > 0.02) world.tod.t = (pr.t / 1000) % 1;
          if (pr.snap) game.syncItems(unpackIsland(pr.snap).items);
          const k = sanitizeInt(pr.k);
          if (me.hostK != null && k > me.hostK) game.remoteKnock(Math.min(20, k - me.hostK), '岛主');
          me.hostK = k;
        } else if (hostSeen) {
          hostSeen = false;
          ui.setHost(null);
          game.toast('岛主暂时离开了，草原还在');
        }
        handleGuests(c.peers, false);
      });
    }
    pushMe();
  }

  // ================= 大厅：看看谁在线 =================
  room.onPeers((c) => {
    const isles = new Map();
    for (const p of c.peers) {
      const pr = p.presence || {};
      if (pr.k !== 'mm' || pr.mode !== 'home' || typeof pr.isle !== 'string' || pr.isle === isle || !pr.snap) continue;
      const prev = isles.get(pr.isle);
      if (!prev || p.updatedAt > prev.updatedAt) isles.set(pr.isle, p);
    }
    ui.setIsles(
      [...isles.values()].map((p) => ({
        isle: p.presence.isle,
        name: nameOf(p),
        merit: sanitizeInt(p.presence.snap?.m),
        n: sanitizeInt(p.presence.n),
        h: sanitizeInt(p.presence.h),
        g: sanitizeInt(p.presence.g),
        snap: p.presence.snap,
        here: visit?.isle === p.presence.isle,
      }))
    );
  });
  ui.onVisit = (d) => goVisit({ isle: d.isle, name: d.name, snap: d.snap, sp });
  ui.onHome = goHome;
  ui.onSpecies = (s) => {
    sp = s;
    store.set(AVATAR_KEY, s);
  };
  ui.setSpecies(sp);
  ui.ready(room.mock);

  return {
    moveTo(p) {
      if (!visit || !me.a || !p) return;
      me.a.target = new THREE.Vector3(p.x, 0, p.z);
      me.a.faceTo = null;
      game.hint('');
    },
  };
}

// ---------- 界面 ----------
function buildUi(visit) {
  const fmt = (n) => (n >= 1e8 ? (n / 1e8).toFixed(2) + '亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + '万' : String(Math.floor(n)));
  const ui = { onVisit: null, onHome: null, onSpecies: null, onEmote: null };
  const nav = $('nav');
  const btn = document.createElement('button');
  btn.id = 'btn-net';
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.setAttribute('aria-label', '邻岛');
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 15.5c2-1.6 4.5-1.6 6.5 0"/><path d="M15 17.5c2-1.6 4.5-1.6 6.5 0"/><path d="M5.7 15V9.5"/><path d="M3.6 10.6c.6-1.8 3.6-1.8 4.2 0"/><path d="M18.2 17V11"/><path d="M16.1 12.1c.6-1.8 3.6-1.8 4.2 0"/><path d="M9.5 6.5h5"/><path d="M12.8 5l1.7 1.5L12.8 8"/></svg><span>邻岛</span><b id="net-count" hidden>0</b>`;
  nav.insertBefore(btn, $('btn-sound'));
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
  btn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
  });
  $('net-close').addEventListener('click', () => (panel.hidden = true));
  addEventListener('keydown', (e) => e.key === 'Escape' && (panel.hidden = true));
  let offline = false, mockMode = false;
  ui.setOffline = () => {
    offline = true;
    $('net-state').textContent = '联机需要在 claude.ai 上打开这个页面。现在是单机模式，你的草原照常运转。';
    list.innerHTML = '';
  };
  ui.ready = (m) => {
    mockMode = m;
    if (!offline) $('net-state').textContent = m ? '本地联调模式（同一浏览器的其他标签页）' : '';
  };
  let lastIsles = [];
  ui.setIsles = (isles) => {
    lastIsles = isles;
    const cnt = $('net-count');
    cnt.hidden = !isles.length;
    cnt.textContent = isles.length;
    list.innerHTML = '';
    if (!isles.length) {
      const e = document.createElement('p');
      e.className = 'net-empty';
      e.textContent = '此刻没有别的草原在线。把这个页面分享给朋友：他们一打开，就会出现在这里。';
      list.appendChild(e);
      return;
    }
    isles.sort((a, b) => b.merit - a.merit).forEach((d) => {
      const row = document.createElement('div');
      row.className = 'net-row';
      const info = document.createElement('div');
      const nm = document.createElement('b');
      nm.textContent = d.name + ' 的草原';
      const meta = document.createElement('small');
      meta.textContent = `功德 ${fmt(d.merit)} · 草木 ${d.n} · 生灵 ${d.h}${d.g ? ` · 来客 ${d.g}` : ''}`;
      info.append(nm, meta);
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'net-go';
      go.textContent = d.here ? '你在这里' : '去拜访';
      go.disabled = d.here;
      go.addEventListener('click', () => ui.onVisit?.(d));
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
  // 做客时的底栏
  if (visit) {
    document.documentElement.classList.add('visiting');
    const bar = $('visit-bar');
    bar.hidden = false;
    $('visit-host').textContent = visit.name || '邻居';
    $('visit-me').textContent = ANIMALS[visit.sp].name;
    EMOTES.forEach((e) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emo';
      b.textContent = e;
      b.setAttribute('aria-label', '表情 ' + e);
      b.addEventListener('click', () => ui.onEmote?.(e));
      $('visit-emotes').appendChild(b);
    });
    $('btn-home').addEventListener('click', () => ui.onHome?.());
  }
  ui.setHost = (nm) => {
    if (!visit) return;
    $('visit-host').textContent = nm || visit.name || '邻居';
    $('visit-away').hidden = !!nm;
  };
  return ui;
}
