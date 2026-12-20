// End-to-end proof of the redirect alert, on a real deployment: node scripts/prove-push.mjs <app-url>
// A headless Chrome (throwaway profile) takes a load as Asha, asks to be alerted and closes the page. Ravi then
// redirects the load. The alert has to arrive through the browser vendor's push service.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const U = (process.argv[2] || '').replace(/\/?$/, '/');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'rl-push-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9445', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

async function connect(url) {
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
  return (method, params = {}) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
}
async function tab(url) {
  const t = await (await fetch(`http://127.0.0.1:9445/json/new?${url}`, { method: 'PUT' })).json();
  const send = await connect(t.webSocketDebuggerUrl);
  const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result.value;
  const until = async (expression, what, seconds = 30) => { for (let i = 0; i < seconds * 4; i++) { if (await js(expression)) return; await sleep(250); } throw new Error(`never happened: ${what}`); };
  return { js, until, close: () => fetch(`http://127.0.0.1:9445/json/close/${t.id}`) };
}

try {
  let v; for (let i = 0; i < 40 && !v; i++) { await sleep(300); try { v = await (await fetch('http://127.0.0.1:9445/json/version')).json(); } catch {} }
  await (await connect(v.webSocketDebuggerUrl))('Browser.grantPermissions', { origin: new URL(U).origin, permissions: ['notifications'] });

  const asha = await tab(`${U}?v=Asha`);
  await asha.until(`!!document.querySelector('[data-take$="|N1|10"]')`, 'the Night shelter load');
  await asha.js(`document.querySelector('[data-take$="|N1|10"]').click()`);
  await asha.until(`!!document.querySelector('[data-alert]')`, 'the alert button');
  const asked = Date.now();
  await asha.js(`document.querySelector('[data-alert]').click()`);
  try { await asha.until(`document.querySelector('#myRuns').textContent.includes('This phone will be alerted')`, 'the subscription', 90); }
  catch (e) { throw new Error(e.message + ': ' + await asha.js("document.querySelector('#volMsg').textContent + ' | perm ' + Notification.permission")); }
  await asha.close();
  console.log(`PASS  Asha took 10, asked to be alerted (registered in ${((Date.now() - asked) / 1000).toFixed(0)} s), and closed the page`);

  const ravi = await tab(`${U}?v=Ravi`);
  const post = (path, body) => ravi.js(`fetch('/api/${path}',{method:'POST',headers:{'content-type':'application/json','x-sandbox':localStorage.getItem('rl_sandbox')},body:JSON.stringify(${JSON.stringify(body)})}).then(r=>r.json())`);
  await ravi.until(`!!localStorage.getItem('rl_sandbox')`, 'the drive id');
  const claim = await ravi.js(`fetch('/api/state',{headers:{'x-sandbox':localStorage.getItem('rl_sandbox')}}).then(r=>r.json()).then(s=>s.claims.find(c=>c.volunteer==='Asha').id)`);
  await post('need', { need: 'N1', asked: 0 });
  const t0 = Date.now();
  if (!(await post('reassign', { claim, need: 'N2', from: 'N1' })).ok) throw new Error('redirect refused');
  let shown; for (let i = 0; i < 80 && !shown?.length; i++) { await sleep(250); shown = await ravi.js(`navigator.serviceWorker.getRegistration().then(r=>r.getNotifications()).then(n=>n.map(x=>x.title+' | '+x.body))`); }
  if (!shown?.length) throw new Error('no notification within 20 s');
  console.log(`PASS  redirect to notification in desktop Chrome: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`      "${shown[0]}"`);
} catch (e) {
  console.log(`FAIL  ${e.message}`); process.exitCode = 1;
} finally {
  chrome.kill(); await sleep(800); rmSync(profile, { recursive: true, force: true }); process.exit();
}
