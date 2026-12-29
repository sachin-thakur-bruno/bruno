import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import loadTestsReducer, { loadTestStarting, loadTestEventReceived, newLoadTestStarted, savedLoadTestOpened, savedLoadTestsListed } from 'providers/ReduxStore/slices/load-tests';
import toast from 'react-hot-toast';
import LoadTest from './index';

const mockStartLoadTest = jest.fn();
const mockStopLoadTest = jest.fn();
const mockExportLoadTestReport = jest.fn();
// uPlot draws on a canvas, which jsdom doesn't have: record what each chart was asked to draw.
const mockPlots = [];
jest.mock('uplot', () => jest.fn().mockImplementation((options, data, target) => {
  const plot = { options, data, target, setData: jest.fn((next) => { plot.data = next; }), setSize: jest.fn(), destroy: jest.fn(() => { plot.destroyed = true; }) };
  mockPlots.push(plot);
  return plot;
}), { virtual: true });
jest.mock('uplot/dist/uPlot.min.css', () => ({}), { virtual: true });
const livePlot = (testId) => mockPlots.filter((plot) => !plot.destroyed).find((plot) => plot.target.closest(`[data-testid="${testId}"]`));
const seriesLabels = (plot) => plot.options.series.slice(1).map((series) => series.label);

jest.mock('providers/ReduxStore/slices/load-tests-actions', () => ({
  startLoadTest: (...args) => mockStartLoadTest(...args),
  stopLoadTest: (...args) => mockStopLoadTest(...args),
  exportLoadTestReport: (...args) => mockExportLoadTestReport(...args),
  listSavedLoadTests: (...args) => mockSaved.list(...args),
  openSavedLoadTest: (...args) => mockSaved.open(...args),
  saveLoadTest: (...args) => mockSaved.save(...args),
  deleteSavedLoadTest: (...args) => mockSaved.remove(...args),
  startNewLoadTest: (...args) => mockSaved.startNew(...args)
}));
// Saved load test actions, as thunks; replaced per test where the files matter.
const mockSaved = {};

jest.mock('ui/MenuDropdown', () => ({ items, children, header, footer, menuClassName, 'data-testid': testId = 'menu-dropdown' }) => (
  <div>
    {children}
    {header}
    <div role="menu" className={menuClassName}>
      {items.filter((item) => item.type !== 'label').map((item) => (
        <button key={item.id} type="button" onClick={item.onClick} data-testid={`${testId}-${String(item.id).toLowerCase()}`}>{item.label}</button>
      ))}
    </div>
    {footer}
  </div>
));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() }
}));

const collection = {
  uid: 'col-1',
  name: 'Shop',
  items: [
    { uid: 'req-1', name: 'login', type: 'http-request' },
    { uid: 'folder-1', name: 'users', type: 'folder', items: [{ uid: 'req-2', name: 'list users', type: 'http-request' }] }
  ]
};

const report = {
  mode: 'scenario',
  durationSec: 10,
  stoppedEarly: false,
  workers: { count: 2, crashed: 0 },
  totals: {
    count: 200, rps: 20, failed: 2, errorRate: 0.01, checksFailed: 0, iterationsStarted: 100, iterationsCompleted: 100, droppedStarts: 0,
    latency: { p50: 40, p95: 120, p99: 180, max: 220 }
  },
  byRequest: [
    {
      name: 'login', count: 100, rps: 10, failed: 3, errorRate: 0.03, httpErrors: 2, transportErrors: 1, scriptErrors: 0, checksFailed: 0,
      statuses: { 200: 98, 500: 2 }, latency: { p50: 40, p95: 120, p99: 180, max: 220 },
      errors: [{ message: 'HTTP: 500 Internal Server Error', count: 2 }, { message: 'Transport: ECONNRESET socket hang up', count: 1 }]
    }
  ],
  virtualUsers: { configured: 25, peakActive: 25, started: 25, iterationsPerUser: { min: 14, avg: 14.6, max: 15 } },
  throughputCheck: { users: 25, requestsPerIteration: 1, meanIterationMs: 315, thinkTimeMs: 1000, expectedRps: 19, observedRps: 18.9, ratio: 0.99 },
  machine: { peakCpuPercent: 37.4, peakMemoryMb: 210, cores: 10 },
  timeline: [
    { second: 0, rps: 20, activeVirtualUsers: 25, errorRate: 0, latency: { mean: 50, p50: 40, p90: 100, p95: 120, p99: 180, max: 220 }, byRequest: { login: { rps: 20, errorRate: 0, latency: { mean: 50, p50: 40, p90: 100, p95: 120, p99: 180, max: 220 } } } },
    { second: 1, rps: 18, activeVirtualUsers: 25, errorRate: 0.05, latency: { mean: 60, p50: 45, p90: 110, p95: 130, p99: 190, max: 240 }, byRequest: { login: { rps: 18, errorRate: 0.05, latency: { mean: 60, p50: 45, p90: 110, p95: 130, p99: 190, max: 240 } } } }
  ],
  thresholds: [
    { metric: 'p95', op: '<', value: 500, actual: 120, passed: true },
    { metric: 'errorRate', op: '<', value: 0.005, actual: 0.01, passed: false }
  ],
  warnings: ['This machine was saturated during the run.']
};

