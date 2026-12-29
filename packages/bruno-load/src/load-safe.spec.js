const path = require('node:path');
const { execFileSync } = require('node:child_process');

/**
 * @usebruno/load runs in the app's utility process, in worker threads and in the CLI,
 * none of which have Electron, the app's stores or React. If a change pulls one of them
 * in, even through another module, this fails and names it.
 */
describe('@usebruno/load stays loadable without Electron', () => {
  it('loads its entry and the browser-safe shared modules with Electron, stores and React blocked', () => {
    const script = `
      const Module = require('module');
      const load = Module._load;
      Module._load = function (request) {
        if (/^(electron|electron-store|react|react-dom)$/.test(request) || /[\\\\/]store[\\\\/]/.test(request) || /bruno-app|bruno-electron/.test(request)) {
          throw new Error('@usebruno/load must not load ' + request);
        }
        return load.apply(this, arguments);
      };
      require(${JSON.stringify(path.join(__dirname, 'index.js'))});
      require(${JSON.stringify(path.join(__dirname, 'load', 'worker-errors.js'))});
    `;
    expect(() => execFileSync(process.execPath, ['-e', script], { stdio: 'pipe' })).not.toThrow();
  });

  it('keeps the modules the app bundles free of Node built-ins', () => {
    const fs = require('node:fs');
    const shared = path.join(__dirname, 'shared');
    fs.readdirSync(shared).filter((name) => name.endsWith('.js') && !name.endsWith('.spec.js')).forEach((name) => {
      const text = fs.readFileSync(path.join(shared, name), 'utf8');
      const requires = [...text.matchAll(/require\('([^']+)'\)/g)].map((match) => match[1]);
      expect({ name, requires: requires.filter((request) => !request.startsWith('./')) }).toEqual({ name, requires: [] });
    });
  });
});
