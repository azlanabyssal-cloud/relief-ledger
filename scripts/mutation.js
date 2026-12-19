// Mutation testing for the ledger: break one rule at a time and check the tests notice.
// A surviving mutant means a rule nobody is checking. Run: node scripts/mutation.js
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const M = [
  ['claim ignores lot stock', 'check: (l) => l && l.available >= qty', 'check: (l) => !!l', 'ledger.js'],
  ['claim ignores shelter need', 'check: (n) => n && n.asked - n.claimed - n.delivered >= qty, apply: (n) => ({ ...n, claimed: n.claimed + qty', 'check: (n) => !!n, apply: (n) => ({ ...n, claimed: n.claimed + qty', 'ledger.js'],
  // (The transaction-level 'id not already used' check is unreachable in this engine: the early idempotency check
  // answers first, and the engine is single-threaded. On DynamoDB the same guard is attribute_not_exists, tested in ddb-race.)
  ['claim treats a reused id with different details as a retry', 'return sameClaim(prior, volunteer, lotId, needId, qty) ?', 'return true ?', 'ledger.js'],
  ['reassign ignores that the claim already moved', "if (from !== undefined && c.needId !== from) return", 'if (false) return', 'ledger.js'],
  ['claim skips the item-type check', 'if (lot.type !== need.type) return', 'if (false) return', 'ledger.js'],
  ['claim accepts zero or fractional quantity', "if (!(qty > 0) || !Number.isInteger(qty)) return", 'if (false) return', 'ledger.js'],
  ['claim takes stock the wrong way', 'available: l.available - qty, v: l.v + 1 }) },\n    { key: needKey(needId)', 'available: l.available + qty, v: l.v + 1 }) },\n    { key: needKey(needId)', 'ledger.js'],
  ['deliver works on a released claim', "check: (x) => x && isOpen(x.state), apply: (x) => ({ ...x, state: 'delivered' })", "check: (x) => !!x, apply: (x) => ({ ...x, state: 'delivered' })", 'ledger.js'],
  ['release works on a delivered claim', "check: (x) => x && isOpen(x.state), apply: (x) => ({ ...x, state: 'released' })", "check: (x) => !!x, apply: (x) => ({ ...x, state: 'released' })", 'ledger.js'],
  ['deliver forgets to move units to delivered', 'claimed: n.claimed - c.qty, delivered: n.delivered + c.qty', 'claimed: n.claimed - c.qty, delivered: n.delivered', 'ledger.js'],
  ['release forgets to return units to the lot', 'available: l.available + c.qty, v: l.v + 1', 'available: l.available, v: l.v + 1', 'ledger.js'],
  ['reassign skips the item-type check', 'if (n1.type !== n2.type) return', 'if (false) return', 'ledger.js'],
  ['reassign lets a shelter take more than it needs', 'check: (n) => n && n.asked - n.claimed - n.delivered >= c.qty, apply: (n) => ({ ...n, claimed: n.claimed + c.qty', 'check: (n) => !!n, apply: (n) => ({ ...n, claimed: n.claimed + c.qty', 'ledger.js'],
  ['reassign does not free the old shelter', 'apply: (n) => freed(n, c.qty) },\n    { key: needKey(newNeedId)', 'apply: (n) => n },\n    { key: needKey(newNeedId)', 'ledger.js'],
  ['need change can strand units (drops below committed)', 'const applied = Math.max(newAsked, committed);', 'const applied = newAsked;', 'ledger.js'],
  ['need change misreports the surplus', 'surplus: Math.max(0, committed - newAsked)', 'surplus: 0', 'ledger.js'],
  ['audit ignores conservation', "if (sums.available + sums.claimed + sums.delivered !== sums.lotTotal) problems.push('units not conserved');", '', 'ledger.js'],
  ['audit ignores over-claim', "if (v.claimed + v.delivered > v.asked) problems.push(`${k} over-claimed`);", '', 'ledger.js'],
  ['the timer takes back items already in hand', "c.state === 'claimed' && c.expiresAt <= now", "isOpen(c.state) && c.expiresAt <= now", 'ledger.js'],
  ['pickup works on a finished claim', "check: (x) => x && x.state === 'claimed', apply: (x) => ({ ...x, state: 'picked' })", "check: (x) => !!x, apply: (x) => ({ ...x, state: 'picked' })", 'ledger.js'],
  ['a repeated donation counts twice', "if (prior) return prior.point === point", "if (false) return prior.point === point", 'ledger.js'],
  ['a donation adds to the total but not the shelf', 'available: l.available + qty, total: l.total + qty', 'available: l.available, total: l.total + qty', 'ledger.js'],
  ['no limit on shelter requests', ">= MAX_SHELTERS) return", ">= 1e9) return", 'ledger.js'],
  ['a shelter can confirm what was never delivered', "x && x.state === 'delivered', apply: (x) => ({ ...x, confirmed: true })", "!!x, apply: (x) => ({ ...x, confirmed: true })", 'ledger.js'],
  // The engine AWS runs.
  ['AWS: confirms what was never delivered', "'#s = :d AND attribute_not_exists(confirmed)'", "'attribute_not_exists(confirmed) OR #s = :d'", 'ledger-ddb.js'],
  ['AWS: claim ignores lot stock', "ConditionExpression: 'available >= :q'", "ConditionExpression: 'attribute_exists(pk)'", 'ledger-ddb.js'],
  ['AWS: claim ignores shelter need', "UpdateExpression: 'SET claimed = claimed + :q, remaining = remaining - :q, v = v + :one', ConditionExpression: 'remaining >= :q', ExpressionAttributeValues: { ':q': qty", "UpdateExpression: 'SET claimed = claimed + :q, remaining = remaining - :q, v = v + :one', ConditionExpression: 'remaining >= :q OR remaining < :q', ExpressionAttributeValues: { ':q': qty", 'ledger-ddb.js'],
  ['AWS: a claim id can be used twice', "expiresAt: now + ttlMs }, ConditionExpression: 'attribute_not_exists(pk)'", "expiresAt: now + ttlMs }", 'ledger-ddb.js'],
  ['AWS: the claim write ignores which shelter it points at', "ConditionExpression: '#s = :c AND needId = :n'", "ConditionExpression: '#s = :c OR needId <> :n'", 'ledger-ddb.js'],
  ['AWS: a repeated donation counts twice', "qty }, ConditionExpression: 'attribute_not_exists(pk)' } },", "qty } } },", 'ledger-ddb.js'],
  ['AWS: the timer takes back items already in hand', "release(db, c.id, (s) => s === 'claimed')", "release(db, c.id)", 'ledger-ddb.js'],
  ['AWS: a cut request is forgotten', "${cut ? ', wanted = :w' : ' REMOVE wanted'}", "${cut ? ', ignored = :w' : ''}", 'ledger-ddb.js'],
  ['planner ignores priority', 'edge(1 + L + j, T, n.remaining, -BIG * n.priority)', 'edge(1 + L + j, T, n.remaining, -BIG)', 'planner.js'],
  ['planner ignores distance', 'Math.round(km(l.at, n.at) * 100)', '0', 'planner.js'],
  ['planner can mix item types', 'if (l.type === n.type && l.available > 0', 'if (l.available > 0', 'planner.js'],
  ['planner oversupplies a shelter', 'edge(1 + L + j, T, n.remaining,', 'edge(1 + L + j, T, n.remaining * 2,', 'planner.js'],
];

