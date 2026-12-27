import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Imported explicitly: eslint runs src/ under browser globals, where
// `process` is undefined, and no-undef is an error.
import { cwd } from 'node:process';
import {
  lookupVehicleByPlate,
  resetMainRegistryHealth,
} from '@/services/vehicleLookup';

/**
 * Plate 1000001 used to resolve to someone else's 1993 Citroën (40-201-04).
 * data.gov.il `q=` is a free-text search across every column, and that
 * Citroën's engine number is 1000001. The lookup then fell back to
 * records[0] when no row had mispar_rechev 1000001.
 *
 * These tests mock the network. A lookup may return a vehicle only when
 * the record's plate equals the entered plate after digit normalization.
 */

const MAIN = '053cea08-09bc-40ec-8f7a-156f0677aff3';
const MOTO = 'bf9df4e2-d90d-4c0a-a400-19e15af8e95f';
const HEAVY = 'cd3acc5c-03c3-4c89-9c54-d40f93c0d790';
const CME = '58dc4654-16b1-42ed-8170-98fadec153ea';
const INACTIVE = '851ecab1-0622-4dbe-a6c7-f950cf82abf9';
const INACTIVE_2010 = '4e6b9724-4c1e-43f0-909a-154d4cc4e046';
const INACTIVE_2000 = 'ec8cbc34-72e1-4b69-9c48-22821ba0bd6c';
const INACTIVE_NO_MODEL = '6f6acd03-f351-4a8f-8ecf-df792f4f573a';
const INACTIVE_WITH_MODEL = 'f6efe89a-fb3d-43a4-bb61-9bf12a9b9099';
const PERSONAL_IMPORT = '03adc637-b6fe-402b-9937-7c3d3afc9140';

const LOOKUP_RESOURCES = [
  MAIN, MOTO, HEAVY, CME, INACTIVE, INACTIVE_2010, INACTIVE_2000,
  INACTIVE_NO_MODEL, INACTIVE_WITH_MODEL, PERSONAL_IMPORT,
];

const REAL_CAR = {
  mispar_rechev: 7998232,
  tozeret_nm: 'רובר אנגליה',
  kinuy_mishari: 'DISCOVERY SPORT',
  degem_nm: 'CA2BN',
  shnat_yitzur: 2015,
};

// The live false-positive: q=1000001 matches this row because
// mispar_manoa (engine number) is 1000001, not because the plate is.
const WRONG_CITROEN = {
  mispar_rechev: 4020104,
  tozeret_nm: 'סיטרואן צרפת',
  degem_nm: 'XBXB',
  shnat_yitzur: 1993,
  mispar_manoa: '1000001',
  kvutzat_sug_rechev: 'פרטי',
  tkina_EU: 'M1',
};

function parseUrl(url) {
  return new URL(String(url), 'https://data.gov.il');
}

function requestedPlate(u) {
  const filtersRaw = u.searchParams.get('filters');
  if (filtersRaw) {
    try {
      const filters = JSON.parse(filtersRaw);
      const value = filters.mispar_rechev ?? filters.mispar_tzama ?? filters.MISPAR_RECHEV;
      if (value != null) return String(value).replace(/\D/g, '');
    } catch {
      /* ignore malformed filters in the mock */
    }
  }
  const q = u.searchParams.get('q');
  return q ? String(q).replace(/\D/g, '') : '';
}

