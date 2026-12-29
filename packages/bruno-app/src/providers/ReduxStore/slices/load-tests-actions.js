import cloneDeep from 'lodash/cloneDeep';
import { resolveEnvironmentInheritance } from '@usebruno/common/utils';
import { findCollectionByUid, findEnvironmentInCollection, getGlobalEnvironmentVariables } from 'utils/collections/index';
import { uuid } from 'utils/common';
import { configToLoadTest, loadTestToConfig, relativeToCollection } from '@usebruno/load/src/shared/load-test-config';
import {
  savedLoadTestsListed,
  savedLoadTestOpened,
  newLoadTestStarted,
  loadTestStarting,
  loadTestAccepted,
  loadTestStopping,
  loadTestFailed,
  loadTestEstimateStarted,
  loadTestEstimateFinished,
  loadTestEstimateFailed
} from './load-tests';

// Collection snapshot, environment and runtime variables a load test or capacity estimate runs with.
const buildLoadTestPayload = (state, collectionUid) => {
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) {
    throw new Error('Collection not found');
  }

  const collectionCopy = cloneDeep(collection);
  collectionCopy.globalEnvironmentVariables = getGlobalEnvironmentVariables({ globalEnvironments, activeGlobalEnvironmentUid });
  const environment = resolveEnvironmentInheritance({
    environments: collectionCopy.environments,
    targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
  });
  return { collection: collectionCopy, environment, runtimeVariables: collectionCopy.runtimeVariables };
};

export const estimateLoadTestCapacity = ({ collectionUid, folderUid, itemUids, config, key }) => (dispatch, getState) => {
  let payload;
  try {
    payload = buildLoadTestPayload(getState(), collectionUid);
  } catch (error) {
    return Promise.reject(error);
  }

  dispatch(loadTestEstimateStarted({ collectionUid, key }));
  const { ipcRenderer } = window;
  return ipcRenderer
    .invoke('renderer:load-test-estimate', { ...payload, folderUid, itemUids, config })
    .then((result) => {
      dispatch(loadTestEstimateFinished({ collectionUid, result }));
      return result;
    })
    .catch((error) => {
      dispatch(loadTestEstimateFailed({ collectionUid, message: error?.message || 'Could not estimate capacity' }));
      throw error;
    });
};

export const startLoadTest = ({ collectionUid, folderUid, itemUids, config }) => (dispatch, getState) => {
  let payload;
  try {
    payload = buildLoadTestPayload(getState(), collectionUid);
  } catch (error) {
    return Promise.reject(error);
  }

  // The run uid is registered before invoking so no early progress event is lost.
  const runUid = uuid();
  dispatch(loadTestStarting({ collectionUid, runUid }));
  const { ipcRenderer } = window;
  return ipcRenderer
    .invoke('renderer:load-test-start', { runUid, ...payload, folderUid, itemUids, config })
    .then((runInfo) => {
      dispatch(loadTestAccepted({ runUid, runInfo }));
      return { runUid, ...runInfo };
    })
    .catch((error) => {
      dispatch(loadTestFailed({ runUid, message: error?.message || 'Could not start the load test' }));
      throw error;
    });
};

export const exportLoadTestReport = ({ extension, fileName, content }) => () => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:load-test-export', { extension, fileName, content });
};

export const stopLoadTest = (runUid) => (dispatch) => {
  dispatch(loadTestStopping({ runUid }));
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:load-test-stop', runUid);
};

// Every request in the collection as { uid, path }, path relative to the collection, for saved files.
const requestPaths = (collection) => {
  const out = [];
  const walk = (items = []) => items.forEach((item) => {
    if (item.type === 'folder') walk(item.items);
    else if (item.pathname) out.push({ uid: item.uid, path: relativeToCollection(collection.pathname, item.pathname) });
  });
  walk(collection.items);
  return out.filter((entry) => entry.path);
};

const savedCollection = (getState, collectionUid) => {
  const collection = findCollectionByUid(getState().collections.collections, collectionUid);
  if (!collection) throw new Error('Collection not found');
  return collection;
};

// Saved load tests: load-tests/<id>.load.yml in the collection, shared with `bru load`.
export const listSavedLoadTests = ({ collectionUid }) => async (dispatch, getState) => {
  const collection = savedCollection(getState, collectionUid);
  const entries = await window.ipcRenderer.invoke('renderer:load-test-list-saved', { collectionPath: collection.pathname });
  const list = entries.map(({ id, name, error }) => ({ id, name, error }));
  dispatch(savedLoadTestsListed({ collectionUid, list }));
  return list;
};

// Opens a saved load test into the tab. Resolves with the paths that match no request.
export const openSavedLoadTest = ({ collectionUid, id }) => async (dispatch, getState) => {
  const collection = savedCollection(getState, collectionUid);
  const file = await window.ipcRenderer.invoke('renderer:load-test-read-saved', { collectionPath: collection.pathname, id });
  const { config, missing } = loadTestToConfig(file, { requests: requestPaths(collection), collectionPath: collection.pathname });
  dispatch(savedLoadTestOpened({ collectionUid, id, name: file.name || id, config }));
  return { missing };
};

// Saves the tab's settings as load-tests/<id>.load.yml (a new id saves a copy).
export const saveLoadTest = ({ collectionUid, id, name, config }) => async (dispatch, getState) => {
  const collection = savedCollection(getState, collectionUid);
  const file = configToLoadTest(config, { name, requests: requestPaths(collection), collectionPath: collection.pathname });
  if (!file.requests.length) throw new Error('Select at least one request before saving.');
  const saved = await window.ipcRenderer.invoke('renderer:load-test-save', { collectionPath: collection.pathname, id: id || name, file });
  dispatch(savedLoadTestOpened({ collectionUid, id: saved.id, name: file.name }));
  await dispatch(listSavedLoadTests({ collectionUid }));
  return saved;
};

export const deleteSavedLoadTest = ({ collectionUid, id }) => async (dispatch, getState) => {
  const collection = savedCollection(getState, collectionUid);
  await window.ipcRenderer.invoke('renderer:load-test-delete-saved', { collectionPath: collection.pathname, id });
  dispatch(newLoadTestStarted({ collectionUid }));
  await dispatch(listSavedLoadTests({ collectionUid }));
};

export const startNewLoadTest = ({ collectionUid }) => (dispatch) => dispatch(newLoadTestStarted({ collectionUid }));
