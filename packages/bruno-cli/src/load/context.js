/**
 * What `bru load` needs from the collection on disk: the requests (with stable
 * ids), the environment, process variables and a settings snapshot built from
 * flags. The run itself is @usebruno/load's, the same engine the app uses.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { forOwn } = require('lodash');
const { parseDotEnv } = require('@usebruno/filestore');
const { getSystemProxy } = require('@usebruno/requests');
const { HTTP_VERSION_MODES } = require('@usebruno/common');
const { relativeToCollection } = require('@usebruno/load');
const { createCollectionJsonFromPathname, FORMAT_CONFIG } = require('../utils/collection');
const { loadEnvironmentFromFile } = require('../utils/environment');
const { CLI_VERSION } = require('../constants');

// A load-run problem the user can fix: printed without a stack trace, exit code 2.
class SetupError extends Error {}

// Requests get their path in the collection as id, so saved load tests and reports name them the same way everywhere.
const loadCollection = (collectionPath) => {
  const collection = createCollectionJsonFromPathname(collectionPath);
  collection.uid = `cli-${crypto.createHash('sha1').update(collectionPath).digest('hex').slice(0, 12)}`;
  collection.name = collection.brunoConfig?.name || path.basename(collectionPath);
  const requests = [];
  const walk = (items = []) => items.forEach((item) => {
    const relative = relativeToCollection(collectionPath, item.pathname) || item.name;
    item.uid = relative;
    if (item.type === 'folder') walk(item.items);
    else requests.push({ uid: item.uid, path: relative });
  });
  walk(collection.items);
  return { collection, requests };
};

const parseVarFlags = (values = []) => {
  const vars = {};
  [].concat(values || []).forEach((value) => {
    const match = String(value).match(/^([^=]+)=(.*)$/);
    if (!match) throw new SetupError(`--env-var must look like name=value (got "${value}").`);
    vars[match[1]] = match[2];
  });
  return vars;
};

// Environment variables: --env-file, then --env (environments/<name>), then --env-var overrides.
const loadEnvironment = ({ collectionPath, collection, env, envFile, envVar }) => {
  let envVars = {};
  let environmentName = null;
  if (envFile) {
    const filePath = path.resolve(collectionPath, envFile);
    if (!fs.existsSync(filePath)) throw new SetupError(`Environment file not found: ${envFile}`);
    envVars = loadEnvironmentFromFile({ filePath, resolveInheritance: false }).variables;
    environmentName = path.basename(filePath, path.extname(filePath));
  }
  if (env) {
    const ext = FORMAT_CONFIG[collection.format].ext;
    const filePath = path.join(collectionPath, 'environments', `${env}${ext}`);
    if (!fs.existsSync(filePath)) throw new SetupError(`Environment not found: environments/${env}${ext}`);
    envVars = { ...envVars, ...loadEnvironmentFromFile({ filePath, name: env }).variables };
    environmentName = env;
  }
  return { envVars: { ...envVars, ...parseVarFlags(envVar) }, environmentName };
};

// process.env plus the collection's .env file, as `bru run` reads them.
const loadProcessEnv = (collectionPath) => {
  const vars = { ...process.env };
  const dotEnvPath = path.join(collectionPath, '.env');
  if (fs.existsSync(dotEnvPath)) {
    forOwn(parseDotEnv(fs.readFileSync(dotEnvPath, 'utf8')), (value, key) => {
      vars[key] = value;
    });
  }
  return vars;
};

// The settings the engine reads, from flags (the app reads the same values from its preferences).
const settingsFromFlags = async ({ collection, insecure, cacert, ignoreTruststore, noproxy, httpVersion, timeout }) => {
  let systemProxy = null;
  if (!noproxy) {
    try {
      systemProxy = await getSystemProxy();
    } catch {
      systemProxy = null;
    }
  }
  if (cacert && !fs.existsSync(cacert)) throw new SetupError(`CA certificate file not found: ${cacert}`);
  if (httpVersion && !Object.values(HTTP_VERSION_MODES || {}).includes(httpVersion)) {
    throw new SetupError(`--http-version must be one of ${Object.values(HTTP_VERSION_MODES || {}).join(', ')}.`);
  }
  return {
    brunoConfig: collection.brunoConfig || {},
    verifyTls: !insecure,
    useCustomCaCertificate: Boolean(cacert),
    customCaCertificateFilePath: cacert || null,
    keepDefaultCaCertificates: !ignoreTruststore,
    globalClientCertificates: [],
    globalProxyConfig: noproxy ? { disabled: true } : { source: 'inherit' },
    systemProxy,
    sslSessionCaching: true,
    httpVersion: httpVersion || null,
    requestTimeout: Number(timeout) || 0,
    sendCookies: true,
    storeCookies: true,
    appVersion: `CLI ${CLI_VERSION}`
  };
};

module.exports = { SetupError, loadCollection, loadEnvironment, loadProcessEnv, settingsFromFlags };
