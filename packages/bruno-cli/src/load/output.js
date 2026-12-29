/**
 * Text output for `bru load`: one line per progress update, the final summary,
 * and the `list` and `show` views. Plain text so it reads the same in a
 * terminal and in a CI log; colour only where the terminal supports it.
 */
const chalk = require('chalk');
const { describeRule, formatRuleValue, describePlan, durationSecOf, isRateMode, ranOnText, targetOf } = require('@usebruno/load');

const ms = (value) => (value === null || value === undefined ? '–' : value < 10 ? `${value.toFixed(1)} ms` : `${Math.round(value).toLocaleString()} ms`);
const pct = (value) => `${((value || 0) * 100).toFixed(1)}%`;
const clock = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
};
const pad = (text, width) => String(text).padEnd(width);
const padLeft = (text, width) => String(text).padStart(width);

// "Ramp up to 200 users · 5m": the load and length, from the tab's settings.
const describeLoad = (config) => {
  const rate = isRateMode(config);
  const max = rate ? Number(config.rps) : Number(config.vus);
  const unit = rate ? 'requests/s' : max === 1 ? 'user' : 'users';
  const shape = { fixed: 'Fixed', ramp: 'Ramp up to', spike: 'Spike to', peak: 'Peak of' }[config.profileType] || 'Fixed';
  return `${shape} ${max.toLocaleString()} ${unit}`;
};

const describeLength = (config) => {
  const seconds = durationSecOf(config);
  return seconds % 60 === 0 ? `${seconds / 60}m` : `${seconds}s`;
};

const progressLine = (event) => {
  const totals = event.totals || {};
  const parts = [
    chalk.dim(`[${clock(event.elapsedSec)}]`),
    `users ${padLeft(event.activeVirtualUsers ?? 0, 4)}`,
    `req/s ${padLeft(Math.round(event.latest?.rps ?? totals.rps ?? 0), 5)}`,
    `p95 ${padLeft(ms(event.latest?.latency?.p95 ?? totals.latency?.p95), 8)}`,
    `errors ${padLeft(pct(totals.errorRate), 6)}`
  ];
  if (event.latest?.saturated) parts.push(chalk.yellow('machine busy'));
  return parts.join('  ');
};

const ruleLine = (rule) => {
  const mark = rule.passed ? chalk.green('✓') : rule.passed === false ? chalk.red('✗') : chalk.dim('–');
  const scope = rule.scopeLabel && rule.scopeLabel !== 'Whole test' ? `${rule.scopeLabel}: ` : '';
  const actual = rule.passed === false ? chalk.red(formatRuleValue(rule.metric, rule.actual)) : formatRuleValue(rule.metric, rule.actual);
  return `  ${mark} ${pad(`${scope}${describeRule(rule)}`, 44)} ${actual}`;
};

