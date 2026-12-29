import React, { useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons';
import toast from 'react-hot-toast';
import isEqual from 'lodash/isEqual';
import Button from 'ui/Button/index';
import Checkbox from 'ui/Checkbox';
import {
  startLoadTest,
  stopLoadTest,
  openSavedLoadTest,
  saveLoadTest,
  deleteSavedLoadTest,
  startNewLoadTest
} from 'providers/ReduxStore/slices/load-tests-actions';
import { DEFAULT_LOAD_TEST_CONFIG, renameLoadTestRun, selectLoadTest, setLoadTestView, updateLoadTestConfig } from 'providers/ReduxStore/slices/load-tests';
import LoadTestCharts from './LoadTestCharts';
import ProfilePreview from './ProfilePreview';
import RequestTable from './RequestTable';
import RunSummary from './RunSummary';
import SelectMenu from './SelectMenu';
import RunOrderPanel from './RunOrderPanel';
import RunTitle from './RunTitle';
import RanOn from './RanOn';
import RunTabLabel from './RunTabLabel';
import PassRules from './PassRules';
import RuleResults from './RuleResults';
import CollapsibleSection from './CollapsibleSection';
import SavedTestBar from './SavedTestBar';
import useSavedLoadTests from './useSavedLoadTests';
import { rulesOf, scopeOptions, toThresholds } from './rules';
import { excludedOf, includedOf, orderedOf, toClassic } from './selection';
import { LOAD_BY_OPTIONS, MAX_REQUESTS_PER_SECOND, PROFILE_OPTIONS, buildProfile, describePlan, durationSecOf, isRateMode, markersFor, previewPoints } from './profiles';
import StyledWrapper from './StyledWrapper';

const MARKER_LABELS = {
  ramp: ['Ramp-up start', 'Ramp-up end'],
  spike: ['Spike start', 'Spike top', 'Spike end'],
  peak: ['Ramp-up start', 'Peak start', 'Peak end', 'Ramp-down end']
};

// Settings that belong to a saved load test; anything else (the open tab, a run) doesn't make it unsaved.
const SAVED_KEYS = ['scriptsEnabled', 'sharedSandbox', 'maxWorkers', 'order', 'excludedItemUids', 'setupItemUids', 'teardownItemUids', 'setupScope', 'loadBy', 'profileType', 'vus', 'baseVus', 'rps', 'baseRps', 'durationMin', 'markers', 'thinkTimeMs', 'rules', 'dataFile', 'dataMode', 'allowHosts'];
const savedPart = (config) => Object.fromEntries(SAVED_KEYS.map((key) => [key, key === 'rules' ? rulesOf(config) : config[key]]));

const isRequestItem = (item) => (item.type === 'http-request' || item.type === 'graphql-request') && !item.partial && !item.isTransient;
const bySequence = (a, b) => (a.seq ?? 0) - (b.seq ?? 0) || String(a.name).localeCompare(String(b.name));

// Requests in collection order (folders first, then requests, each by sequence), with their folder path.
const collectRequests = (items = [], folderPath = '') => {
  const folders = items.filter((item) => item.type === 'folder' && !item.isTransient).sort(bySequence);
  const requests = items.filter(isRequestItem).sort(bySequence);
  return [
    ...folders.flatMap((folder) => collectRequests(folder.items || [], folderPath ? `${folderPath} / ${folder.name}` : folder.name)),
    ...requests.map((item) => ({ uid: item.uid, name: item.name, type: item.type, request: { method: item.request?.method }, folderPath }))
  ];
};

const SetupTeardownSummary = ({ summary }) => {
  const describe = (label, part) => {
    if (!part) return null;
    if (summary.scope === 'user') {
      return `${label} ran ${part.runs.toLocaleString()} time${part.runs === 1 ? '' : 's'} (once per user)${part.failures ? `, ${part.failures} failed: ${part.sampleError}` : ', all passed'}`;
    }
    return `${label}: ${(part.results || []).map((result) => `${result.name} ${result.ok ? '✓' : `✗ (${result.error})`}`).join(' → ') || 'not run'}`;
  };
  const failed = summary.skippedTest || [summary.setup, summary.teardown].some((part) => part?.failed || part?.failures);
  return (
    <div className={`text-xs ${failed ? 'warning' : 'text-muted'}`} data-testid="load-test-setup-summary">
      {summary.skippedTest && <div className="text-fail font-medium">The test didn't run because setup failed or was stopped. Teardown still ran.</div>}
      {describe('Setup', summary.setup) && <div>{describe('Setup', summary.setup)}</div>}
      {describe('Teardown', summary.teardown) && <div>{describe('Teardown', summary.teardown)}</div>}
    </div>
  );
};

const NumberField = ({ label, value, onChange, min = 0, step, testId, suffix }) => (
  <label className="flex flex-col gap-1">
    <span className="field-label">{label}</span>
    <span className="flex items-stretch">
      <input className={`textbox w-full ${suffix ? 'with-suffix' : ''}`} type="number" min={min} step={step} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  </label>
);

const LoadTest = ({ collection }) => {
  const dispatch = useDispatch();

  // Kept in Redux so switching tabs or closing this one doesn't lose the run.
  const loadTest = useSelector(selectLoadTest(collection.uid));
  const config = { ...DEFAULT_LOAD_TEST_CONFIG, ...(loadTest?.config || {}) };
  const status = loadTest?.status || 'idle';
  const { runUid, progress, report, runInfo } = loadTest || {};
  const timeline = loadTest?.timeline || [];
  const {
    scriptsEnabled, sharedSandbox, maxWorkers, profileType, vus, baseVus, rps, baseRps, durationMin,
    thinkTimeMs
  } = config;
  const rateMode = isRateMode(config);
  const rules = rulesOf(config);
  const mode = scriptsEnabled ? 'scenario' : 'quick';

  const allRequests = useMemo(() => collectRequests(collection.items), [collection.items]);
  const knownUids = new Set(allRequests.map((item) => item.uid));

  // The requests the test runs, in run order, plus setup and teardown.
  const orderedRequests = orderedOf(config, allRequests);
  const includedRequests = includedOf(config, allRequests);
  const includedUids = includedRequests.map((item) => item.uid);
  const excludedNow = [...excludedOf(config, allRequests)];
  const setupUids = (config.setupItemUids || []).filter((uid) => knownUids.has(uid));
  const teardownUids = (config.teardownItemUids || []).filter((uid) => knownUids.has(uid));
  const setupScope = config.setupScope || 'test';

  const sandboxMode = collection.securityConfig?.jsSandboxMode === 'developer' ? 'developer' : 'safe';
  const reuseSandboxes = Boolean(scriptsEnabled && sharedSandbox && sandboxMode === 'safe');
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;

  const setConfig = (changes) => dispatch(updateLoadTestConfig({ collectionUid: collection.uid, changes }));
  const isActive = status === 'starting' || status === 'running' || status === 'stopping';
  // Tabs: Setup and Run (opened when a run starts). Switching tabs never stops a run;
  // the Run tab's label shows its state from anywhere.
  const view = loadTest?.view === 'run' ? 'run' : 'setup';
  const showSetup = view === 'setup';
  const showRun = view === 'run';
  const showView = (next) => dispatch(setLoadTestView({ collectionUid: collection.uid, view: next }));
  const runTitle = loadTest?.runName || `Run ${loadTest?.runNumber || 1}`;

  // Saved load tests (load-tests/<id>.load.yml). The list is read when the tab first shows.
  const savedId = loadTest?.savedId || null;
  const savedList = loadTest?.savedList || [];
  const dirty = savedId ? !isEqual(savedPart(config), savedPart({ ...DEFAULT_LOAD_TEST_CONFIG, ...(loadTest?.savedConfig || {}) })) : !isEqual(savedPart(config), savedPart(DEFAULT_LOAD_TEST_CONFIG));
  useSavedLoadTests(collection);
  const openSaved = (id) => dispatch(openSavedLoadTest({ collectionUid: collection.uid, id }))
    .then(({ missing }) => {
      if (missing.length) toast.error(`${missing.length} ${missing.length === 1 ? 'request in this load test was' : 'requests in this load test were'} not found: ${missing.join(', ')}`);
    })
    .catch((error) => toast.error(error?.message || 'Could not open the load test'));
  const save = ({ name, asNew }) => dispatch(saveLoadTest({ collectionUid: collection.uid, id: asNew ? null : savedId, name, config }))
    .then(({ id }) => toast.success(`Saved load-tests/${id}.load.yml`))
    .catch((error) => toast.error(error?.message || 'Could not save the load test'));
  const deleteSaved = () => dispatch(deleteSavedLoadTest({ collectionUid: collection.uid, id: savedId }))
    .catch((error) => toast.error(error?.message || 'Could not delete the load test'));
  const environmentName = (collection.environments || []).find((environment) => environment.uid === collection.activeEnvironmentUid)?.name;
  const cliCommand = savedId ? `bru load ${savedId}${environmentName ? ` --env ${/\s/.test(environmentName) ? `"${environmentName}"` : environmentName}` : ''}` : '';

  // Edits to the request list use the exclusion form (see selection.js).
  const updateSelection = (changes) => setConfig({ ...toClassic(config, allRequests), ...changes });
  const toggleRequest = (uid) => updateSelection({ excludedItemUids: excludedNow.includes(uid) ? excludedNow.filter((excluded) => excluded !== uid) : [...excludedNow, uid] });
  const toggleAll = (include) => updateSelection({ excludedItemUids: include ? [] : allRequests.map((item) => item.uid) });
  // Tick (include) or untick a whole folder at once.
  const toggleFolder = (uids, include) => updateSelection({
    excludedItemUids: include ? excludedNow.filter((uid) => !uids.includes(uid)) : [...new Set([...excludedNow, ...uids])]
  });
  const moveRequest = (uid, toIndex) => {
    const uids = orderedRequests.map((item) => item.uid).filter((value) => value !== uid);
    uids.splice(Math.max(0, Math.min(toIndex, uids.length)), 0, uid);
    updateSelection({ order: uids });
  };
  const resetOrder = () => updateSelection({ order: [], excludedItemUids: [] });

  const folderCount = useMemo(() => new Set(allRequests.map((request) => request.folderPath)).size, [allRequests]);

  const durationLabel = (() => {
    const seconds = durationSecOf(config);
    return seconds >= 60 ? `${Math.round((seconds / 60) * 10) / 10} min` : `${seconds} s`;
  })();
  const planSummary = [
    `${includedRequests.length} ${includedRequests.length === 1 ? 'request' : 'requests'}`,
    `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}`,
    `runs for ${durationLabel}`
  ].join(' · ');

  // One-line summaries shown on the closed Setup sections.
  const rulesNeedingLimit = rules.filter((rule) => rule.value === '' || !Number.isFinite(Number(rule.value))).length;
  const stopEarlyCount = rules.filter((rule) => rule.abortOnFail).length;
  const failConditionsSummary = rulesNeedingLimit > 0
    ? `${rulesNeedingLimit} ${rulesNeedingLimit === 1 ? 'rule needs' : 'rules need'} a limit`
    : rules.length === 0
      ? 'None, so every run passes'
      : [`${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}`, stopEarlyCount > 0 && `${stopEarlyCount} stop${stopEarlyCount === 1 ? 's' : ''} early`].filter(Boolean).join(' · ');
  const workersLabel = !maxWorkers || maxWorkers === 'auto'
    ? 'Auto workers'
    : maxWorkers === 'max' ? 'Maximum workers' : `${maxWorkers} ${Number(maxWorkers) === 1 ? 'worker' : 'workers'}`;
  const moreOptionsSummary = [
    !rateMode && (Number(thinkTimeMs) > 0 ? `${thinkTimeMs} ms pause` : 'No pause'),
    workersLabel,
    scriptsEnabled ? 'Scripts on' : 'Scripts off',
    reuseSandboxes && 'Reused sandboxes'
  ].filter(Boolean).join(' · ');

  const handleStart = () => {
    if (!includedUids.length) {
      toast.error('Select at least one request to run');
      return;
    }
    const runConfig = {
      mode,
      profile: buildProfile(config),
      thinkTimeMs: rateMode ? 0 : Number(thinkTimeMs) || 0,
      sharedSandbox: reuseSandboxes,
      maxWorkers,
      thresholds: toThresholds(rules),
      setupItemUids: setupUids,
      teardownItemUids: teardownUids,
      setupScope,
      ...(config.dataFile?.path ? { dataFile: { path: config.dataFile.path }, dataMode: config.dataMode } : {})
    };

    dispatch(startLoadTest({ collectionUid: collection.uid, itemUids: includedUids, config: runConfig }))
      .catch((error) => toast.error(error?.message || 'Could not start the load test'));
  };

  const handleStop = () => {
    dispatch(stopLoadTest(runUid));
  };

  const plan = describePlan(config);

  return (
    <StyledWrapper className="flex flex-col gap-4 p-4 h-full overflow-auto" data-testid="load-test">
      <div className="load-test-header" data-testid="load-test-header">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex flex-col gap-2">
            <div>
              <div className="load-test-title">Load test <span className="text-xs text-muted font-normal ml-1">beta</span></div>
              <div className="text-xs text-muted" data-testid="load-test-collection-summary">
                {collection.name} · {allRequests.length} {allRequests.length === 1 ? 'request' : 'requests'} in {folderCount} {folderCount === 1 ? 'folder' : 'folders'} · runs on this machine, outside the app process
              </div>
            </div>
            <SavedTestBar
              list={savedList}
              savedId={savedId}
              savedName={loadTest?.savedName}
              dirty={dirty}
              disabled={isActive}
              onOpen={openSaved}
              onNew={() => dispatch(startNewLoadTest({ collectionUid: collection.uid }))}
              onSave={save}
              onDelete={deleteSaved}
              cliCommand={cliCommand}
            />
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-muted hidden md:inline" data-testid="load-test-plan-summary">{planSummary}</span>
            {isActive ? (
              <Button color="danger" icon={<IconPlayerStop size={16} />} onClick={handleStop} disabled={status !== 'running'} data-testid="load-test-stop">
                {status === 'stopping' ? 'Stopping…' : 'Stop'}
              </Button>
            ) : (
              <Button icon={<IconPlayerPlay size={16} />} onClick={() => handleStart()} data-testid="load-test-start">
                {status === 'idle' ? 'Start run' : 'Run again'}
              </Button>
            )}
          </div>
        </div>
        <div className="load-test-tabs" role="tablist" aria-label="Load test">
          {[
            { id: 'setup', label: 'Setup' },
            { id: 'run', label: <RunTabLabel status={status} progress={progress} report={report} /> }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={view === tab.id}
              className={`load-test-tab ${view === tab.id ? 'is-active' : ''}`}
              onClick={() => showView(tab.id)}
              data-testid={`load-test-tab-${tab.id}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {showSetup && (
        <div className="load-test-columns">
          <div className="settings flex flex-col gap-3 min-w-0">
            <fieldset disabled={isActive} className="flex flex-col gap-3 min-w-0">
              <div className="font-medium">Set up your load test</div>

              <div className="segmented" role="radiogroup" aria-label="Load by" data-testid="load-test-load-by">
                {LOAD_BY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={(config.loadBy || 'users') === option.value}
                    className={(config.loadBy || 'users') === option.value ? 'active' : ''}
                    onClick={() => setConfig({ loadBy: option.value })}
                    data-testid={`load-test-load-by-${option.value}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="text-xs text-muted -mt-1">
                {rateMode
                  ? 'Requests go out on a fixed schedule, whatever the response time. Shows whether the server keeps up with this much traffic.'
                  : 'Each user runs the requests in a loop, waiting for every response. Shows how the server behaves with this many people at once.'}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="field-label">Load profile</span>
                  <SelectMenu value={profileType} options={PROFILE_OPTIONS} disabled={isActive} onChange={(value) => setConfig({ profileType: value })} testId="load-test-profile" ariaLabel="Load profile" />
                </label>
                {rateMode ? (
                  <label className="flex flex-col gap-1">
                    <span className="field-label">{profileType === 'fixed' ? 'Requests per second' : 'Max requests per second'}</span>
                    <input className="textbox" type="number" min="1" max={MAX_REQUESTS_PER_SECOND} value={rps} onChange={(e) => setConfig({ rps: e.target.value })} data-testid="load-test-rps-target" />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1">
                    <span className="field-label">{profileType === 'fixed' ? 'Virtual users' : 'Max virtual users'}</span>
                    <input className="textbox" type="number" min="1" value={vus} onChange={(e) => setConfig({ vus: e.target.value })} data-testid="load-test-vus" />
                  </label>
                )}
                <NumberField label="Test duration" value={durationMin} min={0.1} step="0.5" onChange={(value) => setConfig({ durationMin: value })} testId="load-test-duration" suffix="mins" />
              </div>

              <div className="preview-box">
                <ProfilePreview
                  points={previewPoints(config)}
                  unit={rateMode ? 'req/s' : 'VUs'}
                  durationSec={durationSecOf(config)}
                  markers={markersFor(config)}
                  markerLabels={MARKER_LABELS[profileType] || []}
                  disabled={isActive}
                  onMarkerChange={(index, seconds) => {
                    const total = durationSecOf(config);
                    const fractions = markersFor(config).map((value) => value / total);
                    fractions[index] = seconds / total;
                    setConfig({ markers: { ...(config.markers || {}), [profileType]: fractions } });
                  }}
                />
                <div className="text-xs text-muted mt-2" data-testid="load-test-plan">{plan}</div>
                {profileType !== 'fixed' && (
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    {rateMode
                      ? <NumberField label={profileType === 'ramp' ? 'Initial requests per second' : 'Base requests per second'} value={baseRps} onChange={(value) => setConfig({ baseRps: value })} testId="load-test-base-rps" />
                      : <NumberField label={profileType === 'ramp' ? 'Initial load' : 'Base load'} value={baseVus} onChange={(value) => setConfig({ baseVus: value })} testId="load-test-base-vus" />}
                  </div>
                )}
              </div>

            </fieldset>

            <div className="setup-sections">
              <CollapsibleSection
                title="Fail conditions"
                summary={failConditionsSummary}
                warning={rulesNeedingLimit > 0}
                defaultOpen={rulesNeedingLimit > 0}
                disabled={isActive}
                testId="load-test-fail-conditions"
              >
                <div className="text-xs text-muted">The test fails if any rule below is not met. Each rule checks one number for the whole test or a single request.</div>
                <PassRules rules={rules} scopes={scopeOptions(includedRequests)} disabled={isActive} onChange={(next) => setConfig({ rules: next })} />
              </CollapsibleSection>

              <CollapsibleSection title="More options" summary={moreOptionsSummary} disabled={isActive} testId="load-test-more-options">
                <div className="grid grid-cols-2 gap-3 items-end">
                  {!rateMode && (
                    <NumberField label="Pause between runs" value={thinkTimeMs} onChange={(value) => setConfig({ thinkTimeMs: value })} testId="load-test-think-time" suffix="ms" />
                  )}
                  <label className="flex flex-col gap-1">
                    <span className="field-label">Workers</span>
                    <SelectMenu
                      value={String(maxWorkers || 'auto')}
                      disabled={isActive}
                      onChange={(value) => setConfig({ maxWorkers: value === 'auto' || value === 'max' ? value : Number(value) })}
                      testId="load-test-workers"
                      ariaLabel="Workers"
                      options={[
                        { value: 'auto', label: 'Auto (recommended)' },
                        { value: 'max', label: `Maximum (${Math.max(1, cores - 1)})` },
                        ...Array.from({ length: Math.max(1, cores - 1) }, (_, index) => ({ value: String(index + 1), label: `${index + 1} of ${cores} cores` }))
                      ]}
                    />
                  </label>
                  <div className="flex flex-col gap-0.5 col-span-2">
                    <Checkbox size="sm" checked={scriptsEnabled} onChange={(e) => setConfig({ scriptsEnabled: e.target.checked })} label="Run scripts and tests" data-testid="load-test-scripts" />
                    <span className="text-xs text-muted pl-6">
                      Off sends each request as prepared once per user: much more load from this machine, but no scripts, variables from responses or tests.
                    </span>
                  </div>
                </div>
                {scriptsEnabled && sandboxMode === 'safe' && (
                  <div className="shared-sandbox" data-testid="load-test-shared-sandbox">
                    <div className="flex flex-col gap-0.5">
                      <Checkbox
                        size="sm"
                        checked={Boolean(sharedSandbox)}
                        onChange={(e) => setConfig({ sharedSandbox: e.target.checked })}
                        label={<>Reuse script sandboxes <span className="text-xs text-muted">(experimental)</span></>}
                        data-testid="load-test-shared-sandbox-toggle"
                      />
                      <span className="text-xs text-muted pl-6">
                        Builds each Safe Mode sandbox once and reuses it for later scripts, like Postman. Several times faster with scripts and tests, but scripts stop being fully isolated from each other.
                      </span>
                    </div>
                  </div>
                )}
              </CollapsibleSection>
            </div>
          </div>

          <div className="run-order-column flex flex-col gap-3 min-w-0">
            <RunOrderPanel
              requests={orderedRequests}
              excludedUids={excludedNow}
              rootLabel={collection.name}
              disabled={isActive}
              onToggle={toggleRequest}
              onToggleAll={toggleAll}
              onToggleFolder={toggleFolder}
              onMove={moveRequest}
              onReset={resetOrder}
              setupUids={setupUids}
              teardownUids={teardownUids}
              setupScope={setupScope}
              onChangeSetup={(uids) => setConfig({ setupItemUids: uids })}
              onChangeTeardown={(uids) => setConfig({ teardownItemUids: uids })}
              onChangeSetupScope={(value) => setConfig({ setupScope: value })}
            />
          </div>
        </div>
      )}

      {showRun && status === 'idle' && (
        <div className="text-sm text-muted text-center py-10" data-testid="load-test-no-run">
          No run yet. Set up the test, then press Start run; results appear here as it runs.
        </div>
      )}

      {showRun && status !== 'idle' && (
        <div className="flex flex-col gap-1">
          <RunTitle runName={runTitle} onRename={(name) => dispatch(renameLoadTestRun({ collectionUid: collection.uid, name }))} />
          <RanOn runEnvironment={report?.runEnvironment || progress?.runEnvironment} peakCpuPercent={(report?.machine || progress?.machine)?.peakCpuPercent} />
        </div>
      )}

      {showRun && status === 'failed' && loadTest?.error && (
        <div className="text-fail text-sm" data-testid="load-test-error">{loadTest.error}</div>
      )}

      {showRun && status !== 'idle' && (
        <>
          <RunSummary status={status} phase={loadTest?.phase} report={report} progress={progress} collectionName={collection.name} runName={runTitle} timeline={timeline} onStop={handleStop} />
          <RuleResults rules={report?.thresholds || progress?.thresholds} abortedBy={report?.abortedBy || progress?.abortedBy} live={!report} />
          {runInfo && (
            <details className="run-settings text-xs text-muted" data-testid="load-test-run-info">
              <summary>Run settings</summary>
              {runInfo.mode === 'quick' ? 'Scripts and tests off' : 'Scripts and tests on'}
              {`: ${runInfo.items.join(' → ')}`}
              {runInfo.setup?.length > 0 && ` · setup ${runInfo.setupScope === 'user' ? 'per user' : 'once'}: ${runInfo.setup.join(' → ')}`}
              {runInfo.teardown?.length > 0 && ` · teardown ${runInfo.setupScope === 'user' ? 'per user' : 'once'}: ${runInfo.teardown.join(' → ')}`}
            </details>
          )}
          <LoadTestCharts
            timeline={timeline}
            requestNames={report?.byRequest?.map((row) => row.name) || runInfo?.items || []}
            startedAt={report?.startedAt || loadTest?.startedAt || null}
          />
          <RequestTable rows={report?.byRequest || progress?.byRequest} />
          {(report?.warnings || progress?.warnings || []).filter((warning) => !warning.includes('was saturated')).length > 0 && (
            <ul className="warning text-xs list-disc pl-4" data-testid="load-test-warnings">
              {(report?.warnings || progress.warnings).filter((warning) => !warning.includes('was saturated')).map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          )}
          {report?.setupTeardown && <SetupTeardownSummary summary={report.setupTeardown} />}
        </>
      )}
    </StyledWrapper>
  );
};

export default LoadTest;