let store;

const createStore = () => {
  const slice = createSlice({ name: 'collections', initialState: { collections: [] }, reducers: {} });
  return configureStore({ reducer: { collections: slice.reducer, loadTests: loadTestsReducer } });
};

const renderLoadTest = () => render(
  <Provider store={store}>
    <ThemeProvider>
      <DndProvider backend={HTML5Backend}>
        <LoadTest collection={collection} />
      </DndProvider>
    </ThemeProvider>
  </Provider>
);

const choose = (testId, value) => fireEvent.click(screen.getByTestId(`${testId}-${String(value).toLowerCase()}`));

const emitLoadTestEvent = (event) => store.dispatch(loadTestEventReceived(event));
// Names in the setup box's rows, in run order.
const setupRows = () => [...screen.getByTestId('load-test-setup').querySelectorAll('.flow-row .request-name')].map((cell) => cell.textContent);
// Opens a collapsible Setup section: 'fail-conditions' or 'more-options'.
const openSection = (name) => fireEvent.click(screen.getByTestId(`load-test-${name}-toggle`));

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({ matches: false, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn() }))
  });
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() }
  });
});

beforeEach(() => {
  mockPlots.length = 0;
  mockStartLoadTest.mockReset();
  mockStopLoadTest.mockReset();
  mockStartLoadTest.mockImplementation(({ collectionUid }) => (dispatch) => {
    dispatch(loadTestStarting({ collectionUid, runUid: 'run-1' }));
    return Promise.resolve({ runUid: 'run-1', mode: 'scenario', items: ['login', 'list users'] });
  });
  mockStopLoadTest.mockReturnValue(() => Promise.resolve());
  mockExportLoadTestReport.mockReset();
  mockSaved.list = jest.fn(() => () => Promise.resolve([]));
  mockSaved.open = jest.fn(() => () => Promise.resolve({ missing: [] }));
  mockSaved.save = jest.fn(() => () => Promise.resolve({ id: 'saved' }));
  mockSaved.remove = jest.fn(() => () => Promise.resolve());
  mockSaved.startNew = jest.fn(({ collectionUid }) => (dispatch) => dispatch(newLoadTestStarted({ collectionUid })));
  mockExportLoadTestReport.mockReturnValue(() => Promise.resolve({ filePath: '/tmp/report.csv' }));
  store = createStore();
  window.ipcRenderer = {
    invoke: jest.fn(),
    send: jest.fn(),
    on: jest.fn(() => jest.fn())
  };
});

