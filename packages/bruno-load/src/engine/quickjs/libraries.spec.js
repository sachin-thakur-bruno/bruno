const fs = require('node:fs');
const path = require('node:path');
const { ALL, librariesFor, codeFor, usesTestHelper } = require('./libraries');

describe('sandbox libraries a script needs', () => {
  it('loads nothing for scripts that use only bru, req and res', () => {
    expect(librariesFor('bru.setVar(\'id\', res.getBody().id); req.setHeader(\'x\', \'1\');')).toEqual([]);
    expect(usesTestHelper('bru.setVar(\'id\', res.getBody().id);')).toBe(false);
  });

  it('loads each library the script names, by global or require', () => {
    expect(librariesFor('test(\'a\', () => expect(1).to.equal(1));')).toEqual(['chai']);
    expect(librariesFor('const m = require(\'moment\'); Buffer.from(\'x\');')).toEqual(['buffer', 'moment']);
    expect(librariesFor('require(\'crypto-js\').MD5(\'a\')')).toEqual(['crypto-js']);
    expect(librariesFor('btoa("x")')).toEqual(['btoa-atob']);
    expect(librariesFor('expect(body).to.have.jsonSchema(schema)')).toEqual(['chai', 'ajv']);
  });

  it('loads everything when it cannot see what will run', () => {
    expect(librariesFor('const lib = require(\'./helpers/lib.js\');')).toEqual(ALL);
    expect(librariesFor('const name = "moment"; require(name);')).toEqual(ALL);
    expect(librariesFor('eval(\'1\')')).toEqual(ALL);
    expect(usesTestHelper('require(\'./helpers/tests.js\')')).toBe(true);
  });

  it('sets up the test helper when the script can call it', () => {
    expect(usesTestHelper('test(\'a\', function () {});')).toBe(true);
    expect(usesTestHelper('assert.equal(1, 1)')).toBe(true);
  });

  it('loads nothing for a script that needs no library', () => {
    expect(codeFor([])).toEqual([]);
  });

  it('falls back to the app\'s own bundle when the per-library bundles are not built', () => {
    const exists = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    try {
      const code = codeFor(['chai', 'ajv']);
      const bjsRoot = path.dirname(path.dirname(require.resolve('@usebruno/js')));
      const appBundle = require(path.join(bjsRoot, 'src/sandbox/bundle-browser-rollup'));
      if (Array.isArray(appBundle)) {
        // Newer @usebruno/js builds: one entry per library, so only the ones the script needs.
        expect(code).toHaveLength(2);
        code.forEach((entry) => expect(entry).toContain('Object.assign(globalThis, library.globals'));
      } else {
        // Older builds: one function that sets every library's globals.
        expect(code).toHaveLength(1);
        expect(code[0]).toContain('globalThis.Ajv');
        expect(code[0]).toContain('globalThis.expect');
      }
    } finally {
      exists.mockRestore();
    }
  });
});
