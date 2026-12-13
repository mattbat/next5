import { builtinEnvironments } from 'vitest/runtime';

/**
 * Reuses a single JSDOM instance per Vitest worker across non-isolated DOM
 * test files. Vitest's built-in `jsdom` environment creates and destroys a
 * brand-new `JSDOM` (~1s each) for every test file even when `isolate: false`.
 * Resetting DOM, storage and URL state between files keeps tests clean while
 * paying JSDOM startup only once per worker.
 */
let initialized = false;

function resetDom(global) {
  const { document, window, localStorage, sessionStorage } = global;
  if (document) {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    for (const attr of [...document.documentElement.attributes]) {
      document.documentElement.removeAttribute(attr.name);
    }
  }
  localStorage?.clear();
  sessionStorage?.clear();
  if (window?.history) {
    window.history.replaceState(null, '', 'http://localhost:3000/');
  }
}

export default {
  name: 'jsdom-reuse',
  viteEnvironment: 'client',
  async setup(global, options) {
    if (!initialized) {
      await builtinEnvironments.jsdom.setup(global, options);
      initialized = true;
    } else {
      resetDom(global);
    }
    return {
      teardown(g) {
        resetDom(g);
      },
    };
  },
};
