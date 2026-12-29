const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeLoadTest, readLoadTest, listLoadTests, deleteLoadTest, isLoadTestFile } = require('./load-test-file');

const file = { name: 'Checkout', requests: ['Checkout/Pay.bru'], load: { by: 'users', profile: 'fixed', users: 5, duration: '1m' }, rules: [] };

describe('load test files on disk', () => {
  let collectionPath;
  beforeEach(() => {
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-load-'));
  });
  afterEach(() => fs.rmSync(collectionPath, { recursive: true, force: true }));

  it('saves to load-tests/<name>.load.yml, reads it back, lists and deletes it', async () => {
    const saved = await writeLoadTest(collectionPath, 'Checkout', file);
    expect(saved.id).toBe('checkout');
    expect(fs.existsSync(path.join(collectionPath, 'load-tests', 'checkout.load.yml'))).toBe(true);
    expect(fs.readdirSync(path.join(collectionPath, 'load-tests'))).toEqual(['checkout.load.yml']);

    const read = await readLoadTest(collectionPath, 'checkout');
    expect(read.file).toMatchObject({ version: 1, ...file });

    fs.writeFileSync(path.join(collectionPath, 'load-tests', 'broken.load.yml'), 'requests: [');
    fs.writeFileSync(path.join(collectionPath, 'load-tests', 'notes.txt'), 'ignored');
    const list = await listLoadTests(collectionPath);
    expect(list.map((entry) => [entry.id, Boolean(entry.error)])).toEqual([['broken', true], ['checkout', false]]);

    await deleteLoadTest(collectionPath, 'checkout');
    await expect(readLoadTest(collectionPath, 'checkout')).rejects.toThrow('No load test named "checkout"');
  });

  it('refuses to save a file with problems, and lists nothing when there is no folder', async () => {
    await expect(writeLoadTest(collectionPath, 'empty', { ...file, requests: [] })).rejects.toThrow('"requests" must list at least one request.');
    expect(await listLoadTests(collectionPath)).toEqual([]);
  });

  it('tells saved load tests apart from requests', () => {
    expect(isLoadTestFile('/c', path.join('/c', 'load-tests', 'smoke.load.yml'))).toBe(true);
    expect(isLoadTestFile('/c', path.join('/c', 'load-tests', 'Get.yml'))).toBe(false);
    expect(isLoadTestFile('/c', path.join('/c', 'orders', 'smoke.load.yml'))).toBe(false);
  });
});