describe('LoadTest', () => {
  it('starts a run with the requests in order, the profile and the thresholds', async () => {
    renderLoadTest();
    // One scenario, "All requests", runs the whole collection: nothing to set up first.
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '50' } });
    fireEvent.click(screen.getByTestId('load-test-start'));

    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const { config, itemUids } = mockStartLoadTest.mock.calls[0][0];
    // Collection order: folders first, then requests.
    expect(itemUids).toEqual(['req-2', 'req-1']);
    expect(config.mode).toBe('scenario');
    expect(config.profile).toEqual({ type: 'fixed', vus: 50, durationSec: 120 });
    expect(config.setupItemUids).toEqual([]);
    expect(config.groups).toBeUndefined();
    expect(config.thresholds).toEqual([
      { metric: 'p95', op: '<', value: 500, scope: 'test', abortOnFail: false },
      { metric: 'errorRate', op: '<', value: 0.01, scope: 'test', abortOnFail: false }
    ]);
  });

  it('builds pass/fail rules for a request, with stop-on-fail', async () => {
    renderLoadTest();
    openSection('fail-conditions');
    expect(screen.getAllByTestId('load-test-rule')).toHaveLength(2);
    // Remove the error-rate rule; add one for a single request that stops the test.
    fireEvent.click(screen.getByTestId('load-test-rule-remove-1'));
    fireEvent.click(screen.getByTestId('load-test-rule-add'));
    choose('load-test-rule-metric-1', 'rps');
    expect(screen.getByTestId('load-test-rule-value-1')).toHaveValue(50);
    choose('load-test-rule-metric-1', 'p99');
    fireEvent.change(screen.getByTestId('load-test-rule-value-1'), { target: { value: '250' } });
    choose('load-test-rule-scope-1', 'request:login');
    fireEvent.click(screen.getByTestId('load-test-rule-abort-1'));

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.thresholds).toEqual([
      { metric: 'p95', op: '<', value: 500, scope: 'test', abortOnFail: false },
      { metric: 'p99', op: '<', value: 250, scope: 'request:login', abortOnFail: true }
    ]);

    // Live results, then the final verdict and why the run stopped.
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1', type: 'progress', elapsedSec: 4, durationSec: 60, activeVirtualUsers: 5,
        totals: { count: 40, rps: 10, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 90 } },
        thresholds: [
          { metric: 'p95', op: '<', value: 500, scope: 'test', scopeLabel: 'Whole test', actual: 90, passed: true },
          { metric: 'p99', op: '<', value: 250, scope: 'request:login', scopeLabel: 'login', actual: null, passed: null, abortOnFail: true }
        ],
        warnings: []
      });
    });
    expect(screen.getByTestId('load-test-rule-results')).toHaveTextContent('Pass or fail (so far)');
    expect(screen.getByTestId('load-test-rule-result-0')).toHaveTextContent('P95 response below 500 ms');
    expect(screen.getByTestId('load-test-rule-result-0')).toHaveTextContent('Passing');
    expect(screen.getByTestId('load-test-rule-result-1')).toHaveTextContent('Waiting');

    const failing = { metric: 'p99', op: '<', value: 250, scope: 'request:login', scopeLabel: 'login', actual: 410, passed: false, abortOnFail: true };
    act(() => emitLoadTestEvent({
      runUid: 'run-1',
      type: 'complete',
      report: { ...report, stoppedEarly: true, abortedBy: { ...failing, atSec: 42 }, thresholds: [{ metric: 'p95', op: '<', value: 500, scopeLabel: 'Whole test', actual: 120, passed: true }, failing] }
    }));
    expect(screen.getByTestId('load-test-verdict')).toHaveTextContent('Failed · 1 of 2 rules');
    expect(screen.getByTestId('load-test-aborted')).toHaveTextContent('Stopped at 0:42: login P99 response below 250 ms failed, at 410 ms.');
    expect(screen.getByTestId('load-test-rule-result-1')).toHaveTextContent('410 ms');
    expect(screen.getByTestId('load-test-rule-result-1')).toHaveTextContent('Failed');
  });

  it('has no fixed cap on virtual users', async () => {
    renderLoadTest();
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '5000' } });
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile.vus).toBe(5000);
  });

  it('lists requests like the Runner and turns scripts off (Quick mode)', async () => {
    renderLoadTest();
    const rowOrder = () => screen.getAllByTestId(/^load-test-row-/).map((row) => row.dataset.testid);
    expect(rowOrder()).toEqual(['load-test-row-req-2', 'load-test-row-req-1']);
    fireEvent.click(screen.getByTestId('load-test-toggle-all'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('0 of 2 selected');
    expect(screen.getByTestId('load-test-toggle-all')).toHaveTextContent('Select All');
    fireEvent.click(screen.getByTestId('load-test-reset-order'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    expect(screen.getByTestId('load-test-toggle-all')).toHaveTextContent('Deselect All');

    openSection('more-options');
    fireEvent.click(screen.getByTestId('load-test-scripts'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].itemUids).toEqual(['req-2', 'req-1']);
    expect(mockStartLoadTest.mock.calls[0][0].config.mode).toBe('quick');
  });
  it('builds Ramp up, Spike and Peak shapes from draggable markers', async () => {
    renderLoadTest();
    choose('load-test-profile', 'peak');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(4);
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('decrease to 5 over 30 seconds, then maintain 5 for 20 seconds');
    choose('load-test-profile', 'spike');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(3);
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('spike to 20 over 10 seconds, drop to 5 over 10 seconds');

    choose('load-test-profile', 'ramp');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(2);
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '100' } });
    fireEvent.change(screen.getByTestId('load-test-base-vus'), { target: { value: '10' } });
    fireEvent.change(screen.getByTestId('load-test-duration'), { target: { value: '1' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('10 virtual users run for 15 seconds, ramp up to 100 over 15 seconds, then maintain 100 for 30 seconds');

    // Arrow keys move a marker: Shift+Right moves "ramp-up end" 10 seconds later.
    fireEvent.keyDown(screen.getByTestId('load-test-marker-1'), { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('ramp up to 100 over 25 seconds, then maintain 100 for 20 seconds');
    // A marker can't pass its neighbour.
    for (let step = 0; step < 5; step += 1) fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('run for 40 seconds, ramp up to 100 over 0 seconds');
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({
      type: 'ramp',
      stages: [{ durationSec: 0, target: 10 }, { durationSec: 10, target: 10 }, { durationSec: 30, target: 100 }, { durationSec: 20, target: 100 }]
    });
  });
  it('adds setup and teardown requests', async () => {
    renderLoadTest();
    choose('load-test-add-setup', 'req-1');
    expect(setupRows()).toEqual(['login']);
    choose('load-test-add-teardown', 'req-2');
    choose('load-test-setup-scope', 'user');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const { config } = mockStartLoadTest.mock.calls[0][0];
    expect(config).toMatchObject({ setupItemUids: ['req-1'], teardownItemUids: ['req-2'], setupScope: 'user' });
  });

  it('shows live progress and the final report', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());

    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'progress',
        elapsedSec: 3,
        durationSec: 60,
        activeVirtualUsers: 25,
        totals: { count: 42, rps: 14, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 90 } },
        latest: { second: 2, rps: 14, p95: 90 },
        warnings: []
      });
    });
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('42');
    expect(screen.getByTestId('load-test-stop')).toBeInTheDocument();

    act(() => {
      emitLoadTestEvent({ runUid: 'other-run', type: 'complete', report: { ...report, totals: { ...report.totals, count: 999 } } });
      emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report });
    });
    expect(screen.getByTestId('load-test-status')).toHaveTextContent('Finished');
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('200');
    expect(screen.getByTestId('load-test-rps')).toHaveTextContent('20.00');
    expect(screen.getByTestId('load-test-p95')).toHaveTextContent('120 ms');
    expect(screen.getByTestId('load-test-error-rate')).toHaveTextContent('1.00');
    expect(screen.getByTestId('load-test-failure-rate')).toHaveTextContent('0.00');
    expect(screen.getByTestId('load-test-verdict')).toHaveTextContent('Failed · 1 of 2 rules');
    expect(screen.getByTestId('load-test-rule-result-0')).toHaveTextContent('Passed');
    expect(screen.getByTestId('load-test-rule-result-1')).toHaveTextContent('Error % below 0.50%');
    expect(screen.getByTestId('load-test-rule-result-1')).toHaveTextContent('Failed');
    // The machine banner replaces the old saturation warning line (CPU 37% here, under 80%, no saturated seconds).
    expect(screen.queryByTestId('load-test-machine-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-active-users')).toHaveTextContent('25');
    expect(screen.getByTestId('load-test-cpu')).toHaveTextContent('37.4 %');
    expect(screen.queryByTestId('load-test-report')).not.toBeInTheDocument();
    const loginRow = screen.getByTestId('load-test-request-row-login');
    expect(loginRow).toHaveTextContent('100');
    expect(loginRow.querySelector('[data-testid="load-test-cell-errorRate"]')).toHaveTextContent('3.00');
    expect(loginRow.querySelector('[data-testid="load-test-cell-errorRate"]')).toHaveClass('cell-error');
    expect(loginRow.querySelector('[data-testid="load-test-cell-failureRate"]')).toHaveClass('text-pass');
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toHaveTextContent('180');
    expect(screen.getByTestId('load-test-request-table')).toHaveTextContent('Performance details for total duration');
    fireEvent.click(screen.getByTestId('load-test-columns-p99'));
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toBeNull();
    fireEvent.click(screen.getByTestId('load-test-columns-p99'));
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toHaveTextContent('180');

    // One chart: requests/s and failed/s as areas, P95, users, CPU and memory drawn; the other
    // response-time percentiles and error % are in the legend, off until ticked.
    const overview = livePlot('load-test-chart-overview');
    expect(mockPlots.filter((plot) => !plot.destroyed)).toHaveLength(1);
    expect(seriesLabels(overview)).toEqual(['Requests/s', 'Failed/s', 'Avg. response', 'P90', 'P95', 'P99', 'Virtual users', 'Error %', 'CPU %', 'Memory %']);
    expect(overview.options.series.slice(1).filter((series) => series.show).map((series) => series.label))
      .toEqual(['Requests/s', 'Failed/s', 'P95', 'Virtual users', 'CPU %', 'Memory %']);
    expect(overview.options.series[1].fill).toBeTruthy();
    // Values show in a tooltip at the cursor; the legend only ticks series on and off.
    expect(overview.options.legend.live).toBe(false);
    expect(overview.options.plugins).toHaveLength(1);
    expect(overview.data[1]).toEqual([20, 18]);
    expect(overview.data[2][1]).toBeCloseTo(0.9);
    expect(overview.data[5]).toEqual([120, 130]);
    expect(overview.data[8]).toEqual([0, 5]);

    // The request filter rescopes the data without rebuilding the chart (legend ticks stay).
    choose('load-test-chart-request', 'login');
    expect(livePlot('load-test-chart-overview')).toBe(overview);
    expect(overview.setData).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('load-test-chart-reset'));

    fireEvent.click(screen.getByTestId('load-test-chart-table-toggle'));
    expect(screen.getByTestId('load-test-chart-table')).toHaveTextContent('5');
    expect(screen.getByTestId('load-test-start')).toBeInTheDocument();
  });

  it('warns at the top when this machine\'s CPU peaks above 80%, ignoring startup', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const point = (second, cpuPercent) => ({ second, rps: 10, activeVirtualUsers: 5, errorRate: 0, latency: { mean: 50 }, machine: { cpuPercent, memoryPercent: 20 } });
    const progress = (latest) => ({ runUid: 'run-1', type: 'progress', elapsedSec: latest.second + 1, durationSec: 60, activeVirtualUsers: 5, totals: { count: 10, rps: 10, errorRate: 0, latency: {} }, machine: { peakCpuPercent: 95, peakMemoryPercent: 20 }, latest, warnings: [] });
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent(progress(point(0, 95))); // startup spike: ignored
      emitLoadTestEvent(progress(point(3, 40)));
    });
    expect(screen.queryByTestId('load-test-machine-banner')).not.toBeInTheDocument();
    act(() => emitLoadTestEvent(progress(point(4, 83))));
    expect(screen.getByTestId('load-test-machine-banner')).toHaveTextContent('CPU peaked at 83.0%.');
    expect(screen.getByTestId('load-test-cpu').querySelector('.summary-value')).toHaveClass('warning');
    fireEvent.click(screen.getByTestId('load-test-banner-stop'));
    expect(mockStopLoadTest).toHaveBeenCalledWith('run-1');
  });

  it('says in plain words when this computer was too busy to keep up', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const latest = { second: 4, rps: 10, activeVirtualUsers: 5, errorRate: 0, latency: { mean: 50 }, machine: { cpuPercent: 40, memoryPercent: 20 }, saturated: true };
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({ runUid: 'run-1', type: 'progress', elapsedSec: 5, durationSec: 60, activeVirtualUsers: 5, totals: { count: 10, rps: 10, errorRate: 0, latency: {} }, machine: { peakCpuPercent: 40, peakMemoryPercent: 20 }, latest, warnings: [] });
    });
    expect(screen.getByTestId('load-test-machine-banner')).toHaveTextContent('Your computer was too busy to keep up, so response times may look slower than they really are. Try fewer users, or turn off scripts and tests.');
  });

  it('keeps the run and its settings when the tab is closed and reopened', async () => {
    const { unmount } = renderLoadTest();
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    unmount();

    // Events keep arriving while the tab is closed.
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'progress',
        elapsedSec: 5,
        durationSec: 60,
        activeVirtualUsers: 40,
        totals: { count: 77, rps: 15, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 80 } },
        latest: { second: 4, rps: 15, p95: 80, activeVirtualUsers: 40 },
        warnings: []
      });
    });

    // Reopens on the run screen; the settings are one click away.
    renderLoadTest();
    expect(screen.getByTestId('load-test-status')).toHaveTextContent('Running');
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('77');
    expect(screen.getByTestId('load-test-stop')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    expect(screen.getByTestId('load-test-vus')).toHaveValue(40);
  });

  it('switches between the tabs; starting opens Run', async () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-tab-setup')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('load-test-plan-summary')).toHaveTextContent('2 requests · 2 rules · runs for 2 min');
    fireEvent.click(screen.getByTestId('load-test-tab-run'));
    expect(screen.getByTestId('load-test-no-run')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1', type: 'progress', elapsedSec: 12, durationSec: 60, activeVirtualUsers: 5,
        totals: { count: 10, rps: 1, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 50 } },
        latest: { second: 11, rps: 1, p95: 50 }, warnings: []
      });
    });

    // Starting switches to the Run tab: results, the run's name, no setup form.
    expect(screen.getByTestId('load-test-tab-run')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Run 1');
    expect(screen.getByTestId('load-test-stats')).toBeInTheDocument();
    expect(screen.queryByTestId('load-test-vus')).not.toBeInTheDocument();

    // Other tabs while it runs: the run keeps going, and the Run tab shows its state.
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    expect(screen.getByTestId('load-test-vus')).toBeInTheDocument();
    expect(screen.queryByTestId('load-test-stats')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-run-tab-state')).toHaveTextContent('0:12');
    fireEvent.click(screen.getByTestId('load-test-tab-run'));
    expect(screen.getByTestId('load-test-stats')).toBeInTheDocument();

    // Finished: the tab shows the verdict; Run again starts Run 2 on the Run tab.
    act(() => emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report }));
    expect(screen.getByTestId('load-test-run-tab-state')).toHaveTextContent('failed');
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('load-test-tab-run')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Run 2');
  });

  it('ticks and unticks a whole folder at once', async () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-folders-summary')).toHaveTextContent('All folders');
    fireEvent.click(screen.getByTestId('load-test-folders'));
    expect(screen.getByTestId('load-test-folder-users')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('load-test-folder-users'));
    expect(screen.getByTestId('load-test-folder-users')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('1 of 2 selected');
    // Several folders: untick everything, then tick both folders back.
    fireEvent.click(screen.getByTestId('load-test-folder-Shop'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('0 of 2 selected');
    fireEvent.click(screen.getByTestId('load-test-folder-users'));
    fireEvent.click(screen.getByTestId('load-test-folder-Shop'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    fireEvent.click(screen.getByTestId('load-test-folder-users'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].itemUids).toEqual(['req-1']);
  });

  it('shows only the selected requests once some are unticked, numbered in run order', () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-selected-only')).not.toBeChecked();
    expect(screen.getAllByTestId(/^load-test-request-req-/)).toHaveLength(2);
    fireEvent.click(screen.getByTestId('load-test-request-req-2'));
    // Unticking turns "Show selected only" on, and the unticked request can be added back.
    expect(screen.getByTestId('load-test-selected-only')).toBeChecked();
    expect(screen.queryByTestId('load-test-request-req-2')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-request-req-1').parentElement.querySelector('.row-number')).toHaveTextContent('1');
    choose('load-test-add-request', 'req-2');
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    // The user's choice wins: turning it off shows unticked requests again.
    fireEvent.click(screen.getByTestId('load-test-request-req-2'));
    fireEvent.click(screen.getByTestId('load-test-selected-only'));
    expect(screen.getByTestId('load-test-request-req-2')).toBeInTheDocument();
  });

  it('keeps the setup and teardown lists scrollable under a search box', () => {
    renderLoadTest();
    ['load-test-add-setup', 'load-test-add-teardown'].forEach((testId) => {
      fireEvent.click(screen.getByTestId(`${testId}-trigger`));
      const search = screen.getByTestId(`${testId}-search`);
      // The search box sits above the list, so only the list scrolls.
      const menu = search.parentElement.querySelector('[role="menu"]');
      expect(menu).toHaveClass('max-h-72', 'overflow-y-auto');
    });
  });

  it('picks several setup requests, keeps their order and lets the user reorder them', () => {
    renderLoadTest();
    choose('load-test-add-setup', 'req-2');
    choose('load-test-add-setup', 'req-1');
    expect(screen.getByTestId('load-test-add-setup-count')).toHaveTextContent('2 selected');
    expect(setupRows()).toEqual(['list users', 'login']);
    fireEvent.click(screen.getByRole('button', { name: 'Run login earlier' }));
    expect(setupRows()).toEqual(['login', 'list users']);
    // Ticking a chosen request again removes it; Clear empties the list.
    choose('load-test-add-setup', 'req-2');
    expect(setupRows()).toEqual(['login']);
    fireEvent.click(screen.getByTestId('load-test-add-setup-clear'));
    expect(setupRows()).toEqual([]);
  });

  it('shows setup and teardown side by side, with the scope set on setup', () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-setup')).toContainElement(screen.getByTestId('load-test-add-setup-trigger'));
    expect(screen.getByTestId('load-test-teardown')).toContainElement(screen.getByTestId('load-test-add-teardown-trigger'));
    expect(screen.getByTestId('load-test-setup')).toContainElement(screen.getByTestId('load-test-setup-scope-trigger'));
    choose('load-test-setup-scope', 'user');
    expect(screen.getByTestId('load-test-teardown')).toHaveTextContent('once per virtual user');
  });

  it('finds folders by name in the Folders menu', () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-folders'));
    fireEvent.change(screen.getByTestId('load-test-folders-search'), { target: { value: 'user' } });
    expect(screen.getByTestId('load-test-folder-users')).toBeInTheDocument();
    expect(screen.queryByTestId('load-test-folder-Shop')).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('load-test-folders-search')).not.toBeInTheDocument();
  });

  it('shows where the run happened under its name', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const runEnvironment = {
      where: { kind: 'ci', label: 'GitHub Actions', project: 'acme/shop', branch: 'main', commit: 'abc1234', buildUrl: 'https://github.com/acme/shop/actions/runs/42' },
      machine: { os: 'Linux 6.5', cpu: 'AMD EPYC', cores: 4, memoryGb: 16 },
      runtime: { bruno: '2.0.0' },
      target: { environment: 'Staging', hosts: ['api.example.com'] }
    };
    act(() => emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report: { ...report, runEnvironment, machine: { peakCpuPercent: 63.6 } } }));
    expect(screen.getByTestId('load-test-ran-on-place')).toHaveTextContent('GitHub Actions · acme/shop · main @ abc1234');
    expect(screen.getByTestId('load-test-ran-on-build')).toHaveAttribute('href', 'https://github.com/acme/shop/actions/runs/42');
    expect(screen.getByTestId('load-test-ran-on')).toHaveTextContent('Linux 6.5 · AMD EPYC, 4 cores, 16 GB');
    expect(screen.getByTestId('load-test-ran-on')).toHaveTextContent('peak CPU 64%');
    expect(screen.getByTestId('load-test-ran-on')).not.toHaveTextContent('Bruno 2.0.0');
    expect(screen.getByTestId('load-test-ran-on')).not.toHaveTextContent('api.example.com');
  });

  it('keeps the rules in a collapsible Fail conditions section, not a tab', () => {
    renderLoadTest();
    expect(screen.queryByTestId('load-test-tab-rules')).not.toBeInTheDocument();
    expect(screen.queryByTestId('load-test-tab-compare')).not.toBeInTheDocument();
    expect(screen.queryByTestId('load-test-rules')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-fail-conditions-summary')).toHaveTextContent('2 rules');

    openSection('fail-conditions');
    expect(screen.getByTestId('load-test-fail-conditions-toggle')).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('list', { name: 'Fail conditions' });
    expect(list.querySelectorAll('[role="listitem"]')).toHaveLength(2);
    expect(screen.getByTestId('load-test-fail-conditions')).toHaveTextContent('The test fails if any rule below is not met.');
    fireEvent.click(screen.getByTestId('load-test-rule-abort-0'));
    fireEvent.click(screen.getByTestId('load-test-rule-remove-1'));

    openSection('fail-conditions');
    expect(screen.getByTestId('load-test-fail-conditions-summary')).toHaveTextContent('1 rule · 1 stops early');

    openSection('fail-conditions');
    fireEvent.click(screen.getByTestId('load-test-rule-remove-0'));
    expect(screen.getByTestId('load-test-rules')).toHaveTextContent('No rules yet, so every run passes.');
    openSection('fail-conditions');
    expect(screen.getByTestId('load-test-fail-conditions-summary')).toHaveTextContent('None, so every run passes');
  });

  it('flags a rule with no limit on the closed section, and opens it next time', () => {
    renderLoadTest();
    openSection('fail-conditions');
    fireEvent.change(screen.getByTestId('load-test-rule-value-0'), { target: { value: '' } });
    openSection('fail-conditions');
    const summary = screen.getByTestId('load-test-fail-conditions-summary');
    expect(summary).toHaveTextContent('1 rule needs a limit');
    expect(summary).toHaveClass('is-warning');

    fireEvent.click(screen.getByTestId('load-test-tab-run'));
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    expect(screen.getByTestId('load-test-fail-conditions-toggle')).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps pause, workers and script options in a collapsible More options section', () => {
    renderLoadTest();
    expect(screen.queryByTestId('load-test-workers')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-more-options-summary')).toHaveTextContent('No pause · Auto workers · Scripts on');

    openSection('more-options');
    fireEvent.change(screen.getByTestId('load-test-think-time'), { target: { value: '500' } });
    choose('load-test-workers', '2');
    fireEvent.click(screen.getByTestId('load-test-shared-sandbox-toggle'));
    openSection('more-options');
    expect(screen.getByTestId('load-test-more-options-summary')).toHaveTextContent('500 ms pause · 2 workers · Scripts on · Reused sandboxes');
  });

  it('lets the sections open during a run, with their settings locked', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    act(() => emitLoadTestEvent({ runUid: 'run-1', type: 'started' }));
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    expect(screen.getByTestId('load-test-more-options-toggle')).not.toBeDisabled();
    openSection('more-options');
    expect(screen.getByTestId('load-test-scripts')).toBeDisabled();
  });

  it('saves a new load test under a name, and marks later changes as unsaved', async () => {
    mockSaved.save = jest.fn(({ collectionUid, name }) => (dispatch) => {
      dispatch(savedLoadTestOpened({ collectionUid, id: 'checkout', name }));
      return Promise.resolve({ id: 'checkout' });
    });
    renderLoadTest();
    // A new load test with default settings has nothing unsaved yet.
    expect(screen.queryByTestId('load-test-unsaved')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '50' } });
    expect(screen.getByTestId('load-test-unsaved')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('load-test-saved-save'));
    fireEvent.change(screen.getByTestId('load-test-saved-name'), { target: { value: 'Checkout' } });
    fireEvent.click(screen.getByTestId('load-test-saved-name-confirm'));
    await waitFor(() => expect(mockSaved.save).toHaveBeenCalled());
    expect(mockSaved.save.mock.calls[0][0]).toMatchObject({ collectionUid: 'col-1', id: null, name: 'Checkout' });
    expect(mockSaved.save.mock.calls[0][0].config.vus).toBe('50');
    await waitFor(() => expect(screen.queryByTestId('load-test-unsaved')).not.toBeInTheDocument());
    expect(screen.getByTestId('load-test-saved-save')).toBeDisabled();

    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '60' } });
    expect(screen.getByTestId('load-test-unsaved')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-saved-save'));
    await waitFor(() => expect(mockSaved.save).toHaveBeenCalledTimes(2));
    expect(mockSaved.save.mock.calls[1][0]).toMatchObject({ id: 'checkout', name: 'Checkout' });
  });

  it('opens a saved load test from the picker and starts a new one', async () => {
    store.dispatch(savedLoadTestsListed({ collectionUid: 'col-1', list: [{ id: 'smoke', name: 'Smoke' }, { id: 'broken', name: 'broken', error: 'not valid YAML' }] }));
    mockSaved.open = jest.fn(({ collectionUid, id }) => (dispatch) => {
      dispatch(savedLoadTestOpened({ collectionUid, id, name: 'Smoke', config: { vus: 7, excludedItemUids: ['req-1'] } }));
      return Promise.resolve({ missing: [] });
    });
    renderLoadTest();
    choose('load-test-saved-picker', 'smoke');
    await waitFor(() => expect(mockSaved.open).toHaveBeenCalledWith({ collectionUid: 'col-1', id: 'smoke' }));
    expect(screen.getByTestId('load-test-vus')).toHaveValue(7);
    expect(screen.getByTestId('load-test-plan-summary')).toHaveTextContent('1 request');
    expect(screen.queryByTestId('load-test-unsaved')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-saved-picker-broken')).toHaveTextContent('broken (can\'t be read)');

    fireEvent.click(screen.getByTestId('menu-dropdown-new'));
    expect(screen.getByTestId('load-test-vus')).toHaveValue(20);
  });
  it('renames the run on the Run tab', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    act(() => emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report }));

    fireEvent.click(screen.getByTestId('load-test-rename-run'));
    const input = screen.getByTestId('load-test-run-name-input');
    expect(input).toHaveValue('Run 1');
    fireEvent.change(input, { target: { value: '  Black Friday spike ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Black Friday spike');

    // Escape cancels.
    fireEvent.doubleClick(screen.getByTestId('load-test-run-name'));
    fireEvent.change(screen.getByTestId('load-test-run-name-input'), { target: { value: 'oops' } });
    fireEvent.keyDown(screen.getByTestId('load-test-run-name-input'), { key: 'Escape' });
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Black Friday spike');

    // An empty name goes back to the number; a new run starts unnamed.
    fireEvent.click(screen.getByTestId('load-test-rename-run'));
    fireEvent.change(screen.getByTestId('load-test-run-name-input'), { target: { value: '' } });
    fireEvent.blur(screen.getByTestId('load-test-run-name-input'));
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Run 1');
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('load-test-run-name')).toHaveTextContent('Run 2');
  });

  it('reports a burst that finishes within a second', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());

    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'complete',
        report: {
          ...report,
          durationSec: 0.52,
          profile: { type: 'burst', vus: 10 },
          virtualUsers: { configured: 10, peakActive: 10, started: 10, iterationsPerUser: { min: 1, avg: 1, max: 1 } },
          throughputCheck: null,
          burst: { users: 10, firstStartMs: 2, lastStartMs: 6, startSpreadMs: 4 },
          timeline: [report.timeline[0]]
        }
      });
    });

    expect(screen.getByTestId('load-test-active-users')).toHaveTextContent('10 users at peak');
    expect(screen.getByTestId('load-test-start-spread')).toHaveTextContent('within 4 ms');
    expect(screen.getByTestId('load-test-elapsed')).toHaveTextContent('0.5 s');
    expect(screen.getByTestId('load-test-charts-too-short')).toBeInTheDocument();
  });

  it('sends a set number of requests per second instead of users', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-load-by-rate'));
    expect(screen.queryByTestId('load-test-vus')).not.toBeInTheDocument();
    expect(screen.queryByTestId('load-test-think-time')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('load-test-rps-target'), { target: { value: '500' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent(/^500 requests per second for 2 minutes\.$/);

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({
      type: 'arrival-rate',
      stages: [{ durationSec: 0, target: 500 }, { durationSec: 120, target: 500 }],
      maxVUs: 10000
    });
    expect(mockStartLoadTest.mock.calls[0][0].config.thinkTimeMs).toBe(0);
  });

  it('shapes the request rate with the load profile', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-load-by-rate'));
    choose('load-test-profile', 'ramp');
    fireEvent.change(screen.getByTestId('load-test-rps-target'), { target: { value: '1000' } });
    fireEvent.change(screen.getByTestId('load-test-base-rps'), { target: { value: '100' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('100 requests per second for 30 seconds, ramp up to 1,000 over 30 seconds');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile.stages).toEqual([
      { durationSec: 0, target: 100 },
      { durationSec: 30, target: 100 },
      { durationSec: 30, target: 1000 },
      { durationSec: 60, target: 1000 }
    ]);
  });

  it('offers shared script sandboxes in Safe Mode, off by default, with what might break', async () => {
    renderLoadTest();
    openSection('more-options');
    expect(screen.getByTestId('load-test-shared-sandbox-toggle')).not.toBeChecked();

    fireEvent.click(screen.getByTestId('load-test-shared-sandbox-toggle'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.sharedSandbox).toBe(true);

    // Without scripts there is nothing to share.
    act(() => emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report }));
    fireEvent.click(screen.getByTestId('load-test-tab-setup'));
    openSection('more-options');
    fireEvent.click(screen.getByTestId('load-test-scripts'));
    expect(screen.queryByTestId('load-test-shared-sandbox')).not.toBeInTheDocument();
  });

  it('limits the workers a run may use', async () => {
    renderLoadTest();
    openSection('more-options');
    choose('load-test-workers', '1');
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.maxWorkers).toBe(1);
  });

  it('sends only the requests left ticked', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-request-req-1'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('1 of 2 selected');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].itemUids).toEqual(['req-2']);
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({ type: 'fixed', vus: 20, durationSec: 120 });
  });

  it('exports the finished run from the Export menu', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report: { ...report, startedAt: Date.UTC(2026, 10, 17, 9, 30, 0) } });
    });

    choose('load-test-export', 'csv-requests');
    await waitFor(() => expect(mockExportLoadTestReport).toHaveBeenCalled());
    const exported = mockExportLoadTestReport.mock.calls[0][0];
    expect(exported.extension).toBe('csv');
    expect(exported.fileName).toBe('load-test-shop-2026-11-17-09-30-00-requests');
    expect(exported.content.split('\r\n')[1].startsWith('login,100,')).toBe(true);

    choose('load-test-export', 'pdf');
    await waitFor(() => expect(mockExportLoadTestReport).toHaveBeenCalledTimes(2));
    expect(mockExportLoadTestReport.mock.calls[1][0].content).toContain('<!doctype html>');
  });
});
