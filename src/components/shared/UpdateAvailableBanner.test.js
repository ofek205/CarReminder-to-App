/**
 * Pins the iPhone guest-entry stacking bug (#UPDATE-BANNER-GUEST-KICK).
 *
 * GuestWelcomePopup is a modal Radix Dialog. While it is open, Radix sets
 * body pointer-events to none. The update banner used to paint on top of
 * that dialog without receiving taps, so "אחר כך" hit "נרשם בחינם"
 * underneath and sent the guest to /Auth without writing the 72h snooze.
 *
 * Vitest runs in node (no jsdom). These tests drive the exported helpers
 * with a tiny document, pin the source contracts, and mount the banner
 * against a fake DOM the same way useUpdateAvailable.test.js does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cwd } from 'node:process';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  UPDATE_BANNER_ROOT_ATTR,
  hasOpenAppModal,
  restoreBodyPointerEventsIfStuck,
} from './UpdateAvailableBanner';

const read = (rel) => readFileSync(path.join(cwd(), rel), 'utf8');
const flat = (s) => s.replace(/\s+/g, '');

const SNOOZE_KEY = 'update_banner_snoozed_until';
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

function makeEl(attrs = {}, { closest = null } = {}) {
  const attributes = { ...attrs };
  return {
    nodeType: 1,
    attributes,
    childNodes: [],
    style: {},
    getAttribute(key) {
      return Object.prototype.hasOwnProperty.call(attributes, key) ? attributes[key] : null;
    },
    setAttribute(key, value) {
      attributes[key] = String(value);
    },
    closest(sel) {
      return closest ? closest(sel) : null;
    },
  };
}

function makeDoc({ dialogs = [], pointerEvents = '' } = {}) {
  return {
    body: { style: { pointerEvents } },
    querySelectorAll(sel) {
      if (sel === '[role="dialog"], [role="alertdialog"]' || sel === '[role="dialog"]') {
        return dialogs;
      }
      return [];
    },
  };
}

describe('update banner stacking helpers', () => {
  it('treats the guest welcome dialog as a blocking modal', () => {
    const guest = makeEl({ role: 'dialog', 'data-state': 'open' });
    expect(hasOpenAppModal(makeDoc({ dialogs: [guest] }))).toBe(true);
  });

  it('treats a modal Dialog with aria-modal=true as blocking', () => {
    const modal = makeEl({ role: 'dialog', 'data-state': 'open', 'aria-modal': 'true' });
    expect(hasOpenAppModal(makeDoc({ dialogs: [modal] }))).toBe(true);
  });

  it('treats an alertdialog as blocking', () => {
    const alert = makeEl({ role: 'alertdialog', 'data-state': 'open' });
    expect(hasOpenAppModal(makeDoc({ dialogs: [alert] }))).toBe(true);
  });

  it('does not treat a Radix PopoverContent as a blocking modal', () => {
    const wrapper = makeEl({});
    const popover = makeEl(
      { role: 'dialog', 'data-state': 'open' },
      {
        closest: (sel) => (sel === '[data-radix-popper-content-wrapper]' ? wrapper : null),
      },
    );
    expect(hasOpenAppModal(makeDoc({ dialogs: [popover] }))).toBe(false);
  });

  it('ignores the update banner itself so it does not defer forever', () => {
    const banner = makeEl({
      role: 'dialog',
      [UPDATE_BANNER_ROOT_ATTR]: 'true',
    });
    expect(hasOpenAppModal(makeDoc({ dialogs: [banner] }))).toBe(false);
  });

  it('ignores a closed dialog left in the tree', () => {
    const closed = makeEl({ role: 'dialog', 'data-state': 'closed' });
    expect(hasOpenAppModal(makeDoc({ dialogs: [closed] }))).toBe(false);
  });

  it('clears a stuck body pointer-events lock only when no modal remains', () => {
    const stuck = makeDoc({ pointerEvents: 'none' });
    restoreBodyPointerEventsIfStuck(stuck);
    expect(stuck.body.style.pointerEvents).toBe('');

    const guest = makeEl({ role: 'dialog', 'data-state': 'open' });
    const stillOpen = makeDoc({ dialogs: [guest], pointerEvents: 'none' });
    restoreBodyPointerEventsIfStuck(stillOpen);
    expect(stillOpen.body.style.pointerEvents).toBe('none');
  });
});

describe('update banner guest-mode contracts', () => {
  const banner = flat(read('src/components/shared/UpdateAvailableBanner.jsx'));
  const guest = flat(read('src/components/shared/GuestWelcomePopup.jsx'));
  const layout = flat(read('src/Layout.jsx'));

  it('defers the banner while another app modal is open', () => {
    expect(banner).toContain('hasOpenAppModal');
    expect(banner).toContain('useDeferForOpenModal');
    expect(banner).toContain('show&&!dismissed&&!isUpdateBannerSnoozed()');
    expect(banner).toContain('eligible&&!blockedByModal');
    expect(banner).toContain('setDismissed(true)');
  });

  it('opts back into pointer events and portals above the guest dialog', () => {
    expect(banner).toContain("pointerEvents:'auto'");
    expect(banner).toContain('createPortal');
    expect(banner).toContain('restoreBodyPointerEventsIfStuck');
  });

  it('snoozes on Later and on X, and never navigates to Auth', () => {
    expect(banner).toContain('snoozeUpdateBanner()');
    expect(banner).toContain('onSnooze');
    expect(banner).toContain('UPDATE_AVAILABLE_COPY.dismiss');
    expect(banner).toContain('UPDATE_AVAILABLE_COPY.closeAria');
    expect(banner).not.toContain("/Auth");
    expect(banner).not.toContain('exitGuestMode');
    expect(banner).not.toContain("createPageUrl('Auth')");
  });

  it('keeps guest signup as the only Auth kick on the welcome dialog', () => {
    expect(guest).toContain("window.location.href='/Auth'");
    expect(guest).toContain('handleSignup');
    expect(guest).toContain('handleDismiss');
    expect(layout).toContain('<GuestWelcomePopup');
    expect(layout).toContain('<UpdateAvailableBanner/>');
  });
});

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
    if (child) child.parentNode = null;
    return child;
  };
  El.prototype.insertBefore = function insertBefore(child) {
    return this.appendChild(child);
  };
  El.prototype.setAttribute = function setAttribute(key, value) {
    this.attributes[key] = String(value);
  };
  El.prototype.getAttribute = function getAttribute(key) {
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  };
  El.prototype.removeAttribute = function removeAttribute(key) {
    delete this.attributes[key];
  };
  El.prototype.addEventListener = function addEventListener(type, handler) {
    this._listeners = this._listeners || {};
    (this._listeners[type] ||= []).push(handler);
  };
  El.prototype.removeEventListener = function removeEventListener(type, handler) {
    const list = this._listeners?.[type];
    if (!list) return;
    this._listeners[type] = list.filter((fn) => fn !== handler);
  };
  El.prototype.dispatchEvent = function dispatchEvent(event) {
    event.target = event.target || this;
    let node = this;
    while (node) {
      event.currentTarget = node;
      const list = node._listeners?.[event.type] || [];
      for (const handler of list) handler.call(node, event);
      if (event.cancelBubble) break;
      node = node.parentNode;
    }
    return !event.defaultPrevented;
  };
  El.prototype.click = function click() {
    this.dispatchEvent({
      type: 'click',
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      cancelBubble: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; },
      target: this,
    });
  };
  El.prototype.contains = function contains() { return false; };
  El.prototype.closest = function closest(sel) {
    let node = this;
    while (node) {
      if (sel === '[data-radix-popper-content-wrapper]'
        && node.getAttribute?.('data-radix-popper-content-wrapper') != null) {
        return node;
      }
      node = node.parentNode;
    }
    return null;
  };

  function collect(node, out) {
    if (!node) return;
    if (node.nodeType === 1) out.push(node);
    for (const child of node.childNodes || []) collect(child, out);
  }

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
    querySelectorAll(sel) {
      const all = [];
      collect(document.body, all);
      if (sel === '[role="dialog"], [role="alertdialog"]') {
        return all.filter((el) => {
          const role = el.getAttribute?.('role');
          return role === 'dialog' || role === 'alertdialog';
        });
      }
      if (sel === '[role="dialog"]') {
        return all.filter((el) => el.getAttribute?.('role') === 'dialog');
      }
      return [];
    },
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
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

  const observers = new Set();
  globalThis.MutationObserver = class FakeMutationObserver {
    constructor(cb) { this.cb = cb; }
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const notify = () => {
    for (const observer of observers) observer.cb([]);
  };
  const origAppend = document.body.appendChild.bind(document.body);
  document.body.appendChild = (child) => {
    const result = origAppend(child);
    notify();
    return result;
  };
  const origRemove = document.body.removeChild.bind(document.body);
  document.body.removeChild = (child) => {
    const result = origRemove(child);
    notify();
    return result;
  };
}

vi.mock('@/hooks/useUpdateAvailable', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: () => ({
      ready: true,
      show: true,
      currentVersion: '6.5.15',
      latestVersion: '6.6.0',
      platform: 'ios',
      storeUrl: 'https://apps.apple.com/app/carreminder/id6764073107',
    }),
  };
});

async function mountBanner() {
  const { default: UpdateAvailableBanner } = await import('./UpdateAvailableBanner.jsx');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(UpdateAvailableBanner));
  });
  await act(async () => {
    await Promise.resolve();
  });
  return {
    async unmount() {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

function treeHasBanner(node) {
  if (!node) return false;
  if (node.getAttribute?.('data-update-available-banner') === 'true') return true;
  if (node.getAttribute?.('role') === 'dialog' && node.getAttribute?.('aria-label') === 'יש גרסה חדשה') {
    return true;
  }
  return (node.childNodes || []).some(treeHasBanner);
}

function nodeText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.nodeValue || node.textContent || '');
  if (node.childNodes?.length) return node.childNodes.map(nodeText).join('');
  return String(node.textContent || '');
}

function findClickable(node, predicate) {
  if (!node) return null;
  if (node.nodeType === 1 && predicate(node)) return node;
  for (const child of node.childNodes || []) {
    const found = findClickable(child, predicate);
    if (found) return found;
  }
  return null;
}

describe('UpdateAvailableBanner guest stacking mount', () => {
  let storage;
  let href;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T08:00:00.000Z'));
    installDom();
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: storage,
    });
    href = '/Dashboard';
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      writable: true,
      value: {
        get href() { return href; },
        set href(next) { href = next; },
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not render on top of the guest welcome dialog', async () => {
    const guest = document.createElement('div');
    guest.setAttribute('role', 'dialog');
    guest.setAttribute('data-state', 'open');
    guest.setAttribute('aria-label', 'ברוך הבא כאורח');
    document.body.appendChild(guest);

    const mounted = await mountBanner();
    expect(treeHasBanner(document.body)).toBe(false);
    expect(href).toBe('/Dashboard');
    expect(storage.getItem(SNOOZE_KEY)).toBeNull();
    await mounted.unmount();
  });

  it('renders after the guest welcome dialog is gone, still in guest mode', async () => {
    const mounted = await mountBanner();
    await act(async () => {
      await Promise.resolve();
    });
    expect(treeHasBanner(document.body)).toBe(true);
    expect(href).toBe('/Dashboard');
    expect(document.body.style.pointerEvents === 'none').toBe(false);
    await mounted.unmount();
  });

  it('writes a 72h snooze through the same helper Later and X use', async () => {
    const { snoozeUpdateBanner } = await import('@/hooks/useUpdateAvailable');
    snoozeUpdateBanner();
    const stored = storage.getItem(SNOOZE_KEY);
    expect(stored).toBeTruthy();
    expect(Date.parse(stored)).toBe(Date.now() + THREE_DAYS_MS);
    expect(href).toBe('/Dashboard');
  });

  async function dismissThenToggleModal(kind) {
    const mounted = await mountBanner();
    expect(treeHasBanner(document.body)).toBe(true);

    const target = kind === 'later'
      ? findClickable(document.body, (el) => nodeText(el).includes('אחר כך') && el.tagName === 'BUTTON')
      : findClickable(document.body, (el) => el.getAttribute?.('aria-label') === 'סגור את חלון העדכון');
    expect(target).toBeTruthy();

    await act(async () => {
      target.click();
    });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(treeHasBanner(document.body)).toBe(false);
    expect(storage.getItem(SNOOZE_KEY)).toBeTruthy();
    expect(href).toBe('/Dashboard');

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('data-state', 'open');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    await act(async () => {
      await Promise.resolve();
    });

    document.body.removeChild(modal);
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(300);
    });

    expect(treeHasBanner(document.body)).toBe(false);
    expect(href).toBe('/Dashboard');
    await mounted.unmount();
  }

  it('does not re-show after Later when another modal opens and closes', async () => {
    await dismissThenToggleModal('later');
  });

  it('does not re-show after X when another modal opens and closes', async () => {
    await dismissThenToggleModal('close');
  });
});
