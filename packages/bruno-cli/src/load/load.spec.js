const { parseFailIf } = require('./fail-if');
const { verdictOf, suggestName, applyOverrides, isLocalHost } = require('./run');

describe('bru load', () => {
  it('turns --fail-if conditions into pass rules in engine units', () => {
    expect(parseFailIf('p95 > 500ms')).toEqual({ metric: 'p95', op: '<=', value: 500, scope: 'test', abortOnFail: false });
    expect(parseFailIf('p99 >= 1.5s')).toMatchObject({ metric: 'p99', op: '<', value: 1500 });
    expect(parseFailIf('error_rate > 1%')).toMatchObject({ metric: 'errorRate', op: '<=', value: 0.01 });
    expect(parseFailIf('rps < 50')).toMatchObject({ metric: 'rps', op: '>=', value: 50 });
    expect(() => parseFailIf('p95 is slow')).toThrow('isn\'t understood');
    expect(() => parseFailIf('latency > 5')).toThrow('unknown metric');
  });

  it('decides the exit code from the report', () => {
    const report = (extra) => ({ thresholds: [], timeline: Array.from({ length: 30 }, () => ({ saturated: false })), workers: { crashed: 0 }, ...extra });
    expect(verdictOf(report())).toMatchObject({ kind: 'passed', code: 0 });
    expect(verdictOf(report({ thresholds: [{ passed: true }, { passed: false }] }))).toMatchObject({ kind: 'failed', code: 1 });
    expect(verdictOf(report({ setupTeardown: { skippedTest: true } }))).toMatchObject({ kind: 'skipped', code: 2 });
    expect(verdictOf(report({ timeline: Array.from({ length: 30 }, (_, index) => ({ saturated: index < 5 })) }))).toMatchObject({ kind: 'unreliable', code: 3 });
    expect(verdictOf(report({ workers: { crashed: 1 } }))).toMatchObject({ kind: 'unreliable', code: 3 });
  });

  it('suggests a saved load test for a typo', () => {
    expect(suggestName('chekout', ['checkout', 'smoke'])).toBe('checkout');
    expect(suggestName('smo', ['checkout', 'smoke'])).toBe('smoke');
    expect(suggestName('nightly', ['checkout', 'smoke'])).toBeNull();
  });

  it('applies command-line overrides for one run', () => {
    const saved = { loadBy: 'users', vus: 10, profileType: 'ramp', durationMin: 5, thinkTimeMs: 0, scriptsEnabled: true, maxWorkers: 'auto' };
    expect(applyOverrides(saved, { users: 50, duration: '90s', thinkTime: '1s', scripts: false, dedicated: true })).toMatchObject({ vus: 50, durationMin: 1.5, thinkTimeMs: 1000, scriptsEnabled: false, maxWorkers: 'max' });
    expect(applyOverrides(saved, { rate: 200, profile: 'fixed' })).toMatchObject({ loadBy: 'rate', rps: 200, profileType: 'fixed' });
    expect(() => applyOverrides(saved, { duration: 'soon' })).toThrow('--duration');
  });

  it('only treats this machine as safe to load without --allow-host', () => {
    expect(['localhost:4100', '127.0.0.1', '[::1]:8080', 'api.localhost'].every(isLocalHost)).toBe(true);
    expect(['staging.shop.com', '10.0.0.5', 'localhost.evil.com'].some(isLocalHost)).toBe(false);
  });
});
