// Scheduled consistency check. Runs the ledger audit and publishes the result as a CloudWatch metric
// (Embedded Metric Format: a structured log line CloudWatch turns into a metric, no extra API calls).
import { be } from './app.js';

export const handler = async () => {
  const swept = await be.sweep();   // hand back claims whose volunteer vanished
  const a = await be.audit();
  console.log(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'ReliefLedger', Dimensions: [[]], Metrics: [{ Name: 'AuditFailures', Unit: 'Count' }, { Name: 'UnitsTotal', Unit: 'Count' }] }] },
    AuditFailures: a.ok ? 0 : a.problems.length,
    UnitsTotal: a.lotTotal,
    problems: a.problems, expiredClaimsReleased: swept.released,
  }));
  return { ok: a.ok };
};
