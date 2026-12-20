// Scheduled consistency check over EVERY ledger (the shared one and each visitor's). Hands back claims whose
// volunteer vanished, audits the books, and publishes the result as a CloudWatch metric (Embedded Metric
// Format: a structured log line CloudWatch turns into a metric, no extra API calls).
import { everyLedger, recordAudit } from './app.js';

export const handler = async () => {
  let ledgers = 0, broken = 0, units = 0, released = 0; const problems = [];
  const all = await everyLedger();
  const one = async (l) => {
    ledgers++;
    try {
      released += (await l.sweep()).released;
      const a = await l.audit();
      units += a.lotTotal;
      if (!a.ok) { broken++; problems.push(...a.problems); }
    } catch (e) { broken++; problems.push(String(e.message || e)); }   // one bad ledger must not stop the rest
  };
  for (let i = 0; i < all.length; i += 20) await Promise.all(all.slice(i, i + 20).map(one));   // 20 at a time: thousands of visitor copies must fit one run
  await recordAudit({ at: Date.now(), ledgers, broken });
  console.log(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: process.env.METRIC_NS || 'ReliefLedger', Dimensions: [[]], Metrics: [{ Name: 'AuditFailures', Unit: 'Count' }, { Name: 'UnitsTotal', Unit: 'Count' }, { Name: 'LedgersChecked', Unit: 'Count' }] }] },
    AuditFailures: broken, UnitsTotal: units, LedgersChecked: ledgers, problems: problems.slice(0, 20), expiredClaimsReleased: released,
  }));
  return { ok: broken === 0, ledgers };
};
