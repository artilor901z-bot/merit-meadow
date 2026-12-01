// 无头 Chrome 测试脚手架：打开页面、跑脚本、测帧时间、截图
// 用法：node tools/cdp.mjs <url> <script.mjs>   脚本导出 default async ({ page, shot, evalJs, wait }) => {}
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9300 + Math.floor(Math.random() * 400);

export async function launch({ width = 1440, height = 900, dpr = 1, headless = true, extra = [] } = {}) {
  const prof = mkdtempSync(join(tmpdir(), 'mm-cdp-'));
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${prof}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--use-angle=d3d11',
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--allow-file-access-from-files',
    ...extra,
  ];
  if (headless) args.push('--headless=new');
  const proc = spawn(CHROME, [...args, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 80; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.some((t) => t.type === 'page')) break;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  const pageT = targets.find((t) => t.type === 'page');
  const page = await attach(pageT.webSocketDebuggerUrl, { width, height, dpr });
  page.close = async () => {
    try {
      await page.send('Browser.close');
    } catch (e) {}
    proc.kill();
  };
  // 再开一个标签页（同一个浏览器、同一个源，BroadcastChannel 可以互通）
  page.newTab = async () => {
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    return attach(t.webSocketDebuggerUrl, { width, height, dpr });
  };
  // 新窗口：两个窗口都算"可见"，rAF 都在跑（联机测试需要两边同时动）
  page.newWindow = async () => {
    const { targetId } = await page.send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const t = list.find((x) => x.id === targetId);
    return attach(t.webSocketDebuggerUrl, { width, height, dpr });
  };
  return page;
}

async function attach(wsUrl, { width, height, dpr }) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    } else if (msg.method) listeners.forEach((f) => f(msg));
  });
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const logs = [];
  listeners.push((m) => {
    if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const goto = async (url) => {
    await send('Page.navigate', { url });
    for (let i = 0; i < 200; i++) {
      await wait(150);
      try {
        if (await evalJs('document.documentElement.dataset.ready === "1"')) return;
      } catch (e) {}
    }
    throw new Error('page never became ready');
  };
  const shot = async (file, clip) => {
    const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
  };
  return { send, evalJs, wait, goto, shot, logs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [url, script, w, h] = process.argv.slice(2);
  const page = await launch({ width: +w || 1440, height: +h || 900 });
  try {
    await page.goto(url);
    const mod = await import(pathToFileURL(resolve(script)).href);
    await mod.default(page);
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    if (page.logs.length) console.log('--- console ---\n' + page.logs.slice(-30).join('\n'));
    await page.close();
  }
}
