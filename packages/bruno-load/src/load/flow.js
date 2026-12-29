/**
 * The flow every virtual user runs: the requests in order, plus optional setup
 * and teardown requests, run once per test or once per user.
 */
const { requestLabels } = require('./metrics');

const flowOf = (spec) => {
  const items = spec.items || [];
  const labels = requestLabels(items);
  const labelByUid = new Map(labels.map((entry) => [entry.uid, entry.label]));
  return {
    items,
    setupItems: spec.setupItems || [],
    teardownItems: spec.teardownItems || [],
    setupScope: spec.setupScope === 'user' ? 'user' : 'test',
    // Metric label for a request: its name, numbered when the same name appears twice.
    labelOf: (item) => labelByUid.get(item.uid) || item.name,
    requests: labels
  };
};

module.exports = { flowOf };
