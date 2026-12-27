import React, { useState, useEffect, useRef, useCallback } from 'react';
import { C } from '@/lib/designTokens';
import { isVesselType } from '@/lib/designTokens';
import { useAuth } from '@/components/shared/GuestContext';
import useAccountRole from '@/hooks/useAccountRole';
import { db } from '@/lib/supabaseEntities';
import { supabaseUrl, supabaseAnonKey } from '@/lib/supabase';
import {
  MapPin,
  Wrench,
  Search,
  Loader2,
  MapPinOff,
  Phone,
  ArrowUpDown,
  Anchor,
  Ship,
  Package,
  Settings,
  LocateFixed,
  ShieldCheck,
  Maximize2,
  X as XIcon,
  ChevronUp,
} from 'lucide-react';

import MapCore from '@/components/map/MapCore';
import { useUserLocation } from '@/components/map/useUserLocation';
import { NavButtonsCompact, NavButtonsRow } from '@/components/map/NavButtons';
import { getAuthorizedGarageMatcher } from '@/lib/authorizedGarages';
import {
  haversineDistance,
  snapToGrid,
  queryRadiusFor,
  canonicalCacheKey,
  narrowToRadius,
} from '@/lib/overpassQueryKey';

//  Type definitions with colors & icons
const TYPE_CONFIG = {
  garage: {
    label: 'מוסך',
    color: C.primary,
    bg: C.successBg,
    border: '#A5D6A7',
    // wrench SVG
    svg: `<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>`,
  },
  tire: {
    label: 'פנצ\'ריה',
    color: '#E65100',
    bg: '#FFF3E0',
    border: '#FFCC80',
    // circle SVG (tire)
    svg: `<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>`,
  },
  parts: {
    label: 'חנות חלקים',
    color: '#1565C0',
    bg: '#E3F2FD',
    border: '#90CAF9',
    // package/box SVG
    svg: `<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>`,
  },
  mechanic: {
    label: 'מכונאי',
    color: '#6A1B9A',
    bg: '#F3E5F5',
    border: '#CE93D8',
    // settings/gear SVG
    svg: `<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>`,
  },
};

//  Marine type definitions (shown only when user has a vessel)
const MARINE_TYPE_CONFIG = {
  marina: {
    label: 'מרינה',
    color: '#00695C',
    bg: '#E0F2F1',
    border: '#80CBC4',
    // anchor SVG
    svg: `<circle cx="12" cy="5" r="3"/><line x1="12" y1="22" x2="12" y2="8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/>`,
  },
  boat_repair: {
    label: 'מספנה',
    color: '#0277BD',
    bg: '#E1F5FE',
    border: '#81D4FA',
    // ship/sailboat SVG
    svg: `<path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/>`,
  },
  marine_parts: {
    label: 'ציוד ימי',
    color: '#1A237E',
    bg: '#E8EAF6',
    border: '#9FA8DA',
    // lifebuoy/compass SVG
    svg: `<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="8"/><line x1="12" y1="16" x2="12" y2="22"/><line x1="2" y1="12" x2="8" y2="12"/><line x1="16" y1="12" x2="22" y2="12"/>`,
  },
};

// Short descriptions per type
const TYPE_DESC = {
  garage: 'תיקון ואחזקת רכבים',
  tire: 'תיקון והחלפת צמיגים',
  parts: 'מכירת חלקי חילוף לרכב',
  mechanic: 'מכונאי רכב עצמאי',
  marina: 'עגינה ושירותים לכלי שייט',
  boat_repair: 'תיקון ואחזקת כלי שייט',
  marine_parts: 'ציוד ואביזרים ימיים',
};

const ALL_TYPE_CONFIG = { ...TYPE_CONFIG, ...MARINE_TYPE_CONFIG };

// Lucide icon mapping for the result cards (the map markers use the inline
// SVGs in TYPE_CONFIG.svg, rendered by MapCore via marker.iconSvg).
const TYPE_ICONS = {
  garage: Wrench,
  tire: Settings,
  parts: Package,
  mechanic: Settings,
  marina: Anchor,
  boat_repair: Ship,
  marine_parts: Anchor,
};

function classifyType(tags, isMarine = false) {
  if (!tags) return isMarine ? 'boat_repair' : 'garage';
  // Marine types
  if (isMarine) {
    // OSM serializes `seamark:type` as a flat key — `tags.seamark?.type`
    // (the old code) was always undefined and silently classified every
    // harbour as boat_repair. Use the bracket access.
    if (tags.leisure === 'marina' || tags['seamark:type'] === 'harbour') return 'marina';
    if (tags.shop === 'boat' || tags.shop === 'ship_chandler' || tags.shop === 'fishing' ||
        (tags.name && /ציוד ימי|ימאות|דיג|ship/.test(tags.name))) return 'marine_parts';
    return 'boat_repair';
  }
  // Car types
  if (tags.shop === 'tyres' || tags.craft === 'tyre' || (tags.name && /פנצ[רי]/.test(tags.name))) return 'tire';
  if (tags.shop === 'car_parts') return 'parts';
  // 'craft=mechanic' is intentionally NOT a primary signal — in OSM that
  // tag covers general mechanics (industrial / non-vehicle) and brings
  // in unrelated results. We only keep it if combined with car_repair.
  return 'garage';
}

// Pick a human-friendly display name from an OSM tag bag. Hebrew-first,
// then English, then brand/operator. Returns null when there's nothing
// recognisable — callers drop those entries instead of showing "מוסך"
// as a name (which made every unnamed POI look like a real result).
function pickDisplayName(tags) {
  if (!tags) return null;
  const heChar = /[֐-׿]/;
  const candidates = [
    tags['name:he'],
    tags.name,                 // OSM `name` is supposed to be primary local language
    tags['name:en'],
    tags['official_name'],
    tags['alt_name'],
    tags.brand,
    tags.operator,
  ];
  // Prefer the first candidate that has Hebrew characters.
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && heChar.test(c)) return c.trim();
  }
  // No Hebrew → take the first non-empty candidate at all.
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

// Direct Overpass endpoint, used ONLY as a fallback when our proxy cannot
// answer. Diagnosed 2026-09-12: the deployed overpass-proxy returned
// 502 all_mirrors_unavailable after 27s, twice in a row, for the same
// query that answered from a laptop in 0.6s. Overpass allows two
// concurrent slots PER IP, and a Supabase Edge Function egresses from an
// address shared with every other tenant in the region, so those two slots
// are rarely ours. A device has its own IP and its own two slots.
//
// Only overpass-api.de is listed: the other two mirrors the proxy races
// (kumi.systems, private.coffee) were measured the same day hanging past
// 30s with no response at all, so they are not redundancy, they are delay.
const OVERPASS_DIRECT_URL = 'https://overpass-api.de/api/interpreter';

// How long the proxy gets alone before the device also tries directly.
// Not a timeout: the proxy keeps running and still wins if it answers
// first, which preserves the shared cache's value on a hit (sub-second).
// 6s is past the measured warm-cache and fast-miss range, and far short
// of the 27s the proxy takes to admit failure.
const HEDGE_AFTER_MS = 6000;

const RADIUS_MIN = 1000;
const RADIUS_MAX = 25000;
const RADIUS_STEP = 1000;

// Query canonicalisation (snapped centre + laddered radius) lives in
// @/lib/overpassQueryKey so the invariant that makes it safe — coarsening
// the question can never hide a result that was in range — is pinned by
// unit tests rather than by this comment. See the import at the top.

const QUICK_CITIES = [
  { name: 'תל אביב', lat: 32.0853, lng: 34.7818 },
  { name: 'ירושלים', lat: 31.7683, lng: 35.2137 },
  { name: 'חיפה', lat: 32.7940, lng: 34.9896 },
  { name: 'באר שבע', lat: 31.2530, lng: 34.7915 },
  { name: 'ראשל"צ', lat: 31.9642, lng: 34.8047 },
  { name: 'נתניה', lat: 32.3215, lng: 34.8532 },
];

