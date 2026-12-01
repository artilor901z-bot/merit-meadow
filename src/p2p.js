// 点对点联机（GitHub Pages 版）：用 PeerJS（WebRTC）模拟 claude.ai 的 room 接口
// ─ 每个房间（大厅 / isle-<code> / isle-<code>.map）有一个「枢纽」：PeerJS 上叫 merit-meadow-v6-<房间名> 的那个 peer
// ─ 进房间：先连枢纽；没人当枢纽（peer-unavailable）就自己注册这个名字当枢纽；抢名字失败就再去连
// ─ 枢纽转发每个人的 presence（整包、只在变化时），成员只和枢纽连。枢纽离开后，成员随机等一会儿重新选
// ─ 岛主一般最先进自己的岛屋，所以岛主通常就是自己岛的枢纽
// PeerJS 的公共信令服务器只负责牵线（交换连接信息），游戏数据在浏览器之间直接传
const LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const PREFIX = 'merit-meadow-v6-';
const MAX = 4096;

function loadLib() {
  if (window.Peer) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
}
const json = (o) => {
  try {
    return JSON.stringify(o);
  } catch (e) {
    return '';
  }
};

export async function p2pRoom() {
  try {
    await loadLib();
  } catch (e) {
    return null;
  }
  const me = new window.Peer({ debug: 0 });
  const ok = await new Promise((res) => {
    const tm = setTimeout(() => res(false), 10000);
    me.on('open', () => {
      clearTimeout(tm);
      res(true);
    });
    me.on('error', () => {
      if (!me.open) {
        clearTimeout(tm);
        res(false);
      }
    });
  });
  if (!ok) {
    try {
      me.destroy();
    } catch (e) {}
    return null;
  }
  const myId = me.id;
  const rooms = new Map();
  me.on('error', (e) => {
    if (e.type === 'peer-unavailable') {
      const id = String(e.message).match(/peer\s+(\S+)/i)?.[1];
      for (const r of rooms.values()) if (r._st.hubId === id) r._st.hubMissing();
    }
  });
  me.on('disconnected', () =>
    setTimeout(() => {
      try {
        if (!me.destroyed) me.reconnect();
      } catch (e) {}
    }, 1000)
  );
  addEventListener('beforeunload', () => {
    rooms.forEach((r) => r.leave());
    try {
      me.destroy();
    } catch (e) {}
  });

  function mk(name, opts = {}) {
    const st = {
      hubId: PREFIX + name.replace(/[^a-z0-9-]/gi, '-'),
      mine: {},
      mineFrozen: Object.freeze({}),
      others: new Map(), // id -> { presence, json, t }
      subs: new Set(),
      connSubs: new Set(),
      snap: [],
      conn: null,
      hub: null,
      isHub: false,
      members: new Map(), // 当枢纽时：id -> conn
      connected: false,
      left: false,
      retryT: 0,
      openT: 0,
      batch: null,
    };
    const peerOf = (id, o) => ({ peer: id, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.t });
    const rebuild = () => {
      st.snap = Object.freeze([
        { peer: myId, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: st.mineFrozen, updatedAt: Date.now() },
        ...[...st.others.entries()].map(([id, o]) => peerOf(id, o)),
      ]);
    };
    // 一个微任务里的变化合成一次 onPeers
    const notify = (kind, id) => {
      if (!st.batch) {
        st.batch = { joined: new Set(), left: new Set(), updated: new Set() };
        queueMicrotask(() => {
          const b = st.batch;
          st.batch = null;
          rebuild();
          const pick = (ids) => [...ids].map((i) => st.snap.find((p) => p.peer === i) ?? { peer: i }).filter(Boolean);
          const change = { peers: st.snap, joined: pick(b.joined), left: [...b.left].map((i) => ({ peer: i })), updated: pick(b.updated) };
          st.subs.forEach((f) => f(change));
        });
      }
      if (kind) st.batch[kind].add(id);
    };
    const setConnected = (v) => {
      if (st.connected === v) return;
      st.connected = v;
      st.connSubs.forEach((f) => f(v));
    };
    // 收到某人的 presence：内容没变就保留原来的冻结对象（net.js 靠 === 判断要不要重算）
    const putOther = (id, p) => {
      if (id === myId || !p || typeof p !== 'object') return;
      const s = json(p);
      if (s.length > MAX) return;
      const prev = st.others.get(id);
      if (prev && prev.json === s) return;
      st.others.set(id, { presence: Object.freeze(p), json: s, t: Date.now() });
      notify(prev ? 'updated' : 'joined', id);
    };
    const dropOther = (id) => {
      if (st.others.delete(id)) notify('left', id);
    };
    const clearOthers = () => [...st.others.keys()].forEach(dropOther);
    const retry = (ms) => {
      clearTimeout(st.retryT);
      if (!st.left) st.retryT = setTimeout(connectHub, ms ?? 300 + Math.random() * 900);
    };

    // ---------- 成员：连枢纽 ----------
    function connectHub() {
      if (st.left || st.isHub || st.hub) return;
      const c = me.connect(st.hubId, { reliable: true, serialization: 'json' });
      st.conn = c;
      clearTimeout(st.openT);
      st.openT = setTimeout(() => {
        if (st.conn === c && !c.open) st.hubMissing();
      }, 7000);
      c.on('open', () => {
        clearTimeout(st.openT);
        setConnected(true);
        c.send({ t: 'hi', p: st.mine });
      });
      c.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 's' && m.peers && typeof m.peers === 'object') {
          const keep = new Set(Object.keys(m.peers));
          [...st.others.keys()].filter((id) => !keep.has(id)).forEach(dropOther);
          for (const [id, p] of Object.entries(m.peers)) putOther(id, p);
        } else if (m.t === 'u' && typeof m.id === 'string') putOther(m.id, m.p);
        else if (m.t === 'l' && typeof m.id === 'string') dropOther(m.id);
      });
      c.on('close', () => {
        if (st.conn !== c) return;
        st.conn = null;
        setConnected(false);
        clearOthers();
        retry();
      });
      c.on('error', () => {});
    }
    st.hubMissing = () => {
      const c = st.conn;
      st.conn = null;
      clearTimeout(st.openT);
      try {
        c?.close();
      } catch (e) {}
      if (opts.noHub) retry(1500);
      else becomeHub();
    };

    // ---------- 枢纽：注册房间名，转发大家的 presence ----------
    function becomeHub() {
      if (st.left || st.hub) return;
      const h = new window.Peer(st.hubId, { debug: 0 });
      st.hub = h;
      h.on('open', () => {
        st.isHub = true;
        setConnected(true);
      });
      h.on('error', (e) => {
        if (e.type === 'unavailable-id') {
          // 别人抢先当了枢纽：去连他
          try {
            h.destroy();
          } catch (err) {}
          st.hub = null;
          st.isHub = false;
          retry(200 + Math.random() * 400);
        }
      });
      h.on('disconnected', () => {
        try {
          if (!h.destroyed) h.reconnect();
        } catch (e) {}
      });
      h.on('connection', (c) => {
        c.on('data', (m) => {
          if (!m || typeof m !== 'object') return;
          if (m.t !== 'hi' && m.t !== 'p') return;
          if (m.t === 'hi') {
            st.members.set(c.peer, c);
            const peers = { [myId]: st.mine };
            for (const [id, o] of st.others) if (id !== c.peer) peers[id] = o.presence;
            c.send({ t: 's', peers });
          }
          putOther(c.peer, m.p);
          const p = st.others.get(c.peer)?.presence;
          if (p) for (const [id, mc] of st.members) if (id !== c.peer && mc.open) mc.send({ t: 'u', id: c.peer, p });
        });
        c.on('close', () => {
          if (st.members.get(c.peer) !== c) return;
          st.members.delete(c.peer);
          dropOther(c.peer);
          for (const mc of st.members.values()) if (mc.open) mc.send({ t: 'l', id: c.peer });
        });
        c.on('error', () => {});
      });
    }

    const api = {
      name,
      presence: async (patch) => {
        if (st.left) throw Object.assign(new Error('left'), { code: 'invalid_argument' });
        const next = { ...st.mine };
        for (const [k, v] of Object.entries(patch || {})) v === null ? delete next[k] : (next[k] = v);
        if (json(next).length > MAX) throw Object.assign(new Error('presence over 4 KiB'), { code: 'invalid_argument' });
        st.mine = next;
        st.mineFrozen = Object.freeze({ ...next });
        notify();
        if (st.isHub) {
          for (const mc of st.members.values()) if (mc.open) mc.send({ t: 'u', id: myId, p: st.mine });
        } else if (st.conn?.open) st.conn.send({ t: 'p', p: st.mine });
      },
      peers: () => st.snap,
      onPeers: (fn) => {
        st.subs.add(fn);
        queueMicrotask(() => fn({ peers: st.snap, joined: st.snap, left: [], updated: [] }));
        return () => st.subs.delete(fn);
      },
      on: () => () => {},
      emit: async () => {},
      connected: () => st.connected,
      onConnection: (fn) => {
        st.connSubs.add(fn);
        queueMicrotask(() => fn(st.connected));
        return () => st.connSubs.delete(fn);
      },
      leave: async () => {
        if (st.left) return;
        st.left = true;
        clearTimeout(st.retryT);
        clearTimeout(st.openT);
        try {
          st.conn?.close();
        } catch (e) {}
        try {
          st.hub?.destroy();
        } catch (e) {}
        st.subs.clear();
        st.connSubs.clear();
        rooms.delete(name);
      },
      _st: st,
    };
    rooms.set(name, api);
    rebuild();
    connectHub();
    return api;
  }

  const lobby = mk('lobby');
  return Object.assign(lobby, {
    join: async (name, opts) => {
      if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) throw Object.assign(new Error('bad room name'), { code: 'invalid_argument' });
      return rooms.get(name) ?? mk(name, opts);
    },
    p2p: true,
    myId,
  });
}
