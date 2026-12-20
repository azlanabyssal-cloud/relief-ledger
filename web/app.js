// The page. It holds no rules: every tap is a request, and the database decides.
const $ = (s) => document.querySelector(s);
// Retries with exponential backoff and jitter on throttling (429), server trouble (502/503/504) and network
// errors. Only reads and claims are retried: a claim carries one client-made id for all its attempts, so the
// ledger answers a repeat instead of taking stock twice.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Each browser gets its own copy of the demo data, so one visitor's reset or claims never touch another's.
// A drive link (?drive=…) opens the same copy on another phone. Anyone holding the link can change that copy.
const params = new URLSearchParams(location.search);
const linked = /^[a-z0-9]{8,32}$/.test(params.get('drive') || '') ? params.get('drive') : null;
const sandbox = linked || localStorage.getItem('rl_sandbox') || crypto.randomUUID().replace(/-/g, '').slice(0, 24);
if (!linked) localStorage.setItem('rl_sandbox', sandbox);
// Someone else's drive link: no Reset button, so a helper cannot wipe the night by accident. Not a security rule.
if (linked && linked !== localStorage.getItem('rl_sandbox')) $('#reset').hidden = true;
// While a tap is being saved, the background refresh leaves the buttons alone, so none can be pressed twice.
async function api(p, body) {
  if (!body) return send(p);
  writing++; writes++;
  try { return await send(p, body); } finally { writing--; painted.clear(); }
}
async function send(p, body) {
  if (p === 'claim' && body && !body.id) body = { ...body, id: 'w' + crypto.randomUUID().replace(/-/g, '').slice(0, 24) };
  if ((p === 'receive' || p === 'shelter') && body && !body.id) body = { ...body, id: (p === 'receive' ? 'g' : 'N-') + crypto.randomUUID().replace(/-/g, '').slice(0, p === 'receive' ? 24 : 8) };
  const retry = !body || p === 'claim' || p === 'receive' || p === 'shelter' || p === 'pickup';
  for (let i = 0; ; i++) {
    try {
      const t0 = performance.now();
      const r = await fetch('/api/' + p, { signal: AbortSignal.timeout(p === 'stress' ? 60000 : 10000), method: body ? 'POST' : 'GET', headers: { 'x-sandbox': sandbox, ...(body ? { 'content-type': 'application/json' } : {}), ...(localStorage.getItem('rl_token') ? { authorization: 'Bearer ' + localStorage.getItem('rl_token') } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      // 429 = Lambda throttled it before any code ran, so every button may retry it. A 5xx may have run: retry only what is safe to repeat.
      if ((r.status === 429 || (retry && [502, 503, 504].includes(r.status))) && i < 5) { await sleep(Math.random() * 100 * 2 ** i); continue; }
      if (r.status === 429) return { ok: false, reason: 'the server is busy. Try again in a moment' };
      const out = await r.json();
      if (body && r.ok) showProof(p, out, Math.round(performance.now() - t0), r.headers.get('x-request-id'));
      return out;
    } catch (e) { if (!retry || i >= 5) return { ok: false, reason: 'no connection. Check "Who is carrying what" before you tap again' }; await sleep(Math.random() * 100 * 2 ** i); }
  }
}
// What the database did for the tap just made. The time is measured here; the id finds the same request in CloudWatch.
const DID = {
  claim: 'stock, the shelter\u2019s need and the claim id checked in one transaction', pickup: 'load marked as picked up: the 2-hour hold can no longer release it',
  deliver: 'load and shelter counts updated in one transaction', release: 'items back on the shelf in one transaction',
  reassign: 'old and new shelter counts updated in one transaction', need: 'request changed only if nobody changed it first',
  receive: 'stock added and donation id recorded in one transaction', shelter: 'request added and the shelter limit checked in one transaction',
  confirm: 'recorded only because the load was already marked delivered',
};
let proofTimer;
function showProof(path, out, ms, id) {
  if (!DID[path]) return;
  const what = out.duplicate ? 'seen before: nothing was counted twice' : out.ok ? DID[path] : `refused (${out.reason || out.error}): nothing was written`;
  const by = S?.engine === 'DynamoDB' ? 'DynamoDB' : 'Test mode, no database';
  $('#proof').innerHTML = `<b>${by}</b> · ${esc(what)} · ${ms} ms${id ? ` · request <code>${esc(id.slice(0, 8))}</code>` : ''}`;
  $('#proof').hidden = false; clearTimeout(proofTimer); proofTimer = setTimeout(() => { $('#proof').hidden = true; }, 6000);
}
const driveLink = () => `${location.origin}${location.pathname}?drive=${sandbox}`;
// Directions to the (made-up) spot, in the phone's own maps app.
const way = (at) => (at ? `<a class="way" href="https://www.google.com/maps/dir/?api=1&destination=${at.lat},${at.lon}" target="_blank" rel="noopener">Directions</a>` : '');
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let askedShown = false, armed = {}, readAt = '', S = null, lastPlan = null, planFor = '', busy = null, writing = 0, writes = 0;
// ?v=Asha gives a window its own volunteer name, so two windows can show two volunteers.
// Every browser is its own volunteer, so two phones on one drive never mistake each other's loads for their own.
const spare = localStorage.getItem('rl_spare') || 'Volunteer-' + crypto.randomUUID().slice(0, 4);
localStorage.setItem('rl_spare', spare);
const user = window.RL_USER;   // set by the sign-in screen; the server takes the name from the token anyway
let me = user?.name || (params.get('v') || localStorage.getItem('rl_name') || spare).slice(0, 40);
// Names this browser has used before. A window opened with ?v= is only ever that one person.
const usedNames = () => JSON.parse(localStorage.getItem('rl_names') || '[]');
const isMine = (c) => c.volunteer === me || (!params.has('v') && usedNames().includes(c.volunteer));
const mayAct = (c) => user?.role !== 'volunteer' || isMine(c);
const isOpen = (c) => c.state === 'claimed' || c.state === 'picked';
const STATE = { claimed: 'on the way', picked: 'picked up', delivered: 'marked delivered', released: 'cancelled' };
const TYPE = { blanket: 'var(--blank)', jacket: 'var(--jack)' };
const lotName = (id) => S.lots.find((l) => l.id === id)?.point || id;
const needName = (id) => S.needs.find((n) => n.id === id)?.shelter || id;

// Write only when something changed: redrawing every 2 s made the page flicker and replaced buttons under the finger.
const painted = new Map();
const paint = (sel, html) => {
  if (painted.get(sel) === html) return;
  painted.set(sel, html);
  const box = $(sel), at = document.activeElement;
  const mark = box.contains(at) && [...at.attributes].find((x) => x.name.startsWith('data-'));
  box.innerHTML = html;
  if (mark) box.querySelector(`[${mark.name}="${CSS.escape(mark.value)}"]`)?.focus({ preventScroll: true });
};

function drawMap() {
  const pts = [...Object.values(S.where.lots), ...Object.values(S.where.needs)];
  const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon);
  const [a0, a1, o0, o1] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
  const X = (p) => 50 + ((p.lon - o0) / (o1 - o0 || 1)) * 540, Y = (p) => 350 - ((p.lat - a0) / (a1 - a0 || 1)) * 300;
  let g = '';
  // A name near an edge grows inwards, so it is never cut off (the labels are large on phones).
  const at = (x) => (x < 130 ? `x="${x - 20}" text-anchor="start"` : x > 510 ? `x="${x + 20}" text-anchor="end"` : `x="${x}" text-anchor="middle"`);
  // Shelters and collection points that share a spot are drawn side by side, so every number shows.
  const slots = new Map(), at_ = new Map(), crowd = {};
  for (const [kind, id, p] of [...S.needs.map((n) => ['n', n.id, S.where.needs[n.id]]), ...S.lots.map((l) => ['l', l.id, S.where.lots[l.id]])]) {
    const k = `${p.lat},${p.lon}`, i = slots.get(k) || 0; slots.set(k, i + 1);
    const inward = X(p) < 320 ? 1 : -1;
    crowd[kind + k] = (crowd[kind + k] || 0) + 1;
    at_.set(kind + id, { x: X(p) + inward * 44 * (i % 5), y: Y(p) + 34 * Math.floor(i / 5), key: kind + k, first: crowd[kind + k] === 1 });
  }
  // A name normally sits under its square; if another site is just there, it goes beside the square instead.
  const under = (p) => [...at_.values()].some((q) => q !== p && Math.abs(q.x - p.x) < 60 && q.y > p.y && q.y - p.y < 50);
  for (const c of S.claims.filter(isOpen)) { const A = at_.get('l' + c.lotId), B = at_.get('n' + c.needId); if (A && B) g += `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${TYPE[S.lots.find((l) => l.id === c.lotId).type]}" stroke-opacity=".55" stroke-width="${1 + Math.min(5, c.qty / 6)}" stroke-dasharray="6 5"></line>`; }
  for (const l of S.lots) { const p = at_.get('l' + l.id); const r = 14 + 20 * (l.available / (l.total || 1)); g += `<rect x="${p.x - r / 2}" y="${p.y - r / 2}" width="${r}" height="${r}" rx="4" fill="${TYPE[l.type]}" fill-opacity=".85"/>${p.first ? `<text ${under(p) ? ([...at_.values()].some((q) => q !== p && q.x > p.x && q.x - p.x < 60 && Math.abs(q.y - p.y) < 20) ? `x="${p.x - r / 2 - 6}" y="${p.y + 4}" text-anchor="end"` : `x="${p.x + r / 2 + 6}" y="${p.y + 4}" text-anchor="start"`) : `${at(p.x)} y="${p.y + r / 2 + 14}"`} fill="#16191f" font-size="12">${esc(l.point)}</text>` : ''}<text x="${p.x}" y="${p.y + 4}" text-anchor="middle" fill="#fff" font-size="11" font-weight="700">${l.available}</text>`; }
  for (const n of S.needs) { const p = at_.get('n' + n.id); const done = n.asked ? (n.delivered + n.claimed) / n.asked : 1; g += `<circle cx="${p.x}" cy="${p.y}" r="20" fill="#fff" stroke="${TYPE[n.type]}" stroke-width="3"/><circle cx="${p.x}" cy="${p.y}" r="${4 + 14 * Math.min(1, done)}" fill="${TYPE[n.type]}" fill-opacity=".35"/><text x="${p.x}" y="${p.y + 4}" text-anchor="middle" fill="#16191f" font-size="11" font-weight="700">${n.remaining}</text>${p.first ? `<text ${at(p.x)} y="${p.y - 26}" fill="#16191f" font-size="11">${esc(n.shelter.split(',')[0].slice(0, 18))}${crowd[p.key] > 1 ? ` +${crowd[p.key] - 1}` : ''}</text>` : ''}`; }
  paint('#map', g);
}

function drawStock() {
  paint('#stock', S.lots.map((l) => `<div><b>${esc(l.point)}</b> · ${esc(l.type)}s: <b class="num">${l.available}</b> in stock of ${l.total} received</div>`).join(''));
}
// What a delivery plan was made from: donations and request changes alter it, people taking loads do not.
const wanted = () => JSON.stringify([S.lots.map((l) => l.total), S.needs.map((n) => [n.id, n.asked, n.wanted])]);

function drawLog() {
  const rows = [];
  const newestFirst = [...S.claims].sort((a, b) => isOpen(b) - isOpen(a) || b.expiresAt - a.expiresAt);
  for (const c of newestFirst.slice(0, S.claims.filter(isOpen).length + 40)) rows.push(`<div><span class="mute">${c.confirmed ? 'received by shelter' : esc(STATE[c.state] || c.state)}</span> ${esc(c.volunteer)} · ${c.qty} × ${esc(lotName(c.lotId))} → ${esc(needName(c.needId))}${isOpen(c) && mayAct(c) ? `<span class="row-act"><button data-d="${c.id}|${c.needId}">${armed.id === 'd' + c.id && Date.now() < armed.until ? 'Tap again: handed over' : 'Delivered'}</button><button data-r="${c.id}"${c.state === 'picked' ? ` data-back="${esc(S.lots.find((l) => l.id === c.lotId)?.point || 'stock')}"` : ''}>${armed.id === c.id && Date.now() < armed.until ? 'Tap again' : c.state === 'picked' ? 'Return' : 'Cancel'}</button></span>` : ''}</div>`);
  paint('#log', rows.length ? rows.join('') : '<div class="mute">Nothing is on the way yet.</div>');
}

// The volunteer's whole job on one phone screen: what I am carrying, then what still needs carrying.
function drawVolunteer() {
  const mine = S.claims.filter((c) => isOpen(c) && isMine(c));
  const told = JSON.parse(localStorage.getItem('rl_told') || '{}');   // where each load was headed when its driver last saw it
  for (const c of mine) told[c.id] ||= c.needId;
  localStorage.setItem('rl_told', JSON.stringify(told));
  const runs = mine.map((c) => {
    const moved = told[c.id] !== c.needId ? `<div class="alert moved" role="alert">Changed: take these ${c.qty} to ${esc(needName(c.needId))}, not to ${esc(needName(told[c.id]))}. <button data-ack="${c.id}|${c.needId}">OK</button></div>` : '';
    const words = `${c.qty} ${S.lots.find((l) => l.id === c.lotId)?.type || 'item'}${c.qty === 1 ? '' : 's'} from ${lotName(c.lotId)} to ${needName(c.needId)}`;
    return `${moved}<div class="mv"><span>You are carrying <b>${c.qty}</b> from ${esc(lotName(c.lotId))} to ${esc(needName(c.needId))}<br><span class="mute">${c.state === 'picked' ? 'Picked up: it stays yours until you deliver or cancel.' : 'Held for you for 2 hours. Tap Picked up when you have them.'}${extra(S.needs.find((n) => n.id === c.needId)) ? '<br><b class="badc">This shelter now wants fewer. Check with the coordinator before you go.</b>' : ''}</span></span><span class="vbtns">${c.state === 'claimed' ? `<button data-p="${c.id}">Picked up</button>` : ''}<button class="go" data-d="${c.id}|${c.needId}">${armed.id === 'd' + c.id && Date.now() < armed.until ? 'Tap again: handed over' : 'Delivered'}</button><button data-r="${c.id}"${c.state === 'picked' ? ` data-back="${esc(lotName(c.lotId))}"` : ''}>${armed.id === c.id && Date.now() < armed.until ? (c.state === 'picked' ? 'Tap again once they are back there' : 'Tap again to cancel') : c.state === 'picked' ? `Return to ${esc(lotName(c.lotId))}` : 'Cancel'}</button><a href="https://wa.me/?text=${encodeURIComponent(`I am taking ${words}. Drive link: ${driveLink()}`)}" target="_blank" rel="noopener">Share on WhatsApp</a>${way(S.where.needs[c.needId])}</span></div>`;
  }).join('');
  const jobs = [...S.needs].sort((a, b) => b.remaining - a.remaining).map((n) => {
    const lot = S.lots.filter((l) => l.type === n.type && l.available > 0).sort((a, b) => b.available - a.available)[0];
    if (n.remaining <= 0) return '';
    if (!lot) return `<div class="mv"><span><b>${esc(n.shelter)}</b> needs ${n.remaining} ${esc(n.type)}${n.remaining === 1 ? '' : 's'}<br><span class="badc">None in stock. Add a donation under "Add to the drive".</span></span></div>`;
    const q = Math.min(10, n.remaining, lot.available);
    return `<div class="mv"><span><b>${esc(n.shelter)}</b> needs ${n.remaining} ${esc(n.type)}${n.remaining === 1 ? '' : 's'}<br><span class="mute">Pick up at ${esc(lot.point)}</span> ${way(S.where.lots[lot.id])}</span><span class="vbtns"><button class="go" data-take="${lot.id}|${n.id}|${q}">I'll take ${q}</button></span></div>`;
  }).join('') || '<div class="mute">Every shelter request is on the way or delivered.</div>';
  const first = mine.map((c) => S.needs.find((n) => n.id === c.needId)).find((n) => n && !extra(n) && (n.wanted ?? n.asked) > 0);
  const demo = first && !$('#reset').hidden ? `<div class="actions"><button data-cut="${first.id}">Demo: now the shelter needs none</button></div>` : '';
  const ok = document.querySelector('#volMsg .mine');   // never "it is yours" once its shelter wants fewer
  if (ok && extra(S.needs.find((n) => n.id === ok.dataset.need))) ok.remove();
  paint('#myRuns', runs + alertOffer(mine) + demo); paint('#jobs', jobs);
}

// A phone alert when a load is redirected while this page is closed. Offered only while carrying something.
let alerted = null;   // the name this phone is registered for
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function alertOffer(mine) {
  if (!mine.length || !canPush || !S.pushKey) return '';
  if (alerted === me) return '<div class="alert good">This phone will be alerted if your load is redirected, even with the page closed.</div>';
  return '<div class="actions"><button data-alert="1">Alert this phone if my load is redirected</button></div>';
}
async function alertMe() {
  const fail = (why) => { $('#volMsg').innerHTML = `<div class="alert">No alerts on this phone: ${why}. Keep this page open instead.</div>`; };
  try {
    if ((await Notification.requestPermission()) !== 'granted') return fail('notifications are blocked');
    await navigator.serviceWorker.register('/sw.js?open=' + encodeURIComponent(`/?drive=${sandbox}&v=${encodeURIComponent(me)}`));
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(S.pushKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const r = await api('subscribe', { volunteer: me, endpoint: sub.endpoint });
    if (!r.ok) return fail(why(r));
    alerted = me; painted.clear(); drawVolunteer();
  } catch (e) { fail(esc(e.message)); }
}

// A refresh asked for while one is running waits, then reads again, so the screen never shows the older answer.
function refresh() {
  if (!busy) return (busy = load().finally(() => { busy = null; }));
  return busy.then(refresh);
}
async function load() {
    const seen = writes;
    const next = await api('state');
    if (!next.audit) {   // keep the last good screen, and say that it is old
      $('#dot').className = 'dot old';
      paint('#auditState', `<b>No connection.</b> ${readAt ? 'These counts are from ' + readAt : 'Trying again…'}`);
      return;
    }
    S = next; readAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const la = S.lastAudit; $('#proofLine').hidden = false;
    const whose = `<span>${user ? 'Signed-in drive: one shared ledger' : S.sandboxed ? 'You have your own copy of the demo drive' : 'Shared demo: other visitors can change these numbers'}</span>`;
    if (!la) paint('#proofLine', whose);
    if (la) { const m = Math.max(0, Math.round((Date.now() - la.at) / 60000));
      paint('#proofLine', whose + ` <b>Last scheduled audit</b> ${m < 1 ? 'under a minute' : m + ' min'} ago: <b class="${la.broken ? 'badc' : 'good'}">${la.ledgers} ledgers checked, ${la.broken} broken</b>`); }
    $('#stressPanel').hidden = !!S.publicDemo;
    const a = S.audit;
    $('#engine').textContent = S.engine === 'DynamoDB' ? 'Running on DynamoDB' : 'Test mode: no database';
    $('#engine').className = 'engine' + (S.engine === 'DynamoDB' ? '' : ' mem');
    $('#dot').className = 'dot' + (a.ok ? '' : ' bad');
    paint('#auditState', a.ok ? (a.verified === false ? '<b>Still counting: loads are moving…</b>' : '<b class="good">Every item is accounted for</b>') : '<b class="badc">Counts do not add up: ' + esc(a.problems.join('; ')) + '</b>');
    paint('#auditNums', `<b>${a.available}</b> in stock + <b>${a.claimed}</b> on the way + <b>${a.delivered}</b> delivered = <b>${a.available + a.claimed + a.delivered}</b> of <b>${a.lotTotal}</b>`);
    paint('#needs', S.needs.map((n) => {
      const p = (x) => (n.asked ? (100 * x) / n.asked : 0);
      const coming = S.claims.filter((c) => isOpen(c) && c.needId === n.id).map((c) => `${esc(c.volunteer)} with ${c.qty}${c.state === 'picked' ? ' (picked up)' : ''}`).join(', ');
      return `<div class="shelter"><div class="h"><div><b>${esc(n.shelter)}</b><span class="pri">${esc(n.type)}</span></div><div class="num">${n.remaining > 0 ? `<b>needs ${n.remaining} more</b>` : extra(n) ? `<b>${extra(n)} too many coming</b>` : '<b class="good">covered</b>'}</div></div><div class="mute num" style="font-size:13px">${n.delivered} delivered · ${n.claimed} on the way · ${extra(n) ? `<b class="badc">now wants only ${n.wanted}: ${extra(n)} on the way are extra</b>` : `asked for ${n.asked}`}${coming ? '<br>Coming: ' + coming : ''}</div>${S.claims.filter((c) => c.state === 'delivered' && !c.confirmed && c.needId === n.id).slice(0, 3).map((c) => `<div class="mv"><span>${esc(c.volunteer)} says ${c.qty} arrived</span><button data-c="${c.id}">Shelter: received</button></div>`).join('')}<div class="bar"><i class="b-del" style="width:${p(n.delivered)}%"></i><i class="b-clm" style="width:${p(n.claimed)}%"></i></div></div>`;
    }).join(''));
    const sel = $('#needPick'), picked = sel.value; paint('#needPick', S.needs.map((n) => `<option value="${n.id}">${esc(n.shelter)}</option>`).join(''));
    if (!askedShown) { askedShown = true; showAsked(); }
    if (picked && S.needs.some((n) => n.id === picked)) sel.value = picked;
    for (const box of [$('#giftPoint'), $('#shPlace')]) if (!box.options.length) box.innerHTML = S.places.map((p) => `<option>${esc(p)}</option>`).join('');
    drawMap(); drawStock(); if (!writing && seen === writes) { drawOffers(); drawLog(); drawVolunteer(); }
    if (lastPlan && planFor !== wanted()) { lastPlan = null; $('#moves').innerHTML = ''; $('#planNote').textContent = 'Stock or requests changed since that plan. Press Plan deliveries again.'; }   // a reply that crossed a tap is old news
}

$('#plan').onclick = async () => {
  await refresh();
  const r = await api('plan'); lastPlan = r.plan; planFor = wanted();
  // Loads of at most 10: one volunteer can carry one, and another shelter can take it if the request changes.
  if (r.plan) r.plan.moves = r.plan.moves.flatMap((m) => Array.from({ length: Math.ceil(m.qty / 10) }, (_, i) => ({ ...m, qty: Math.min(10, m.qty - 10 * i) })));
  if (!r.plan) { $('#moves').innerHTML = `<div class="alert">${why(r)}</div>`; return; }
  $('#moves').innerHTML = r.plan.moves.length ? r.plan.moves.map((m, i) => `<div class="mv"><div><b>${m.qty}</b> ${esc(m.type)}${m.qty === 1 ? '' : 's'} · ${esc(lotName(m.lot))} → ${esc(needName(m.need))} <span class="mute">${m.km < 0.05 ? 'same place' : m.km.toFixed(1) + ' km'}</span></div><button data-m="${i}">I'll take this</button></div>`).join('') : '<div class="mute">No loads to plan. Every shelter is covered, or there is no matching stock.</div>';
  const short = S.needs.reduce((a, n) => a + n.remaining, 0) - r.plan.moves.reduce((a, m) => a + m.qty, 0);
  const saved = r.greedy.unitKm ? (100 * (1 - r.plan.unitKm / r.greedy.unitKm)) : 0;
  $('#planNote').innerHTML = `Loads: ${r.plan.moves.length}. Total: <b class="num">${Math.round(r.plan.unitKm)}</b> item-km in a straight line (1 item carried 1 km = 1 item-km).${saved >= 0.05 ? ` ${saved.toFixed(1)}% less than a simple rule: most urgent shelter first, from its nearest collection point.` : ''}${short > 0 ? ` <b>Short by ${short}:</b> there is no matching stock.` : ''}`;
};
// The server says why in ledger terms. To a volunteer, a covered shelter means: somebody else has it, or it asked for less.
const why = (r) => esc(r.reason === 'shelter no longer needs that many' ? 'already covered. Another volunteer took it, or the shelter asked for fewer. You do not need to go.' : r.reason || r.error || 'could not save. Try again');
// A refused load: say what happened to this one, from the counts just read back.
function refused(r, lot, need) {
  const n = S.needs.find((x) => x.id === need), l = S.lots.find((x) => x.id === lot);
  const items = (q, type) => `${q} ${esc(type)}${q === 1 ? '' : 's'}`;
  if (r.reason === 'lot no longer has that many' && l) return l.available > 0 ? `only ${items(l.available, l.type)} left at ${esc(l.point)}. Take the smaller load below.` : `${esc(l.point)} has no ${esc(l.type)}s left.`;
  if (r.reason !== 'shelter no longer needs that many' || !n) return why(r);
  const to = esc(n.shelter);
  if (n.remaining > 0) return `${to} now needs only ${items(n.remaining, n.type)}. Take the smaller load below.`;
  if ((n.wanted ?? n.asked) === 0) return `${to} now asks for none. You do not need to go.`;
  const carriers = [...new Set(S.claims.filter((c) => isOpen(c) && c.needId === need && !isMine(c)).map((c) => c.volunteer))];
  if (carriers.length) return `${esc(carriers.slice(0, 2).join(' and '))}${carriers.length > 2 ? ' and others' : ''} already ${carriers.length > 1 ? 'have' : 'has'} it covered for ${to}. You do not need to go.`;
  return `${to} is already covered. You do not need to go.`;
}
const say = (r) => { $('#volMsg').innerHTML = `<div class="alert">Not saved: ${why(r)}</div>`; };
document.addEventListener('click', async (e) => {
  const t = e.target;
  const d = t.dataset;
  const label = d.r ? (d.back ? `Return to ${d.back}` : 'Cancel') : d.d ? 'Delivered' : t.textContent;
  const arm = d.r || (d.d && 'd' + d.d.split('|')[0]);   // the two buttons with no undo ask twice
  if (t.tagName === 'BUTTON' && arm && !(armed.id === arm && Date.now() < armed.until)) {
    if (writing) return;   // another tap is still saving: redrawing now would give it a second, fresh button
    const redraw = () => { if (!writing) { painted.clear(); drawLog(); drawVolunteer(); } };
    armed = { id: arm, until: Date.now() + 4000 }; redraw(); setTimeout(redraw, 4100); return;
  }
  if (t.tagName === 'BUTTON' && (d.d || d.r || d.re || d.take || d.p || d.c)) { t.disabled = true; t.textContent = 'Saving…'; }
  if (t.dataset.take) {
    const [lot, need, qty] = t.dataset.take.split('|'); 
    const r = await api('claim', { volunteer: me, lot, need, qty: +qty });
    await refresh();
    $('#volMsg').innerHTML = r.ok ? `<div class="alert good mine" data-need="${need}">This load is yours. Tap Delivered after you hand it over.</div>` : `<div class="alert">Not taken: ${refused(r, lot, need)}</div>`;
    $('#volMsg').scrollIntoView({ block: 'nearest' });
    if (t.isConnected) { t.disabled = false; t.textContent = label; }   // still here only if the screen could not be re-read
  }
  if (t.dataset.m !== undefined && lastPlan) { const m = lastPlan.moves[+t.dataset.m]; t.disabled = true; const r = await api('claim', { volunteer: me, lot: m.lot, need: m.need, qty: m.qty }); t.textContent = r.ok ? 'Taken' : 'I\'ll take this'; t.disabled = r.ok; if (!r.ok) $('#planNote').innerHTML = `<div class="alert">Not taken: ${why(r)}. Press Plan deliveries again.</div>`; await refresh(); }
  if (d.alert) { t.disabled = true; t.textContent = 'Setting up alerts… this can take half a minute'; await alertMe(); if (t.isConnected) { t.disabled = false; t.textContent = label; } return; }
  if (d.cut) { $('#needPick').value = d.cut; $('#needQty').value = 0; await $('#changeNeed').onclick(); $('#offers').scrollIntoView({ block: 'center' }); }
  if (d.ack) { const [claim, need] = d.ack.split('|'); const told = JSON.parse(localStorage.getItem('rl_told') || '{}'); told[claim] = need; localStorage.setItem('rl_told', JSON.stringify(told)); painted.delete('#myRuns'); drawVolunteer(); }
  if (t.dataset.p) { const r = await api('pickup', { claim: t.dataset.p }); if (!r.ok) say(r); await refresh(); if (t.isConnected) { t.disabled = false; t.textContent = label; } }
  if (d.c) { const r = await api('confirm', { claim: d.c }); if (!r.ok) say(r); await refresh(); if (t.isConnected) { t.disabled = false; t.textContent = label; } }
  if (d.d) { armed = {}; const [claim, to] = d.d.split('|'); const r = await api('deliver', { claim, to }); if (r.ok) $('#volMsg').innerHTML = '<div class="alert good">Marked delivered. The shelter can now confirm it.</div>'; else say(r); await refresh(); if (t.isConnected) { t.disabled = false; t.textContent = label; } }
  if (d.r) { armed = {}; const r = await api('release', { claim: d.r }); if (r.ok) $('#volMsg').innerHTML = ''; else say(r); await refresh(); if (t.isConnected) { t.disabled = false; t.textContent = label; } }
  if (d.re) {
    const [claim, need, from] = d.re.split('|'), load = S.claims.find((c) => c.id === claim);
    const r = await api('reassign', { claim, need, from });   // `from`: refused if someone else already moved it
    await refresh();
    // The driver's page shows the change only while it is open, so the coordinator gets a ready message to send.
    const change = load && `${load.volunteer}, change of plan: take the ${load.qty} to ${needName(need)}, not to ${needName(from)}. ${driveLink()}`;
    const now = S.claims.find((c) => c.id === claim);
    $('#needMsg').innerHTML = r.ok ? `<div class="alert good">Sent to the new shelter. Every item is still accounted for.${load ? ` <a href="https://wa.me/?text=${encodeURIComponent(change)}" target="_blank" rel="noopener">Tell ${esc(load.volunteer)} on WhatsApp</a>` : ''}</div>`
      : `<div class="alert">${r.stale && now ? `Someone already sent this load to ${esc(needName(now.needId))}.` : why(r)}</div>`;
    if (t.isConnected) { t.disabled = false; t.textContent = label; }
  }
});
// The brief's hard case: loads are already on the road to a shelter that now wants fewer. Drawn from the data on
// every refresh, so it shows on any phone, survives a reload and goes away by itself when nothing is extra.
const extra = (n) => (n && n.wanted !== undefined ? Math.max(0, Math.min(n.claimed, n.claimed + n.delivered - n.wanted)) : 0);
function drawOffers() {
  paint('#offers', S.needs.filter(extra).map((here) => {
    const room = S.needs.filter((n) => n.id !== here.id && n.type === here.type && n.remaining > 0).map((n) => ({ id: n.id, shelter: n.shelter, left: n.remaining }));
    let surplus = extra(here);
    const rows = S.claims.filter((c) => isOpen(c) && c.needId === here.id && mayAct(c)).sort((a, b) => a.qty - b.qty).map((c) => {
      if (surplus <= 0) return '';
      const to = room.filter((o) => o.left >= c.qty).sort((a, b) => b.left - a.left)[0];
      if (!to) return `<div class="mute">No other shelter can take all ${c.qty} items right now. Cancel or return it under "Who is carrying what" to put it back in stock.</div>`;
      const more = c.qty > surplus;   // a load moves whole
      to.left -= c.qty; surplus -= c.qty;
      return `<div class="mv"><span>${esc(c.volunteer)} is carrying ${c.qty} units${more ? '<br><span class="mute">The whole load moves, so this shelter will need some again.</span>' : ''}</span><button data-re="${c.id}|${to.id}|${here.id}">Redirect to ${esc(to.shelter)}</button></div>`;
    }).join('');
    return `<div class="alert"><b>${extra(here)} already on the way</b> to ${esc(here.shelter)}, which now needs fewer.${rows || '<div class="mute">No other shelter needs this item now.</div>'}</div>`;
  }).join(''));
}
const showAsked = () => { const n = S?.needs.find((x) => x.id === $('#needPick').value); if (n) $('#needQty').value = n.wanted ?? n.asked; };
$('#needPick').onchange = showAsked;
$('#changeNeed').onclick = async () => {
  const id = $('#needPick').value, typed = $('#needQty').value;
  if (!/^\d+$/.test(typed)) { $('#needMsg').innerHTML = '<div class="alert">Enter a whole number, 0 or more.</div>'; return; }
  const r = await api('need', { need: id, asked: +typed });
  if (r.ok) { $('#moves').innerHTML = ''; $('#planNote').textContent = ''; lastPlan = null; }
  await refresh();
  if (!r.ok) { $('#needMsg').innerHTML = `<div class="alert">${why(r)}</div>`; return; }
  if (!r.surplus) { $('#needMsg').innerHTML = `<div class="alert good">Request updated to ${r.applied}.</div>`; return; }
  const onWay = Math.min(r.surplus, S.needs.find((n) => n.id === id).claimed);
  $('#needMsg').innerHTML = onWay ? '' : `<div class="alert good">Request set to ${r.applied}. Already delivered above the new request: ${r.surplus}.</div>`;
};
// Adding to the drive: one press, one record, however slow the network is.
async function add(button, path, body, done) {
  button.disabled = true;
  const r = await api(path, body);
  $('#addMsg').innerHTML = r.ok ? `<div class="alert good">${done}</div>` : `<div class="alert">${why(r)}</div>`;
  await refresh(); button.disabled = false;
}
$('#addGift').onclick = () => {
  const qty = $('#giftQty').value, point = $('#giftPoint').value, type = $('#giftType').value;
  if (!/^[1-9]\d{0,2}$|^1000$/.test(qty)) { $('#addMsg').innerHTML = '<div class="alert">Enter 1 to 1000 items.</div>'; return; }
  add($('#addGift'), 'receive', { point, type, qty: +qty }, `${qty} ${type}${qty === '1' ? '' : 's'} added at ${esc(point)}.`);
};
$('#addShelter').onclick = () => {
  const shelter = $('#shName').value.trim(), asked = $('#shQty').value;
  if (!shelter || !/^[1-9]\d{0,2}$|^1000$/.test(asked)) { $('#addMsg').innerHTML = '<div class="alert">Give the shelter a name and ask for 1 to 1000 items.</div>'; return; }
  add($('#addShelter'), 'shelter', { shelter, place: $('#shPlace').value, type: $('#shType').value, asked: +asked, priority: +$('#shPri').value }, `${esc(shelter)} added.`);
};
$('#share').onclick = async () => {
  const link = driveLink();
  try { await navigator.clipboard.writeText(link); $('#shareMsg').textContent = 'Copied. Anyone with this link can see and change this drive. This demo copy lasts 24 hours.'; }
  catch { $('#shareMsg').textContent = link; }
};
$('#stress').onclick = async () => {
  const b = $('#stress'); b.disabled = true; $('#stressOut').textContent = 'Running…';
  const r = await api('stress', { volunteers: +$('#vols').value, lot: 'L1', need: 'N1' });
  if (!r.audit) { $('#stressOut').textContent = r.error || 'The test could not run.'; b.disabled = false; return; }
  const real = r.engine === 'DynamoDB';
  $('#stressOut').innerHTML = `<div class="big ${r.audit.ok ? 'good' : 'badc'}">${r.won} granted · ${r.refused} refused</div><div class="mute">${r.volunteers} claims at the same time, in ${r.ms} ms on ${real ? 'DynamoDB transactions' : 'the in-memory test store, which runs calls one after another, so this is not a real race'}. ${r.audit.ok ? 'The counts add up.' : 'THE COUNTS DO NOT ADD UP'}</div>`;
  b.disabled = false; await refresh();
};
$('#myName').value = me; $('#myName').disabled = Boolean(user);
$('#myName').onchange = () => {
  const typed = $('#myName').value.trim().slice(0, 40);
  localStorage.setItem('rl_names', JSON.stringify([...new Set([...usedNames(), me])].slice(-5)));
  if (params.has('v')) { params.delete('v'); history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '')); }
  if (typed) localStorage.setItem('rl_name', typed); else localStorage.removeItem('rl_name');
  me = typed || spare; $('#myName').value = me; painted.clear(); refresh();
};
$('#reset').onclick = async () => { const rb = $('#reset');
  if (!rb.dataset.sure) {   // the first tap asks, the second does it
    rb.dataset.sure = '1'; rb.textContent = 'Tap again to reset';
    setTimeout(() => { if (rb.dataset.sure) { delete rb.dataset.sure; rb.textContent = 'Reset demo data'; } }, 4000); return;
  }
  delete rb.dataset.sure; rb.disabled = true; rb.textContent = 'Resetting…';
  const done = await api('seed', {}); painted.clear();
  if (!done.lots) { say(done); rb.disabled = false; rb.textContent = 'Reset demo data'; await refresh(); return; } $('#volMsg').innerHTML = ''; $('#moves').innerHTML = ''; $('#planNote').textContent = ''; $('#stressOut').textContent = ''; $('#needMsg').innerHTML = ''; $('#addMsg').innerHTML = ''; $('#shareMsg').textContent = ''; askedShown = false; await refresh(); rb.disabled = false; rb.textContent = 'Reset demo data'; };
refresh(); setInterval(() => { if (!document.hidden && !busy) refresh(); }, 2000);   // a hidden tab costs nothing

$('#proof').onclick = () => { $('#proof').hidden = true; };
