import { beforeEach } from 'vitest';

const domWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;

try {
  const storage = domWindow?.localStorage;
  if (storage && globalThis.localStorage !== storage) {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => storage,
    });
  }
} catch {
}

// The unit-test runner runs spec files in a shared environment per worker
// (isolate: false), and several specs write progress through the real
// localStorage. Without a reset, a file can start against another file's
// catalog and see an empty queue. Clear our keys before every test; individual
// specs still seed whatever they need in their own beforeEach.
beforeEach(() => {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('shadowing.')) { localStorage.removeItem(key); }
    }
  } catch {
  }
});
