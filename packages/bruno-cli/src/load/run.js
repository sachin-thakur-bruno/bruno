/**
 * `bru load run <name>`: runs a saved load test with @usebruno/load, in this
 * process with worker threads (the app runs the same coordinator in a utility
 * process). Returns the exit code.
 */
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const {
  readLoadTest,
  listLoadTests,
  loadTestToConfig,
  buildProfile,
  toThresholds,
  rulesOf,
  slimCollectionForRun,
  describeRunEnvironment,
  readDataFile,
  normalizeCpuLimit,
  createCoordinator,
  quickJsSandbox,
  measureBusyCores,
  describePlan,
  isRateMode,
  toJson,
  toHtml,
  toMarkdown,
  toRequestsCsv,
  LOAD_TEST_DIR
} = require('@usebruno/load');
const { SetupError, loadCollection, loadEnvironment, loadProcessEnv, settingsFromFlags } = require('./context');
const { progressLine, summary } = require('./output');
const { parseFailIf } = require('./fail-if');

const EXIT = { PASSED: 0, FAILED: 1, SETUP: 2, UNRELIABLE: 3 };
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
const isLocalHost = (host) => {
  const name = String(host).toLowerCase().replace(/:\d+$/, '');
  return LOCAL_HOSTS.has(name) || name.endsWith('.localhost') || /^127\./.test(name);
};

// A close match for a mistyped name: same start, or at most two letters different.
const suggestName = (wanted, ids) => {
  const distance = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      let previous = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const current = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
        previous = current;
      }
    }
    return row[b.length];
  };
  return ids.find((id) => id.startsWith(wanted) || wanted.startsWith(id)) || ids.find((id) => distance(id, wanted) <= 2) || null;
};

// Applies flags given on the command line over the saved settings, for this run only.
const applyOverrides = (config, argv) => {
  const next = { ...config };
  if (argv.users !== undefined) {
    next.loadBy = 'users';
    next.vus = Number(argv.users);
  }
  if (argv.rate !== undefined) {
    next.loadBy = 'rate';
    next.rps = Number(argv.rate);
  }
  if (argv.profile) next.profileType = argv.profile;
  if (argv.duration) {
    const match = String(argv.duration).match(/^(\d+(?:\.\d+)?)(s|m|h)?$/);
    if (!match) throw new SetupError('--duration must look like 30s, 5m or 1h.');
    next.durationMin = Number(match[1]) * ({ s: 1 / 60, m: 1, h: 60 }[match[2] || 'm']);
  }
  if (argv.thinkTime !== undefined) {
    const match = String(argv.thinkTime).match(/^(\d+)(ms|s)?$/);
    if (!match) throw new SetupError('--think-time must look like 500ms or 1s.');
    next.thinkTimeMs = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  }
  if (argv.scripts === false) next.scriptsEnabled = false;
  if (argv.workers !== undefined) next.maxWorkers = argv.workers === 'max' ? 'max' : Number(argv.workers);
  if (argv.dedicated) next.maxWorkers = 'max';
  return next;
};

// Passed, failed, unreliable (the machine was the bottleneck or a worker stopped), or not run (setup failed).
const verdictOf = (report) => {
  if (report.setupTeardown?.skippedTest) return { kind: 'skipped', code: EXIT.SETUP, reason: 'setup failed, so the test was skipped' };
  const failed = (report.thresholds || []).filter((rule) => rule.passed === false);
  const busySeconds = (report.timeline || []).filter((point) => point.saturated).length;
  const unreliable = report.workers?.crashed > 0 || busySeconds >= Math.max(3, (report.timeline || []).length * 0.1);
  if (failed.length) return { kind: 'failed', code: EXIT.FAILED, reason: `${failed.length} of ${report.thresholds.length} fail conditions broke` };
  if (unreliable) return { kind: 'unreliable', code: EXIT.UNRELIABLE, reason: report.workers?.crashed ? 'a worker stopped during the run' : 'this machine was too busy to keep up' };
  return { kind: 'passed', code: EXIT.PASSED, reason: report.thresholds?.length ? 'every fail condition held' : 'no fail conditions set' };
};

