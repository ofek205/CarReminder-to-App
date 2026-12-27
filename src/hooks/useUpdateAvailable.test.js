/**
 * Pins the 3-day "Later" snooze on the soft update banner.
 *
 * UpdateAvailableBanner writes `update_banner_snoozed_until` via
 * snoozeUpdateBanner() and reads `show` from this hook. After a refresh
 * the hook is the only thing that can keep the banner hidden, so these
 * tests drive the hook itself: no snooze, active snooze, expired snooze,
 * and storage that is missing, malformed, or throwing.
 *
 * Vitest runs in node (no jsdom in this repo), so the suite installs a
 * tiny DOM plus an in-memory localStorage and mounts the hook with
 * react-dom/client.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const SNOOZE_KEY = 'update_banner_snoozed_until';
const FIRST_SHOW_DELAY_MS = 2500;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

const platform = { isNative: true };

vi.mock('@/lib/capacitor', () => ({
  get isNative() { return platform.isNative; },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    getInfo: async () => ({ version: '6.5.15' }),
  },
}));

const maybeSingle = vi.fn();
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle,
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/dal', () => ({
  dal: { run: () => Promise.resolve() },
}));

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
  };
}

function installDom() {
  const document = { nodeType: 9 };

  function El(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.children = this.childNodes;
    this.style = {};
    this.attributes = {};
    this.parentNode = null;
    this.ownerDocument = document;
    this.textContent = '';
  }
  El.prototype.appendChild = function appendChild(child) {
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  };
  El.prototype.removeChild = function removeChild(child) {
    this.childNodes = this.childNodes.filter((node) => node !== child);
    return child;
  };
  El.prototype.insertBefore = function insertBefore(child) {
    return this.appendChild(child);
  };
  El.prototype.setAttribute = function setAttribute(key, value) {
    this.attributes[key] = value;
  };
  El.prototype.removeAttribute = function removeAttribute(key) {
    delete this.attributes[key];
  };
  El.prototype.addEventListener = function addEventListener() {};
  El.prototype.removeEventListener = function removeEventListener() {};
  El.prototype.contains = function contains() { return false; };

  Object.assign(document, {
    createElement: (tag) => new El(tag),
    createElementNS: (_ns, tag) => new El(tag),
    createTextNode: (text) => ({ nodeType: 3, nodeValue: text, textContent: text, parentNode: null }),
    createComment: (text) => ({ nodeType: 8, textContent: text, parentNode: null }),
    documentElement: null,
    body: null,
    head: null,
    defaultView: null,
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
  });
  document.body = document.createElement('body');
  document.documentElement = document.createElement('html');
  document.head = document.createElement('head');
  globalThis.document = document;
  globalThis.window = globalThis;
  globalThis.HTMLElement = El;
  globalThis.HTMLIFrameElement = El;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  document.defaultView = globalThis;
}

function installNativeBridge() {
  globalThis.Capacitor = {
    getPlatform: () => 'android',
    isNativePlatform: () => true,
  };
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mountHook() {
  const { default: useUpdateAvailable } = await import('./useUpdateAvailable');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const captured = { current: null };

  function Probe() {
    captured.current = useUpdateAvailable();
    return null;
  }

  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await flushMicrotasks();
  await act(async () => {
    vi.advanceTimersByTime(FIRST_SHOW_DELAY_MS);
  });
  await flushMicrotasks();

  return {
    get state() { return captured.current; },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

describe('useUpdateAvailable snooze', () => {
  let storage;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T08:00:00.000Z'));
    installDom();
    installNativeBridge();
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: storage,
    });
    platform.isNative = true;
    maybeSingle.mockReset();
    maybeSingle.mockResolvedValue({ data: { value: '6.6.0' }, error: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the banner when a newer version exists and nothing is snoozed', async () => {
    const mounted = await mountHook();
    expect(mounted.state.ready).toBe(true);
    expect(mounted.state.show).toBe(true);
    expect(mounted.state.currentVersion).toBe('6.5.15');
    expect(mounted.state.latestVersion).toBe('6.6.0');
    expect(mounted.state.platform).toBe('android');
    expect(mounted.state.storeUrl).toContain('play.google.com');
    await mounted.unmount();
  });

  it('hides the banner while the 3-day snooze written by Later is still active', async () => {
    const { snoozeUpdateBanner } = await import('./useUpdateAvailable');
    snoozeUpdateBanner();
    const stored = storage.getItem(SNOOZE_KEY);
    expect(stored).toBeTruthy();
    expect(Date.parse(stored)).toBe(Date.now() + THREE_DAYS_MS);

    const mounted = await mountHook();
    expect(mounted.state.ready).toBe(true);
    expect(mounted.state.show).toBe(false);
    expect(mounted.state.latestVersion).toBe('6.6.0');
    await mounted.unmount();
  });

  it('shows the banner again after the 3-day snooze expires', async () => {
    storage.setItem(
      SNOOZE_KEY,
      new Date(Date.now() - 1000).toISOString(),
    );

    const mounted = await mountHook();
    expect(mounted.state.show).toBe(true);
    expect(storage.getItem(SNOOZE_KEY)).toBeNull();
    await mounted.unmount();
  });

  it('fails open on malformed snooze values without crashing', async () => {
    for (const garbage of ['NaN', 'garbage', 'not-a-date', 'undefined']) {
      storage.setItem(SNOOZE_KEY, garbage);
      const mounted = await mountHook();
      expect(mounted.state.ready).toBe(true);
      expect(mounted.state.show).toBe(true);
      expect(storage.getItem(SNOOZE_KEY)).toBeNull();
      await mounted.unmount();
    }
  });

  it('fails open when localStorage throws, without crashing', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
        removeItem() { throw new Error('SecurityError'); },
      },
    });

    const mounted = await mountHook();
    expect(mounted.state.ready).toBe(true);
    expect(mounted.state.show).toBe(true);
    await mounted.unmount();
  });
});
