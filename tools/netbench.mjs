// 联机前后对比：v5（dist/baseline-v5.html）vs v6（dist/index.html）
// 同一个场景：岛主 A 每秒敲 8 下木鱼，访客 B 在岛上按固定路线走 14 秒；网络注入 延迟±抖动（保序）。
// 量：① 每个客户端实际发出的字节（只算内容变了的 presence，keepalive 不算）
//     ② 访客处理网络消息占用的主线程时间
//     ③ 岛主屏幕上看到的访客 vs 访客真实位置：平均误差、视觉延迟（最佳时移）、卡顿帧占比
// 用法：python tools/serve.py 8765  然后  node tools/netbench.mjs [lagMs=120] [jitterMs=60] [out.json]
import { writeFileSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { MIDGAME } from './bench-lib.mjs';

const LAG = +(process.argv[2] ?? 120), JIT = +(process.argv[3] ?? 60);
const OUTF = process.argv[4];
const DUR = 14000;

const inject = (lag, jit) => `(() => {
  const st = window.__nb = { up: 0, upN: 0, handlerMs: 0, msgs: 0 };
  const lastUp = new Map();
  const BC = BroadcastChannel.prototype;
  const post = BC.postMessage;
  BC.postMessage = function (m) {
    if (m && m.type === 'p') {
      const s = JSON.stringify(m.presence);
      if (lastUp.get(m.room) !== s) { lastUp.set(m.room, s); st.up += new TextEncoder().encode(s).length; st.upN++; }
    }
    return post.call(this, m);
  };
  const desc = Object.getOwnPropertyDescriptor(BC, 'onmessage');
  let lastAt = 0;
  Object.defineProperty(BC, 'onmessage', {
    set(fn) {
      const self = this;
      desc.set.call(this, (ev) => {
        const run = () => { const t = performance.now(); fn.call(self, ev); st.handlerMs += performance.now() - t; st.msgs++; };
        if (!${lag}) return run();
        const at = Math.max(lastAt, performance.now() + ${lag} + (Math.random() * 2 - 1) * ${jit});
        lastAt = at;
        setTimeout(run, at - performance.now());
      });
    },
    get() { return desc.get.call(this); },
  });
})();`;

const V = {
  v5: {
    file: 'baseline-v5.html',
    host: '?mock&isle=hostaaaa',
    guest: '?mock&isle=guestbbb',
    enter: `(() => { document.getElementById('btn-net').click(); document.querySelector('#net-list .net-go').click(); return 1; })()`,
    disp: `(() => { const o = [...window.__dbg.others.values()][0]; return o?.a ? [o.a.pos.x, o.a.pos.z] : null; })()`,
    truth: `window.__dbg.me.a ? [window.__dbg.me.a.pos.x, window.__dbg.me.a.pos.z] : null`,
  },
  v6: {
    file: 'index.html',
    host: '?mock&code=HSTAAA',
    guest: '?mock&code=GSTBBB',
    enter: `(() => { const i = document.getElementById('code-input'); i.value = 'HSTAAA'; i.dispatchEvent(new Event('input')); document.getElementById('code-form').requestSubmit(); return 1; })()`,
    disp: `(() => { const o = [...__game.net.others.values()].find(o => !o.host); return o?.a ? [o.a.pos.x, o.a.pos.z] : null; })()`,
    truth: `__game.net.me.a ? [__game.net.me.a.pos.x, __game.net.me.a.pos.z] : null`,
  },
};
const ROUTE = [[2.2, 5.2], [-2.2, 5.6], [-1.2, 3.4], [2.4, 3.6], [0.2, 6.6], [-2.6, 4.2], [1.6, 4.4], [-0.4, 6.2], [2.2, 5.2]];

async function ready(P) {
  for (let i = 0; i < 100; i++) {
    await P.wait(200);
    try {
      if (await P.evalJs('document.documentElement.dataset.ready === "1"')) return;
    } catch (e) {}
  }
  throw new Error('not ready');
}
const sampler = (expr) => `(() => { window.__samp = []; const f = () => { const p = ${expr}; if (p) __samp.push([Date.now(), p[0], p[1]]); window.__sampRaf = requestAnimationFrame(f); }; f(); return 1; })()`;

async function run(name) {
  const v = V[name];
  const base = `http://127.0.0.1:8765/dist/${v.file}`;
  const A = await launch({ width: 1200, height: 760, dpr: 1 });
  await A.send('Page.addScriptToEvaluateOnNewDocument', { source: inject(LAG, JIT) });
  const B = await A.newWindow();
  await B.send('Page.addScriptToEvaluateOnNewDocument', { source: inject(LAG, JIT) });
  try {
    await A.goto(base + v.host);
    await A.evalJs(MIDGAME);
    await A.goto(base + v.host);
    await A.wait(2000);
    await B.goto(base + v.guest);
    await B.wait(3500);
    await B.evalJs(v.enter);
    await B.wait(800);
    await ready(B);
    await B.wait(4500);
    // 开始计量
    await A.evalJs(`(() => { Object.assign(__nb, { up: 0, upN: 0, handlerMs: 0, msgs: 0 }); window.__tapper = setInterval(() => __game.game.tap(), 125); return 1; })()`);
    await B.evalJs(`(() => { Object.assign(__nb, { up: 0, upN: 0, handlerMs: 0, msgs: 0 }); return 1; })()`);
    await A.evalJs(sampler(v.disp));
    await B.evalJs(sampler(v.truth));
    const t0 = Date.now();
    for (const [x, z] of ROUTE) {
      await B.evalJs(`__game.net.moveTo({ x: ${x}, z: ${z} }), 1`);
      await B.wait(DUR / ROUTE.length);
    }
    const secs = (Date.now() - t0) / 1000;
    await A.evalJs('clearInterval(__tapper), cancelAnimationFrame(__sampRaf), 1');
    await B.evalJs('cancelAnimationFrame(__sampRaf), 1');
    const nA = await A.evalJs('__nb'), nB = await B.evalJs('__nb');
    const D = await A.evalJs('__samp'), T = await B.evalJs('__samp');
    const fA = await A.evalJs('__game.renderer.info.render.frame');
    return { name, secs, nA, nB, D, T, logs: [...A.logs.slice(-5), ...B.logs.slice(-5)] };
  } finally {
    await A.close();
  }
}

function analyse(r) {
  const { D, T } = r;
  const at = (t) => {
    // 真值插值
    let lo = 0, hi = T.length - 1;
    if (t <= T[0][0]) return T[0];
    if (t >= T[hi][0]) return T[hi];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      T[m][0] <= t ? (lo = m) : (hi = m);
    }
    const k = (t - T[lo][0]) / (T[hi][0] - T[lo][0] || 1);
    return [t, T[lo][1] + (T[hi][1] - T[lo][1]) * k, T[lo][2] + (T[hi][2] - T[lo][2]) * k];
  };
  const errAt = (s) => {
    let e = 0, n = 0;
    for (const d of D) {
      if (d[0] - s < T[0][0] + 500) continue;
      const p = at(d[0] - s);
      e += Math.hypot(d[1] - p[1], d[2] - p[2]);
      n++;
    }
    return e / Math.max(1, n);
  };
  let best = 0, bestE = Infinity;
  for (let s = 0; s <= 1500; s += 10) {
    const e = errAt(s);
    if (e < bestE) [best, bestE] = [s, e];
  }
  // 卡顿：真身在走（>0.3 u/s）的时刻，远端化身这一帧几乎没动
  let stall = 0, movingFrames = 0;
  const speeds = [];
  for (let i = 1; i < D.length; i++) {
    const dt = (D[i][0] - D[i - 1][0]) / 1000;
    if (dt <= 0) continue;
    const a = at(D[i][0] - best), b = at(D[i - 1][0] - best);
    const tv = Math.hypot(a[1] - b[1], a[2] - b[2]) / dt;
    if (tv < 0.3) continue;
    movingFrames++;
    const dv = Math.hypot(D[i][1] - D[i - 1][1], D[i][2] - D[i - 1][2]) / dt;
    speeds.push(dv / tv);
    if (dv < tv * 0.15) stall++;
  }
  const mean = speeds.reduce((a, b) => a + b, 0) / Math.max(1, speeds.length);
  const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, speeds.length));
  const pathLen = T.slice(1).reduce((a, p, i) => a + Math.hypot(p[1] - T[i][1], p[2] - T[i][2]), 0);
  return {
    version: r.name,
    hostUpKBs: +(r.nA.up / 1024 / r.secs).toFixed(2),
    hostMsgsPerS: +(r.nA.upN / r.secs).toFixed(1),
    guestUpKBs: +(r.nB.up / 1024 / r.secs).toFixed(2),
    guestMsgsPerS: +(r.nB.upN / r.secs).toFixed(1),
    guestHandlerMsPerS: +(r.nB.handlerMs / r.secs).toFixed(2),
    hostHandlerMsPerS: +(r.nA.handlerMs / r.secs).toFixed(2),
    meanErr: +errAt(0).toFixed(3),
    visualDelayMs: best,
    stallPct: +((stall / Math.max(1, movingFrames)) * 100).toFixed(1),
    speedJitter: +sd.toFixed(2),
    guestSpeed: +(pathLen / r.secs).toFixed(2),
    frames: D.length,
  };
}

const res = [];
for (const name of ['v5', 'v6']) {
  const r = await run(name);
  const a = analyse(r);
  console.log(JSON.stringify(a));
  if (r.logs.some((l) => l.includes('exception'))) console.log(r.logs.join('\n'));
  res.push({ ...a, D: r.D.filter((_, i) => i % 2 === 0), T: r.T.filter((_, i) => i % 2 === 0) });
}
if (OUTF) writeFileSync(OUTF, JSON.stringify({ lag: LAG, jitter: JIT, res }, null, 0));
