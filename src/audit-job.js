// Scheduled consistency check. Runs the ledger audit and publishes the result as a CloudWatch metric
// (Embedded Metric Format: a structured log line CloudWatch turns into a metric, no extra API calls).
import { be } from './app.js';

export const handler = async () => {
  const a = await be.audit();
  console.log(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'ReliefLedger', Dimensions: [[]], Metrics: [{ Name: 'AuditFailures', Unit: 'Count' }, { Name: 'UnitsTotal', Unit: 'Count' }] }] },
    AuditFailures: a.ok ? 0 : a.problems.length,
    UnitsTotal: a.lotTotal,
    problems: a.problems,
  }));
  return { ok: a.ok };
};
