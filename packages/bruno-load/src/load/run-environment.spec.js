const { describeRunEnvironment, summarizeRunEnvironment, detectWhere, hostsOf } = require('./run-environment');

const system = {
  cpus: () => Array.from({ length: 10 }, () => ({ model: 'Apple  M2 Pro' })),
  platform: () => 'darwin',
  release: () => '24.1.0',
  arch: () => 'arm64',
  totalmem: () => 16 * 1024 ** 3
};

describe('run environment', () => {
  it('says a run in the app ran on this computer, with its machine and target', () => {
    const items = [
      { request: { url: '{{baseUrl}}/orders?token=secret' } },
      { request: { url: 'https://api.example.com/v1/users' } },
      { request: { url: '{{missing}}/x' } }
    ];
    const result = describeRunEnvironment({ env: {}, system, appVersion: '2.0.0', environmentName: 'Staging', items, envVars: { baseUrl: 'http://localhost:4100' } });
    expect(result.where).toEqual({ kind: 'local', label: 'This computer' });
    expect(result.machine).toEqual({ os: 'macOS 24.1.0', arch: 'arm64', cpu: 'Apple M2 Pro', cores: 10, memoryGb: 16 });
    expect(result.runtime.bruno).toBe('2.0.0');
    // Hosts only: no paths, no query strings, nothing unresolved.
    expect(result.target).toEqual({ environment: 'Staging', hosts: ['api.example.com', 'localhost:4100'] });
    expect(summarizeRunEnvironment(result)).toBe('This computer · macOS 24.1.0 · Apple M2 Pro, 10 cores, 16 GB');
  });

  it('recognises CI systems and keeps their build link, branch and commit', () => {
    const github = detectWhere({
      GITHUB_ACTIONS: 'true', GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'acme/shop', GITHUB_RUN_ID: '42',
      GITHUB_WORKFLOW: 'Nightly perf', GITHUB_REF_NAME: 'main', GITHUB_SHA: 'abcdef1234567', RUNNER_NAME: 'perf-runner-1'
    });
    expect(github).toEqual(expect.objectContaining({
      kind: 'ci', label: 'GitHub Actions', project: 'acme/shop', pipeline: 'Nightly perf',
      buildUrl: 'https://github.com/acme/shop/actions/runs/42', branch: 'main', commit: 'abcdef1', runner: 'perf-runner-1'
    }));
    expect(detectWhere({ GITLAB_CI: 'true', CI_COMMIT_REF_NAME: 'develop' })).toEqual(expect.objectContaining({ label: 'GitLab CI', branch: 'develop' }));
    expect(detectWhere({ JENKINS_URL: 'https://ci', BUILD_URL: 'https://ci/job/1' })).toEqual(expect.objectContaining({ label: 'Jenkins', buildUrl: 'https://ci/job/1' }));
    expect(detectWhere({ CI: 'true' })).toEqual(expect.objectContaining({ kind: 'ci', label: 'CI' }));
    const summary = summarizeRunEnvironment({ where: github, machine: { os: 'Linux 6.5', cpu: 'AMD EPYC', cores: 4, memoryGb: 16 } });
    expect(summary).toBe('GitHub Actions · acme/shop · main @ abcdef1 · Linux 6.5 · AMD EPYC, 4 cores, 16 GB');
  });

  it('reads hosts from URLs without a scheme', () => {
    expect(hostsOf([{ request: { url: 'localhost:3000/health' } }])).toEqual(['localhost:3000']);
  });
});
