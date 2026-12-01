// WebAudio 合成音：木鱼、磬、风铃、动物叫声、环境声（白天风声鸟鸣 / 夜晚虫鸣）
import { world } from './core.js';

let ctx = null, master = null, amb = null, muted = false;
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568, 1760, 2093];

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(type, f0, f1, dur, peak, o = {}) {
  const t = ctx.currentTime + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (o.mid) osc.frequency.linearRampToValueAtTime(o.mid, t + dur * 0.4);
  osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
  const g = ctx.createGain();
  env(g, t, o.attack ?? 0.005, peak, dur);
  let node = osc;
  if (o.filter) {
    const f = ctx.createBiquadFilter();
    f.type = o.filter;
    f.frequency.value = o.ff ?? 1000;
    f.Q.value = o.q ?? 1;
    osc.connect(f);
    node = f;
  }
  if (o.vib) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = o.vib;
    lg.gain.value = f0 * 0.04;
    l.connect(lg).connect(osc.frequency);
    l.start(t);
    l.stop(t + dur + 0.1);
  }
  node.connect(g).connect(o.out ?? master);
  osc.start(t);
  osc.stop(t + dur + 0.1);
}
let _nb;
function noiseBuf() {
  if (_nb) return _nb;
  _nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = _nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return _nb;
}
function noise(dur, peak, type, freq, q = 1, delay = 0, out) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf();
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, 0.003, peak, dur);
  s.connect(f).connect(g).connect(out ?? master);
  s.start(t, Math.random());
  s.stop(t + dur + 0.1);
}

const SFX = {
  knock(p = 1) {
    const k = p * (0.97 + Math.random() * 0.06);
    tone('sine', 640 * k, 470 * k, 0.17, 0.55);
    tone('triangle', 1290 * k, 1150 * k, 0.05, 0.12);
    noise(0.03, 0.22, 'bandpass', 1800, 3);
  },
  bowl() {
    [[523, 3.2, 0.12], [525.5, 3.2, 0.1], [1052, 2.4, 0.06], [1571, 1.8, 0.04], [2610, 1.2, 0.025]].forEach(([f, d, a]) => tone('sine', f, f * 0.998, d, a, { attack: 0.01 }));
  },
  chime() {
    for (let i = 0; i < 5; i++) {
      const f = PENTA[5 + Math.floor(Math.random() * 6)];
      tone('sine', f, f, 1.4, 0.06, { delay: i * 0.09 + Math.random() * 0.05 });
      tone('sine', f * 2.76, f * 2.76, 0.5, 0.012, { delay: i * 0.09 });
    }
  },
  grow() {
    [0, 2, 4, 7].forEach((n, i) => tone('triangle', PENTA[n], PENTA[n], 0.5, 0.08, { delay: i * 0.08 }));
  },
  place() {
    tone('triangle', 330, 300, 0.25, 0.1);
  },
  ui() {
    tone('sine', 880, 860, 0.06, 0.05);
  },
  deny() {
    tone('triangle', 260, 200, 0.18, 0.08);
  },
  baa() {
    tone('sawtooth', 330, 300, 0.55, 0.06, { filter: 'bandpass', ff: 900, q: 2.5, vib: 9, attack: 0.04 });
  },
  moo() {
    tone('sawtooth', 150, 115, 0.8, 0.09, { filter: 'lowpass', ff: 700, q: 2, mid: 165, attack: 0.08 });
  },
  cheep() {
    tone('sine', 2600, 3400, 0.07, 0.05);
    tone('sine', 2700, 3500, 0.07, 0.05, { delay: 0.12 });
  },
  hop() {
    tone('sine', 300, 700, 0.12, 0.08);
  },
  deer() {
    tone('sine', 950, 820, 0.35, 0.07, { mid: 1350, attack: 0.03 });
  },
  // 光遇式的"呼唤"：每种生灵一段不同的五声短句
  call(n = 0) {
    const phr = [[4, 6], [2, 4, 2], [7, 9, 10], [5, 7, 9], [6, 9, 7, 10]][n % 5];
    phr.forEach((k, i) => {
      const f = PENTA[k];
      tone('sine', f, f * 0.998, 0.5, 0.07, { delay: i * 0.13, attack: 0.02 });
      tone('triangle', f * 2, f * 2, 0.25, 0.012, { delay: i * 0.13 });
    });
  },
  whale() {
    tone('sine', 220, 180, 2.4, 0.08, { mid: 330, attack: 0.4, vib: 4 });
    tone('sine', 440, 360, 2.0, 0.03, { mid: 660, attack: 0.5, delay: 0.1 });
    SFX.chime();
  },
};