// The DynamoDB mutants need DynamoDB Local on port 8000; without it those tests skip and every one would survive.
let killed = 0; const survivors = [];
for (const [name, find, replace, file] of M) {
  const dir = mkdtempSync(join(tmpdir(), 'mut-'));
  cpSync(root, dir, { recursive: true, filter: (s) => !s.includes('node_modules') && !s.includes('.git') });
  const p = join(dir, 'src', file); const src = readFileSync(p, 'utf8');
  if (!src.includes(find)) { console.log(`?? mutation text not found: ${name}`); rmSync(dir, { recursive: true }); continue; }
  writeFileSync(p, src.replace(find, replace));
  const tests = file === 'ledger-ddb.js' ? ['test/ddb-race.test.js', 'test/review-fixes.test.js', 'test/features.test.js', 'test/consistency.test.js'] : ['test/ledger.test.js', 'test/planner.test.js', 'test/planner-exhaustive.test.js', 'test/features.test.js'];
  cpSync(join(root, 'node_modules'), join(dir, 'node_modules'), { recursive: true });
  const r = spawnSync('node', ['--test', ...tests], { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) killed++; else survivors.push(name);
  rmSync(dir, { recursive: true });
}
console.log(`Mutants killed: ${killed}/${M.length}`);
if (survivors.length) console.log('Survived (rules nothing checks):\n - ' + survivors.join('\n - '));