const REPORTERS = {
  reporterJson: (report, meta) => toJson(report, meta),
  reporterHtml: (report, meta) => toHtml(report, meta),
  reporterMarkdown: (report, meta) => toMarkdown(report, meta),
  reporterCsv: (report) => toRequestsCsv(report)
};

// Written to a temporary file, then renamed, so a crash never leaves half a report.
const writeReports = (report, argv, meta) => {
  const written = [];
  Object.entries(REPORTERS).forEach(([flag, build]) => {
    if (!argv[flag]) return;
    const target = path.resolve(process.cwd(), argv[flag]);
    const temporary = `${target}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(temporary, build(report, meta));
    fs.renameSync(temporary, target);
    written.push(path.relative(process.cwd(), target) || target);
  });
  return written;
};

const buildRun = async (argv) => {
  const collectionPath = process.cwd();
  const { collection, requests } = loadCollection(collectionPath);
  let saved;
  try {
    saved = await readLoadTest(collectionPath, argv.name);
  } catch (error) {
    const ids = (await listLoadTests(collectionPath)).map((entry) => entry.id);
    const suggestion = suggestName(String(argv.name), ids);
    throw new SetupError(`${error.message}${suggestion ? ` Did you mean "${suggestion}"?` : ''} Run bru load list to see all load tests.`);
  }
  const { config: savedConfig, missing } = loadTestToConfig(saved.file, { requests, collectionPath });
  if (missing.length) throw new SetupError(`${LOAD_TEST_DIR}/${saved.id}.load.yml names requests that don't exist: ${missing.join(', ')}`);
  const config = applyOverrides(savedConfig, argv);

  const byUid = new Map();
  const walk = (items = []) => items.forEach((item) => (item.type === 'folder' ? walk(item.items) : byUid.set(item.uid, item)));
  walk(collection.items);
  const items = (config.order || []).map((uid) => byUid.get(uid)).filter(Boolean);
  const setupItems = (config.setupItemUids || []).map((uid) => byUid.get(uid)).filter(Boolean);
  const teardownItems = (config.teardownItemUids || []).map((uid) => byUid.get(uid)).filter(Boolean);
  const unsupported = [...setupItems, ...items, ...teardownItems].find((item) => !['http-request', 'graphql-request'].includes(item.type));
  if (unsupported) throw new SetupError(`"${unsupported.name}" is a ${unsupported.type}; load tests send HTTP and GraphQL requests only.`);
  const usesOAuth2 = [...setupItems, ...items, ...teardownItems].find((item) => item.request?.auth?.mode === 'oauth2');
  if (usesOAuth2) throw new SetupError(`"${usesOAuth2.name}" uses OAuth2, which bru load can't sign in for yet. Run this load test from the app.`);

  const { envVars, environmentName } = loadEnvironment({ collectionPath, collection, env: argv.env, envFile: argv.envFile, envVar: argv.envVar });
  const settings = await settingsFromFlags({ collection, ...argv });
  const allItems = [...setupItems, ...items, ...teardownItems];
  const runEnvironment = describeRunEnvironment({ appVersion: `CLI ${require('../constants').CLI_VERSION}`, environmentName, items: allItems, envVars });

  // Safety: only localhost unless the load test or --allow-host names the host.
  const allowed = new Set([...(config.allowHosts || []), ...[].concat(argv.allowHost || [])].map((host) => String(host).toLowerCase()));
  const blocked = (runEnvironment.target?.hosts || []).filter((host) => !isLocalHost(host) && !allowed.has(String(host).toLowerCase().replace(/:\d+$/, '')) && !allowed.has(String(host).toLowerCase()));
  if (blocked.length) {
    throw new SetupError(`This load test sends requests to ${blocked.join(', ')}. To load test a host other than localhost, pass --allow-host ${blocked[0].replace(/:\d+$/, '')} (or add it under allowHosts in the file).`);
  }

  let data = null;
  if (config.dataFile?.path) {
    if (!fs.existsSync(config.dataFile.path)) throw new SetupError(`Data file not found: ${config.dataFile.path}`);
    const parsed = await readDataFile(config.dataFile.path);
    data = { name: path.basename(config.dataFile.path), columns: parsed.columns, rows: parsed.rows, mode: config.dataMode || 'user' };
  }

  const rules = [...toThresholds(rulesOf(config)), ...[].concat(argv.failIf || []).map(parseFailIf)];
  const spec = {
    mode: config.scriptsEnabled ? 'scenario' : 'quick',
    collection: slimCollectionForRun(collection),
    items,
    setupItems,
    teardownItems,
    setupScope: config.setupScope,
    data,
    envVars,
    runtimeVariables: {},
    processEnvVars: loadProcessEnv(collectionPath),
    settings,
    oauth2Tokens: {},
    cookies: { send: true, store: true },
    profile: buildProfile(config),
    thinkTimeMs: isRateMode(config) ? 0 : Number(config.thinkTimeMs) || 0,
    cpuLimit: normalizeCpuLimit(argv.cpuLimit),
    sharedSandbox: Boolean(config.scriptsEnabled && config.sharedSandbox),
    maxWorkers: config.maxWorkers === 'auto' ? null : config.maxWorkers,
    thinkTimeJitter: 0.2,
    requestDelayMs: 0,
    gracefulStopSec: 10,
    thresholds: rules,
    runEnvironment
  };
  return { saved, config, spec, collection };
};

const runLoadTest = async (argv) => {
  const { saved, config, spec, collection } = await buildRun(argv);
  const interactive = process.stdout.isTTY && !process.env.CI && !argv.quiet;
  const progressEverySec = interactive ? 1 : 10;

  console.log(`${chalk.bold('bru load')} · ${saved.id} · ${spec.runEnvironment.target?.environment || 'no environment'} · ${describePlan(config).replace(/\.$/, '')}`);
  console.log(chalk.dim(`${spec.items.length} request${spec.items.length === 1 ? '' : 's'} · scripts ${spec.mode === 'quick' ? 'off' : 'on'}${spec.setupItems.length ? ` · setup ${spec.setupScope === 'user' ? 'once per user' : 'once'}` : ''}`));

  quickJsSandbox.installLazyQuickJs();
  quickJsSandbox.setSandboxStrategy(spec.sharedSandbox ? 'shared' : 'lazy');
  const busyCoresAtStart = await measureBusyCores(500);

  return new Promise((resolve) => {
    let lastPrinted = -Infinity;
    let stopping = false;
    const coordinator = createCoordinator({
      spec: { ...spec, busyCoresAtStart },
      send: (event) => {
        if (event.type === 'started' && !argv.quiet) console.log(chalk.dim(`Started ${event.workers} worker${event.workers === 1 ? '' : 's'}${interactive ? ' · Ctrl-C stops and still writes the report' : ''}`));
        if (event.type === 'phase' && !argv.quiet) console.log(chalk.dim(`Running ${event.phase}…`));
        if (event.type === 'progress' && !argv.quiet && event.totals?.count > 0 && event.elapsedSec - lastPrinted >= progressEverySec - 0.05) {
          lastPrinted = event.elapsedSec;
          console.log(progressLine(event));
        }
        if (event.type === 'complete') {
          process.removeListener('SIGINT', onInterrupt);
          const { report } = event;
          const verdict = verdictOf(report);
          const meta = { collectionName: collection.name, runName: saved.file.name };
          let reportFiles = [];
          try {
            reportFiles = writeReports(report, argv, meta);
          } catch (error) {
            console.error(chalk.red(`Could not write a report: ${error.message}`));
          }
          console.log(summary({ report, verdict, reportFiles }));
          resolve(verdict.code);
        }
      }
    });
    const onInterrupt = () => {
      if (stopping) process.exit(130);
      stopping = true;
      console.log(chalk.yellow('\nStopping… (Ctrl-C again to quit without a report)'));
      coordinator.stop();
    };
    process.on('SIGINT', onInterrupt);
    coordinator.start();
  });
};

module.exports = { runLoadTest, buildRun, verdictOf, suggestName, applyOverrides, isLocalHost, EXIT };