export default function FindGarage() {
  const { isGuest, guestVehicles, isAuthenticated, user } = useAuth();
  // Workspace-scoped: vessel detection must reflect the currently-active
  // workspace, not user.account_id (which on Supabase auth user is
  // either undefined or the user's primary auth account, not the
  // workspace they switched into). Without this scope, switching to a
  // business workspace still showed the personal-fleet's "vessel" mode.
  const { accountId } = useAccountRole();

  // Geolocation moved to a shared hook. The hook keeps the same Tel Aviv
  // fallback + permission-denied detection that lived inline before.
  const {
    location: userLocation,
    loading,
    denied: locationDenied,
    error: gpsError,
    retry: retryLocation,
    setLocation: setUserLocation,
  } = useUserLocation();

  const [garages, setGarages] = useState([]);
  const [searchError, setSearchError] = useState(null); // city-search-only
  const [searchRadius, setSearchRadius] = useState(5000);
  const [fetching, setFetching] = useState(false);
  const [selectedGarage, setSelectedGarage] = useState(null);
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const [sortBy, setSortBy] = useState('distance'); // 'distance' | 'name'
  const [filterType, setFilterType] = useState('all');
  // Fullscreen map state — when true the map container is rendered
  // as `fixed inset-0` over the whole viewport so the user can pan/
  // explore without the surrounding chrome. A close button restores
  // the embedded view. Doesn't affect data, just layout.
  //
  // Important: Leaflet caches the container's pixel size on mount and
  // does NOT auto-recompute when the container later resizes (the
  // fullscreen toggle changes the wrapper from 35vh → 100%). Without
  // an explicit invalidateSize() call the tiles render for the old
  // (smaller) container and the bottom half of fullscreen stays
  // blank. The effect below calls invalidateSize() on every toggle.
  const [mapFullscreen, setMapFullscreen] = useState(false);
  // Tracks whether the floating radius pill above the map has been
  // expanded into an inline slider. Earlier the pill only scrolled
  // to the page header, which broke in fullscreen mode (no page to
  // scroll). Now the pill toggles this state and renders a small
  // panel directly below it with a working slider — control lives
  // where the user's attention is.
  const [radiusPanelOpen, setRadiusPanelOpen] = useState(false);
  const [nameQuery, setNameQuery] = useState('');
  const [hasVessel, setHasVessel] = useState(false);
  // Overpass API error — shown as a user-facing banner when both servers
  // fail. Cleared on next successful fetch.
  const [overpassError, setOverpassError] = useState(null);
  const mapRef = useRef(null);
  // AbortController for in-flight Overpass requests. When location/radius
  // changes, the old request is cancelled so stale responses don't
  // overwrite fresh ones and the user doesn't wait 50s for a dead request.
  const abortRef = useRef(null);

  // Authorized-garage matcher. Loaded once on mount from the
  // data.gov.il registry (cached 7 days in localStorage). When
  // available, every result row in `displayGarages` gets an
  // `authStatus` field via the memo below, and the user can filter
  // to only authorized / unauthorized garages. While the matcher is
  // still loading, the filter row is rendered but disabled so it
  // doesn't flicker between states.
  const [authMatcher, setAuthMatcher] = useState(null);
  // Filter pill: 'all' | 'authorized' | 'unauthorized'. Only the
  // car-side filter — marine results aren't covered by this registry
  // (it's the מוסכים ומכוני רישוי dataset for road vehicles).
  const [authFilter, setAuthFilter] = useState('all');

  // Load the matcher on mount. The service handles caching and
  // soft-fails to an empty registry on offline / API outage.
  useEffect(() => {
    let cancelled = false;
    getAuthorizedGarageMatcher()
      .then(m => { if (!cancelled) setAuthMatcher(m); })
      .catch(() => { /* matcher stays null → filter chip hidden */ });
    return () => { cancelled = true; };
  }, []);

  // The authorization registry covers ONLY garages — not tire shops,
  // parts stores, mechanics, or marine. When the user switches the type
  // filter to anything other than "מוסך" we silently reset the auth
  // filter back to "all". Without this, the page would render zero rows
  // (an active "מורשה" filter combined with a non-garage type would hide
  // everything, with no visible filter chip to explain why — exactly the
  // confusion the previous design caused).
  useEffect(() => {
    if (filterType !== 'garage' && authFilter !== 'all') {
      setAuthFilter('all');
    }
  }, [filterType, authFilter]);

  // GPS-error from the hook auto-clears after 4s; city-search-error is local.
  const locError = gpsError || searchError;

  // Detect if user has a vessel in their fleet — scoped to the active
  // workspace. Re-runs when the user switches workspace so the marine
  // chip / heading toggles correctly between personal (with a boat)
  // and business (without).
  useEffect(() => {
    if (isGuest) {
      const found = (guestVehicles || []).some(v => isVesselType(v.vehicle_type, v.nickname));
      setHasVessel(found);
    } else if (isAuthenticated && accountId) {
      (async () => {
        try {
          const vehicles = await db.vehicles.filter({ account_id: accountId }, { light: true });
          setHasVessel(vehicles.some(v => isVesselType(v.vehicle_type, v.nickname)));
        } catch { /* ignore */ }
      })();
    } else {
      setHasVessel(false);
    }
  }, [isGuest, guestVehicles, isAuthenticated, accountId]);

  // Leaflet doesn't observe its container's size; after the fullscreen
  // toggle changes the wrapper height (35vh ↔ 100% of the fixed-inset-0
  // viewport) we must tell Leaflet to remeasure, otherwise the tile
  // canvas keeps its old (small) dimensions and the bottom of the
  // fullscreen view stays blank. setTimeout(0) defers until after the
  // CSS transition has reflowed the parent.
  useEffect(() => {
    if (!mapRef.current) return;
    const t = setTimeout(() => {
      try { mapRef.current?.invalidateSize?.(); } catch { /* map unmounted */ }
    }, 0);
    return () => clearTimeout(t);
  }, [mapFullscreen]);

  // Floating "recenter to my location" handler. Runs the hook's GPS retry
  // and snaps the map view to the result on success. The hook owns the
  // permission-denied banner; this just nudges the camera.
  const retryGps = async () => {
    setSearchError(null);
    const next = await retryLocation();
    if (next && mapRef.current) {
      try {
        mapRef.current.setView([next.lat, next.lng], 14, { animate: true });
      } catch { /* underlying map not yet mounted */ }
    }
  };

  // Overpass access goes through our own Edge Function proxy
  // (supabase/functions/overpass-proxy). The browser no longer talks to
  // public Overpass mirrors directly. Why:
  //   • CORS — most mirrors don't send Access-Control-Allow-Origin, so
  //     the browser-usable pool was tiny and fragile.
  //   • CSP — every mirror had to be whitelisted in vercel.json's
  //     connect-src; a missing entry silently killed the fallback.
  //   • Wrong-region mirrors — a regional extract returns 200 + empty
  //     for Israel, masking real data.
  // The proxy fetches server-to-server (no CORS), races a wider mirror
  // pool, and returns the first NON-EMPTY result — so the client just
  // makes ONE call. Adding/auditing mirrors now lives entirely in the
  // Edge Function; nothing here or in vercel.json needs to change.
  const OVERPASS_PROXY_URL = `${supabaseUrl}/functions/v1/overpass-proxy`;

  // Stale-while-revalidate cache for Overpass results.
  //   Key: rounded lat/lng (1km grid) + radius + vessel flag
  //   TTL: 24h. garages don't appear/disappear often; users can pull-to-refresh
  //   Strategy: on hit, render cached results instantly + fetch in background
  // Bumped to v3 when we removed the expensive `[~"^name(:he)?$"~"."]`
  // regex from the Overpass query — the regex was pushing the merged
  // query past Overpass's 25s ceiling and every request came back with
  // `remark: timeout, elements: []`. The legacy `fetchFromServers`
  // treated that 200-OK as success and cached the empty array, so v2
  // users got "no results" for 24h until TTL expiry.
  //
  // v4 (2026-09-08): that same "cache the empty array" hole was still
  // open — the v3 comment claimed the cache was "populated only by
  // responses that actually contained data", but writeCache() ran
  // unconditionally, so a single empty payload still pinned "no
  // results" for 24h. The write is now guarded (see writeCache call
  // below) and the version bump evicts any v3 row already poisoned by
  // the `name~"פנצ"` timeout described in the query comment.
  const CACHE_VERSION = 'fg_v4';

  // Sweep stale v1/v2 cache rows once per mount. localStorage on iOS
  // WebView has a tight quota — if we only bumped the key prefix without
  // cleaning, every old payload would sit there until the user clears
  // app data. Single linear scan, runs only on this page.
  useEffect(() => {
    try {
      const stale = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('fg_v1:') || k.startsWith('fg_v2:') || k.startsWith('fg_v3:'))) stale.push(k);
      }
      stale.forEach(k => localStorage.removeItem(k));
    } catch { /* no-op: quota errors / private mode */ }
  }, []);
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  // Keyed on the CANONICAL query inputs (snapped centre, laddered radius),
  // not on what the user asked for. That makes one local entry serve every
  // radius on the same rung — dragging the slider between 1km and 4km is
  // then instant and offline — and keeps the local key aligned with the
  // server-side cache row, so the two layers agree on what "the same
  // question" means.
  const cacheKey = (qLat, qLng, qR, hasV) =>
    canonicalCacheKey(CACHE_VERSION, qLat, qLng, qR, hasV);
  const readCache = (key) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const { savedAt, data } = JSON.parse(raw);
      if (Date.now() - savedAt > CACHE_TTL_MS) return null;
      return data;
    } catch { return null; }
  };
  const writeCache = (key, data) => {
    try { localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data })); } catch {}
  };

  const fetchGarages = useCallback(async () => {
    if (!userLocation) return;
    // `lat`/`lng` are the user's TRUE position and are used only for
    // measuring distances. `qLat`/`qLng`/`qR` are the canonical, cache-
    // shareable question we actually put on the wire. See the
    // canonicalisation block above the component.
    const { lat, lng } = userLocation;
    const r = searchRadius;
    const qLat = snapToGrid(lat);
    const qLng = snapToGrid(lng);
    const qR = queryRadiusFor(r);
    const key = cacheKey(qLat, qLng, qR, hasVessel);

    // Clear previous error as soon as a new fetch starts
    setOverpassError(null);

    // Show cached results immediately if we have them (stale-while-revalidate).
    // The cache holds the full over-fetched set, so narrow it to the radius
    // this render is asking for.
    const cached = readCache(key);
    if (cached) {
      setGarages(narrowToRadius(cached, r, lat, lng));
      // don't block on spinner for revalidation
    } else {
      setFetching(true);
    }

    // Hoisted out of the try block so the catch + finally below can see
    // `signal` — JS block-scopes `const`/`let` per branch, and an earlier
    // version that declared the AbortController inside the try made
    // catch/finally reference an undefined identifier (ReferenceError if
    // the try throws after `signal` is destructured — and a silent lint
    // hole the rest of the time).
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    try {

      // Car query — design notes:
      //   * `nwr` (node+way+relation) catches large garages mapped as
      //     polygons that the old `node`-only filter missed.
      //   * `out center tags;` returns each entity's center point in
      //     `el.center.{lat,lon}` for ways/relations, alongside `el.lat`
      //     for nodes. The JS accessor below handles both.
      //   * `["name"]` filters at the OSM level — saves bandwidth and
      //     drops noise. Unnamed entries can't be displayed usefully
      //     anyway and were the cause of the duplicate-"מוסך" bug.
      //   * Removed `craft=mechanic` and `craft=tyre` (too broad — they
      //     cover industrial mechanics / tyre-makers, not vehicle service).
      //   * Added `service:vehicle:*` namespace (modern OSM convention
      //     for gas stations / dealerships that also do repair).
      // No Overpass-side name filter. The previous version applied a
      // regex `[~"^name(:he)?$"~"."]` to every union sub-query so that
      // Hebrew-only POIs (only `name:he`) would still match — but the
      // regex evaluation pushed the merged query past Overpass's 25s
      // runtime ceiling and the server returned `runtime error: Query
      // timed out` with zero results.
      //
      // We rely on JS-side filtering instead: `toRow` already drops
      // any entry whose `pickDisplayName(tags)` returns empty, so
      // unnamed rows never reach the UI. The extra ~10-50 unnamed
      // entries that come back per query are filtered in O(n) JS
      // and the response is fast.
      // v4.5.0 broadened the tire-shop coverage after users reported OSM
      // in Israel under-tags `shop=tyres`:
      //   • `craft=tyre` — re-introduced after an earlier removal.
      //     Internationally this also tags tyre manufacturers, but
      //     Israeli OSM uses it almost exclusively for "פנצריה" shops.
      //     classifyType() correctly maps `craft=tyre` → 'tire'.
      //   • `amenity=car_repair` — non-standard but common in Israeli
      //     contributor data (the canonical key is `shop=car_repair`).
      //
      // ⛔ REMOVED 2026-09-08 — `nwr["name"~"פנצ"](around:…)`. This one
      // clause was the cause of "מצא מוסך finds nothing", and it has to
      // stay removed. A value-regex on `name` is unindexed, so Overpass
      // must scan every named object in the radius; the other eight
      // clauses are key-indexed lookups. Measured against
      // overpass-api.de at Tel Aviv centre:
      //
      //   radius  without the clause   with it        the clause alone
      //   ------  ------------------   ------------   ----------------
      //    5 km   0.9-2.9 s / 29 els   26.7 s / 30    38 s / 1 el
      //   10 km       ~3 s / 88 els    115 s / 88          —
      //   25 km       3.5 s / 164      31 s / 173          —
      //
      // At 5 km the merged query lands at ~26 s against its own
      // `[timeout:25]` ceiling, so any load spike tips it over. Overpass
      // then answers 200 + `remark: runtime error: Query timed out` with
      // zero elements; overpass-proxy classifies that as a transient 504,
      // retries, fails again, and returns 502 all_mirrors_unavailable.
      // Verified live 2026-09-08: the deployed proxy returned 502 (three
      // aborted mirrors) for this exact query, and 200 + 29 results for
      // the same query minus this clause.
      //
      // And it bought nothing. The nine extra elements it contributed at
      // 25 km were: "ככר פנצ'ו" ×7 (a public square), a paragliding
      // launch pad, and one `shop=bicycle`. Zero real tire shops — and
      // all nine rendered to the user as "מוסך", because classifyType
      // falls through to 'garage' for anything it can't place.
      //
      // Hebrew-named tire shops are still classified correctly: the
      // /פנצ[רי]/ test inside classifyType() promotes any row that came
      // in through the indexed clauses, and that costs nothing because
      // it runs over rows we already have.
      const carQuery = `[out:json][timeout:25];(`
        + `nwr["shop"="car_repair"](around:${qR},${qLat},${qLng});`
        + `nwr["shop"="tyres"](around:${qR},${qLat},${qLng});`
        + `nwr["shop"="car_parts"](around:${qR},${qLat},${qLng});`
        + `nwr["craft"="tyre"](around:${qR},${qLat},${qLng});`
        + `nwr["amenity"="car_repair"](around:${qR},${qLat},${qLng});`
        + `nwr["service:vehicle:car_repair"="yes"](around:${qR},${qLat},${qLng});`
        + `nwr["service:vehicle:tyres"="yes"](around:${qR},${qLat},${qLng});`
        + `nwr["service:vehicle:body_repair"="yes"](around:${qR},${qLat},${qLng});`
        + `);out center tags;`;

      // Marine query (only if user has vessels). Same logic — drop the
      // server-side name regex; `toRow` filters unnamed entries in JS.
      const marineQuery = hasVessel
        ? `[out:json][timeout:25];(`
          + `nwr["leisure"="marina"](around:${qR},${qLat},${qLng});`
          + `nwr["shop"="boat"](around:${qR},${qLat},${qLng});`
          + `nwr["shop"="ship_chandler"](around:${qR},${qLat},${qLng});`
          + `nwr["craft"="boatbuilder"](around:${qR},${qLat},${qLng});`
          + `nwr["seamark:type"="harbour"](around:${qR},${qLat},${qLng});`
          + `nwr["shop"="fishing"](around:${qR},${qLat},${qLng});`
          + `);out center tags;`
        : null;

      // (AbortController is hoisted above the try block — see the comment
      // there. The destructured `signal` is what the fetch caller and the
      // catch/finally branches read; it cancels the in-flight proxy
      // request when the user changes location/radius.)

      // One call to our overpass-proxy Edge Function. The proxy does the
      // multi-mirror race server-side and returns the first NON-EMPTY
      // payload (or a valid empty one for genuinely empty areas), so the
      // client no longer races mirrors itself. We pass the abort signal
      // so a stale request is cancelled when a fresh fetch starts.
      //
      // Returns the parsed Overpass JSON on success, or null on any
      // failure (network, non-2xx, non-JSON, or the proxy's 502
      // all_mirrors_unavailable) so the caller renders the error state.
      // Per-attempt deadline. `signal` alone only fires when the user
      // changes location/radius or leaves the page — nothing bounded the
      // wait itself, so a hung edge request left `fetching` true forever
      // and the page sat on the skeleton with no error and no way out.
      // That is the "ספינר נצחי" failure mode the project bans outright.
      //
      // 30s, and deliberately NOT less. The proxy's own per-mirror ceiling
      // is 27s (MIRROR_TIMEOUT_MS), so any deadline below that aborts
      // requests the server was still going to answer. Measured end-to-end
      // through the deployed proxy on a cold miss: 4.5s / 9.7s / 14.6s — so
      // the 15s this was first written with would have cut the third one
      // off and sent a duplicate query into the two upstream slots this
      // whole change exists to protect. The deadline is here to rule out an
      // infinite spinner, not to enforce an SLA.
      const PROXY_TIMEOUT_MS = 30_000;

      // Returns { data } on success, or { failed: 'deadline' | 'transport' |
      // 'aborted' }. The caller needs to tell these apart: only a fast
      // transport failure is worth a second attempt.
      const callProxyOnce = async (q) => {
        // Own controller per attempt, chained to the outer one. A
        // superseded request must still die instantly on location/radius
        // change, while the deadline is ours alone. AbortSignal.any()
        // would say this in one line but isn't available on the older
        // Android WebViews the Capacitor build still has to run on.
        const attemptCtrl = new AbortController();
        const onOuterAbort = () => attemptCtrl.abort();
        if (signal.aborted) attemptCtrl.abort();
        else signal.addEventListener('abort', onOuterAbort, { once: true });
        // Local to this invocation, NOT shared: the car and marine queries
        // run concurrently through Promise.all, so a flag hoisted out of
        // this function would be mutated by two chains at once.
        let deadlineFired = false;
        const timer = setTimeout(
          () => { deadlineFired = true; attemptCtrl.abort(); },
          PROXY_TIMEOUT_MS,
        );
        try {
          const res = await fetch(OVERPASS_PROXY_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              // --no-verify-jwt on the function, but the Supabase gateway
              // still requires an apikey/Authorization header to route.
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${supabaseAnonKey}`,
            },
            body: JSON.stringify({ query: q }),
            signal: attemptCtrl.signal,
          });
          if (!res.ok) {
            // 502 all_mirrors_unavailable lands here too — treat as no data.
            console.warn(`overpass-proxy: HTTP ${res.status}`);
            return { failed: 'transport' };
          }
          const ct = res.headers.get('content-type') || '';
          if (!ct.includes('json')) return { failed: 'transport' };
          return { data: await res.json() };
        } catch (err) {
          // A user abort (location/radius change, unmount) and our own
          // deadline both surface as AbortError on WebViews that ignore
          // abort(reason), so the outer signal and the local flag are the
          // only reliable way to tell the three cases apart.
          if (signal.aborted) return { failed: 'aborted' };
          console.warn('overpass-proxy fetch failed:', err?.message);
          return { failed: deadlineFired ? 'deadline' : 'transport' };
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', onOuterAbort);
        }
      };

      // The proxy already retries transient upstream 504s once, but a
      // Supabase gateway hiccup fails before any of that server-side logic
      // runs. One client retry (~700ms apart) covers that residual case.
      //
      // It retries ONLY a fast transport failure. Retrying our own 30s
      // deadline would make the user wait 60s for the same error and would
      // put a second query into the two upstream slots — so a deadline is
      // terminal. A user abort is terminal too: a fresh fetch is already
      // queued behind it.
      const fetchFromServers = async (q) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const out = await callProxyOnce(q);
          // Real data, or a valid empty result, both count as an answer.
          if (out.data) return out.data;
          if (out.failed !== 'transport') return null;
          if (signal.aborted) return null;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
        }
        return null;
      };

      // One direct call to Overpass from the device. Same query, same
      // shape of answer, no proxy and therefore no shared cache.
      //
      // Note there is no User-Agent header here and that is deliberate:
      // it is a forbidden header in fetch, and the browser/WebView already
      // sends a descriptive one. Overpass answers 406 without one, which
      // is exactly what a bare script hits and a real client does not.
      const callDirectOnce = async (q) => {
        const ctrl = new AbortController();
        const onOuterAbort = () => ctrl.abort();
        if (signal.aborted) return null;
        signal.addEventListener('abort', onOuterAbort, { once: true });
        const timer = setTimeout(() => ctrl.abort(), 25_000);
        try {
          const res = await fetch(OVERPASS_DIRECT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `data=${encodeURIComponent(q)}`,
            signal: ctrl.signal,
          });
          if (!res.ok) return null;
          const data = await res.json();
          // Overpass answers 200 + a remark for a server-side timeout, with
          // zero elements. Treating that as an answer would render "no
          // garages" over a failure, which is the bug this whole page has
          // already been burned by once.
          if (data && typeof data.remark === 'string' && /timed out|runtime error/i.test(data.remark)) return null;
          return data;
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', onOuterAbort);
        }
      };

      // Resolve with the first truthy result, or null once every input has
      // resolved falsy. Promise.race cannot express this: a null would win
      // the race and discard a slower real answer.
      const firstAnswer = (promises) => new Promise((resolve) => {
        let outstanding = promises.length;
        let done = false;
        for (const p of promises) {
          p.then((v) => {
            if (done) return;
            if (v) { done = true; resolve(v); return; }
            if (--outstanding === 0) resolve(null);
          }).catch(() => {
            if (done) return;
            if (--outstanding === 0) resolve(null);
          });
        }
      });

      // Hedged fetch: the proxy starts alone and keeps its head start, so a
      // cache hit still wins and the shared cache keeps earning its keep.
      // Only if it has not answered within HEDGE_AFTER_MS does the device
      // also ask Overpass itself, and the first real answer wins.
      //
      // This is not a retry. Both requests run to completion; the loser is
      // simply ignored. The cost is one extra upstream call on a slow path,
      // against a page that currently returns nothing at all after 27s.
      const fetchHedged = (q) => {
        const viaProxy = fetchFromServers(q);
        const viaDevice = new Promise((resolve) => {
          const t = setTimeout(() => resolve(callDirectOnce(q)), HEDGE_AFTER_MS);
          signal.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
        });
        return firstAnswer([viaProxy, viaDevice]);
      };

      // Fetch car + marine in parallel
      const [carData, marineData] = await Promise.all([
        fetchHedged(carQuery),
        marineQuery ? fetchHedged(marineQuery) : Promise.resolve(null),
      ]);

      // If the request was aborted (user changed location/radius), bail
      // silently — a fresh fetchGarages is already in flight.
      if (signal.aborted) return;

      if (!carData) {
        console.warn('Overpass API temporarily unavailable');
        setOverpassError('שרת החיפוש לא הגיב. נסה שוב בעוד כמה שניות.');
        setFetching(false);
        return;
      }

      // Clear any previous error on success
      setOverpassError(null);

      // Skip entries that look closed/abandoned. OSM uses lifecycle
      // prefixes (`disused:shop=car_repair`) on the *key* side; if any
      // such key is present the place isn't actively operating.
      const isLive = (tags) => {
        if (!tags) return false;
        const dead = ['disused:', 'abandoned:', 'was:', 'closed:'];
        for (const k of Object.keys(tags)) {
          if (dead.some(p => k.startsWith(p))) return false;
        }
        return true;
      };

      // `el.center.{lat,lon}` is provided by `out center;` for ways and
      // relations; nodes still have top-level `el.lat / el.lon`. We try
      // node first to keep the fast path fast.
      const coordsOf = (el) => ({
        lat: el.lat ?? el.center?.lat ?? null,
        lon: el.lon ?? el.center?.lon ?? null,
      });

      const toRow = (el, isMarine) => {
        const { lat: eLat, lon: eLon } = coordsOf(el);
        if (eLat == null || eLon == null) return null;
        if (!isLive(el.tags)) return null;
        const displayName = pickDisplayName(el.tags);
        // Hard requirement: drop entries with no usable name. The old
        // fallback to the type label ("מוסך") produced rows of identical
        // names and was the user-visible shape of this bug.
        if (!displayName) return null;
        const typeKey = classifyType(el.tags, isMarine);
        return {
          id: `${el.type || 'n'}-${el.id}`,
          name: displayName,
          lat: eLat, lon: eLon,
          distance: haversineDistance(lat, lng, eLat, eLon),
          address: [el.tags?.['addr:street'], el.tags?.['addr:housenumber'], el.tags?.['addr:city']].filter(Boolean).join(' ') || '',
          phone: el.tags?.phone || el.tags?.['contact:phone'] || '',
          typeKey,
          openingHours: el.tags?.opening_hours || '',
        };
      };

      // Process car results
      const carResults = (carData.elements || [])
        .map(el => toRow(el, false))
        .filter(Boolean);

      // Process marine results
      const marineResults = marineData
        ? (marineData.elements || []).map(el => toRow(el, true)).filter(Boolean)
        : [];

      // Merge, deduplicate by id, sort
      const seenIds = new Set();
      const results = [...carResults, ...marineResults].filter(r => {
        if (seenIds.has(r.id)) return false;
        seenIds.add(r.id);
        return true;
      });
      // Cache the FULL over-fetched set (everything inside qR), then narrow
      // for display. Storing the narrowed set instead would defeat the
      // radius ladder: the next radius on the same rung would read a cache
      // entry that had already been trimmed to a smaller circle.
      //
      // Never cache an empty result. A single empty payload — a mirror that
      // soft-timed out, or the proxy's valid-but-empty fallback from a
      // regional extract — would otherwise pin "לא נמצאו תוצאות" for the
      // full 24h TTL on this grid cell. An empty answer is exactly the case
      // we want to re-ask on next mount. The server-side cache enforces the
      // same rule as a CHECK constraint.
      if (results.length > 0) writeCache(key, results);
      setGarages(narrowToRadius(results, r, lat, lng));
    } catch (err) {
      // Aborted requests are expected — don't show an error
      if (err?.name === 'AbortError' || signal.aborted) return;
      console.error('Overpass fetch error:', err);
      setOverpassError('שגיאה בחיפוש מוסכים. נסה שוב.');
      if (!cached) setGarages([]); // only wipe if we had nothing to show
    }
    finally {
      // Only clear fetching if this request wasn't superseded by a newer one
      if (!signal.aborted) setFetching(false);
    }
  }, [userLocation, searchRadius, hasVessel]);

  // Debounce fetch to avoid multiple rapid calls. Clear any previous
  // error when deps change — the new fetch will either succeed or set
  // its own error. Also abort in-flight requests on unmount.
  useEffect(() => {
    setOverpassError(null);
    const timer = setTimeout(() => fetchGarages(), 300);
    return () => {
      clearTimeout(timer);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchGarages]);

  // City search
  const searchByCity = async (q) => {
    if (!q.trim()) return;
    setSearchingCity(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q + ' ישראל')}&format=json&limit=1&countrycodes=il`, { headers: { 'Accept-Language': 'he' } });
      const data = await res.json();
      if (data.length > 0) {
        setSearchError(null);
        setUserLocation({ lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) });
      } else {
        setSearchError('לא נמצאה כתובת.');
      }
    } catch { setSearchError('שגיאה בחיפוש.'); }
    finally { setSearchingCity(false); }
  };

  const scrollToCard = (id) => { const el = document.getElementById(`garage-card-${id}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  // Annotate each garage with an `authStatus` field via the loaded
  // matcher. Marine types are excluded from the registry concept —
  // marinas / boat repairs aren't in the road-vehicle ministry's
  // dataset, so we mark them 'unknown' and hide them from the
  // authorized/unauthorized filter when active.
  const isCarType = (k) => Object.prototype.hasOwnProperty.call(TYPE_CONFIG, k);
  const annotatedGarages = authMatcher
    ? garages.map(g => ({
        ...g,
        authStatus: isCarType(g.typeKey) ? authMatcher.match(g).status : 'unknown',
      }))
    : garages.map(g => ({ ...g, authStatus: null }));

  // Filtered & sorted garages
  const displayGarages = annotatedGarages
    .filter(g => filterType === 'all' || g.typeKey === filterType)
    .filter(g => !nameQuery.trim() || g.name.includes(nameQuery.trim()))
    // Authorized filter — only applied when the matcher has loaded.
    // Marine / unknown rows are hidden from both authorized and
    // unauthorized views (we don't have signal to claim either).
    .filter(g => {
      if (authFilter === 'all' || !authMatcher) return true;
      if (authFilter === 'authorized')   return g.authStatus === 'authorized';
      if (authFilter === 'unauthorized') return g.authStatus === 'unauthorized';
      return true;
    })
    .sort((a, b) => sortBy === 'name' ? a.name.localeCompare(b.name, 'he') : a.distance - b.distance);

  // Type counts
  const typeCounts = { all: garages.length };
  garages.forEach(g => { typeCounts[g.typeKey] = (typeCounts[g.typeKey] || 0) + 1; });

  // Authorization counts — driven off `annotatedGarages` so the chip
  // numbers reflect the active type+name filters but ignore the
  // current authFilter (the user expects "מורשה (12)" to keep showing
  // 12 while they're already on that filter, not "12/12").
  const authCounts = annotatedGarages
    .filter(g => filterType === 'all' || g.typeKey === filterType)
    .filter(g => !nameQuery.trim() || g.name.includes(nameQuery.trim()))
    .reduce((acc, g) => {
      acc.all++;
      if (g.authStatus === 'authorized')   acc.authorized++;
      else if (g.authStatus === 'unauthorized') acc.unauthorized++;
      return acc;
    }, { all: 0, authorized: 0, unauthorized: 0 });

  //  Loading
  if (loading) {
    return (
      <div className="-mx-4 -mt-4 min-h-[85vh] flex flex-col items-center justify-center gap-5 relative overflow-hidden pb-24" dir="rtl">
        <div className="absolute inset-0" style={{ background: C.grad }} />
        <div className="absolute -top-20 -right-20 w-64 h-64 rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }} />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <div className="w-20 h-20 rounded-3xl flex items-center justify-center"
            style={{ background: 'rgba(255,255,255,0.15)' }}>
            <Loader2 className="w-10 h-10 animate-spin text-white" />
          </div>
          <p className="text-lg font-bold text-white">מאתר את המיקום שלך...</p>
          <p className="text-sm" style={{ color: 'rgba(255,255,255,0.6)' }}>אנא אשר גישה למיקום</p>
        </div>
      </div>
    );
  }

  // Error screen removed. we always fallback to Tel Aviv, so main view always shows

  // Map zoom derived from radius. Continuous formula instead of the
  // 3-step ladder (which left the circle either cropped or tiny for
  // most radius values). Each doubling of radius lowers zoom by 1 —
  // 17 - log2(radius/250) clamped to [10, 16].
  //
  //   1 km   → zoom 15  (circle fills ~half the viewport)
  //   2.5 km → zoom 14
  //   5 km   → zoom 13  (default)
  //  10 km   → zoom 12
  //  25 km   → zoom 10  (circle fits comfortably, neighbouring areas visible)
  const mapZoom = Math.max(10, Math.min(16,
    Math.round(17 - Math.log2(Math.max(searchRadius, 250) / 250))
  ));

  // Marker objects fed to MapCore. Each carries the original garage row
  // attached as `garage` so renderTooltip / renderPopup can read it directly.
  // shape='teardrop' is the iOS/Waze/Google Maps convention — a colored
  // circle sitting on a downward triangle tip, anchored at the lat/lng so
  // it visually rests on the spot rather than floating over it. The
  // route + fleet maps keep the default 'circle' shape because their
  // markers ARE the stop, not pins pointing AT one.
  const mapMarkers = displayGarages.map(g => {
    const tc = ALL_TYPE_CONFIG[g.typeKey] || TYPE_CONFIG.garage;
    return {
      id: g.id,
      lat: g.lat,
      lng: g.lon,
      color: tc.color,
      iconSvg: tc.svg,
      shape: 'teardrop',
      garage: g,
    };
  });

  //  Main view
  return (
    <div className="-mx-4 -mt-4" style={{ maxWidth: '100vw', overflowX: 'hidden' }} dir="rtl">
      {/* Hero header */}
      <div className="px-4 pt-4 pb-3 relative" style={{ background: C.grad }}>
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-16 -left-16 w-48 h-48 rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }} />
          <div className="absolute -bottom-8 -right-8 w-32 h-32 rounded-full" style={{ background: `${C.yellow}15` }} />
        </div>
        <div className="relative z-10">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }}>
              <MapPin className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-white truncate">{hasVessel ? 'מצא מוסך / מרינה' : 'מצא מוסך קרוב'}</h1>
              <p className="text-[10px] font-medium truncate" style={{ color: 'rgba(255,255,255,0.65)' }}>
                {hasVessel ? 'מוסכים, חלפים, מרינות ושירותי שייט' : 'מוסכים, מכונאים וחנויות חלפים'}
              </p>
            </div>
          </div>

          {/* Location-denied banner. Shown when the OS permission was
              refused so the user knows why the map is parked on Tel Aviv.
              The user can retry GPS via the floating "recenter to my
              location" button on the map (LocateFixed icon, bottom-left)
              or pick a city from the search/chips below. */}
          {locationDenied && (
            <div className="mb-2 rounded-lg px-3 py-2 flex items-start gap-2"
              style={{ background: 'rgba(255,191,0,0.15)', border: '1px solid rgba(255,191,0,0.3)' }}>
              <MapPinOff className="w-4 h-4 shrink-0 mt-0.5" style={{ color: C.yellow }} />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold text-white">הרשאת מיקום חסרה</p>
                <p className="text-[10px] leading-tight" style={{ color: 'rgba(255,255,255,0.75)' }}>
                  אנחנו מציגים את תל אביב כברירת מחדל. אשר גישה למיקום בהגדרות או חפש עיר אחרת למטה.
                </p>
              </div>
            </div>
          )}

          {/* City search — the "מיקום" GPS-retry button used to live here
              too, but the floating LocateFixed button on the map already
              covers that action, so we removed the redundant copy. */}
          <div className="flex gap-1.5 mb-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/50" />
              <input
                value={cityQuery}
                onChange={e => setCityQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') searchByCity(cityQuery); }}
                placeholder="חפש עיר..."
                dir="rtl"
                className="w-full h-9 pr-8 pl-2 rounded-lg text-[12px] font-medium outline-none placeholder:text-white/40"
                style={{ background: 'rgba(255,255,255,0.15)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }}
              />
            </div>
            <button onClick={() => searchByCity(cityQuery)} disabled={searchingCity || !cityQuery.trim()}
              className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 disabled:opacity-50 transition-all active:scale-[0.95]"
              style={{ background: C.yellow, color: C.primaryDark }}>
              {searchingCity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Quick city chips */}
          <div className="flex gap-1 overflow-x-auto scrollbar-hide mb-2 -mx-0.5 px-0.5">
            {QUICK_CITIES.map(city => (
              <button key={city.name}
                onClick={() => { setCityQuery(''); setUserLocation({ lat: city.lat, lng: city.lng }); }}
                className="px-2.5 py-1 rounded-md text-[10px] font-bold shrink-0 transition-all active:scale-[0.95]"
                style={{ background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.85)' }}>
                {city.name}
              </button>
            ))}
          </div>
          {locError && <p className="text-[10px] font-medium text-amber-300 mb-1">{locError}</p>}

          {/* Radius slider + Sort */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[10px] text-white/60">רדיוס:</span>
                <span className="text-[11px] font-bold text-white">{(searchRadius / 1000).toFixed(0)} ק"מ</span>
              </div>
              <input
                type="range" min={RADIUS_MIN} max={RADIUS_MAX} step={RADIUS_STEP} value={searchRadius}
                onChange={e => setSearchRadius(Number(e.target.value))}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to left, ${C.yellow} ${((searchRadius - RADIUS_MIN) / (RADIUS_MAX - RADIUS_MIN)) * 100}%, rgba(255,255,255,0.2) ${((searchRadius - RADIUS_MIN) / (RADIUS_MAX - RADIUS_MIN)) * 100}%)`,
                  accentColor: C.yellow,
                }}
              />
            </div>
            <button onClick={() => setSortBy(s => s === 'distance' ? 'name' : 'distance')}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold shrink-0"
              style={{ background: 'rgba(255,255,255,0.15)', color: '#fff' }}>
              <ArrowUpDown className="w-3 h-3" />
              {sortBy === 'distance' ? 'מרחק' : 'שם'}
            </button>
          </div>
          {fetching && <Loader2 className="w-4 h-4 animate-spin text-white/70 mt-1" />}
          {/* Overpass API error banner — shown when both servers failed.
              The banner includes a retry button so the user can re-trigger
              instead of silently seeing "no results". */}
          {overpassError && !fetching && (
            <div className="mt-2 rounded-lg px-3 py-2 flex items-start gap-2"
              style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)' }}>
              <MapPinOff className="w-4 h-4 shrink-0 mt-0.5" style={{ color: '#FCA5A5' }} />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold text-white">{overpassError}</p>
              </div>
              <button
                onClick={() => { setOverpassError(null); fetchGarages(); }}
                className="shrink-0 px-2.5 py-1 rounded-md text-[10px] font-bold transition-all active:scale-[0.95]"
                style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>
                נסה שוב
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Type filter pills */}
      <div className="px-3 -mt-1 mb-2 relative z-10">
        <div className="flex gap-1.5 overflow-x-auto py-2 scrollbar-hide">
          {[
            { key: 'all', label: 'הכל', color: C.primary, bg: C.light },
            ...Object.entries(TYPE_CONFIG).map(([key, val]) => ({ key, label: val.label, color: val.color, bg: val.bg })),
            ...(hasVessel ? Object.entries(MARINE_TYPE_CONFIG).map(([key, val]) => ({ key, label: val.label, color: val.color, bg: val.bg })) : []),
          ].map(f => (
            <button key={f.key} onClick={() => setFilterType(f.key)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 transition-all"
              style={{
                background: filterType === f.key ? f.color : f.bg,
                color: filterType === f.key ? '#fff' : f.color,
                border: `1.5px solid ${filterType === f.key ? f.color : f.color + '40'}`,
                boxShadow: filterType === f.key ? `0 2px 8px ${f.color}40` : 'none',
              }}>
              {f.label}
              {typeCounts[f.key] > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold"
                  style={{ background: filterType === f.key ? 'rgba(255,255,255,0.3)' : f.color + '20', color: filterType === f.key ? '#fff' : f.color }}>
                  {typeCounts[f.key]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Authorization sub-filter — visible ONLY when the user has
          drilled into "מוסך". This visual scoping is the strongest UX
          signal that the registry concept applies to garages and not to
          tire shops / parts stores / mechanics / marine. The container
          looks like an indented Card under the type pill: soft mint
          background, shield icon + label header, and three pills below.
          The "מורשה / לא ברישום" naming avoids the harsher "לא מורשה"
          which can read as "forbidden". */}
      {authMatcher?.loaded && filterType === 'garage' && (
        <div className="px-3 mb-2">
          <div
            className="rounded-xl p-2.5"
            style={{
              background: C.successSubtle,
              border: `1px solid ${C.successLighter}`,
            }}
          >
            {/* Header — shield icon + scope label + freshness caption.
                Anchors the section as "this is the official ministry
                registry filter". */}
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: C.successDark }} />
                <span className="text-[11px] font-bold truncate" style={{ color: C.successDark }}>
                  רישוי במשרד התחבורה
                </span>
              </div>
              <span
                className="text-[9px] font-medium shrink-0 px-1.5 py-0.5 rounded-full"
                style={{ background: 'rgba(6,95,70,0.08)', color: C.successDark }}
              >
                מתעדכן יומית
              </span>
            </div>

            {/* Pills row */}
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide">
              {[
                {
                  key: 'all', label: 'הכל',
                  count: authCounts.all,
                  activeBg: '#0F2A1C', activeFg: '#FFFFFF',
                  idleBg: '#FFFFFF',   idleFg: C.textAlt,  idleBorder: C.successLighter,
                },
                {
                  key: 'authorized', label: 'מורשה',
                  count: authCounts.authorized,
                  // Emerald gradient — same family as the rest of the app.
                  activeBg: `linear-gradient(135deg, ${C.successDark} 0%, ${C.successBright} 80%, ${C.successMid} 100%)`,
                  activeFg: '#FFFFFF',
                  idleBg: '#FFFFFF', idleFg: C.successDark, idleBorder: C.successLighter,
                },
                {
                  key: 'unauthorized', label: 'לא ברישום',
                  count: authCounts.unauthorized,
                  activeBg: C.errorDark, activeFg: '#FFFFFF',
                  idleBg: '#FFFFFF',  idleFg: C.errorDark, idleBorder: C.errorBorder,
                },
              ].map(p => {
                const active = authFilter === p.key;
                return (
                  <button key={p.key} type="button"
                    onClick={() => setAuthFilter(p.key)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 transition-all border flex items-center gap-1.5"
                    style={{
                      background: active ? p.activeBg : p.idleBg,
                      color:      active ? p.activeFg : p.idleFg,
                      borderColor: active ? 'transparent' : p.idleBorder,
                      boxShadow: active ? '0 4px 12px rgba(15,40,28,0.18)' : 'none',
                    }}
                  >
                    {p.label}
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums"
                      style={{
                        background: active ? 'rgba(255,255,255,0.25)' : 'rgba(15,40,28,0.06)',
                        color:      active ? p.activeFg               : p.idleFg,
                      }}
                      dir="ltr"
                    >
                      {p.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Name search */}
      <div className="px-3 mb-2">
        <div className="relative">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: C.muted }} />
          <input
            value={nameQuery}
            onChange={e => setNameQuery(e.target.value)}
            placeholder="חפש מוסך לפי שם..."
            dir="rtl"
            className="w-full h-10 pr-9 pl-8 rounded-xl text-[13px] font-medium outline-none transition-all"
            style={{ background: '#fff', border: `1.5px solid ${C.border}`, color: C.text }}
            onFocus={e => e.target.style.borderColor = C.primary}
            onBlur={e => e.target.style.borderColor = C.border}
          />
          {nameQuery && (
            <button onClick={() => setNameQuery('')}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center"
              style={{ background: C.border, color: C.muted }}>
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Map. Wrapper switches between embedded (35vh inline) and
          fullscreen (fixed inset-0) based on mapFullscreen state.
          When fullscreen the map covers the whole viewport with a
          close button overlay; the surrounding chrome (header, list,
          bottom nav) is hidden behind it via z-index. */}
      <div
        // z-[9999] (was z-[60]): the app's top bar uses higher
        // z-index than 60, so a "fullscreen" overlay at z-60 was
        // sitting BELOW the bar and the user could not reach the
        // close button at the top of the overlay (it rendered, but
        // got visually covered by the top bar). Bumping above every
        // chrome layer ensures the overlay is genuinely fullscreen.
        className={mapFullscreen ? 'fixed inset-0 z-[9999] bg-white flex flex-col' : 'px-3'}
      >
        <MapCore
          markers={mapMarkers}
          center={userLocation ? [userLocation.lat, userLocation.lng] : null}
          zoom={mapZoom}
          userLocation={userLocation}
          showUserLocation={true}
          showCircle={true}
          circleColor={C.primary}
          circleRadius={searchRadius}
          mapRef={mapRef}
          // Tapping a marker now opens the on-map popup (handled by
          // MapCore's renderPopup) and highlights the matching list
          // card via setSelectedGarage. The previous scrollToCard call
          // forced an immediate page-scroll to the card list, which
          // hid the map and made the popup invisible — user reported
          // "it goes straight to the table, should stay on map". The
          // user can still tap "view in list" or scroll down manually
          // when they want the full card.
          onMarkerClick={(m) => { setSelectedGarage(m.id); }}
          tooltipClassName="garage-tooltip"
          // Fullscreen: let the flex parent decide the height (`100%`)
          // instead of `100vh`, which on Capacitor iOS is buggy —
          // doesn't account for the status bar / home indicator and
          // so renders as ~half-viewport. Embed mode keeps the
          // existing 35vh / 200..350 clamp range.
          fullscreen={mapFullscreen}
          className={mapFullscreen ? 'flex-1' : ''}
          mapHeight={mapFullscreen ? '100%' : '35vh'}
          mapMinHeight={mapFullscreen ? '100%' : '200px'}
          mapMaxHeight={mapFullscreen ? 'none' : '350px'}
          renderTooltip={(m) => {
            const g = m.garage;
            const tc = ALL_TYPE_CONFIG[g.typeKey] || TYPE_CONFIG.garage;
            return (
              <div dir="rtl" style={{ minWidth: 160, fontFamily: 'inherit' }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: tc.color, marginBottom: 2 }}>{g.name}</div>
                <div style={{ fontSize: 11, color: '#666' }}>{TYPE_DESC[g.typeKey] || tc.label}</div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{g.distance.toFixed(1)} ק"מ ממך</div>
              </div>
            );
          }}
          renderPopup={(m) => {
            const g = m.garage;
            const tc = ALL_TYPE_CONFIG[g.typeKey] || TYPE_CONFIG.garage;
            // Ultra-compact popup — third iteration. Two more passes
            // didn't make it small enough; user feedback was "even
            // smaller". Dropped the address row entirely (the full
            // address lives on the result card outside the map),
            // dropped text labels from the nav buttons (kept just
            // the brand marks since users recognise the Waze + Maps
            // icons), tightened min-w to 120px. The popup is now a
            // "peek tag" — name + distance + two action icons.
            // Anyone needing more detail taps the card in the list.
            return (
              <div dir="rtl" className="min-w-[120px] max-w-[160px]">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: tc.color }} />
                  <p className="font-bold text-[12px] leading-tight truncate">{g.name}</p>
                </div>
                <p className="text-[10px] text-gray-500 mb-1.5 leading-tight">
                  {tc.label} · <span dir="ltr" className="inline-block" style={{ fontVariantNumeric: 'tabular-nums' }}>{g.distance.toFixed(1)}</span> ק&quot;מ
                </p>
                <NavButtonsCompact lat={g.lat} lon={g.lon} />
              </div>
            );
          }}
        >
          {/* Floating radius pill + inline slider panel.
              Rendered ONLY in fullscreen mode — in embed mode the
              user already has the radius slider in the hero header
              above the map, so a floating pill would be a redundant
              second control fighting for the same job. In
              fullscreen, the hero header is hidden by the overlay,
              so the pill becomes the user's only path to change
              radius without exiting. Tap toggles the panel directly
              below with a live slider. Chevron rotates 180° to
              signal open/closed state. */}
          {mapFullscreen && (
          <div
            className="absolute left-1/2 -translate-x-1/2"
            style={{
              top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
              zIndex: 400,
            }}
          >
            <button
              onClick={() => setRadiusPanelOpen(v => !v)}
              aria-label={`רדיוס חיפוש: ${(searchRadius / 1000).toFixed(0)} קילומטר. ${radiusPanelOpen ? 'סגור' : 'פתח'} שינוי רדיוס`}
              aria-expanded={radiusPanelOpen}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full transition-all active:scale-[0.97] hover:opacity-95"
              style={{
                background: 'rgba(255,255,255,0.96)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                border: '1px solid rgba(255,255,255,0.7)',
                boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
              }}
            >
              <MapPin className="w-3.5 h-3.5" style={{ color: C.primary }} />
              <span className="text-[13px] font-bold" style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>
                {(searchRadius / 1000).toFixed(0)} ק&quot;מ
              </span>
              <ChevronUp
                className="w-3.5 h-3.5 transition-transform"
                style={{
                  color: C.gray400,
                  transform: radiusPanelOpen ? 'rotate(0deg)' : 'rotate(180deg)',
                }}
              />
            </button>

            {radiusPanelOpen && (
              <div
                className="mt-2 rounded-2xl p-3.5"
                style={{
                  background: 'rgba(255,255,255,0.98)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  border: '1px solid rgba(255,255,255,0.7)',
                  boxShadow: '0 12px 28px rgba(0,0,0,0.18)',
                  minWidth: 240,
                }}
                dir="rtl"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold" style={{ color: '#5A6B5D' }}>רדיוס חיפוש</span>
                  <span className="text-[14px] font-bold" style={{ color: C.primary, fontVariantNumeric: 'tabular-nums' }}>
                    {(searchRadius / 1000).toFixed(0)} ק&quot;מ
                  </span>
                </div>
                <input
                  type="range"
                  min={RADIUS_MIN}
                  max={RADIUS_MAX}
                  step={RADIUS_STEP}
                  value={searchRadius}
                  onChange={e => setSearchRadius(Number(e.target.value))}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                  style={{
                    background: `linear-gradient(to left, ${C.primary} ${((searchRadius - RADIUS_MIN) / (RADIUS_MAX - RADIUS_MIN)) * 100}%, ${C.gray200} ${((searchRadius - RADIUS_MIN) / (RADIUS_MAX - RADIUS_MIN)) * 100}%)`,
                    accentColor: C.primary,
                  }}
                  aria-label="גרור לשינוי רדיוס חיפוש"
                />
                <div className="flex items-center justify-between mt-1.5">
                  <span className="text-[10px]" style={{ color: C.gray400, fontVariantNumeric: 'tabular-nums' }}>{RADIUS_MIN / 1000} ק&quot;מ</span>
                  <span className="text-[10px]" style={{ color: C.gray400, fontVariantNumeric: 'tabular-nums' }}>{RADIUS_MAX / 1000} ק&quot;מ</span>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Floating "recenter to my location" button. bottom-left of map
              in RTL feels natural for left-hand thumbs. Lives inside MapCore
              as an overlay child so it sits over the Leaflet canvas. */}
          {userLocation && (
            <button
              onClick={retryGps}
              aria-label="חזרה למיקום שלי"
              title="חזרה למיקום שלי"
              className="absolute bottom-3 left-3 w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-95"
              style={{
                background: '#fff',
                border: `1.5px solid ${C.border}`,
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                zIndex: 400,
                color: C.primary,
              }}>
              <LocateFixed className="w-5 h-5" />
            </button>
          )}

          {/* Fullscreen toggle. Two completely different visual
              treatments:

              EMBED mode  → small white circle bottom-right with
              just the maximize icon, blends with the recenter
              button on the opposite side. The fullscreen action
              isn't urgent.

              FULLSCREEN mode → RED pill with X icon + "סגור"
              label, top-right of the viewport. Users explicitly
              reported "can't find the close affordance after the
              map enlarged" — making it a single ambiguous icon was
              the bug. Red bg + visible word ("סגור") + larger
              hit area (56px tall) puts the escape route in the
              first place the eye scans. Clears iPhone notch via
              env(safe-area-inset-top). Sits far enough from the
              centered radius pill not to compete for attention. */}
          <button
            onClick={() => setMapFullscreen(v => !v)}
            aria-label={mapFullscreen ? 'סגור מסך מלא' : 'מסך מלא'}
            title={mapFullscreen ? 'סגור מסך מלא' : 'מסך מלא'}
            className={`absolute flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
              mapFullscreen
                ? 'right-4 h-12 px-4 rounded-full font-bold text-[14px]'
                : 'bottom-3 right-3 w-10 h-10 rounded-full'
            }`}
            style={{
              background: mapFullscreen ? C.error : '#fff',
              border: mapFullscreen ? '2px solid rgba(255,255,255,0.95)' : `1.5px solid ${C.border}`,
              boxShadow: mapFullscreen
                ? '0 8px 24px rgba(220,38,38,0.5)'
                : '0 4px 12px rgba(0,0,0,0.15)',
              zIndex: 400,
              color: mapFullscreen ? '#fff' : C.primary,
              top: mapFullscreen ? 'calc(env(safe-area-inset-top, 0px) + 12px)' : undefined,
            }}>
            {mapFullscreen ? (
              <>
                <XIcon className="w-5 h-5" strokeWidth={2.5} />
                <span>סגור</span>
              </>
            ) : (
              <Maximize2 className="w-5 h-5" />
            )}
          </button>
        </MapCore>
      </div>

      {/* Results header */}
      <div className="px-3 mt-3">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-bold" style={{ color: C.text }}>
            {fetching ? 'מחפש...' : displayGarages.length > 0 ? `נמצאו ${displayGarages.length} תוצאות` : overpassError ? 'שגיאה בחיפוש' : 'לא נמצאו תוצאות'}
          </p>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{ background: C.light, color: C.primary }}>
            {sortBy === 'distance' ? 'לפי מרחק' : 'לפי שם'}
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="px-3 mt-1.5">
        <div className="flex gap-2.5 flex-wrap">
          {Object.entries(TYPE_CONFIG).map(([key, val]) => (
            <div key={key} className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: val.color }} />
              <span className="text-[11px] font-medium" style={{ color: val.color }}>{val.label}</span>
            </div>
          ))}
          {hasVessel && Object.entries(MARINE_TYPE_CONFIG).map(([key, val]) => (
            <div key={key} className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: val.color }} />
              <span className="text-[11px] font-medium" style={{ color: val.color }}>{val.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Garage cards */}
      <div className="px-3 mt-2 pb-28">
        <div className="space-y-2.5">
          {/* Initial fetch skeleton. Overpass API can take 5-10s */}
          {fetching && displayGarages.length === 0 && (
            <div className="space-y-2.5" aria-live="polite" aria-busy="true">
              <div className="text-center py-4 px-4 rounded-2xl" style={{ background: C.yellowSoft, border: `1.5px solid ${C.warnBorder}` }}>
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1.5" style={{ color: C.warn }} />
                <p className="text-xs font-bold" style={{ color: C.warnDark }}>מחפש מוסכים באזור...</p>
                <p className="text-[10px] mt-1" style={{ color: C.warnMid }}>החיפוש הראשוני עשוי לקחת מספר שניות</p>
              </div>
              {[0,1,2,3].map(i => (
                <div key={i} className="rounded-2xl p-3 flex items-center gap-3 animate-pulse" style={{ background: '#fff', border: `1px solid ${C.gray200}` }}>
                  <div className="w-10 h-10 rounded-xl bg-gray-200" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 rounded bg-gray-200" style={{ width: '60%' }} />
                    <div className="h-2.5 rounded bg-gray-100" style={{ width: '40%' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {!fetching && displayGarages.length === 0 && (
            <div className="text-center py-10 px-4 rounded-2xl border" style={{ background: C.light, borderColor: C.border }}>
              <div className="w-14 h-14 rounded-2xl mx-auto mb-3 flex items-center justify-center" style={{ background: '#fff' }}>
                {overpassError
                  ? <MapPinOff className="w-7 h-7" style={{ color: '#EF4444' }} />
                  : <Search className="w-7 h-7" style={{ color: C.muted }} />}
              </div>
              <p className="font-bold text-sm" style={{ color: C.text }}>
                {overpassError ? 'לא הצלחנו לחפש באזור' : 'לא נמצאו תוצאות באזור'}
              </p>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: C.muted }}>
                {overpassError
                  ? 'שרת החיפוש לא זמין כרגע. נסה שוב בעוד רגע.'
                  : 'נסה להגדיל את רדיוס החיפוש, לשנות סינון, או לחפש עיר אחרת'}
              </p>
              {overpassError && (
                <button
                  onClick={() => { setOverpassError(null); fetchGarages(); }}
                  className="mt-3 px-4 py-2 rounded-xl text-[12px] font-bold transition-all active:scale-[0.95]"
                  style={{ background: C.primary, color: '#fff' }}>
                  נסה שוב
                </button>
              )}
            </div>
          )}

          {displayGarages.map(g => {
            const tc = ALL_TYPE_CONFIG[g.typeKey] || TYPE_CONFIG.garage;
            const isSelected = selectedGarage === g.id;
            return (
              <div key={g.id} id={`garage-card-${g.id}`}
                className="rounded-2xl p-4 transition-all duration-200 active:scale-[0.99]"
                style={{
                  background: '#fff',
                  border: `1.5px solid ${isSelected ? tc.color : C.border}`,
                  borderRight: `4px solid ${tc.color}`,
                  boxShadow: isSelected ? `0 0 0 3px ${tc.color}12, 0 8px 24px rgba(0,0,0,0.1)` : `0 2px 12px ${tc.color}08`,
                }}
                onClick={() => setSelectedGarage(g.id)}>
                <div className="flex items-start gap-3">
                  {/* Type icon */}
                  <div className="rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: tc.bg, border: `1px solid ${tc.border}`, width: 44, height: 44 }}>
                    {(() => { const Icon = TYPE_ICONS[g.typeKey] || Wrench; return <Icon className="w-5 h-5" style={{ color: tc.color }} />; })()}
                  </div>

                  <div className="flex-1 min-w-0">
                    {/* Name + distance */}
                    <div className="flex items-start justify-between gap-1.5 mb-0.5">
                      <div className="min-w-0">
                        <h3 className="font-bold text-[13px] truncate" style={{ color: C.text }}>{g.name}</h3>
                        <div className="flex items-center gap-1 flex-wrap mt-0.5">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md inline-block"
                            style={{ background: tc.bg, color: tc.color }}>
                            {tc.label}
                          </span>
                          {/* Authorization badge — only rendered when
                              the registry matcher has resolved a positive
                              answer for this garage. We deliberately do
                              NOT badge "unauthorized" rows on the card
                              itself (the absence of the green badge says
                              that, and an explicit red badge on every
                              third row would create unnecessary noise).
                              Users who want to see the unlisted set use
                              the filter pills above. */}
                          {g.authStatus === 'authorized' && (
                            <span
                              className="text-[10px] font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-1"
                              style={{ background: C.successLight, color: C.successDark }}
                              title="מופיע ברישום משרד התחבורה"
                            >
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                              מורשה
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0"
                        style={{ background: tc.bg, color: tc.color }}>
                        {g.distance.toFixed(1)} ק"מ
                      </span>
                    </div>

                    {/* Address */}
                    {g.address && (
                      <p className="text-[11px] mt-1 flex items-center gap-1 truncate" style={{ color: C.muted }}>
                        <MapPin className="w-3 h-3 shrink-0" />{g.address}
                      </p>
                    )}

                    {/* Phone */}
                    {g.phone && (
                      <a href={`tel:${g.phone}`} className="text-[11px] mt-0.5 inline-flex items-center gap-1 font-medium" style={{ color: tc.color }}>
                        <Phone className="w-3 h-3" />{g.phone}
                      </a>
                    )}

                    {/* Action buttons. compact for mobile */}
                    <div className="mt-2">
                      <NavButtonsRow lat={g.lat} lon={g.lon} name={g.name} includeRating={true} />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
