/**
 * Where each request's time went, like k6's http_req_* timings:
 *
 *   blocked    waiting for a free connection (the agent's pool was busy)
 *   dns        looking up the host name            (new connections only)
 *   connect    opening the TCP connection           (new connections only)
 *   tls        the TLS handshake                    (new HTTPS connections only)
 *   sending    writing the request
 *   waiting    from the request sent to the first byte of the response (server time + network)
 *   receiving  reading the response body
 *
 * Node publishes every outgoing http(s) request on a diagnostics channel; this
 * listens there, so no request code changes. Reused keep-alive connections have
 * no dns/connect/tls time. Load-test workers call `enable()`; each worker thread
 * has its own channels, so the app's own requests are never observed.
 */
const diagnosticsChannel = require('node:diagnostics_channel');
const { performance } = require('node:perf_hooks');

const PHASES = ['blocked', 'dns', 'connect', 'tls', 'sending', 'waiting', 'receiving'];
const marksByRequest = new WeakMap();

const watchSocket = (marks, socket) => {
  marks.socket = performance.now();
  if (!socket.connecting) return;
  marks.newConnection = true;
  socket.once('lookup', () => { marks.lookup = performance.now(); });
  socket.once('connect', () => { marks.connect = performance.now(); });
  socket.once('secureConnect', () => { marks.secure = performance.now(); });
};

const watch = (request, { late = false } = {}) => {
  if (marksByRequest.has(request)) return;
  const marks = { start: performance.now() };
  marksByRequest.set(request, marks);
  // Older Node only publishes once the socket is assigned: no "blocked" time then.
  if (late && request.socket) watchSocket(marks, request.socket);
  else request.once('socket', (socket) => watchSocket(marks, socket));
  request.once('finish', () => { marks.sent = performance.now(); });
  request.once('response', (response) => {
    marks.firstByte = performance.now();
    response.once('end', () => { marks.end = performance.now(); });
  });
};

const onCreated = ({ request }) => watch(request);
const onStart = ({ request }) => watch(request, { late: true });
let enabled = false;

const enable = () => {
  if (enabled) return;
  enabled = true;
  diagnosticsChannel.subscribe('http.client.request.created', onCreated);
  diagnosticsChannel.subscribe('http.client.request.start', onStart);
};

const since = (to, from) => (to !== undefined && from !== undefined ? Math.max(0, to - from) : 0);

// Phase durations in ms for a finished request, or null when it wasn't observed.
const timingsOf = (request) => {
  const marks = request && marksByRequest.get(request);
  if (!marks || marks.firstByte === undefined) return null;
  const connected = marks.secure ?? marks.connect ?? marks.socket;
  const sentAt = Math.max(marks.sent ?? connected, connected ?? marks.start);
  return {
    blocked: since(marks.socket, marks.start),
    dns: marks.newConnection ? since(marks.lookup, marks.socket) : 0,
    connect: marks.newConnection ? since(marks.connect, marks.lookup ?? marks.socket) : 0,
    tls: marks.newConnection ? since(marks.secure, marks.connect) : 0,
    sending: since(sentAt, connected ?? marks.start),
    waiting: since(marks.firstByte, sentAt),
    receiving: since(marks.end ?? marks.firstByte, marks.firstByte)
  };
};

module.exports = { PHASES, enable, timingsOf };
