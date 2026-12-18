// The planner decides which collection point should send how many units to which shelter.
// It is a minimum-cost flow, solved exactly (successive shortest paths). Objective, in order:
//   1. serve as much PRIORITY-WEIGHTED need as possible (a shelter with sick children outranks a tidy-up),
//   2. among those plans, move the units the shortest total distance.
// A greedy "nearest first" baseline is included so the gain can be measured, not claimed.

const BIG = 100000; // one unit of priority-1 need is worth more than 100 km of driving, so need always wins

export function km(a, b) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// lots:  [{ id, type, available, at: {lat, lon} }]
// needs: [{ id, type, remaining, priority (1..5), at: {lat, lon} }]
export function plan(lots, needs) {
  const L = lots.length, N = needs.length;
  const S = 0, T = 1 + L + N;
  const g = Array.from({ length: T + 1 }, () => []);
  const edge = (u, v, cap, cost) => {
    g[u].push({ to: v, cap, cost, rev: g[v].length });
    g[v].push({ to: u, cap: 0, cost: -cost, rev: g[u].length - 1 });
  };
  lots.forEach((l, i) => edge(S, 1 + i, l.available, 0));
  needs.forEach((n, j) => edge(1 + L + j, T, n.remaining, -BIG * n.priority));
  const mid = [];
  lots.forEach((l, i) => needs.forEach((n, j) => {
    if (l.type === n.type && l.available > 0 && n.remaining > 0) {
      mid.push([i, j, g[1 + i].length]);
      edge(1 + i, 1 + L + j, Math.min(l.available, n.remaining), Math.round(km(l.at, n.at) * 100));
    }
  }));
  // Successive shortest augmenting paths (SPFA handles the negative costs).
  for (;;) {
    const dist = Array(T + 1).fill(Infinity), inq = Array(T + 1).fill(false), prev = Array(T + 1).fill(null);
    dist[S] = 0; const q = [S];
    while (q.length) {
      const u = q.shift(); inq[u] = false;
      g[u].forEach((e, k) => { if (e.cap > 0 && dist[u] + e.cost < dist[e.to]) { dist[e.to] = dist[u] + e.cost; prev[e.to] = [u, k]; if (!inq[e.to]) { inq[e.to] = true; q.push(e.to); } } });
    }
    if (!(dist[T] < 0)) break; // no remaining path that improves the objective
    let f = Infinity;
    for (let v = T; v !== S; v = prev[v][0]) f = Math.min(f, g[prev[v][0]][prev[v][1]].cap);
    for (let v = T; v !== S; v = prev[v][0]) { const [u, k] = prev[v]; g[u][k].cap -= f; g[v][g[u][k].rev].cap += f; }
  }
  const moves = [];
  for (const [i, j, k] of mid) {
    const e = g[1 + i][k];
    const sent = Math.min(lots[i].available, needs[j].remaining) - e.cap;
    if (sent > 0) moves.push({ lot: lots[i].id, need: needs[j].id, type: lots[i].type, qty: sent, km: km(lots[i].at, needs[j].at) });
  }
  return summarize(moves, needs);
}

export function greedy(lots, needs) {
  const stock = lots.map((l) => ({ ...l })), moves = [];
  for (const n of [...needs].sort((a, b) => b.priority - a.priority)) {
    let want = n.remaining;
    for (const l of stock.filter((x) => x.type === n.type && x.available > 0).sort((a, b) => km(a.at, n.at) - km(b.at, n.at))) {
      if (want <= 0) break;
      const q = Math.min(want, l.available); l.available -= q; want -= q;
      moves.push({ lot: l.id, need: n.id, type: n.type, qty: q, km: km(l.at, n.at) });
    }
  }
  return summarize(moves, needs);
}

function summarize(moves, needs) {
  const got = new Map();
  for (const m of moves) got.set(m.need, (got.get(m.need) || 0) + m.qty);
  const totalWeighted = needs.reduce((s, n) => s + n.priority * n.remaining, 0);
  const unmetWeighted = needs.reduce((s, n) => s + n.priority * (n.remaining - (got.get(n.id) || 0)), 0);
  return { moves, unmetWeighted, totalWeighted, unitKm: moves.reduce((s, m) => s + m.qty * m.km, 0) };
}

// What happens today when nobody coordinates: shelters are served in whatever order calls arrive,
// each from the nearest point that still has stock, with no regard for priority.
export function uncoordinated(lots, needs, rng = Math.random) {
  const order = needs.map((n) => [rng(), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const stock = lots.map((l) => ({ ...l })), moves = [];
  for (const n of order) {
    let want = n.remaining;
    for (const l of stock.filter((x) => x.type === n.type && x.available > 0).sort((a, b) => km(a.at, n.at) - km(b.at, n.at))) {
      if (want <= 0) break;
      const q = Math.min(want, l.available); l.available -= q; want -= q;
      moves.push({ lot: l.id, need: n.id, type: n.type, qty: q, km: km(l.at, n.at) });
    }
  }
  return summarize(moves, needs);
}