const summary = ({ report, verdict, reportFiles }) => {
  const lines = [''];
  const { totals } = report;
  const headline = {
    passed: chalk.green.bold('Result: PASSED'),
    failed: chalk.red.bold('Result: FAILED'),
    unreliable: chalk.blue.bold('Result: UNRELIABLE'),
    skipped: chalk.yellow.bold('Result: NOT RUN')
  }[verdict.kind];
  lines.push(`${headline}  ${chalk.dim(verdict.reason)}`);
  lines.push(`  Requests ${totals.count.toLocaleString()} · ${(totals.rps || 0).toFixed(1)} req/s · failed ${totals.failed.toLocaleString()} (${pct(totals.errorRate)})`);
  lines.push(`  Response time p50 ${ms(totals.latency.p50)} · p95 ${ms(totals.latency.p95)} · p99 ${ms(totals.latency.p99)} · max ${ms(totals.latency.max)}`);
  if (report.thresholds?.length) {
    lines.push('', 'Fail conditions');
    report.thresholds.forEach((rule) => lines.push(ruleLine(rule)));
  }
  if (report.byRequest?.length) {
    lines.push('', chalk.dim(`  ${pad('request', 32)} ${padLeft('req/s', 7)} ${padLeft('p50', 9)} ${padLeft('p95', 9)} ${padLeft('p99', 9)} ${padLeft('errors', 7)}`));
    report.byRequest.forEach((row) => {
      lines.push(`  ${pad(row.name.slice(0, 32), 32)} ${padLeft((row.rps || 0).toFixed(1), 7)} ${padLeft(ms(row.latency.p50), 9)} ${padLeft(ms(row.latency.p95), 9)} ${padLeft(ms(row.latency.p99), 9)} ${padLeft(row.failed ?? row.httpErrors + row.transportErrors + row.scriptErrors, 7)}`);
    });
  }
  const machine = report.machine;
  if (machine) lines.push('', `Machine   ${machine.workers} workers · peak CPU ${Math.round(machine.peakCpuPercent)}% · ${verdict.kind === 'unreliable' ? chalk.blue('too busy, numbers include client delay') : chalk.green('results reliable')}`);
  if (report.runEnvironment) lines.push(`Ran on    ${ranOnText(report.runEnvironment)}`, `Target    ${targetOf(report.runEnvironment)}`);
  const warnings = (report.warnings || []).filter((warning) => !warning.includes('was saturated'));
  if (warnings.length) {
    lines.push('', 'Warnings');
    warnings.forEach((warning) => lines.push(`  ${chalk.yellow('!')} ${warning}`));
  }
  if (reportFiles.length) lines.push(`Reports   ${reportFiles.join(' · ')}`);
  return lines.join('\n');
};

const listView = (entries) => {
  if (!entries.length) return 'No saved load tests in load-tests/. Save one from the app\'s Load Test tab.';
  const lines = [chalk.dim(`${pad('name', 22)} ${pad('requests', 9)} ${pad('load', 26)} ${pad('length', 7)} fail conditions`)];
  entries.forEach((entry) => {
    if (entry.error) {
      lines.push(`${chalk.bold(pad(entry.id, 22))} ${chalk.red(entry.error)}`);
      return;
    }
    const { config, file } = entry;
    lines.push(`${chalk.bold(pad(entry.id, 22))} ${pad(file.requests.length, 9)} ${pad(describeLoad(config), 26)} ${pad(describeLength(config), 7)} ${(file.rules || []).length}`);
  });
  lines.push('', chalk.dim(`${entries.length} load test${entries.length === 1 ? '' : 's'} in load-tests/ · run one with: bru load <name>`));
  return lines.join('\n');
};

const showView = ({ id, filePath, file, config, missing }) => {
  const lines = [`${chalk.bold(id)}   ${chalk.dim(filePath)}`, ''];
  lines.push(`Name        ${file.name}`);
  if (file.setup?.length) lines.push(`Setup       ${file.setup.join(' → ')} ${chalk.dim(config.setupScope === 'user' ? '(once per user)' : '(once per test)')}`);
  lines.push(`Requests    ${file.requests.join(' → ')}`);
  if (file.teardown?.length) lines.push(`Teardown    ${file.teardown.join(' → ')}`);
  lines.push(`Load        ${describePlan(config)}`);
  if (file.data?.file) lines.push(`Data        ${file.data.file} · ${file.data.mode || 'user'}`);
  const rules = (config.rules || []).map((rule) => describeRule({ ...rule, value: ['errorRate', 'failureRate'].includes(rule.metric) ? Number(rule.value) / 100 : Number(rule.value) }) + (rule.scope && rule.scope !== 'test' ? ` (${rule.scope.replace(/^request:/, '')})` : '') + (rule.abortOnFail ? ' · stops early' : ''));
  lines.push(`Passes if   ${rules.length ? rules.join(' · ') : 'no fail conditions'}`);
  lines.push(`Options     scripts ${config.scriptsEnabled ? 'on' : 'off'} · workers ${config.maxWorkers}${config.sharedSandbox ? ' · reused sandboxes' : ''}`);
  if (config.allowHosts?.length) lines.push(`Allowed     ${config.allowHosts.join(', ')}`);
  if (missing.length) lines.push('', chalk.red(`Missing requests: ${missing.join(', ')}`));
  return lines.join('\n');
};

module.exports = { progressLine, summary, listView, showView, describeLoad, describeLength, clock };