function mockGov({ byResource = {}, leakNonMatching = false } = {}) {
  const calls = [];
  const fetchMock = vi.fn(async (url) => {
    const u = parseUrl(url);
    const rid = u.searchParams.get('resource_id');
    const plate = requestedPlate(u);
    calls.push({ url: String(url), rid, plate, q: u.searchParams.get('q'), filters: u.searchParams.get('filters') });
    const ok = (result) => ({ ok: true, json: async () => ({ success: true, result }) });

    if (rid === MAIN && u.searchParams.get('limit') === '0') {
      return ok({ total: 4_100_000, records: [] });
    }

    const rows = byResource[rid] || [];
    if (leakNonMatching) {
      return ok({ total: rows.length, records: rows });
    }
    const field = rid === CME ? 'mispar_tzama' : 'mispar_rechev';
    const exact = rows.filter((r) => String(r[field] ?? '').replace(/\D/g, '') === plate);
    return ok({ total: exact.length, records: exact });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

beforeEach(() => resetMainRegistryHealth());
afterEach(() => vi.unstubAllGlobals());

describe('exact plate match', () => {
  it('returns not found for a plate that does not exist (1000001)', async () => {
    mockGov();
    await expect(lookupVehicleByPlate('1000001')).resolves.toBeNull();
  });

  it('resolves a real plate (7998232) to that vehicle', async () => {
    mockGov({ byResource: { [MAIN]: [REAL_CAR] } });
    const result = await lookupVehicleByPlate('7998232');
    expect(result).not.toBeNull();
    expect(result.license_plate).toBe('79-982-32');
    expect(result.manufacturer).toBe('רובר אנגליה');
    expect(result.model).toBe('DISCOVERY SPORT');
    expect(result.year).toBe('2015');
  });

  it('normalizes a dashed plate before matching', async () => {
    mockGov({ byResource: { [MAIN]: [REAL_CAR] } });
    const result = await lookupVehicleByPlate('79-982-32');
    expect(result).not.toBeNull();
    expect(result.license_plate).toBe('79-982-32');
    expect(result.model).toBe('DISCOVERY SPORT');
  });

  it('does not accept a non-matching record the API returned (Citroën 40-201-04)', async () => {
    mockGov({
      leakNonMatching: true,
      byResource: { [HEAVY]: [WRONG_CITROEN] },
    });
    await expect(lookupVehicleByPlate('1000001')).resolves.toBeNull();
  });

  it('does not fall back to records[0] on any lookup registry', async () => {
    const leaked = {
      [MAIN]: [{ ...REAL_CAR, mispar_rechev: 1111111 }],
      [MOTO]: [{ mispar_rechev: 2222222, tozeret_nm: 'הונדה', degem_nm: 'X', shnat_yitzur: 2006 }],
      [HEAVY]: [WRONG_CITROEN],
      [CME]: [{ mispar_tzama: 1002, tozeret_nm: 'SCHMIDT' }],
      [INACTIVE]: [{ mispar_rechev: 1385717, tozeret_nm: 'הונדה יפן', degem_nm: 'CIVIC SR', shnat_yitzur: 1996 }],
      [INACTIVE_2010]: [{ mispar_rechev: '04359504', tozeret_nm: "פיג'ו צרפת", degem_nm: '4ELFZ4', shnat_yitzur: 1993 }],
      [INACTIVE_2000]: [{ mispar_rechev: '03606204', tozeret_nm: "פיג'ו צרפת", degem_nm: '3AB2B4', shnat_yitzur: 1993 }],
      [INACTIVE_NO_MODEL]: [{ mispar_rechev: 19434, tozeret_nm: 'ווילי', degem_nm: '5', shnat_yitzur: 1959 }],
      [INACTIVE_WITH_MODEL]: [{ mispar_rechev: 1005464, tozeret_nm: 'טויוטה', degem_nm: 'X', shnat_yitzur: 2010 }],
      [PERSONAL_IMPORT]: [{ mispar_rechev: 5555555, tozeret_nm: 'מרצדס', degem_nm: 'X', shnat_yitzur: 1990 }],
    };
    mockGov({ leakNonMatching: true, byResource: leaked });
    await expect(lookupVehicleByPlate('1000001')).resolves.toBeNull();
  });

  it('queries every plate registry with an exact filter, not free-text q=', async () => {
    const { calls } = mockGov();
    await lookupVehicleByPlate('1000001');
    const lookupCalls = calls.filter((c) => LOOKUP_RESOURCES.includes(c.rid) && c.filters);
    expect(lookupCalls.length).toBeGreaterThan(0);
    for (const call of lookupCalls) {
      expect(call.q).toBeNull();
      const filters = JSON.parse(call.filters);
      const value = filters.mispar_rechev ?? filters.mispar_tzama;
      expect(String(value).replace(/\D/g, '')).toBe('1000001');
    }
    const qCalls = calls.filter((c) => LOOKUP_RESOURCES.includes(c.rid) && c.q);
    expect(qCalls).toHaveLength(0);
  });
});

// AddAccident records the other driver's vehicle by calling the same
// lookupVehicleByPlate as /vehicle-check and /AddVehicle. A miss must
// stay a miss: the form is filled only after a non-null exact match.
describe('AddAccident third-party plate lookup', () => {
  const addAccidentSrc = readFileSync(resolve(cwd(), 'src/pages/AddAccident.jsx'), 'utf8');

  async function addAccidentLookup(plate) {
    const result = await lookupVehicleByPlate(plate);
    if (!result) return { status: 'not_found', autofill: null };
    return {
      status: 'found',
      autofill: {
        other_driver_plate: result.license_plate || '',
        other_driver_manufacturer: result.manufacturer || '',
        other_driver_model: result.model || '',
        other_driver_year: result.year || '',
      },
    };
  }

  it('calls lookupVehicleByPlate and treats a miss as not_found before any autofill', () => {
    expect(addAccidentSrc).toContain("import { lookupVehicleByPlate, isGovRegistryDownError } from '../services/vehicleLookup'");
    const lookupBlock = addAccidentSrc.slice(
      addAccidentSrc.indexOf('const handleLookup = async () => {'),
      addAccidentSrc.indexOf('// Photo handling.'),
    );
    expect(lookupBlock).toContain('await lookupVehicleByPlate(plateQuery.trim())');
    expect(lookupBlock).toContain("if (!result) { setLookupStatus('not_found'); return; }");
    const missAt = lookupBlock.indexOf("if (!result) { setLookupStatus('not_found'); return; }");
    const fillAt = lookupBlock.indexOf('applyLookupFields(result)');
    expect(missAt).toBeGreaterThan(-1);
    expect(fillAt).toBeGreaterThan(missAt);
  });

  it('does not autofill another vehicle when the entered plate does not match', async () => {
    mockGov({
      leakNonMatching: true,
      byResource: { [HEAVY]: [WRONG_CITROEN] },
    });
    const outcome = await addAccidentLookup('1000001');
    expect(outcome.status).toBe('not_found');
    expect(outcome.autofill).toBeNull();
  });

  it('autofills only the exact-match vehicle for a real plate', async () => {
    mockGov({ byResource: { [MAIN]: [REAL_CAR] } });
    const outcome = await addAccidentLookup('7998232');
    expect(outcome.status).toBe('found');
    expect(outcome.autofill.other_driver_plate).toBe('79-982-32');
    expect(outcome.autofill.other_driver_manufacturer).toBe('רובר אנגליה');
    expect(outcome.autofill.other_driver_model).toBe('DISCOVERY SPORT');
    expect(outcome.autofill.other_driver_year).toBe('2015');
  });
});
