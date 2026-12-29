const http = require('node:http');
const { enable, timingsOf, PHASES } = require('./request-timings');

describe('request timings', () => {
  let server;
  let port;

  beforeAll(async () => {
    enable();
    server = http.createServer((req, res) => setTimeout(() => res.end('x'.repeat(10000)), 30));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const get = (agent) => new Promise((resolve, reject) => {
    const request = http.get({ host: 'localhost', port, path: '/', agent }, (response) => {
      response.resume();
      response.on('end', () => resolve(timingsOf(request)));
    });
    request.on('error', reject);
  });

  it('splits a request into phases, with connection set-up only on new connections', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const first = await get(agent);
    const second = await get(agent);
    agent.destroy();

    expect(Object.keys(first)).toEqual(PHASES);
    expect(first.waiting).toBeGreaterThanOrEqual(25);
    expect(first.dns + first.connect).toBeGreaterThan(0);
    // The second request reuses the kept-alive connection.
    expect(second.dns).toBe(0);
    expect(second.connect).toBe(0);
    expect(second.waiting).toBeGreaterThanOrEqual(25);
  });

  it('counts time waiting for a free connection as queued', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const [, queued] = await Promise.all([get(agent), get(agent)]);
    agent.destroy();
    expect(queued.blocked).toBeGreaterThanOrEqual(25);
  });

  it('returns null for requests it never saw', () => {
    expect(timingsOf(null)).toBeNull();
    expect(timingsOf({})).toBeNull();
  });
});
