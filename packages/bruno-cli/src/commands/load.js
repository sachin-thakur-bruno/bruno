const chalk = require('chalk');
const { listLoadTests, readLoadTest, loadTestToConfig } = require('@usebruno/load');
const { SetupError, loadCollection } = require('../load/context');
const { listView, showView } = require('../load/output');

const command = 'load';
const desc = 'Run and list load tests saved in load-tests/';

const EXIT_CODES_HELP = 'Exit codes: 0 passed · 1 a fail condition broke · 2 setup problem · 3 results unreliable (this machine was too busy)';

// Expected problems (a missing file, a bad flag) print one line and exit 2; anything else is a bug and shows its stack.
const handle = (run) => async (argv) => {
  try {
    const code = await run(argv);
    process.exit(code ?? 0);
  } catch (error) {
    if (error instanceof SetupError) {
      console.error(chalk.red(error.message));
      process.exit(2);
    }
    console.error(chalk.red(error.stack || error.message));
    process.exit(2);
  }
};

const runOptions = (yargs) => yargs
  .positional('name', { describe: 'Saved load test: the file name in load-tests/ without .load.yml', type: 'string' })
  .group(['users', 'rate', 'duration', 'profile', 'think-time', 'scripts'], 'Load (overrides the saved load test for this run):')
  .option('users', { alias: 'u', describe: 'Virtual users (the peak for ramp, spike and peak)', type: 'number' })
  .option('rate', { describe: 'Requests per second, instead of users', type: 'number' })
  .option('duration', { alias: 'd', describe: 'Test length, e.g. 30s, 5m', type: 'string' })
  .option('profile', { describe: 'Load shape', choices: ['fixed', 'ramp', 'spike', 'peak'] })
  .option('think-time', { describe: 'Pause between iterations, e.g. 500ms', type: 'string' })
  .option('scripts', { describe: 'Run scripts and tests (--no-scripts for much more load from this machine)', type: 'boolean' })
  .group(['env', 'env-file', 'env-var'], 'Environment (same as bru run):')
  .option('env', { describe: 'Environment name from environments/', type: 'string' })
  .option('env-file', { describe: 'Path to an environment file (.bru, .yml or .json)', type: 'string' })
  .option('env-var', { describe: 'Override one variable, e.g. --env-var token=abc', type: 'string', array: true })
  .group(['cacert', 'ignore-truststore', 'insecure', 'http-version', 'noproxy', 'timeout'], 'Network (same as bru run):')
  .option('cacert', { describe: 'CA certificate file to trust', type: 'string' })
  .option('ignore-truststore', { describe: 'Trust only --cacert, not the system certificates', type: 'boolean' })
  .option('insecure', { describe: 'Skip TLS certificate checks', type: 'boolean' })
  .option('http-version', { describe: 'HTTP version', choices: ['auto', '1.1', '2'] })
  .option('noproxy', { describe: 'Ignore proxy settings', type: 'boolean' })
  .option('timeout', { describe: 'Request timeout in ms (0 = none)', type: 'number' })
  .group(['workers', 'dedicated', 'cpu-limit'], 'This machine:')
  .option('workers', { describe: 'Worker threads (default: one per spare CPU core)', type: 'string' })
  .option('dedicated', { describe: 'Use every core, for a machine that only runs this test', type: 'boolean' })
  .option('cpu-limit', { describe: 'Most CPU the test may use', choices: ['low', 'medium', 'high', 'max'] })
  .group(['allow-host'], 'Safety:')
  .option('allow-host', { describe: 'Allow a host other than localhost, e.g. staging.shop.com', type: 'string', array: true })
  .group(['fail-if', 'reporter-json', 'reporter-html', 'reporter-markdown', 'reporter-csv', 'quiet'], 'Results:')
  .option('fail-if', { describe: 'Extra fail condition, e.g. "p95 > 500ms", "error_rate > 1%"', type: 'string', array: true })
  .option('reporter-json', { describe: 'Write the full report as JSON to this path', type: 'string' })
  .option('reporter-html', { describe: 'Write an HTML report to this path', type: 'string' })
  .option('reporter-markdown', { describe: 'Write a Markdown summary to this path', type: 'string' })
  .option('reporter-csv', { describe: 'Write per-request numbers as CSV to this path', type: 'string' })
  .option('quiet', { describe: 'Print only the final result', type: 'boolean' })
  .example('$0 load checkout --env Staging --allow-host staging.shop.com', 'Run the saved "checkout" load test')
  .example('$0 load run checkout -u 50 -d 2m', '50 users for 2 minutes, whatever the file says')
  .example('$0 load run checkout --fail-if "p95 > 500ms" --reporter-json load.json', 'An extra fail condition and a JSON report for CI')
  .epilogue(EXIT_CODES_HELP);

const runCommand = {
  command: ['run <name>', '$0 <name>'],
  describe: 'Run a saved load test (bru load <name> is the short form)',
  builder: runOptions,
  handler: handle((argv) => require('../load/run').runLoadTest(argv))
};

const listCommand = {
  command: 'list',
  describe: 'List the saved load tests in this collection',
  builder: (yargs) => yargs.epilogue('Saved load tests live in load-tests/<name>.load.yml. Save one from the app\'s Load Test tab.'),
  handler: handle(async () => {
    const collectionPath = process.cwd();
    const { requests } = loadCollection(collectionPath);
    const entries = (await listLoadTests(collectionPath)).map((entry) => (entry.error
      ? entry
      : { ...entry, config: loadTestToConfig(entry.file, { requests, collectionPath }).config }));
    console.log(listView(entries));
    return 0;
  })
};

const showCommand = {
  command: 'show <name>',
  describe: 'Show what a saved load test runs, without running it',
  builder: (yargs) => yargs.positional('name', { describe: 'Saved load test name', type: 'string' }),
  handler: handle(async (argv) => {
    const collectionPath = process.cwd();
    const { requests } = loadCollection(collectionPath);
    let saved;
    try {
      saved = await readLoadTest(collectionPath, argv.name);
    } catch (error) {
      throw new SetupError(`${error.message} Run bru load list to see all load tests.`);
    }
    const { config, missing } = loadTestToConfig(saved.file, { requests, collectionPath });
    console.log(showView({ id: saved.id, filePath: `load-tests/${saved.id}.load.yml`, file: saved.file, config, missing }));
    return missing.length ? 2 : 0;
  })
};

const builder = (yargs) => yargs
  .command(listCommand)
  .command(showCommand)
  .command(runCommand)
  .demandCommand(1, 'Name a load test: bru load <name>, or see them with bru load list')
  .epilogue(`<name> is a saved load test in load-tests/ (without .load.yml).\n${EXIT_CODES_HELP}\nRun bru load <command> --help for the options of each command.`);

module.exports = { command, desc, builder };
