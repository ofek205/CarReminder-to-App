import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cwd } from 'node:process';
import { guestLimitHomeHref } from './guestLimitHome';

const read = (rel) => readFileSync(path.join(cwd(), rel), 'utf8');
const flat = (s) => s.replace(/\s+/g, '');

describe('guest plate-lookup limit home destination', () => {
  it('sends a guest back to the guest dashboard', () => {
    expect(guestLimitHomeHref(true)).toBe('/Dashboard');
  });

  it('keeps anonymous public-check visitors on Auth', () => {
    expect(guestLimitHomeHref(false)).toBe('/Auth');
  });

  it('wires the limit card button through the guest-aware helper', () => {
    const src = flat(read('src/pages/VehicleCheck.jsx'));
    expect(src).toContain('guestLimitHomeHref(isGuest)');
    expect(src).toContain('<GuestLimitCardonAuth={goToAuth}isGuest={isGuest}/>');
    expect(src).toContain('חזרהלבית');
    expect(src).not.toContain("functionGuestLimitCard({onAuth}){");
  });
});
