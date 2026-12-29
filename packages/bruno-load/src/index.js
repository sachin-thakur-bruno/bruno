/**
 * @usebruno/load: Bruno's load-test engine, in plain Node with no Electron.
 *
 * Hosts (the desktop app, the CLI) supply three things: the run spec (requests,
 * variables, a settings snapshot), how to start the coordinator (a utility
 * process in the app, the CLI's own process), and what to do with its events.
 * Everything else lives here.
 */
const path = require('node:path');

module.exports = {
  // Running
  ...require('./load/coordinator'),
  ...require('./load/estimate'),
  ...require('./load/run-spec'),
  ...require('./load/run-environment'),
  ...require('./load/data-file'),
  ...require('./load/profile'),
  ...require('./load/thresholds'),
  ...require('./load/cpu-limit'),
  ...require('./load/flow'),
  // The request engine
  ...require('./engine'),
  ...require('./engine/context'),
  ...require('./engine/prepare-request'),
  ...require('./engine/snapshot-adapters'),
  ...require('./engine/collection-utils'),
  quickJsSandbox: require('./engine/quickjs/install'),
  // Saved load tests (load-tests/<name>.load.yml) and reports
  ...require('./files/load-test-file'),
  ...require('./shared/load-test-config'),
  ...require('./shared/profiles'),
  ...require('./shared/rules'),
  ...require('./shared/run-place'),
  ...require('./shared/exporters'),
  // The coordinator's entry file, for hosts that start it in a separate process.
  UTILITY_ENTRY: path.join(__dirname, 'load', 'utility-entry.js')
};
