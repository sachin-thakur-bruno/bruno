/**
 * Prepares the collection snapshot a load run or capacity estimate sends to
 * its workers.
 *
 * The renderer's collection carries UI state the engine never reads: stored
 * responses and timelines of past requests, examples, runner results. Each
 * worker gets its own copy of the snapshot, so that data is multiplied by the
 * worker count; in Electron all of a process's workers share one JavaScript
 * memory area, so a large snapshot can exhaust it. Only what the request
 * pipeline reads is kept.
 */
const path = require('node:path');
const { pick, omit, cloneDeep } = require('lodash');
const { getAllRequestsInFolderRecursively, sortFolder } = require('../engine/collection-utils');

// Request types a load test can send.
const SUPPORTED_ITEM_TYPES = new Set(['http-request', 'graphql-request']);

const ITEM_FIELDS = ['uid', 'name', 'type', 'seq', 'pathname', 'filename', 'request', 'settings', 'root', 'tags', 'isTransient'];
const UI_STATE_FIELDS = ['response', 'examples', 'timeline', 'requestState', 'requestSent', 'requestUid', 'testResults', 'assertionResults', 'preRequestTestResults', 'postResponseTestResults', 'cancelTokenUid'];

const slimItem = (item) => {
  const slim = pick(item, ITEM_FIELDS);
  if (item.draft) slim.draft = omit(item.draft, [...UI_STATE_FIELDS, 'items', 'draft']);
  if (Array.isArray(item.items)) slim.items = item.items.map(slimItem);
  return slim;
};

const slimCollectionForRun = (collection) => ({
  ...pick(collection, ['uid', 'name', 'pathname', 'format', 'root', 'brunoConfig', 'securityConfig', 'promptVariables', 'globalEnvironmentVariables', 'oauth2Credentials']),
  ...(collection.draft ? { draft: pick(collection.draft, ['root', 'brunoConfig']) } : {}),
  items: (collection.items || []).map(slimItem)
});

// Every runnable request in collection order (folders first, each by sequence).
const runnableRequests = (collection) => getAllRequestsInFolderRecursively(sortFolder(cloneDeep(collection)))
  .filter((item) => SUPPORTED_ITEM_TYPES.has(item.type));

// A request's path inside the collection, with forward slashes: "orders/create.bru".
const relativeRequestPath = (collection, item) => (item?.pathname && collection?.pathname
  ? path.relative(collection.pathname, item.pathname).split(path.sep).join('/')
  : null);

/**
 * Looks up requests by their path inside the collection, in the order given.
 * Returns the requests found and the paths that matched nothing.
 */
const resolveRequestsByPath = (collection, paths = []) => {
  const byPath = new Map(runnableRequests(collection).map((item) => [relativeRequestPath(collection, item), item]));
  const found = [];
  const missing = [];
  paths.forEach((requestPath) => {
    const item = byPath.get(String(requestPath).replace(/\\/g, '/'));
    if (item) found.push(item);
    else missing.push(requestPath);
  });
  return { found, missing };
};

module.exports = { slimCollectionForRun, runnableRequests, relativeRequestPath, resolveRequestsByPath, SUPPORTED_ITEM_TYPES };
