import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cwd } from 'node:process';
import {
  renewalExpiryOrError,
  renewalVehiclePatch,
  refreshVehicleQueriesAfterRenewal,
  completeRenewalSave,
} from './licenseRenewal';

const read = (rel) => readFileSync(path.join(cwd(), rel), 'utf8');
const flat = (s) => s.replace(/\s+/g, '');

describe('manual license renewal date update', () => {
  it('accepts a typed ISO day and a timestamp expiry', () => {
    expect(renewalExpiryOrError('2027-08-15')).toEqual({
      ok: true, error: '', expiry: '2027-08-15',
    });
    expect(renewalExpiryOrError('2027-08-15T00:00:00.000Z').expiry).toBe('2027-08-15');
  });

  it('rejects an empty manual date so save cannot proceed stuck', () => {
    expect(renewalExpiryOrError('')).toEqual({
      ok: false, error: 'חסר תאריך תוקף', expiry: '',
    });
  });

  it('builds a vehicle patch with a plain test_due_date', () => {
    expect(renewalVehiclePatch('test_due_date', '2027-09-01T12:00:00Z')).toEqual({
      test_due_date: '2027-09-01',
    });
    expect(renewalVehiclePatch('test_due_date', '')).toBeNull();
  });

  it('invalidates vehicle queries without awaiting a refetch', async () => {
    const invalidateQueries = vi.fn(() => Promise.resolve());
    const refetchQueries = vi.fn(() => new Promise(() => {}));
    await refreshVehicleQueriesAfterRenewal({ invalidateQueries, refetchQueries });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['vehicle'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['vehicles'] });
    expect(refetchQueries).not.toHaveBeenCalled();
  });

  it('completes save immediately even when invalidateQueries never settles', async () => {
    const invalidateQueries = vi.fn(() => new Promise(() => {}));
    const started = Date.now();
    await completeRenewalSave({
      isGuest: false,
      queryClient: { invalidateQueries },
    });
    expect(Date.now() - started).toBeLessThan(200);
    expect(invalidateQueries).toHaveBeenCalled();
  });
});

describe('renewal dialog wiring', () => {
  const renewal = flat(read('src/components/vehicle/VehicleInfoSection.jsx'));
  const dateInput = flat(read('src/components/ui/date-input.jsx'));

  it('lets the manual renewal date be typed even on iOS', () => {
    expect(renewal).toContain('allowTyping');
    expect(dateInput).toContain('allowTyping');
    expect(dateInput).toContain('isIOS&&!allowTyping');
  });

  it('does not pin the dialog on refetchQueries after save', () => {
    expect(renewal).toContain('completeRenewalSave');
    expect(renewal).not.toContain('awaitrefreshVehicleQueriesAfterRenewal');
    expect(renewal).not.toContain('refetchQueries({queryKey:[\'vehicle\',vehicle.id]})');
  });

  it('does not make the shared DateInput popover modal', () => {
    expect(dateInput).not.toContain('<Popoveropen={open}onOpenChange={setOpen}modal>');
    expect(dateInput).toContain('pointer-events-auto');
  });

  it('normalizes stored dates before they reach the picker', () => {
    expect(dateInput).toContain('normalizeIsoDate(value)');
  });

  it('keeps the PR 123 outside-click and typing guards', () => {
    expect(renewal).toContain('onPointerDownOutside');
    expect(renewal).toContain('onFocusOutside');
    expect(renewal).toContain('allowTyping');
    expect(renewal).toContain('completeRenewalSave');
  });

  it('clears the RTL close button from the renewal title and drops the mobile mx-4 shift', () => {
    expect(renewal).toContain('w-[calc(100vw-2rem)]max-w-sm');
    expect(renewal).not.toContain('max-w-smmx-4');
    expect(renewal).toContain('pe-14text-rightsm:text-right');
    expect(renewal).toContain('DialogTitleclassName="text-basefont-boldtext-right"');
  });
});
