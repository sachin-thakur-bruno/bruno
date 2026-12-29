/**
 * Which sandbox libraries a script needs, read from its text.
 *
 * Errs on loading too much: a name that appears anywhere (even in a comment)
 * loads its library, and anything that could pull in code we can't see (local
 * modules, dynamic `require`, `eval`) loads all of them.
 *
 * Each library comes from its own bundle in ./libs (built on first use by
 * build-libs.js). If those aren't there, the app's full bundle (built by
 * `npm run setup`) is loaded once instead: every library, a little slower to start.
 */
const fs = require('node:fs');
const path = require('node:path');

const PATTERNS = {
  'chai': /\b(expect|assert|chai|should)\b|\.to\.|jsonSchema|jsonBody/,
  'buffer': /\bBuffer\b|['"]buffer['"]/,
  'moment': /\bmoment\b/,
  'btoa-atob': /\b(btoa|atob)\b/,
  'crypto-js': /crypto-js|CryptoJS/,
  'tv4': /\btv4\b/,
  'ajv': /\b(ajv|Ajv|addFormats)\b|ajv-formats|jsonSchema/
};

// Code we can't read ahead: local or computed requires, eval, Function, indirect global access.
const OPAQUE = /require\s*\(\s*(?!['"][\w@-][\w@/.-]*['"]\s*\))|require\s*\(\s*['"](\.|\/)|\beval\s*\(|\bFunction\s*\(|globalThis\s*\[|bru\.cwd\b/;

const ALL = Object.keys(PATTERNS);
const libraryFile = (name) => path.join(__dirname, 'libs', `${name}.js`);

const librariesFor = (script) => {
  const text = String(script || '');
  if (OPAQUE.test(text)) return ALL;
  return ALL.filter((name) => PATTERNS[name].test(text));
};

const cache = new Map();
const libraryCode = (name) => {
  if (!cache.has(name)) cache.set(name, require(libraryFile(name)));
  return cache.get(name);
};

// Which of the app's bundle entries (by the modules they provide) each library needs.
const APP_BUNDLE_MODULES = {
  'chai': ['chai'],
  'buffer': ['buffer'],
  'moment': ['moment'],
  'btoa-atob': ['btoa', 'atob'],
  'crypto-js': ['crypto-js'],
  'tv4': ['tv4'],
  'ajv': ['ajv', 'ajv-formats']
};

/**
 * The app's own library bundle (built by `npm run setup`), used when the per-library
 * bundles can't be built here. Older @usebruno/js builds export one function that
 * sets every global; newer ones export one entry per library whose code returns
 * `{ globals, modules }`, which is installed the same way the per-library bundles are.
 */
let appBundle = null;
const loadAppBundle = () => {
  if (!appBundle) {
    const bjsRoot = path.dirname(path.dirname(require.resolve('@usebruno/js')));
    appBundle = require(path.join(bjsRoot, 'src/sandbox/bundle-browser-rollup'));
  }
  return appBundle;
};

const installEntry = (entry) => `const library = ${entry.code.trim()};
    Object.assign(globalThis, library.globals || {});
    globalThis.requireObject = { ...(globalThis.requireObject || {}), ...(library.modules || {}) };`;

const appBundleCodeFor = (names) => {
  const bundle = loadAppBundle();
  if (!Array.isArray(bundle)) return [`(${bundle.toString()})();`];
  const wanted = new Set(names.flatMap((name) => APP_BUNDLE_MODULES[name] || []));
  return bundle.filter((entry) => (entry.modules || []).some((module) => wanted.has(module))).map(installEntry);
};

const perLibraryBuilt = () => ALL.every((name) => fs.existsSync(libraryFile(name)));

// The code to run in a sandbox for these libraries: one bundle each, or the app's bundle.
const codeFor = (names) => {
  if (!names.length) return [];
  return perLibraryBuilt() ? names.map(libraryCode) : appBundleCodeFor(names);
};

// The test helper (test(), expect plugins) is only needed when the script can call it.
const usesTestHelper = (script) => /\b(test|expect|assert)\b|jsonSchema|jsonBody/.test(String(script || '')) || OPAQUE.test(String(script || ''));

module.exports = { ALL, librariesFor, codeFor, usesTestHelper };