function startAmbience() {
  amb = { wind: ctx.createGain(), night: ctx.createGain() };
  amb.wind.gain.value = 0.0001;
  amb.night.gain.value = 0.0001;
  amb.wind.connect(master);
  amb.night.connect(master);
  // 风
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf();
  s.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'bandpass';
  lp.frequency.value = 420;
  lp.Q.value = 0.6;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 0.07;
  lg.gain.value = 180;
  lfo.connect(lg).connect(lp.frequency);
  lfo.start();
  s.connect(lp).connect(amb.wind);
  s.start();
  // 柔和的长音铺底（五声和弦，缓慢换和弦）
  amb.pad = ctx.createGain();
  amb.pad.gain.value = 0.0001;
  const padLp = ctx.createBiquadFilter();
  padLp.type = 'lowpass';
  padLp.frequency.value = 900;
  amb.pad.connect(padLp).connect(master);
  const chords = [[261.6, 392, 587.3], [220, 329.6, 523.3], [196, 293.7, 440], [233.1, 349.2, 523.3]];
  let ci = 0;
  const playChord = () => {
    if (ctx.state === 'running' && !muted) {
      const t = ctx.currentTime;
      chords[ci % chords.length].forEach((f, i) => {
        [0, 1.003].forEach((det) => {
          const o = ctx.createOscillator();
          o.type = i === 0 ? 'triangle' : 'sine';
          o.frequency.value = f * (det || 1);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.022, t + 4);
          g.gain.linearRampToValueAtTime(0.0001, t + 13);
          o.connect(g).connect(amb.pad);
          o.start(t);
          o.stop(t + 13.5);
        });
      });
      ci++;
    }
    setTimeout(playChord, 9000);
  };
  amb.pad.gain.setTargetAtTime(1, ctx.currentTime, 2);
  playChord();
  // 鸟鸣 / 虫鸣
  const tick = () => {
    if (ctx.state === 'running' && !muted) {
      const n = world.tod.night;
      if (Math.random() > n && Math.random() < 0.5) {
        const f = 2200 + Math.random() * 1600;
        const k = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < k; i++) tone('sine', f, f * (1.2 + Math.random() * 0.3), 0.08, 0.02, { delay: i * 0.11 });
      }
      if (Math.random() < n) {
        for (let i = 0; i < 6; i++) tone('sine', 4300, 4250, 0.03, 0.012 * n, { delay: i * 0.05 });
      }
    }
    setTimeout(tick, 400 + Math.random() * 900);
  };
  tick();
  setInterval(() => {
    if (!ctx) return;
    const n = world.tod.night;
    amb.wind.gain.setTargetAtTime(0.06 * (1 - n * 0.6), ctx.currentTime, 1);
  }, 500);
}

export function initAudio() {
  const start = () => {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      startAmbience();
    } catch (e) {
      ctx = null;
    }
  };
  addEventListener('pointerdown', start, true);
  addEventListener('keydown', start, true);
  world.sfx = (name, ...args) => {
    if (!ctx || muted || !SFX[name]) return;
    try {
      SFX[name](...args);
    } catch (e) {}
  };
  return {
    get muted() {
      return muted;
    },
    toggle() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
      return muted;
    },
  };
}
