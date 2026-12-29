/**
 * Reads a report's `runEnvironment` (where the run happened) into the short
 * pieces shown on the Run tab, in exports and in Compare.
 */

// "GitHub Actions · acme/shop · main @ abc1234" or "This computer".
const placeOf = (runEnvironment) => {
  const where = runEnvironment?.where;
  if (!where) return null;
  if (where.kind !== 'ci') return where.label;
  const revision = where.branch && where.commit ? `${where.branch} @ ${where.commit}` : where.branch || where.commit;
  return [where.label, where.project, revision].filter(Boolean).join(' · ');
};

// "macOS 15.1 · Apple M2 Pro, 10 cores, 16 GB"
const machineOf = (runEnvironment) => {
  const machine = runEnvironment?.machine;
  if (!machine) return null;
  return `${machine.os} · ${machine.cpu}, ${machine.cores} cores, ${machine.memoryGb} GB`;
};

// "Staging · api.example.com, localhost:4100"
const targetOf = (runEnvironment) => {
  const target = runEnvironment?.target;
  if (!target) return null;
  const hosts = target.hosts?.length ? target.hosts.join(', ') : null;
  return [target.environment || 'No environment', hosts].filter(Boolean).join(' · ');
};

// One line for exports.
const ranOnText = (runEnvironment) => {
  if (!runEnvironment) return null;
  const bruno = runEnvironment.runtime?.bruno ? `Bruno ${runEnvironment.runtime.bruno}` : null;
  return [placeOf(runEnvironment), machineOf(runEnvironment), bruno].filter(Boolean).join(' · ');
};

module.exports = {
  placeOf,
  machineOf,
  targetOf,
  ranOnText
};
