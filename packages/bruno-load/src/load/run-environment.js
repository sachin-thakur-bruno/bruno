/**
 * Where a load test ran: on this computer or in a CI system (with its build
 * link, commit and branch), the machine, the app and Node versions, and the
 * environment and hosts it hit. Saved in every report, so runs from different
 * places are never mistaken for each other in Compare or a trend.
 *
 * Only safe, non-secret values are kept: hosts without paths or query strings,
 * no hostname or user name, and no environment variable values beyond the CI
 * system's own build metadata.
 */
const os = require('node:os');

const shortSha = (sha) => (sha ? String(sha).slice(0, 7) : null);
const clean = (value) => (value === undefined || value === null || value === '' ? null : String(value));

// One entry per CI system: how to spot it and how to read its build details.
const CI_SYSTEMS = [
  {
    name: 'GitHub Actions',
    match: (env) => env.GITHUB_ACTIONS === 'true',
    read: (env) => ({
      project: env.GITHUB_REPOSITORY,
      pipeline: env.GITHUB_WORKFLOW,
      buildUrl: env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
      branch: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME,
      commit: env.GITHUB_SHA,
      runner: [env.RUNNER_NAME, env.RUNNER_ENVIRONMENT].filter(Boolean).join(' · ')
    })
  },
  {
    name: 'GitLab CI',
    match: (env) => env.GITLAB_CI === 'true',
    read: (env) => ({ project: env.CI_PROJECT_PATH, pipeline: env.CI_JOB_NAME, buildUrl: env.CI_JOB_URL || env.CI_PIPELINE_URL, branch: env.CI_COMMIT_REF_NAME, commit: env.CI_COMMIT_SHA, runner: env.CI_RUNNER_DESCRIPTION })
  },
  {
    name: 'Jenkins',
    match: (env) => Boolean(env.JENKINS_URL),
    read: (env) => ({ project: env.JOB_NAME, pipeline: env.JOB_NAME, buildUrl: env.BUILD_URL, branch: env.BRANCH_NAME || env.GIT_BRANCH, commit: env.GIT_COMMIT, runner: env.NODE_NAME })
  },
  {
    name: 'CircleCI',
    match: (env) => env.CIRCLECI === 'true',
    read: (env) => ({ project: env.CIRCLE_PROJECT_REPONAME, pipeline: env.CIRCLE_JOB, buildUrl: env.CIRCLE_BUILD_URL, branch: env.CIRCLE_BRANCH, commit: env.CIRCLE_SHA1, runner: env.CIRCLE_NODE_INDEX !== undefined ? `node ${env.CIRCLE_NODE_INDEX}` : null })
  },
  {
    name: 'Azure Pipelines',
    match: (env) => env.TF_BUILD === 'True' || env.TF_BUILD === 'true',
    read: (env) => ({
      project: env.BUILD_REPOSITORY_NAME,
      pipeline: env.BUILD_DEFINITIONNAME,
      buildUrl: env.SYSTEM_COLLECTIONURI && env.SYSTEM_TEAMPROJECT && env.BUILD_BUILDID ? `${env.SYSTEM_COLLECTIONURI}${env.SYSTEM_TEAMPROJECT}/_build/results?buildId=${env.BUILD_BUILDID}` : null,
      branch: env.BUILD_SOURCEBRANCHNAME,
      commit: env.BUILD_SOURCEVERSION,
      runner: env.AGENT_NAME
    })
  },
  {
    name: 'Bitbucket Pipelines',
    match: (env) => Boolean(env.BITBUCKET_BUILD_NUMBER),
    read: (env) => ({ project: env.BITBUCKET_REPO_FULL_NAME, pipeline: env.BITBUCKET_PIPELINE_UUID ? 'pipeline' : null, buildUrl: env.BITBUCKET_GIT_HTTP_ORIGIN && env.BITBUCKET_BUILD_NUMBER ? `${env.BITBUCKET_GIT_HTTP_ORIGIN}/addon/pipelines/home#!/results/${env.BITBUCKET_BUILD_NUMBER}` : null, branch: env.BITBUCKET_BRANCH, commit: env.BITBUCKET_COMMIT, runner: null })
  },
  {
    name: 'Buildkite',
    match: (env) => env.BUILDKITE === 'true',
    read: (env) => ({ project: env.BUILDKITE_PIPELINE_SLUG, pipeline: env.BUILDKITE_LABEL, buildUrl: env.BUILDKITE_BUILD_URL, branch: env.BUILDKITE_BRANCH, commit: env.BUILDKITE_COMMIT, runner: env.BUILDKITE_AGENT_NAME })
  }
];

const detectWhere = (env) => {
  const system = CI_SYSTEMS.find((entry) => entry.match(env));
  if (system) {
    const details = system.read(env);
    return {
      kind: 'ci',
      label: system.name,
      project: clean(details.project),
      pipeline: clean(details.pipeline),
      buildUrl: clean(details.buildUrl),
      branch: clean(details.branch),
      commit: shortSha(details.commit),
      runner: clean(details.runner)
    };
  }
  if (env.CI === 'true' || env.CI === '1') return { kind: 'ci', label: 'CI', project: null, pipeline: null, buildUrl: null, branch: null, commit: null, runner: null };
  return { kind: 'local', label: 'This computer' };
};

const OS_NAMES = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

const describeMachine = (system = os) => {
  const cpus = system.cpus() || [];
  return {
    os: `${OS_NAMES[system.platform()] || system.platform()} ${system.release()}`,
    arch: system.arch(),
    cpu: cpus[0]?.model?.replace(/\s+/g, ' ').trim() || 'Unknown CPU',
    cores: cpus.length,
    memoryGb: Math.round(system.totalmem() / 1024 ** 3)
  };
};

// "{{baseUrl}}/orders" → "localhost:4100": hosts only, never paths or query strings.
const hostsOf = (items, envVars = {}) => {
  const hosts = new Set();
  items.forEach((item) => {
    const raw = item?.request?.url;
    if (!raw) return;
    const url = String(raw).replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (match, name) => (envVars[name] !== undefined ? String(envVars[name]) : match));
    try {
      const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`);
      if (parsed.host && !parsed.host.includes('{{')) hosts.add(parsed.host);
    } catch {
      // An unresolved or invalid URL has no host to show.
    }
  });
  return [...hosts].sort();
};

const describeRunEnvironment = ({ env = process.env, system = os, appVersion = null, environmentName = null, items = [], envVars = {} } = {}) => ({
  where: detectWhere(env),
  machine: describeMachine(system),
  runtime: { bruno: clean(appVersion), node: process.version },
  target: { environment: clean(environmentName), hosts: hostsOf(items, envVars) }
});

// One line for screens and exports: "This computer · macOS 15.1 · Apple M2 Pro, 10 cores, 16 GB".
const summarizeRunEnvironment = (runEnvironment) => {
  if (!runEnvironment) return null;
  const { where, machine } = runEnvironment;
  const place = where.kind === 'ci'
    ? [where.label, where.project, where.branch && where.commit ? `${where.branch} @ ${where.commit}` : where.branch || where.commit].filter(Boolean).join(' · ')
    : where.label;
  return `${place} · ${machine.os} · ${machine.cpu}, ${machine.cores} cores, ${machine.memoryGb} GB`;
};

module.exports = { describeRunEnvironment, summarizeRunEnvironment, detectWhere, hostsOf, describeMachine };
