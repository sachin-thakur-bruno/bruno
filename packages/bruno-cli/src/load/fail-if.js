/**
 * --fail-if "p95 > 500ms": a condition that fails the run when true. The engine
 * takes pass rules, so the comparison is turned round ("p95 < 500ms passes").
 */
const { SetupError } = require('./context');

const METRIC_ALIASES = {
  p50: 'p50',
  p90: 'p90',
  p95: 'p95',
  p99: 'p99',
  avg: 'mean',
  mean: 'mean',
  max: 'max',
  error_rate: 'errorRate',
  errorrate: 'errorRate',
  errors: 'errorRate',
  failed_checks: 'failureRate',
  failurerate: 'failureRate',
  rps: 'rps'
};
const RATE_METRICS = new Set(['errorRate', 'failureRate']);
const OPPOSITE = { '>': '<=', '>=': '<', '<': '>=', '<=': '>' };

const parseFailIf = (expression) => {
  const match = String(expression).trim().match(/^([a-z_0-9]+)\s*(>=|<=|>|<)\s*(\d+(?:\.\d+)?)\s*(ms|s|%)?$/i);
  if (!match) throw new SetupError(`--fail-if "${expression}" isn't understood. Use for example "p95 > 500ms", "error_rate > 1%" or "rps < 50".`);
  const metric = METRIC_ALIASES[match[1].toLowerCase()];
  if (!metric) throw new SetupError(`--fail-if: unknown metric "${match[1]}". Use p50, p90, p95, p99, avg, max, error_rate, failed_checks or rps.`);
  const amount = Number(match[3]);
  const unit = (match[4] || '').toLowerCase();
  let value = amount;
  if (RATE_METRICS.has(metric)) value = amount / 100;
  else if (unit === 's') value = amount * 1000;
  return { metric, op: OPPOSITE[match[2]], value, scope: 'test', abortOnFail: false };
};

module.exports = { parseFailIf };
