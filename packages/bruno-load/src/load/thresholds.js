/**
 * Pass/fail rules ("thresholds"), evaluated on the run totals or a part of them.
 *
 * A rule is `{ metric, op, value, scope?, abortOnFail? }`, for example
 *   { metric: 'p95', op: '<', value: 500 }                                  whole test
 *   { metric: 'p95', op: '<', value: 300, scope: 'request:Pay' }              one request
 * Rates are fractions (0.01 = 1%); times are milliseconds. `abortOnFail` stops the run
 * as soon as the rule fails (checked once a second, after a short grace period).
 */
const METRICS = {
  mean: (stats) => stats.latency?.mean ?? null,
  p50: (stats) => stats.latency?.p50 ?? null,
  p90: (stats) => stats.latency?.p90 ?? null,
  p95: (stats) => stats.latency?.p95 ?? null,
  p99: (stats) => stats.latency?.p99 ?? null,
  max: (stats) => stats.latency?.max ?? null,
  errorRate: (stats) => stats.errorRate ?? null,
  failureRate: (stats) => stats.failureRate ?? null,
  checksFailed: (stats) => stats.checksFailed ?? null,
  rps: (stats) => stats.rps ?? null,
  count: (stats) => stats.count ?? null
};

const OPERATORS = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b
};

// Rules don't fail on too little data: "Pay P95 < 300" isn't judged before Pay has run.
const MIN_REQUESTS_FOR_ABORT = 20;

const scopeOf = (rule) => {
  const scope = rule.scope || 'test';
  if (scope.startsWith('request:')) return { type: 'request', key: scope.slice(8) };
  return { type: 'test', key: null };
};

/**
 * `results` is { overall, byRequest: [{ name, ... }] },
 * or, for older callers, just the overall totals.
 */
const evaluateThresholds = (thresholds = [], results = {}) => {
  const { overall, byRequest = [] } = results.latency || results.errorRate !== undefined ? { overall: results } : results;
  return thresholds.map((threshold) => {
    const read = METRICS[threshold.metric];
    const compare = OPERATORS[threshold.op];
    const scope = scopeOf(threshold);
    if (!read || !compare) return { ...threshold, actual: null, passed: false, error: 'Unknown metric or operator' };
    let stats = overall;
    let scopeLabel = 'Whole test';
    if (scope.type === 'request') {
      stats = byRequest.find((row) => row.name === scope.key);
      scopeLabel = scope.key;
    }
    if (!stats || stats.count === 0) return { ...threshold, scopeLabel, actual: null, count: 0, passed: null, error: 'No requests ran for this rule' };
    const actual = read(stats);
    return { ...threshold, scopeLabel, actual, count: stats.count, passed: actual !== null && compare(actual, threshold.value) };
  });
};

// The first stop-on-fail rule that is failing with enough data behind it, or null.
const firstAbortingFailure = (evaluated) => evaluated.find((result) => result.abortOnFail && result.passed === false && result.count >= MIN_REQUESTS_FOR_ABORT) || null;

module.exports = { evaluateThresholds, firstAbortingFailure, METRICS };
