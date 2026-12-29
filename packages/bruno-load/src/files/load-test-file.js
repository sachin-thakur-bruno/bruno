/**
 * Saved load tests on disk: one YAML file per load test, in the collection's
 * load-tests/ folder, named <slug>.load.yml. Shared by the app (main process)
 * and the CLI.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const yaml = require('js-yaml');
const {
  LOAD_TEST_DIR,
  LOAD_TEST_EXTENSION,
  LOAD_TEST_FILE_VERSION,
  loadTestSlug,
  validateLoadTest
} = require('../shared/load-test-config');

const loadTestsDir = (collectionPath) => path.join(collectionPath, LOAD_TEST_DIR);

// "checkout" for load-tests/checkout.load.yml.
const loadTestIdOf = (fileName) => path.basename(fileName, LOAD_TEST_EXTENSION);

const loadTestPath = (collectionPath, id) => {
  const slug = loadTestSlug(id);
  if (!slug) throw new Error('A load test needs a name.');
  return path.join(loadTestsDir(collectionPath), `${slug}${LOAD_TEST_EXTENSION}`);
};

const parseLoadTest = (text, fileLabel = 'load test file') => {
  let parsed;
  try {
    parsed = yaml.load(text, { schema: yaml.JSON_SCHEMA });
  } catch (error) {
    throw new Error(`${fileLabel} is not valid YAML: ${error.message}`);
  }
  const problems = validateLoadTest(parsed);
  if (problems.length) throw new Error(`${fileLabel}: ${problems.join(' ')}`);
  return parsed;
};

const serializeLoadTest = (file) => {
  const header = '# Bruno load test. Run it with: bru load <name>\n';
  return header + yaml.dump({ version: LOAD_TEST_FILE_VERSION, ...file }, { lineWidth: 120, noRefs: true, quotingType: '"' });
};

// Every saved load test in the collection, sorted by name. Unreadable files are listed with their error.
const listLoadTests = async (collectionPath) => {
  let names = [];
  try {
    names = await fs.readdir(loadTestsDir(collectionPath));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = await Promise.all(names
    .filter((name) => name.endsWith(LOAD_TEST_EXTENSION))
    .map(async (fileName) => {
      const filePath = path.join(loadTestsDir(collectionPath), fileName);
      const id = loadTestIdOf(fileName);
      try {
        const file = parseLoadTest(await fs.readFile(filePath, 'utf8'), `${LOAD_TEST_DIR}/${fileName}`);
        return { id, fileName, filePath, name: file.name || id, file };
      } catch (error) {
        return { id, fileName, filePath, name: id, error: error.message };
      }
    }));
  return entries.sort((a, b) => a.id.localeCompare(b.id));
};

const readLoadTest = async (collectionPath, id) => {
  const filePath = loadTestPath(collectionPath, id);
  let text;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`No load test named "${id}" in ${LOAD_TEST_DIR}/.`);
    throw error;
  }
  return { id: loadTestIdOf(filePath), filePath, file: parseLoadTest(text, path.relative(collectionPath, filePath)) };
};

// Written to a temporary file first, then renamed, so a crash never leaves half a file.
const writeLoadTest = async (collectionPath, id, file) => {
  const problems = validateLoadTest(file);
  if (problems.length) throw new Error(problems.join(' '));
  const filePath = loadTestPath(collectionPath, id);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, serializeLoadTest(file), 'utf8');
  await fs.rename(temporary, filePath);
  return { id: loadTestIdOf(filePath), filePath };
};

const deleteLoadTest = async (collectionPath, id) => {
  await fs.rm(loadTestPath(collectionPath, id), { force: true });
};

// Whether a path is a saved load test, which the collection watcher and `bru run` must skip.
const isLoadTestFile = (collectionPath, filePath) => {
  const relative = path.relative(collectionPath, filePath).split(path.sep);
  return relative[0] === LOAD_TEST_DIR && filePath.endsWith(LOAD_TEST_EXTENSION);
};

module.exports = {
  loadTestsDir,
  loadTestPath,
  parseLoadTest,
  serializeLoadTest,
  listLoadTests,
  readLoadTest,
  writeLoadTest,
  deleteLoadTest,
  isLoadTestFile
};
