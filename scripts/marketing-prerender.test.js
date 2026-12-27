import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { buildMarketingDeferSpaLoader } from './marketing-prerender.mjs';

function createClassList(names) {
  const set = new Set(names);
  return {
    contains(name) {
      return set.has(name);
    },
  };
}

function bootLoader() {
  const documentListeners = [];
  const windowListeners = [];
  const appended = [];
  const assigned = [];
  const store = {};
  const window = {
    __crMarketingHydrated: false,
    addEventListener(type, fn, capture) {
      windowListeners.push({ type, fn, capture });
    },
    sessionStorage: {
      setItem(key, value) {
        store[key] = String(value);
      },
      getItem(key) {
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
      },
    },
  };
  const document = {
    head: {
      appendChild(node) {
        appended.push(node);
      },
    },
    body: {
      appendChild(node) {
        appended.push(node);
      },
    },
    createElement(tag) {
      return { tag, rel: '', href: '', type: '', crossOrigin: '', src: '' };
    },
    getElementById() {
      return null;
    },
    addEventListener(type, fn, capture) {
      documentListeners.push({ type, fn, capture });
    },
  };
  const location = {
    assign(url) {
      assigned.push(url);
    },
  };
  const context = {
    window,
    document,
    location,
    sessionStorage: window.sessionStorage,
    setTimeout() {
      return 0;
    },
    PerformanceObserver: undefined,
  };
  context.window = window;
  vm.runInNewContext(buildMarketingDeferSpaLoader('/assets/index-test.js', ['/assets/Marketing-test.js']), context);

  function dispatch(type, event) {
    for (const listener of documentListeners) {
      if (listener.type === type) listener.fn(event);
    }
  }

  return { window, document, appended, assigned, store, dispatch, documentListeners };
}

function submitEvent(form) {
  const event = {
    target: form,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
  return event;
}

describe('marketing deferred SPA loader', () => {
  it('lets the homepage plate form keep working before hydration', () => {
    const page = bootLoader();
    const form = {
      classList: createClassList(['cm-check-form']),
      querySelector(selector) {
        return selector === '#cm-plate' ? { value: '12-345-67' } : null;
      },
    };
    const event = submitEvent(form);
    page.dispatch('submit', event);
    expect(event.defaultPrevented).toBe(true);
    expect(page.store.vehicle_quick_check_prefill_plate).toBe('1234567');
    expect(page.assigned).toEqual(['/website/vehicle-check']);
    expect(page.appended.some(node => node.src === '/assets/index-test.js')).toBe(true);
  });

  it('holds a test-validity submit until hydration instead of reloading', () => {
    const page = bootLoader();
    page.dispatch('input', { target: { id: 'cm-test-plate', value: '799-8232' } });
    expect(page.window.__crTestCheckDraft).toBe('799-8232');

    const form = {
      classList: createClassList(['cm-test-check-form']),
      querySelector(selector) {
        return selector === '#cm-test-plate' ? { value: '799-8232' } : null;
      },
    };
    const event = submitEvent(form);
    page.dispatch('submit', event);

    expect(event.defaultPrevented).toBe(true);
    expect(page.window.__crTestCheckDraft).toBe('799-8232');
    expect(page.window.__crTestCheckPending).toBe(true);
    expect(page.assigned).toEqual([]);
    expect(page.store.vehicle_quick_check_prefill_plate).toBeUndefined();
    expect(page.appended.some(node => node.src === '/assets/index-test.js')).toBe(true);
  });

  it('does not intercept either form after marketing hydration', () => {
    const page = bootLoader();
    page.window.__crMarketingHydrated = true;
    const testForm = {
      classList: createClassList(['cm-test-check-form']),
      querySelector() {
        return { value: '7998232' };
      },
    };
    const event = submitEvent(testForm);
    page.dispatch('submit', event);
    expect(event.defaultPrevented).toBe(false);
    expect(page.window.__crTestCheckPending).toBeUndefined();
    expect(page.assigned).toEqual([]);
  });
});
