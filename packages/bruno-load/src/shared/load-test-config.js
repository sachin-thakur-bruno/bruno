/**
 * A saved load test (the contents of load-tests/<name>.load.yml) and the Load
 * Test tab's settings, converted both ways. Pure functions, shared by the app
 * and the CLI, so both read a file the same way.
 *
 * The file names requests by their path in the collection ("orders/create.bru"),
 * never by the app's internal ids, so it means the same thing on every machine.
 * It holds names and settings only: no variable values or secrets.
 */
const { rulesOf } = require('./rules');

const FILE_VERSION = 1;
const LOAD_TEST_DIR = 'load-tests';
const LOAD_TEST_EXTENSION = '.load.yml';

const DEFAULTS = {
  scriptsEnabled: true,
  sharedSandbox: false,
  maxWorkers: 'auto',
  setupScope: 'test',
  loadBy: 'users',
  profileType: 'fixed',
  vus: 20,
  baseVus: 5,
  rps: 100,
  baseRps: 10,
  durationMin: 2,
  thinkTimeMs: 0,
  dataMode: 'user'
};

const PROFILES = ['fixed', 'ramp', 'spike', 'peak'];
const DATA_MODES = ['user', 'sequential', 'random'];

// "checkout", "black-friday": the file name for a load test's display name.
const loadTestSlug = (name) => String(name || '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80);

const loadTestFileName = (name) => `${loadTestSlug(name)}${LOAD_TEST_EXTENSION}`;

// A path inside the collection with forward slashes, or null when it isn't inside.
const relativeToCollection = (collectionPath, filePath) => {
  if (!collectionPath || !filePath) return null;
  const base = String(collectionPath).replace(/\\/g, '/').replace(/\/+$/, '');
  const full = String(filePath).replace(/\\/g, '/');
  if (full === base || !full.startsWith(`${base}/`)) return null;
  return full.slice(base.length + 1);
};

// "2m", "90s", "500ms", "1.5m" or a plain number of `unit`.
const parseDuration = (value, unit = 's') => {
  if (typeof value === 'number') return unit === 'ms' ? value : value * 1000;
  const match = String(value ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const scale = { ms: 1, s: 1000, m: 60000, h: 3600000 }[(match[2] || unit).toLowerCase()];
  return amount * scale;
};

const formatDuration = (ms) => {
  if (!ms) return '0s';
  if (ms % 60000 === 0) return `${ms / 60000}m`;
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${ms}ms`;
};

const toNumber = (value, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== null ? Number(value) : fallback);

/**
 * The Load Test tab's settings → a load test file's contents.
 * `requests`: every request in the collection, in collection order, as { uid, path }.
 */
const configToLoadTest = (config, { name, requests = [], collectionPath } = {}) => {
  const settings = { ...DEFAULTS, ...config };
  const pathOf = new Map(requests.map((request) => [request.uid, request.path]));
  const excluded = new Set(settings.excludedItemUids || []);
  const order = settings.order || [];
  const listed = new Set(order);
  const ordered = [...order.filter((uid) => pathOf.has(uid)), ...requests.map((request) => request.uid).filter((uid) => !listed.has(uid))];
  const paths = (uids) => uids.map((uid) => pathOf.get(uid)).filter(Boolean);

  const load = {
    by: settings.loadBy === 'rate' ? 'rate' : 'users',
    profile: PROFILES.includes(settings.profileType) ? settings.profileType : 'fixed',
    duration: formatDuration(Math.round(toNumber(settings.durationMin, DEFAULTS.durationMin) * 60) * 1000)
  };
  if (load.by === 'rate') {
    load.rate = toNumber(settings.rps, DEFAULTS.rps);
    if (load.profile !== 'fixed') load.startRate = toNumber(settings.baseRps, DEFAULTS.baseRps);
  } else {
    load.users = toNumber(settings.vus, DEFAULTS.vus);
    if (load.profile !== 'fixed') load.startUsers = toNumber(settings.baseVus, DEFAULTS.baseVus);
    if (toNumber(settings.thinkTimeMs, 0)) load.thinkTime = formatDuration(toNumber(settings.thinkTimeMs, 0));
  }
  const markers = settings.markers?.[load.profile];
  if (Array.isArray(markers) && markers.length) load.shape = markers.map((value) => Math.round(value * 1000) / 1000);

  const file = {
    version: FILE_VERSION,
    name: String(name || 'Load test'),
    requests: paths(ordered.filter((uid) => !excluded.has(uid)))
  };
  const setup = paths(settings.setupItemUids || []);
  const teardown = paths(settings.teardownItemUids || []);
  if (setup.length || teardown.length) {
    file.runSetupAndTeardown = settings.setupScope === 'user' ? 'once-per-user' : 'once-per-test';
    if (setup.length) file.setup = setup;
    if (teardown.length) file.teardown = teardown;
  }
  file.load = load;
  if (settings.dataFile?.path) {
    file.data = {
      file: relativeToCollection(collectionPath, settings.dataFile.path) || settings.dataFile.path,
      mode: DATA_MODES.includes(settings.dataMode) ? settings.dataMode : 'user'
    };
  }
  file.rules = rulesOf(settings).map((rule) => {
    const entry = { metric: rule.metric, op: rule.op, value: toNumber(rule.value, null) };
    if (rule.scope && rule.scope !== 'test') entry.scope = rule.scope;
    if (rule.abortOnFail) entry.stopEarly = true;
    return entry;
  });
  file.options = {
    scripts: settings.scriptsEnabled !== false,
    reuseSandboxes: Boolean(settings.sharedSandbox),
    workers: settings.maxWorkers === 'max' ? 'max' : Number.isInteger(Number(settings.maxWorkers)) && Number(settings.maxWorkers) >= 1 ? Number(settings.maxWorkers) : 'auto'
  };
  if (Array.isArray(config.allowHosts) && config.allowHosts.length) file.allowHosts = config.allowHosts;
  return file;
};

/**
 * Checks a parsed load test file. Returns a list of problems (empty when valid).
 */
const validateLoadTest = (file) => {
  const problems = [];
  if (!file || typeof file !== 'object') return ['The file is empty or not a load test.'];
  if (file.version !== undefined && file.version > FILE_VERSION) problems.push(`This file was saved by a newer version of Bruno (version ${file.version}).`);
  if (!Array.isArray(file.requests) || !file.requests.length) problems.push('"requests" must list at least one request.');
  const load = file.load || {};
  if (load.profile !== undefined && !PROFILES.includes(load.profile)) problems.push(`"load.profile" must be one of ${PROFILES.join(', ')}.`);
  if (load.by !== undefined && !['users', 'rate'].includes(load.by)) problems.push('"load.by" must be users or rate.');
  if (load.duration !== undefined && parseDuration(load.duration, 'm') === null) problems.push('"load.duration" must look like 30s, 5m or 1h.');
  if (load.thinkTime !== undefined && parseDuration(load.thinkTime, 'ms') === null) problems.push('"load.thinkTime" must look like 500ms or 1s.');
  if (file.data && !file.data.file) problems.push('"data.file" is missing.');
  (file.rules || []).forEach((rule, index) => {
    if (!rule || !rule.metric || !['<', '>'].includes(rule.op) || !Number.isFinite(Number(rule.value))) {
      problems.push(`Rule ${index + 1} needs a metric, an op of < or > and a number value.`);
    }
  });
  return problems;
};

/**
 * A load test file's contents → the Load Test tab's settings.
 * `requests`: every request in the collection, as { uid, path }.
 * Returns { config, missing } where `missing` lists paths that match no request.
 */
const loadTestToConfig = (file, { requests = [], collectionPath } = {}) => {
  const uidOf = new Map(requests.map((request) => [request.path, request.uid]));
  const missing = [];
  const uids = (paths = []) => paths.map((requestPath) => {
    const uid = uidOf.get(String(requestPath).replace(/\\/g, '/'));
    if (!uid) missing.push(requestPath);
    return uid;
  }).filter(Boolean);

  const included = uids(file.requests || []);
  const includedSet = new Set(included);
  const load = file.load || {};
  const profileType = PROFILES.includes(load.profile) ? load.profile : 'fixed';
  const durationMs = parseDuration(load.duration ?? '2m', 'm') ?? 120000;
  const config = {
    ...DEFAULTS,
    order: included,
    excludedItemUids: requests.map((request) => request.uid).filter((uid) => !includedSet.has(uid)),
    setupItemUids: uids(file.setup || []),
    teardownItemUids: uids(file.teardown || []),
    setupScope: file.runSetupAndTeardown === 'once-per-user' ? 'user' : 'test',
    loadBy: load.by === 'rate' ? 'rate' : 'users',
    profileType,
    vus: toNumber(load.users, DEFAULTS.vus),
    baseVus: toNumber(load.startUsers, DEFAULTS.baseVus),
    rps: toNumber(load.rate, DEFAULTS.rps),
    baseRps: toNumber(load.startRate, DEFAULTS.baseRps),
    durationMin: Math.max(1, Math.round(durationMs / 1000)) / 60,
    markers: Array.isArray(load.shape) ? { [profileType]: load.shape.map(Number) } : {},
    thinkTimeMs: parseDuration(load.thinkTime ?? 0, 'ms') || 0,
    rules: (file.rules || []).map((rule, index) => ({
      id: `rule-${index + 1}`,
      metric: rule.metric,
      op: rule.op,
      value: rule.value,
      scope: rule.scope || 'test',
      abortOnFail: Boolean(rule.stopEarly)
    })),
    scriptsEnabled: file.options?.scripts !== false,
    sharedSandbox: Boolean(file.options?.reuseSandboxes),
    maxWorkers: file.options?.workers === 'max' ? 'max' : Number.isInteger(Number(file.options?.workers)) ? Number(file.options.workers) : 'auto',
    allowHosts: Array.isArray(file.allowHosts) ? file.allowHosts.map(String) : []
  };
  if (file.data?.file) {
    const dataPath = String(file.data.file);
    const absolute = /^([a-zA-Z]:)?[\\/]/.test(dataPath) || !collectionPath ? dataPath : `${String(collectionPath).replace(/[\\/]+$/, '')}/${dataPath}`;
    config.dataFile = { path: absolute, name: dataPath.split(/[\\/]/).pop() };
    config.dataMode = DATA_MODES.includes(file.data.mode) ? file.data.mode : 'user';
  }
  return { config, missing };
};

module.exports = {
  LOAD_TEST_FILE_VERSION: FILE_VERSION,
  LOAD_TEST_DIR,
  LOAD_TEST_EXTENSION,
  loadTestSlug,
  loadTestFileName,
  relativeToCollection,
  parseDuration,
  formatDuration,
  configToLoadTest,
  loadTestToConfig,
  validateLoadTest
};
