/**
 * Pins the crash-reporter noise gate. CefSharp / Safe Links scanners throw
 * `Object Not Found Matching Id:N, MethodName:update, ParamCount:4` in bursts
 * while reminder emails are scanned; those rows used to land in app_errors
 * and page Telegram as error_storm. Real /Auth failures must still record.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const insert = vi.fn(async () => ({ error: null }));

vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({ insert }),
  },
}));

function memoryStorage() {
  const store = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    key: (i) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; },
  };
}

function cefSharpMessage(id, paramCount) {
  return `Object Not Found Matching Id:${id}, MethodName:update, ParamCount:${paramCount}`;
}

function localLog() {
  try {
    return JSON.parse(globalThis.localStorage.getItem('app_error_log') || '[]') || [];
  } catch {
    return [];
  }
}

async function loadReporter() {
  return import('./crashReporter.js');
}

const ORIGINAL_NAVIGATOR = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function stubNavigator() {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: {
      onLine: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 CefSharp/120.0.0.0',
    },
  });
}

beforeEach(() => {
  vi.resetModules();
  insert.mockClear();
  insert.mockResolvedValue({ error: null });
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  stubNavigator();
  globalThis.window = {
    location: { pathname: '/Auth' },
    addEventListener: vi.fn(),
  };
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.localStorage;
  delete globalThis.sessionStorage;
  delete globalThis.window;
  if (ORIGINAL_NAVIGATOR) {
    Object.defineProperty(globalThis, 'navigator', ORIGINAL_NAVIGATOR);
  } else {
    delete globalThis.navigator;
  }
});

describe('isNoiseError — CefSharp scanner signature', () => {
  it('matches the scanner message across varying Id and ParamCount values', async () => {
    const { isNoiseError } = await loadReporter();
    expect(isNoiseError(cefSharpMessage(1, 4))).toBe(true);
    expect(isNoiseError(cefSharpMessage(310, 4))).toBe(true);
    expect(isNoiseError(cefSharpMessage(400, 1))).toBe(true);
    expect(isNoiseError(`Uncaught ${cefSharpMessage(27, 4)}`)).toBe(true);
    expect(isNoiseError('Object Not Found Matching Id:12, MethodName:update, ParamCount:4')).toBe(true);
  });

  it('does not treat ordinary /Auth or app errors as noise', async () => {
    const { isNoiseError } = await loadReporter();
    expect(isNoiseError('Invalid login credentials')).toBe(false);
    expect(isNoiseError('Cannot read properties of undefined (reading "id")')).toBe(false);
    expect(isNoiseError('Object Not Found')).toBe(false);
    expect(isNoiseError('Object Not Found Matching Id:9, MethodName:click, ParamCount:4')).toBe(false);
    expect(isNoiseError('Failed to fetch')).toBe(false);
  });
});

describe('reportError — scanner noise vs real errors', () => {
  it('does not record or flush CefSharp scanner errors from /Auth', async () => {
    const { reportError } = await loadReporter();
    for (const id of [1, 2, 17, 310, 400]) {
      reportError('Error', new Error(cefSharpMessage(id, 4)));
    }
    expect(localLog()).toEqual([]);
    expect(globalThis.localStorage.getItem('app_error_queue')).toBeNull();

    await vi.advanceTimersByTimeAsync(2500);
    expect(insert).not.toHaveBeenCalled();
  });

  it('still records a real error on /Auth', async () => {
    const { reportError } = await loadReporter();
    reportError('Error', new Error('Invalid login credentials'));

    const log = localLog();
    expect(log).toHaveLength(1);
    expect(log[0].message).toBe('Invalid login credentials');
    expect(log[0].route).toBe('/Auth');

    await vi.advanceTimersByTimeAsync(2500);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0][0].message).toBe('Invalid login credentials');
    expect(insert.mock.calls[0][0][0].route).toBe('/Auth');
  });

  it('still records a real error on other routes', async () => {
    globalThis.window.location.pathname = '/Dashboard';
    const { reportError } = await loadReporter();
    reportError('Promise', new Error('save_vehicle failed'));

    const log = localLog();
    expect(log).toHaveLength(1);
    expect(log[0].message).toBe('save_vehicle failed');
    expect(log[0].route).toBe('/Dashboard');

    await vi.advanceTimersByTimeAsync(2500);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0][0].route).toBe('/Dashboard');
  });

  it('still drops previously known chunk-load noise', async () => {
    const { reportError } = await loadReporter();
    reportError('Error', new Error('Failed to fetch dynamically imported module'));
    expect(localLog()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(insert).not.toHaveBeenCalled();
  });
});
