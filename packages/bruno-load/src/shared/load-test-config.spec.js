const { configToLoadTest, loadTestToConfig, validateLoadTest, parseDuration, formatDuration, loadTestFileName, relativeToCollection } = require('./load-test-config');

const requests = [
  { uid: 'u-login', path: 'Auth/Login.bru' },
  { uid: 'u-list', path: 'Browse/List products.bru' },
  { uid: 'u-pay', path: 'Checkout/Pay.bru' },
  { uid: 'u-logout', path: 'Logout.bru' }
];

describe('saved load test files', () => {
  it('saves requests by path, in run order, without the ones left out', () => {
    const file = configToLoadTest({
      order: ['u-pay'],
      excludedItemUids: ['u-login', 'u-logout'],
      setupItemUids: ['u-login'],
      teardownItemUids: ['u-logout'],
      setupScope: 'user',
      loadBy: 'users',
      profileType: 'ramp',
      vus: 200,
      baseVus: 10,
      durationMin: 5,
      thinkTimeMs: 500,
      markers: { ramp: [0.2, 0.6] },
      rules: [{ id: 'a', metric: 'p95', op: '<', value: 500, scope: 'test' }, { id: 'b', metric: 'errorRate', op: '<', value: '1', scope: 'request:Pay', abortOnFail: true }]
    }, { name: 'Checkout', requests });

    expect(file).toEqual({
      version: 1,
      name: 'Checkout',
      requests: ['Checkout/Pay.bru', 'Browse/List products.bru'],
      runSetupAndTeardown: 'once-per-user',
      setup: ['Auth/Login.bru'],
      teardown: ['Logout.bru'],
      load: { by: 'users', profile: 'ramp', duration: '5m', users: 200, startUsers: 10, thinkTime: '500ms', shape: [0.2, 0.6] },
      rules: [{ metric: 'p95', op: '<', value: 500 }, { metric: 'errorRate', op: '<', value: 1, scope: 'request:Pay', stopEarly: true }],
      options: { scripts: true, reuseSandboxes: false, workers: 'auto' }
    });
    expect(validateLoadTest(file)).toEqual([]);
  });

  it('opens a file back into the same settings, and names requests it can\'t find', () => {
    const file = {
      version: 1,
      name: 'Checkout',
      requests: ['Checkout/Pay.bru', 'Browse/List products.bru', 'Gone/Old.bru'],
      setup: ['Auth/Login.bru'],
      load: { by: 'rate', profile: 'spike', rate: 300, startRate: 20, duration: '90s' },
      data: { file: 'load-tests/data/users.csv', mode: 'random' },
      rules: [{ metric: 'p99', op: '<', value: 900, stopEarly: true }],
      options: { scripts: false, workers: 3 },
      allowHosts: ['staging.shop.com']
    };
    const { config, missing } = loadTestToConfig(file, { requests, collectionPath: '/work/shop' });
    expect(missing).toEqual(['Gone/Old.bru']);
    expect(config.order).toEqual(['u-pay', 'u-list']);
    expect(config.excludedItemUids).toEqual(['u-login', 'u-logout']);
    expect(config.setupItemUids).toEqual(['u-login']);
    expect(config).toMatchObject({ loadBy: 'rate', profileType: 'spike', rps: 300, baseRps: 20, durationMin: 1.5, scriptsEnabled: false, maxWorkers: 3, setupScope: 'test', dataMode: 'random', allowHosts: ['staging.shop.com'] });
    expect(config.dataFile).toEqual({ path: '/work/shop/load-tests/data/users.csv', name: 'users.csv' });
    expect(config.rules).toEqual([{ id: 'rule-1', metric: 'p99', op: '<', value: 900, scope: 'test', abortOnFail: true }]);
  });

  it('round-trips the settings that matter', () => {
    const config = { order: [], excludedItemUids: ['u-logout'], loadBy: 'users', profileType: 'fixed', vus: 25, durationMin: 2, rules: [{ id: 'x', metric: 'p95', op: '<', value: 400, scope: 'test' }] };
    const back = loadTestToConfig(configToLoadTest(config, { name: 'Smoke', requests }), { requests }).config;
    expect(back).toMatchObject({ order: ['u-login', 'u-list', 'u-pay'], excludedItemUids: ['u-logout'], vus: 25, durationMin: 2, profileType: 'fixed' });
  });

  it('explains what is wrong with a file', () => {
    expect(validateLoadTest({ version: 9, requests: [], load: { profile: 'wave', duration: 'soon' }, rules: [{ metric: 'p95', op: '=', value: 'x' }] })).toEqual([
      'This file was saved by a newer version of Bruno (version 9).',
      '"requests" must list at least one request.',
      '"load.profile" must be one of fixed, ramp, spike, peak.',
      '"load.duration" must look like 30s, 5m or 1h.',
      'Rule 1 needs a metric, an op of < or > and a number value.'
    ]);
  });

  it('reads and writes durations, names and paths', () => {
    expect(parseDuration('2m', 'm')).toBe(120000);
    expect(parseDuration('90s', 'm')).toBe(90000);
    expect(parseDuration('500ms', 'ms')).toBe(500);
    expect(parseDuration(3, 'm')).toBe(3000);
    expect(parseDuration('soon')).toBeNull();
    expect(formatDuration(120000)).toBe('2m');
    expect(formatDuration(90000)).toBe('90s');
    expect(formatDuration(250)).toBe('250ms');
    expect(loadTestFileName('Black Friday!')).toBe('black-friday.load.yml');
    expect(relativeToCollection('C:\\work\\shop', 'C:\\work\\shop\\Auth\\Login.bru')).toBe('Auth/Login.bru');
    expect(relativeToCollection('/work/shop', '/elsewhere/users.csv')).toBeNull();
  });
});
