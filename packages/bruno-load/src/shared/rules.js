/**
 * Pass/fail rules as the setup screen edits them, and how they're sent and shown.
 *
 * In the config a rule is { id, metric, op, value, scope, abortOnFail } with the value in
 * display units (ms, % or per second). The engine takes rates as fractions, so
 * `toThresholds` converts. `scope` is 'test' or 'request:<label>'.
 */

const RULE_METRICS = [
  { value: 'p95', label: 'P95 response', unit: 'ms', op: '<', defaultValue: 500 },
  { value: 'p99', label: 'P99 response', unit: 'ms', op: '<', defaultValue: 1000 },
  { value: 'p90', label: 'P90 response', unit: 'ms', op: '<', defaultValue: 400 },
  { value: 'mean', label: 'Avg. response', unit: 'ms', op: '<', defaultValue: 300 },
  { value: 'max', label: 'Max response', unit: 'ms', op: '<', defaultValue: 3000 },
  { value: 'errorRate', label: 'Error %', unit: '%', op: '<', defaultValue: 1 },
  { value: 'failureRate', label: 'Failed checks %', unit: '%', op: '<', defaultValue: 1 },
  { value: 'rps', label: 'Requests/s', unit: '/s', op: '>', defaultValue: 50 }
];

const RULE_OPERATORS = [
  { value: '<', label: 'below' },
  { value: '>', label: 'above' }
];

const metricOf = (metric) => RULE_METRICS.find((entry) => entry.value === metric) || { value: metric, label: metric, unit: '', op: '<' };
const isPercent = (metric) => metricOf(metric).unit === '%';

let counter = 0;
const newRuleId = () => `rule-${Date.now().toString(36)}-${(counter += 1)}`;

const newRule = (metric = 'p95') => {
  const definition = metricOf(metric);
  return { id: newRuleId(), metric, op: definition.op, value: definition.defaultValue, scope: 'test', abortOnFail: false };
};

// Rules for a config; older configs only had a P95 limit and an error-rate limit.
const rulesOf = (config) => (Array.isArray(config.rules)
  ? config.rules
  : [
      { id: 'default-p95', metric: 'p95', op: '<', value: config.p95Limit ?? 500, scope: 'test', abortOnFail: false },
      { id: 'default-errors', metric: 'errorRate', op: '<', value: config.errorRateLimit ?? 1, scope: 'test', abortOnFail: false }
    ]);

// Changing the metric resets the comparison and value to that metric's defaults.
const withMetric = (rule, metric) => {
  const definition = metricOf(metric);
  return { ...rule, metric, op: definition.op, value: definition.defaultValue };
};

const toThresholds = (rules) => rules
  .filter((rule) => rule.value !== '' && Number.isFinite(Number(rule.value)))
  .map((rule) => ({
    metric: rule.metric,
    op: rule.op,
    value: isPercent(rule.metric) ? Number(rule.value) / 100 : Number(rule.value),
    scope: rule.scope || 'test',
    abortOnFail: Boolean(rule.abortOnFail)
  }));

// Display a value in the metric's unit; rates arrive from the engine as fractions.
const formatRuleValue = (metric, value) => {
  if (value === null || value === undefined) return '–';
  const { unit } = metricOf(metric);
  if (unit === '%') return `${(value * 100).toFixed(2)}%`;
  if (unit === 'ms') return `${value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString()} ms`;
  if (unit === '/s') return `${value.toFixed(1)}/s`;
  return `${value}`;
};

// "P95 response below 300 ms" for a threshold (engine units).
const describeRule = (threshold) => `${metricOf(threshold.metric).label} ${String(threshold.op).startsWith('>') ? 'above' : 'below'} ${formatRuleValue(threshold.metric, threshold.value)}`;

const unitOf = (metric) => metricOf(metric).unit;

/**
 * Where a rule can apply: the whole test, or one request, labelled as the
 * engine labels them ("Login", "Login (2)" for a second request of that name).
 */
const scopeOptions = (requests = []) => {
  const options = [{ value: 'test', label: 'Whole test' }];
  const seen = {};
  requests.forEach((request) => {
    seen[request.name] = (seen[request.name] || 0) + 1;
    const label = seen[request.name] > 1 ? `${request.name} (${seen[request.name]})` : request.name;
    options.push({ value: `request:${label}`, label });
  });
  return options;
};

module.exports = {
  RULE_METRICS,
  RULE_OPERATORS,
  newRuleId,
  newRule,
  rulesOf,
  withMetric,
  toThresholds,
  formatRuleValue,
  describeRule,
  unitOf,
  scopeOptions
};
