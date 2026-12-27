import React, { useState, useEffect, useRef } from 'react';
import { db } from '@/lib/supabaseEntities';
import { dal } from '@/lib/dal';
import { validateUploadFile } from '@/lib/securityUtils';
import { compressImage } from '@/lib/imageCompress';
import useFileUpload from '@/hooks/useFileUpload';
import FirstTimeTour from '@/components/shared/FirstTimeTour';
import { reportUserError } from '@/lib/crashReporter';
import VehicleCheckPlateInput from '@/components/shared/VehicleCheckPlateInput';
import AviationPlateInput from '@/components/shared/AviationPlateInput';
import MultipleMatchDialog from '@/components/vehicle/MultipleMatchDialog';

// Mini tour shown the first time a user lands on /AddVehicle with no
// vehicles yet. Kept intentionally short: two steps, plain Hebrew,
// no dashes. Goal. reassure that it's fast and show the plate-lookup
// magic that fills everything automatically.
const ADD_VEHICLE_TOUR_STEPS = [
  {
    key: 'av-category',
    title: 'בוא נתחיל',
    body: 'בחר סוג כלי רכב. רכב פרטי, אופנוע, סירה, משאית ועוד.',
  },
  {
    key: 'av-methods',
    title: 'שלוש דרכים להוסיף',
    body: 'אחרי שבחרת סוג, יופיעו כאן אפשרויות: חיפוש לפי מספר רכב, סריקת רישיון, או הזנה ידנית.',
  },
  {
    key: 'av-plate-card',
    title: 'הכי מהיר',
    body: 'הזן מספר רישוי בלבד, והפרטים ימולאו אוטומטית ממשרד התחבורה.',
  },
];
import { hapticFeedback } from '@/lib/capacitor';
import { useNavigate, Link } from 'react-router-dom';
import { createPageUrl } from "@/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectWithClear } from "@/components/ui/select";
import { Camera, Loader2, FileText, PenLine, Search, CheckCircle2, AlertCircle, X, PartyPopper, Check, Plus, ChevronLeft, Info } from "lucide-react";
import { lookupVehicleByPlate, isGovRegistryDownError } from "../services/vehicleLookup";
import LeasingCompanyField from '@/components/vehicle/LeasingCompanyField';
import { isLeasingOwnership } from '@/constants/leasingCompanies';
import { normalizePlate, isVintageVehicle, computeFallbackTestDate, getTestPolicy, CME_LICENCE_WORD } from "../components/shared/DateStatusUtils";
import VehicleTypeSelector, { VEHICLE_CATEGORIES, SPECIAL_SUBCATEGORIES, MOTO_SUBCATEGORIES, BOAT_SUBCATEGORIES, OFFROAD_SUBCATEGORIES, CME_SUBCATEGORIES, AVIATION_SUBCATEGORIES, OFFROAD_EQUIPMENT, OFFROAD_USAGE_TYPES, MANUFACTURERS_BY_SUBCATEGORY } from "../components/vehicle/VehicleTypeSelector";
import ManufacturerSelector from "../components/vehicle/ManufacturerSelector";
import GeneratorFields, { GENERATOR_DB_COLUMNS, GENERATOR_EMPTY_FIELDS } from "../components/vehicle/GeneratorFields";
import { trackUserAction } from "../components/shared/ReviewManager";
import VehicleScanWizard from "../components/vehicle/VehicleScanWizard";
import { isAiScanEnabled } from '@/lib/aiScanGate';
import VesselScanWizard from "../components/vehicle/VesselScanWizard";
import { toast } from "sonner";
import { toastError } from "@/lib/userErrorReport";
import { GUEST_VEHICLE_CAP } from "@/contexts/GuestDataContext";
import { isVehicleCapError, vehicleCapKind } from "@/lib/vehicleCapError";
import useVehicleCapacity from "@/hooks/useVehicleCapacity";
import useAccountPlan from "@/hooks/useAccountPlan";
import VehicleCapReachedModal from "@/components/vehicles/VehicleCapReachedModal";
import { useAuth } from "../components/shared/GuestContext";
import { C, getTheme } from '@/lib/designTokens';
import SignUpPromptDialog from "../components/shared/SignUpPromptDialog";
import { useQueryClient } from '@tanstack/react-query';
import useAccountRole from '@/hooks/useAccountRole';
import { countPlateLookup } from '@/lib/usageCounters';
import { maybeRequestStoreReview } from '@/lib/storeReview';
import { checkPlateQuota, isPlateQuotaRefusal } from '@/lib/plateQuotaGate';
import PlateQuotaNotice from '@/components/shared/PlateQuotaNotice';
import useWorkspaceRole from '@/hooks/useWorkspaceRole';
import { isViewOnly } from '@/lib/permissions';
import CountryFlagSelect from '../components/vehicle/CountryFlagSelect';
import FileOrCameraUpload from '@/components/ui/file-or-camera-upload';
import AiDateScan from '../components/shared/AiDateScan';
import useFormDraft from '@/hooks/useFormDraft';
import useFormValidation from '@/hooks/useFormValidation';
import FieldError from '../components/shared/FieldError';

const EMPTY_FORM = {
  vehicle_type_id: '',
  vehicle_type: 'רכב',
  manufacturer_id: '',
  manufacturer: '',
  model: '',
  year: '',
  nickname: '',
  license_plate: '',
  test_due_date: '',
  insurance_due_date: '',
  insurance_company: '',
  insurance_company_other: '',
  technician_name: '',
  leasing_company: '',
  current_km: '',
  current_engine_hours: '',
  vehicle_photo: '',
  // Sprint A.B-2: Storage path for the vehicle photo. Set when an
  // authenticated user uploads a photo (vehicle_photo holds the
  // current signed URL; storage_path lets readers refresh that URL
  // after it expires). Stays empty for guests — they persist a
  // base64 data: URL in vehicle_photo only, in localStorage.
  vehicle_photo_storage_path: '',
  // Ownership history (auto-filled from gov.il during plate lookup;
  // never user-entered manually, but kept here so handleChange can
  // reset it if the user re-runs the lookup with a different plate).
  ownership_hand: '',
  ownership_history: null,
  // Personal-import flag (gov.il "כלי רכב ביבוא אישי" registry).
  // Informational badge only — not user-editable.
  is_personal_import: false,
  personal_import_type: '',
  // Removed-from-road flag (gov.il "ירדו מהכביש / ביטול סופי" registries).
  // Set from the lookup's _cancellationDate; drives the "מורד מהכביש" badge
  // and the "test/insurance not required" note. Not user-editable.
  is_road_removed: false,
  road_removed_date: null,
  last_tire_change_date: '',
  km_since_tire_change: '',
  tires_changed_count: 4,  // default assumption: a "tire change" event replaces all 4. User can narrow down.
  fuel_type: '',
  is_vintage: false,
  // Vessel safety equipment
  pyrotechnics_expiry_date: '',
  fire_extinguisher_expiry_date: '',
  fire_extinguishers: null, // array of { date: '' } - null means use single field
  life_raft_expiry_date: '',
  // Vessel engine
  engine_manufacturer: '',
  // Vessel flag country + marina
  flag_country: '',
  marina: '',
  marina_abroad: false,
  // Vessel shipyard
  last_shipyard_date: '',
  hours_since_shipyard: '',
  // Off-road
  offroad_equipment: [],
  offroad_usage_type: '',
  last_offroad_service_date: '',
  // Periodic inspection report ("תסקיר") — primarily for כלי צמ"ה
  // (forklifts, excavators, rollers) which require a periodic
  // safety-inspection certificate. Optional everywhere; when set,
  // ReminderEngine + NotificationBell surface an expiry warning
  // alongside the test/insurance reminders.
  inspection_report_expiry_date: '',
  // Generator (גנרטור) detail fields — all nullable on the vehicles row.
  // Only used when the גנרטור category is selected; ignored otherwise.
  ...GENERATOR_EMPTY_FIELDS,
};

// Autofill visual helper - renders "מולא אוטומטית" hint if field was autofilled.
// `message` overrides the default copy — used by fields with a more
// specific provenance the user benefits from knowing (e.g. current_km
// comes from the gov.il last-test dataset, not the registration card).
function AutofillHint({ name, autofillFields, message }) {
  if (!autofillFields.has(name)) return null;
  return (
    <p className="text-xs text-green-700 mt-1 flex items-center gap-1">
      <CheckCircle2 className="h-3 w-3 shrink-0" />
      {message || 'מולא אוטומטית (ניתן לערוך)'}
    </p>
  );
}

// Returns extra className for autofilled inputs
function autofillCls(name, autofillFields) {
  return autofillFields.has(name) ? 'bg-[#E8F8F0] border-green-300 focus:border-green-500' : '';
}

export default function AddVehicle() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated, isGuest, user, addGuestVehicle, guestVehicles } = useAuth();
  // accountId from active workspace — pre-fix the page pinned to the
  // first membership and on a multi-workspace user it duplicate-checked
  // (and saved) against the wrong account.
  const { role, accountId, isGuest: isGuestRole } = useAccountRole();
  // Drivers in a business workspace cannot add vehicles to the fleet —
  // that's the manager's responsibility. Without this gate the driver
  // would fill the whole form and only learn it failed on save (RLS
  // rejection). Bounce them upfront to MyVehicles. Owners / managers /
  // viewers in business + every personal-account user keep access.
  const { isBusiness: isWsBusiness, isDriver: isWsDriver, canManageRoutes: wsCanManage } = useWorkspaceRole();
  useEffect(() => {
    if (isWsBusiness && isWsDriver && !wsCanManage) {
      navigate(createPageUrl('MyVehicles'), { replace: true });
    }
  }, [isWsBusiness, isWsDriver, wsCanManage, navigate]);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState(null);
  const [showScanWizard, setShowScanWizard] = useState(false);
  const [showVesselScanWizard, setShowVesselScanWizard] = useState(false);
  // Mirrors app_config.scan_extraction_enabled — defaults TRUE during
  // the load window so the scan tile doesn't flash in-out on slow
  // networks. Same pattern VehicleInfoSection uses. Re-fetched on
  // every category change so an admin flip propagates within ~60s.
  // The matching useEffect lives below, after selectedCategory is
  // declared — putting it here would TDZ on selectedCategory?.label.
  const [aiScanAllowed, setAiScanAllowed] = useState(false);
  const [showSignUp, setShowSignUp] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showGuestSignup, setShowGuestSignup] = useState(false);
  const [existingVehicles, setExistingVehicles] = useState([]);
  const [vehiclesLoaded, setVehiclesLoaded] = useState(false);
  const [duplicateVehicle, setDuplicateVehicle] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [usageMetric, setUsageMetric] = useState('קילומטרים');
  const [tireQuestion, setTireQuestion] = useState(null);
  const [shipyardQuestion, setShipyardQuestion] = useState(null);
  const [plateQuery, setPlateQuery] = useState('');
  const [lookupStatus, setLookupStatus] = useState('idle');
  // The plan-quota verdict behind lookupStatus === 'quota'. Held so the
  // notice can state the real numbers rather than a generic sentence.
  const [quotaVerdict, setQuotaVerdict] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);    // one of VEHICLE_CATEGORIES
  const [selectedSubcategory, setSelectedSubcategory] = useState(null); // one of SPECIAL_SUBCATEGORIES
  const [customSubcategories, setCustomSubcategories] = useState({}); // { categoryLabel: [{label,dbName,usageMetric}] }
  const [showAddSub, setShowAddSub] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [selectedMethod, setSelectedMethod] = useState(null); // null | 'plate' | 'scan' | 'manual'
  const [autofillFields, setAutofillFields] = useState(new Set());
  const [form, setForm] = useState({ ...EMPTY_FORM });
  // Sprint A.B-2: storage-backed photo upload for authenticated users.
  // Guests don't get an accountId so the hook is effectively idle for them
  // (handlePhoto branches into the guest base64 path before calling upload).
  // No vehicleId yet, so the photo lands at {accountId}/uploads. That is
  // deliberate: it keeps the photo readable by every member of the
  // account. It used to fall back to the personal scans/{userId} prefix,
  // which is signable only by the uploader and is what broke 26 vehicle
  // photos in the 2026-05-31 account migration.
  const { upload: uploadPhotoToStorage } = useFileUpload({
    accountId,
    mode: 'photo',
    maxMB: 10,
  });
  const formRef = useRef(null);
  // Submit guard — synchronous check prevents double-submit in the ~frame
  // window between button click and `saving` state commit. Without this,
  // a fast double-tap can fire two creates and race past the client-side
  // duplicate-plate check (the DB unique index will catch one, but both
  // clients paid the round-trip and the second sees a confusing error).
  const submitLockRef = useRef(false);

  // Category-mismatch dialog state. opens when gov.il says the plate belongs
  // to a different vehicle class than the one the user picked
  const [typeMismatch, setTypeMismatch] = useState(null); // { detectedType, detectedLabel, pendingFields, pendingUpdates }
  // Set when the gov.il lookup returns the SAME plate digits in two
  // different MoT registries (e.g. plate 229080 = 1965 Triumph Herald
  // in the inactive-no-model registry AND 2024 SCHMIDT street sweeper
  // in CME). Shape: { plate, matches: [{ source, fields }, ...] }.
  // Mutually exclusive with typeMismatch: the multi-match dialog
  // resolves first; AFTER the user picks, the type-mismatch flow may
  // fire if the chosen vehicle doesn't match the selected category.
  const [multipleMatches, setMultipleMatches] = useState(null);
  // Remembers the resolved multi-match per plate so the save-time enrichment
  // never silently auto-picks: { plate, fields } when the user chose a
  // candidate, { plate, declined: true } when they said "none of these".
  const chosenMatchRef = useRef(null);

  // Draft auto-save. The `extras` bag persists the three UI selectors
  // (category / subcategory / method) alongside the form data. Without
  // this, restoring a vessel draft would silently repopulate the form
  // but leave the form HIDDEN — `formVisible` requires all three
  // selectors set, and vessels have `hasSubcategories: true` + no
  // 'plate' fallback method. Users reported exiting mid-flow and being
  // unable to find their work on return.
  const draft = useFormDraft({
    key: 'add_vehicle', data: form, setData: setForm,
    defaultData: EMPTY_FORM, userId: user?.id,
    extras: {
      categoryLabel:     selectedCategory?.label ?? null,
      subcategoryDbName: selectedSubcategory?.dbName ?? null,
      method:            selectedMethod,
    },
    setExtras: (e) => {
      if (!e) return;
      // Map category label back to the object reference (state holds
      // the full object so downstream code can read .methods etc.)
      const cat = VEHICLE_CATEGORIES.find(c => c.label === e.categoryLabel) || null;
      setSelectedCategory(cat);
      // Subcategory lookup has to consult the correct list because
      // each category keeps its own list (boat / moto / offroad /
      // special). No cross-list sharing of dbNames.
      if (cat?.hasSubcategories && e.subcategoryDbName) {
        const list =
          cat.label === 'כלי שייט' ? BOAT_SUBCATEGORIES :
          cat.label === 'אופנועים' ? MOTO_SUBCATEGORIES :
          cat.label === 'כלי שטח' ? OFFROAD_SUBCATEGORIES :
          cat.label === 'כלי צמ"ה' ? CME_SUBCATEGORIES :
          cat.label === 'כלי טיס' ? AVIATION_SUBCATEGORIES :
          SPECIAL_SUBCATEGORIES;
        const sub = list.find(s => s.dbName === e.subcategoryDbName) || null;
        setSelectedSubcategory(sub);
      } else {
        setSelectedSubcategory(null);
      }
      setSelectedMethod(e.method ?? null);
    },
  });
  const { errors, validate, clearError } = useFormValidation();
  const [systemError, setSystemError] = useState(null);
  // Personal-vehicle-cap block. Shown when the server rejects the insert with
  // personal_vehicle_cap_reached (dormant while enforcement is gated off).
  // Which cap refused, so the wall can show the right ceiling and the right
  // remedy. null while no wall is open.
  const [capReached, setCapReached] = useState(false);
  const [capKind, setCapKind] = useState("personal");
  // Only read for the plan wall ceiling. Null before the phase-1 migration,
  // which the modal renders as an em-dash rather than a wrong number.
  const { plan: accountPlan } = useAccountPlan();
  const capacity = useVehicleCapacity();

  // AI scan gate — declared up top alongside the other UI flags, but
  // the effect lives down here because the deps array reads
  // selectedCategory?.label and `selectedCategory` is a const declared
  // a few lines above (placing the effect next to its useState would
  // TDZ on every first render — that's how this whole bug crashed
  // /AddVehicle on staging for v4.8.7).
  useEffect(() => {
    let cancelled = false;
    isAiScanEnabled().then(v => { if (!cancelled) setAiScanAllowed(!!v); });
    return () => { cancelled = true; };
  }, [selectedCategory?.label]);

  // Dynamic theme - switches to marine when כלי שייט is selected
  const isVesselCategory = selectedCategory?.label === 'כלי שייט';
  const isOffroadCategory = selectedCategory?.label === 'כלי שטח';
  // תסקיר (periodic safety inspection) is a regulatory requirement
  // specific to construction equipment (forklifts, excavators, cranes,
  // telehandlers, rollers). Showing it for every vehicle clutters the
  // form for a private car owner who has no use for the field.
  const isCmeCategory = selectedCategory?.label === 'כלי צמ"ה';
  // Aviation category — drives a bunch of UI customisations: aviation-
  // specific plate label ("מספר רישום"), engine-hours metric (not km),
  // hidden test_due_date / tire / ownership / pollution sections (none
  // apply to aircraft we're not trying to manage CAMO-style).
  const isAviationCategory = selectedCategory?.label === 'כלי טיס';
  // Drone has no plate registry — skip the method picker entirely and
  // jump to the manual form so the user doesn't sit on a one-option
  // chooser. Aircraft (manned) still picks between plate lookup and
  // manual entry like every other category.
  const isDroneSubcategory = selectedSubcategory?.label === 'רחפן';
  const isJeepOffroad = selectedSubcategory?.dbName === "ג'יפ שטח";
  // Generator category — no plate / scan / lookup; opens a dedicated form
  // (GeneratorFields). Like drone, it jumps straight to manual entry.
  const isGeneratorCategory = selectedCategory?.label === 'גנרטור';
  // Two-wheelers (road motorcycle, scooter, off-road motorcycle) only
  // ever have 2 tires — showing the 1/2/3/4 selector for them was
  // confusing and let users pick "כל ה-4" by accident on an אופנוע.
  // 2026-05-17: אנדורו ומוטוקרוס נוספו כיורשים של 'אופנוע שטח' הישן.
  const isTwoWheeler =
    selectedCategory?.label === 'אופנועים' ||
    ['אופנוע כביש', 'אופנוע שטח', 'אנדורו', 'מוטוקרוס', 'קטנוע'].includes(form.vehicle_type);
  // hasRegistration — האם זה כלי שמותר לחוקית בכביש ולכן יש לו מספר
  // רישוי, טסט שנתי וביטוח חובה. מוטוקרוס הוא היחיד שלא, כי הוא
  // מסלולי בלבד. שדות הרישוי בטופס וההשלמה האוטומטית מבסיס נתוני
  // התחבורה מוגנים על ידי הדגל הזה.
  // Generators (like motocross) have no road registration — no plate, test,
  // insurance, tires. The flag hides all those fields/validations.
  const hasRegistration = form.vehicle_type !== 'מוטוקרוס' && !isGeneratorCategory;
  // Normalise tires_changed_count when the user lands on a two-wheeler
  // category — EMPTY_FORM defaults to 4, which is illegal for a
  // motorcycle. We don't override an explicit 1 the user already
  // picked, only the impossible 3/4 values.
  useEffect(() => {
    if (isTwoWheeler && (form.tires_changed_count === 4 || form.tires_changed_count === 3)) {
      setForm(prev => ({ ...prev, tires_changed_count: 2 }));
    }

  }, [isTwoWheeler]);
  const [showOffroadSection, setShowOffroadSection] = useState(false);
  const T = isVesselCategory ? getTheme('כלי שייט') : C;

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    setUserId(user.id);
    // Render the form even before the workspace resolves — for users
    // mid-auto-heal (no membership yet), accountId stays null until the
    // ensure_user_account RPC completes. Pre-fix behaviour: form was
    // rendered with an empty existingVehicles list. We preserve that.
    if (!accountId) {
      setExistingVehicles([]);
      setVehiclesLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const vs = await db.vehicles.filter({ account_id: accountId }, { light: true });
        if (!cancelled) setExistingVehicles(vs);
      } catch (err) {
        console.error('AddVehicle: Failed to load existing vehicles', err);
      } finally {
        if (!cancelled) setVehiclesLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [isAuthenticated, user, accountId]);

  const resetAll = () => {
    setForm({ ...EMPTY_FORM });
    setAutofillFields(new Set());
    setLookupStatus('idle');
    setPlateQuery('');
    setTireQuestion(null);
    setShipyardQuestion(null);
    setPhotoPreview(null);
    setUsageMetric('קילומטרים');
    setSelectedCategory(null);
    setSelectedSubcategory(null);
  };

  const selectMethod = (method) => {
    if (selectedMethod === method) return;
    // Save category/subcategory before resetAll wipes them
    const cat = selectedCategory;
    const sub = selectedSubcategory;
    resetAll();
    setSelectedMethod(method);
    // Restore - category selection must survive method switch
    setSelectedCategory(cat);
    setSelectedSubcategory(sub);
    if (cat) setUsageMetric(sub?.usageMetric ?? cat.usageMetric);
    // Restore vehicle_type - resetAll set it back to 'רכב'
    const correctType = sub?.dbName || cat?.dbName || 'רכב';
    setForm(prev => ({ ...prev, vehicle_type: correctType }));
    if (method === 'scan') {
      // Belt-and-braces: the tile renders disabled when !aiScanAllowed,
      // but if the click slips through (race during gate refresh) we
      // bail here too instead of opening a modal that would only fail.
      if (!aiScanAllowed) {
        toast?.error?.('סריקה חכמה אינה זמינה כרגע') ?? null;
        return;
      }
      if (cat?.label === 'כלי שייט') {
        setShowVesselScanWizard(true);
      } else {
        setShowScanWizard(true);
      }
    } else {
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  };

  const handleChange = (field, value) => {
    setForm(prev => {
      const next = { ...prev, [field]: value };
      // Auto-detect vintage when year changes
      if (field === 'year') {
        next.is_vintage = isVintageVehicle(value);
      }
      return next;
    });
  };

  const handlePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const validation = validateUploadFile(file, 'photo', 10);
    if (!validation.ok) { toastError(validation.error, { action: 'add_vehicle_photo_validate' }); e.target.value = ''; return; }

    // Sprint A.B-2: split the photo flow.
    //   • Guests have no Supabase auth and persist everything to localStorage,
    //     so they keep the legacy "compress + base64" path. The data: URL is
    //     intentionally NOT written to the DB (there is no DB write for guest
    //     vehicles), so the no-restricted-syntax rule's spirit is preserved.
    //   • Authenticated users upload to Supabase Storage and persist BOTH the
    //     resulting signed URL (for cheap immediate display) and the
    //     storage_path (for re-signing when the URL expires after 7 days).
    if (isGuest) {
      try {
        const small = await compressImage(file, { maxWidth: 800, maxHeight: 800, quality: 0.75 });
        const base64 = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = (ev) => resolve(ev.target.result);
          r.onerror = reject;
          // eslint-disable-next-line no-restricted-syntax -- guest vehicles never reach the DB; data: URL is stored in localStorage only.
          r.readAsDataURL(small);
        });
        setPhotoPreview(base64);
        handleChange('vehicle_photo', base64);
        toast.success('התמונה נטענה');
      } catch (err) {
        console.error('Photo load error:', err);
        toastError('שגיאה בטעינת התמונה', { action: 'add_vehicle_photo_load', err });
      }
    } else {
      try {
        const { fileUrl, storagePath } = await uploadPhotoToStorage(file);
        setPhotoPreview(fileUrl);
        // Update both fields together so they never drift out of sync —
        // a row with storage_path but a stale vehicle_photo (or vice versa)
        // produces broken images on read.
        setForm(prev => ({
          ...prev,
          vehicle_photo: fileUrl,
          vehicle_photo_storage_path: storagePath,
        }));
        toast.success('התמונה נטענה');
      } catch (err) {
        console.error('Photo upload error:', err);
        toastError(err?.message || 'שגיאה בהעלאת התמונה', { action: 'add_vehicle_photo_upload', err });
      }
    }
    e.target.value = '';
  };

  const handleVehicleTypeChange = (typeId, typeName, metric) => {
    setForm(prev => ({ ...prev, vehicle_type_id: typeId, vehicle_type: typeName }));
    setUsageMetric(metric);
  };

  const handleManufacturerChange = (manufacturerId, manufacturerName) => {
    setForm(prev => ({ ...prev, manufacturer_id: manufacturerId, manufacturer: manufacturerName }));
  };

  // Called when VesselScanWizard returns extracted vessel fields
  const handleVesselScanExtracted = (fields) => {
    // Map vessel schema → form fields
    const updates = {
      license_plate:     fields.registration_number || '',   // vessel reg number goes to license_plate
      test_due_date:     fields.valid_until          || '',   // כושר שייט expiry
      nickname:          fields.vessel_name          || '',   // vessel name as nickname
      manufacturer:      fields.engine_details       || '',   // engine details → manufacturer field
      vehicle_type:      fields.vessel_type          || '',   // vessel type/category
    };

    // Only set fields that have actual values
    const filled = new Set(
      Object.entries(updates)
        .filter(([, v]) => v !== '')
        .map(([k]) => k)
    );

    setForm(prev => ({ ...prev, ...updates }));
    setAutofillFields(filled);
    setSelectedMethod('scan');

    // Store the scanned file URL for document creation on save
    if (fields._fileUrl) {
      setForm(prev => ({ ...prev, _vesselLicenseFileUrl: fields._fileUrl }));
    }

    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };

  // Called when VehicleScanWizard returns extracted fields
  const handleScanExtracted = (fields) => {
    const updates = {
      license_plate: fields.license_plate || '',
      manufacturer: fields.manufacturer || '',
      model: fields.model || '',
      year: fields.year || '',
      test_due_date: fields.test_due_date || '',
      vehicle_type: fields.vehicle_type || 'רכב',
      fuel_type: fields.fuel_type || '',
      is_vintage: isVintageVehicle(fields.year),
    };
    setForm(prev => ({ ...prev, ...updates }));
    const filled = new Set(Object.entries(updates).filter(([k, v]) => v && k !== 'is_vintage').map(([k]) => k));
    setAutofillFields(filled);
    setSelectedMethod('scan');
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };

  // Map a selected category → the vehicle types the gov.il API may return
  // that are considered "a match". Used to warn on plate/category mismatch.
  const expectedTypesForCategory = (cat) => {
    if (!cat) return null; // no category yet. skip check
    switch (cat.label) {
      case 'פרטיים ומסחריים': return ['car', 'commercial'];
      case 'אופנועים':        return ['motorcycle'];
      case 'משאיות':           return ['truck', 'commercial'];
      case 'כלי צמ"ה':        return ['cme'];
      case 'כלי טיס':         return ['aircraft'];
      case 'כלי שטח':         return null; // gov.il can't classify reliably. skip
      case 'מיוחדים':          return null; // same. skip for special subcategories
      default: return null;
    }
  };

  // Find the VEHICLE_CATEGORIES entry that best matches a detected type
  const categoryForDetectedType = (type) => {
    switch (type) {
      case 'motorcycle': return VEHICLE_CATEGORIES.find(c => c.label === 'אופנועים');
      case 'truck':      return VEHICLE_CATEGORIES.find(c => c.label === 'משאיות');
      // Construction machinery has its own top-level category. The
      // CME-registry source returns vehicle_class (e.g. "מלגזה מנוע
      // שריפה") so the user can still pick the precise subtype from
      // CME_SUBCATEGORIES on the next step.
      case 'cme':        return VEHICLE_CATEGORIES.find(c => c.label === 'כלי צמ"ה');
      // Collector vehicles ("רכב אספנות") sit inside "מיוחדים". The
      // lookup service flags them when a CME-registry record's subtype
      // text mentions אספנות / וטרן / וינטג. Confirm flow also
      // auto-selects the "רכב אספנות" subcategory (see confirmSwitchCategory).
      case 'collector':  return VEHICLE_CATEGORIES.find(c => c.label === 'מיוחדים');
      // Trailers and buses both live in the "מיוחדים" bucket together
      // with tractors, forklifts and operational vehicles. The heavy
      // gov.il API distinguishes them via tkina_EU; we route all three
      // to the same UI category so the user can pick the precise
      // subtype (גרור / אוטובוס / וכו') from the subcategory list.
      case 'trailer':
      case 'bus':        return VEHICLE_CATEGORIES.find(c => c.label === 'מיוחדים');
      case 'car':
      case 'commercial': return VEHICLE_CATEGORIES.find(c => c.label === 'פרטיים ומסחריים');
      // Aircraft (registry resource bc00ed41) — its own top-level
      // category. confirmSwitchCategory below auto-picks the "מטוס פרטי"
      // subcategory since the registry is mostly Cessna/Piper/Tecnam-
      // class light aircraft; drones aren't in the registry at all and
      // would never reach this branch.
      case 'aircraft':   return VEHICLE_CATEGORIES.find(c => c.label === 'כלי טיס');
      default: return null;
    }
  };

  // Israeli law: new private cars + motorcycles are exempt from טסט for
  // their first 3 years after registration. When we have the first-
  // registration date but no test date (government records for brand-new
  // vehicles don't include a next-test date), derive it automatically.
  // Delegated to computeFallbackTestDate so the +3y exemption rule lives in
  // one place (DateStatusUtils) shared with the test-policy engine.
  const autoTestDate = (fields) => computeFallbackTestDate(fields);

  // Build the form updates object (used both after fresh lookup and after
  // the user confirms a mismatched category)
  const buildUpdatesFromFields = (fields) => ({
    license_plate: fields.license_plate || '',
    manufacturer: fields.manufacturer || '',
    model: fields.model || '',
    year: fields.year || '',
    test_due_date: autoTestDate(fields),
    fuel_type: fields.fuel_type || '',
    is_vintage: isVintageVehicle(fields.year),
    // Extra fields from gov API
    front_tire: fields.front_tire || '',
    rear_tire: fields.rear_tire || '',
    engine_model: fields.engine_model || '',
    color: fields.color || '',
    last_test_date: fields.last_test_date || '',
    first_registration_date: fields.first_registration_date || '',
    ownership: fields.ownership || '',
    // Tech spec fields
    model_code: fields.model_code || '',
    trim_level: fields.trim_level || '',
    vin: fields.vin || '',
    pollution_group: fields.pollution_group || '',
    vehicle_class: fields.vehicle_class || '',
    safety_rating: fields.safety_rating || '',
    horsepower: fields.horsepower || '',
    engine_cc: fields.engine_cc || '',
    drivetrain: fields.drivetrain || '',
    total_weight: fields.total_weight || '',
    doors: fields.doors || '',
    seats: fields.seats || '',
    airbags: fields.airbags || '',
    transmission: fields.transmission || '',
    body_type: fields.body_type || '',
    country_of_origin: fields.country_of_origin || '',
    co2: fields.co2 || '',
    green_index: fields.green_index || '',
    tow_capacity: fields.tow_capacity || '',
    // Inspection report ("תסקיר") — the CME registry's tokef_date
    // pre-fills this so users adding a forklift/excavator by plate
    // get the periodic-inspection reminder configured automatically.
    // Other tiers don't return it and the empty default leaves the
    // existing value alone.
    inspection_report_expiry_date: fields.inspection_report_expiry_date || '',
    // Odometer reading at the last annual test, sourced from the
    // yearly inspection-results dataset. Pre-fills current_km so the
    // user doesn't have to copy it from the registration card —
    // they can still override before submitting if they've driven
    // since the last test.
    current_km: fields.current_km || '',
    // Ownership-history derived fields. ownership_hand is the count
    // of episodes ("יד שלישית" = 3); ownership_history is the full
    // chronological list rendered in the expandable specs panel.
    // Both come from the gov.il "היסטוריית כלי רכב" dataset.
    ownership_hand:    fields.ownership_hand    || '',
    ownership_history: fields.ownership_history || null,
    // Personal-import flag (gov.il "יבוא אישי" registry). Surfaced
    // as a small informational badge — no functional impact.
    is_personal_import:    fields.is_personal_import    || false,
    personal_import_type:  fields.personal_import_type  || '',
    // Removed-from-road: only when the MoT registry carries a final
    // cancellation date (ביטול סופי) — NOT for a merely lapsed test.
    is_road_removed:   !!fields._cancellationDate,
    road_removed_date: fields._cancellationDate || null,
  });

  // Apply lookup result to the form + UI state
  const applyLookupToForm = (fields, updates) => {
    setForm(prev => ({ ...prev, ...updates }));
    const filled = new Set(Object.entries(updates).filter(([k, v]) => v && k !== 'is_vintage').map(([k]) => k));
    setAutofillFields(filled);
    setLookupStatus('found');
    setSelectedMethod('plate');
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };

  // User confirmed switching category → apply lookup with the correct category
  const confirmSwitchCategory = () => {
    if (!typeMismatch) return;
    const newCat = categoryForDetectedType(typeMismatch.detectedType);
    if (newCat) {
      setSelectedCategory(newCat);
      setSelectedSubcategory(null);
      // Default subcategory for motorcycle = "אופנוע כביש" (most common)
      if (typeMismatch.detectedType === 'motorcycle') {
        setSelectedSubcategory(MOTO_SUBCATEGORIES.find(s => s.label === 'אופנוע כביש') || MOTO_SUBCATEGORIES[0]);
      }
      // Collector vehicles → preselect "רכב אספנות" inside "מיוחדים"
      if (typeMismatch.detectedType === 'collector') {
        setSelectedSubcategory(SPECIAL_SUBCATEGORIES.find(s => s.label === 'רכב אספנות') || SPECIAL_SUBCATEGORIES[0]);
      }
      // Aircraft → preselect "מטוס פרטי / קל" inside "כלי טיס". The
      // registry hit guarantees this is a manned aircraft (drones aren't
      // in the gov.il dataset and would never trigger a type-mismatch).
      if (typeMismatch.detectedType === 'aircraft') {
        setSelectedSubcategory(AVIATION_SUBCATEGORIES.find(s => s.label === 'מטוס פרטי / קל') || AVIATION_SUBCATEGORIES[0]);
      }
    }
    applyLookupToForm(typeMismatch.pendingFields, typeMismatch.pendingUpdates);
    setTypeMismatch(null);
  };

  // User chose to keep the current (wrong) category → fill form anyway + warn
  const keepCurrentCategory = () => {
    if (!typeMismatch) return;
    applyLookupToForm(typeMismatch.pendingFields, typeMismatch.pendingUpdates);
    toast.warning(`שים לב: המספר שייך ל${typeMismatch.detectedLabel}, לא לקטגוריה שבחרת`);
    setTypeMismatch(null);
  };

  // User cancelled the lookup entirely → clear loading + keep form empty
  const cancelMismatch = () => {
    setTypeMismatch(null);
    setLookupStatus('idle');
  };

  // Apply a single lookup result to the form — runs the type-mismatch
  // check + inactive warning toast, then writes fields. Factored out so
  // the multi-match dialog can re-enter the same flow after the user
  // picks one of the candidates.
  const applyLookupResult = (fields) => {
    const expected = expectedTypesForCategory(selectedCategory);
    const detected = fields._detectedType;
    if (expected && detected && !expected.includes(detected)) {
      setTypeMismatch({
        detectedType: detected,
        detectedLabel: fields._detectedTypeLabel,
        pendingFields: fields,
        pendingUpdates: buildUpdatesFromFields(fields),
      });
      setLookupStatus('idle');
      hapticFeedback('medium');
      return;
    }
    if (fields._isInactive) {
      // Two distinct kinds of "inactive": (a) `inactive` registry with
      // `bitul_dt` = vehicle was finally cancelled, (b) `inactive_classic`
      // registry = test expired >13 months but NOT cancelled (this is
      // where collector/vintage cars live). The previous copy said
      // "ביטול סופי" for both, which was inaccurate (and worrying) for
      // the second group. Branch on `_cancellationDate` presence to
      // pick the right wording.
      const wording = fields._cancellationDate
        ? `שים לב: רכב זה ירד מהכביש בסטטוס ביטול סופי (תאריך ביטול: ${fields._cancellationDate}). הפרטים מולאו לצורך מעקב.`
        : `שים לב: רכב זה אינו פעיל ברישומי משרד התחבורה (טסט פג לפני יותר משנה). הפרטים מולאו לצורך מעקב.`;
      toast.warning(wording, { duration: 8000 });
    }
    applyLookupToForm(fields, buildUpdatesFromFields(fields));
  };

  // User picked one of the candidates from the multi-match dialog.
  const chooseMultiMatch = (idx) => {
    if (!multipleMatches) return;
    const chosen = multipleMatches.matches[idx];
    const plate = multipleMatches.plate;
    setMultipleMatches(null);
    if (chosen?.fields) {
      chosenMatchRef.current = { plate, fields: chosen.fields };
      applyLookupResult(chosen.fields);
    }
  };

  const cancelMultiMatch = () => {
    const plate = multipleMatches?.plate;
    setMultipleMatches(null);
    setLookupStatus('idle');
    // "None of these" → save with what the user typed, no auto-enrichment,
    // and don't re-prompt for this same plate on submit.
    if (plate) chosenMatchRef.current = { plate, declined: true };
  };

  const handleLookup = async () => {
    if (!plateQuery.trim()) return;
    setLookupStatus('loading');
    try {
      // Monetization phase 5c. §3.2 calls THIS the biggest hole in the
      // plate quota: an explicit lookup that returns the full
      // specification, reachable by opening /AddVehicle and searching
      // without ever saving a vehicle. Phase 3 counted it; this refuses it.
      //
      // No cache exemption here, unlike VehicleCheck: this path calls
      // lookupVehicleByPlate directly and never touches the 10-minute
      // quick-check cache, so every search really is a fresh request.
      const verdict = await checkPlateQuota(1);
      if (isPlateQuotaRefusal(verdict)) {
        setQuotaVerdict(verdict);
        setLookupStatus('quota');
        return;
      }

      const result = await lookupVehicleByPlate(plateQuery.trim());
      // Count, never block.
      // Counted even on a miss: the request went to data.gov.il either way.
      countPlateLookup(accountId, 'add_vehicle_search');
      if (!result) { setLookupStatus('not_found'); return; }

      // Dual-registry collision (e.g. plate 229080 = 1965 Triumph Herald
      // AND 2024 SCHMIDT street sweeper). Surface both so the user can
      // pick the right one instead of getting whichever the cascade
      // happened to find first.
      if (result._multipleMatches) {
        setMultipleMatches(result);
        setLookupStatus('idle');
        hapticFeedback('medium');
        return;
      }

      applyLookupResult(result);
    } catch (err) {
      // The ministry's registry is down: say so rather than a generic
      // error. See isMainRegistryDown in vehicleLookup.
      setLookupStatus(isGovRegistryDownError(err) ? 'registry_down' : 'error');
    }
  };

  const handleSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (submitLockRef.current) return; // ignore rapid re-clicks
    submitLockRef.current = true;

    try {
    setSystemError(null);
    // Plate format validation. Standard IL plates are 7-8 digits.
    // CME (construction machinery) plates use a separate registry
    // and can be as short as 4 digits (mispar_tzama). Vessels use
    // an IL- prefix with letters allowed.
    // We accept 4-8 digits across non-vessel categories so a
    // forklift owner with plate "1002" can still save — matches the
    // floor the gov.il lookup validator uses.
    // Aviation: accept the canonical registration mark ("4X-XXX") OR
    // the manufacturer serial number — serials in the registry are
    // alphanumeric with dashes, no fixed pattern ("172-65629",
    // "0022-1115", "S-01071794", "0338E", plain digits). Drones are
    // free-form identifiers (DJI serials, owner-chosen labels).
    // isAviationCategory + isDroneSubcategory live at component scope.
    const plateFormat = isVesselCategory
      ? (v) => !v || /^[A-Z0-9\-]{3,15}$/i.test((v || '').trim())
      : isAviationCategory
        ? (v) => !v || /^[A-Z0-9\-\s]{2,30}$/i.test((v || '').trim())
        : (v) => !v || /^[\d\-\s]{4,12}$/.test((v || '').trim());
    // vehicle_type is required by the backend.
    // license_plate is required only for vehicles that legally need
    // road registration. Motocross (track-only, no plate) is exempt
    // and the field is hidden in the form when vehicle_type === 'מוטוקרוס'.
    const aviationPlateMsg = isDroneSubcategory
      ? 'מזהה לא תקין (אותיות/ספרות/מקפים, 2-30 תווים)'
      : 'סימן רישום (4X-AIU) או מספר סידורי — אותיות, ספרות, מקפים';
    const plateRule = hasRegistration
      ? {
          required: isAviationCategory && !isDroneSubcategory ? 'יש להזין סימן רישום או מספר סידורי' : 'יש להזין מספר רישוי',
          custom: [plateFormat, isVesselCategory
            ? 'מספר זיהוי לא תקין (אותיות/ספרות בלבד)'
            : isAviationCategory
              ? aviationPlateMsg
              : 'מספר רישוי לא תקין (4-8 ספרות)'],
        }
      : { custom: [plateFormat, isAviationCategory ? aviationPlateMsg : 'מספר רישוי לא תקין'] };
    // Generators validate their own required fields (name + type) instead of
    // a license plate, which they don't have.
    const validationRules = isGeneratorCategory
      ? {
          vehicle_type: { custom: [v => v && v.trim() !== '', 'יש לבחור סוג כלי רכב'] },
          nickname: { required: 'יש להזין שם או כינוי לגנרטור' },
          generator_type: { required: 'יש לבחור סוג גנרטור' },
          ...(form.generator_type === 'אחר'
            ? { generator_type_other: { required: 'יש לפרט את סוג הגנרטור' } }
            : {}),
        }
      : {
          vehicle_type: { custom: [v => v && v.trim() !== '', 'יש לבחור סוג כלי רכב'] },
          license_plate: plateRule,
        };
    if (!validate(form, validationRules)) return;

    // Check for duplicate license plate. Empty normalized value = skip
    // (vessels with letter-only IDs, motocross without a plate, or
    // users who haven't entered a plate yet).
    const normalizedNew = normalizePlate(form.license_plate);
    if (normalizedNew) {
      const vehicles = isGuest ? guestVehicles : existingVehicles;
      const duplicate = vehicles.find(v =>
        normalizePlate(v.license_plate_normalized || v.license_plate || '') === normalizedNew
      );
      if (duplicate) {
        setDuplicateVehicle(duplicate);
        const dupName = duplicate.nickname || duplicate.license_plate || 'רכב קיים';
        toastError(`מספר הרישוי כבר קיים ב"${dupName}". לא ניתן להזין פעמיים.`, { action: 'add_vehicle_duplicate_plate' });
        return;
      }
    }

    setSaving(true);

    // Auto-enrich: if license plate exists, fetch technical spec from gov API
    // and fill missing fields (model_code, trim_level, vin, pollution_group, etc.)
    // Motocross is skipped: no plate, no gov record.
    if (form.license_plate && !isVesselCategory && hasRegistration) {
      try {
        const govRaw = await lookupVehicleByPlate(form.license_plate);
        // Dual-registry collision (same plate in two MoT registries).
        // Never silently pick one. If the user already resolved THIS plate
        // (via the search dialog or a prior save attempt) honour their
        // choice; otherwise open the multi-match dialog and abort the save
        // so they choose — same behaviour as the search flow. The outer
        // finally clears the spinner + submit lock on this early return.
        let govData = govRaw;
        if (govRaw && govRaw._multipleMatches) {
          const resolved = chosenMatchRef.current;
          const samePlate = resolved && resolved.plate === govRaw.plate;
          if (samePlate && resolved.fields) {
            govData = resolved.fields;   // user picked this candidate
          } else if (samePlate && resolved.declined) {
            govData = null;              // user said "none" — keep typed data
          } else {
            setMultipleMatches(govRaw);
            hapticFeedback('medium');
            return;
          }
        }
        if (govData) {
          // Only fill fields that are currently empty - don't overwrite user input
          const enrichFields = [
            'engine_model', 'model_code', 'trim_level', 'vin', 'pollution_group',
            'vehicle_class', 'safety_rating',
            'front_tire', 'rear_tire', 'color', 'ownership', 'first_registration_date',
            'fuel_type', 'test_due_date',
            'horsepower', 'engine_cc', 'drivetrain', 'total_weight', 'doors', 'seats',
            'airbags', 'transmission', 'body_type', 'country_of_origin', 'co2', 'green_index', 'tow_capacity',
          ];
          enrichFields.forEach(f => {
            if (govData[f] && !form[f]) {
              form[f] = govData[f];
            }
          });
          // Also fill manufacturer/model/year if empty
          if (govData.manufacturer && !form.manufacturer) form.manufacturer = govData.manufacturer;
          if (govData.model && !form.model) form.model = govData.model;
          if (govData.year && !form.year) form.year = govData.year;
        }
      } catch (err) {
        // Silent fail — enrichment is optional. Log only in DEV so we
        // don't fill the production console with noise.
        if (import.meta.env.DEV) console.log('Auto-enrich skipped:', err.message);
      }
    }

    // Treat '' and undefined as "no value", but respect 0. Using falsy
    // checks dropped 0 silently, which then made km_baseline=undefined
    // and broke service-alert math for brand-new vehicles starting at
    // 0 km (ReminderEngine fell back to `current_km - 0` and fired an
    // instant "טיפול תקופתי" as soon as the user drove 15k).
    const hasKm    = form.current_km !== '' && form.current_km !== null && form.current_km !== undefined;
    const hasHours = form.current_engine_hours !== '' && form.current_engine_hours !== null && form.current_engine_hours !== undefined;

    const data = {
      ...form,
      year: form.year ? Number(form.year) : undefined,
      current_km: hasKm ? Number(form.current_km) : undefined,
      // km_baseline is set once at creation - used as the counting floor for service alerts
      // when no maintenance log exists yet (prevents counting from 0 on first add).
      km_baseline: hasKm ? Number(form.current_km) : undefined,
      current_engine_hours: hasHours ? Number(form.current_engine_hours) : undefined,
      engine_hours_baseline: hasHours ? Number(form.current_engine_hours) : undefined,
      // Generator numeric fields → Number (empty stays undefined and is stripped)
      power_value: form.power_value !== '' && form.power_value != null ? Number(form.power_value) : undefined,
      work_hours_at_last_service: form.work_hours_at_last_service !== '' && form.work_hours_at_last_service != null ? Number(form.work_hours_at_last_service) : undefined,
      km_since_tire_change: form.km_since_tire_change ? Number(form.km_since_tire_change) : undefined,
      tires_changed_count: tireQuestion === 'yes' ? Number(form.tires_changed_count) || 4 : undefined,
      insurance_company: form.insurance_company === 'אחר' ? form.insurance_company_other : form.insurance_company,
    };
    delete data.insurance_company_other;
    if (tireQuestion !== 'yes') {
      delete data.last_tire_change_date;
      delete data.km_since_tire_change;
      delete data.tires_changed_count;
    }
    if (shipyardQuestion !== 'yes') {
      delete data.last_shipyard_date;
      delete data.hours_since_shipyard;
    }
    // Clean offroad fields if not applicable
    if (!isOffroadCategory && !(isJeepOffroad && showOffroadSection)) {
      delete data.offroad_equipment;
      delete data.offroad_usage_type;
      delete data.last_offroad_service_date;
    }
    if (data.offroad_equipment && data.offroad_equipment.length === 0) delete data.offroad_equipment;
    // _vesselLicenseFileUrl is internal - don't persist to DB
    const vesselLicenseFileUrl = data._vesselLicenseFileUrl;
    delete data._vesselLicenseFileUrl;
    Object.keys(data).forEach(k => { if (data[k] === '' || data[k] === undefined) delete data[k]; });

    if (isGuest) {
      // ⚠️ The cap is checked HERE, not left to addGuestVehicle's null return.
      // That function returns null for a full store and for a genuine save
      // failure alike, so the caller used to report both as
      // "שגיאה בשמירה הזמנית" — telling a user something broke when they had
      // simply reached a limit. Invisible while the cap was 20; the common
      // path now that it is 5.
      if (guestVehicles.length >= GUEST_VEHICLE_CAP) {
        hapticFeedback('heavy');
        toast(`במצב אורח אפשר לשמור עד ${GUEST_VEHICLE_CAP} כלי תחבורה. הירשם בחינם כדי להוסיף עוד, והרכבים שכבר הוספת יעברו איתך.`);
        return;
      }

      // Save vehicle locally first, then prompt registration
      const saved = addGuestVehicle(data);
      if (saved) {
        hapticFeedback('medium');
        setShowGuestSignup(true);
        // Fire-and-forget. Must not delay the guest signup prompt.
        maybeRequestStoreReview(selectedMethod === 'plate' ? 'vehicle_added_plate' : 'vehicle_added');
      } else {
        hapticFeedback('heavy');
        // A real failure now, not a full store: quota is handled above.
        toastError('שגיאה בשמירה הזמנית', { action: 'add_vehicle_draft_save' });
      }
      return;
    }

    try {
      if (!accountId) {
        toastError('שגיאה: חשבון לא נמצא. נסה להתנתק ולהתחבר מחדש.', { action: 'add_vehicle_no_account' });
        return;
      }

      // Only keep known DB columns - strip everything else
      const DB_COLUMNS = ['account_id','vehicle_type','manufacturer','model','year',
        'nickname','license_plate','test_due_date','insurance_due_date','insurance_company','leasing_company',
        'current_km','current_engine_hours','vehicle_photo','vehicle_photo_storage_path','fuel_type','is_vintage',
        'last_tire_change_date','km_since_tire_change','tires_changed_count',
        'flag_country','marina','marina_abroad','engine_manufacturer','pyrotechnics_expiry_date','fire_extinguisher_expiry_date','fire_extinguishers',
        'life_raft_expiry_date','last_shipyard_date','hours_since_shipyard',
        'front_tire','rear_tire','engine_model','color','last_test_date','first_registration_date','ownership',
        'model_code','trim_level','vin','pollution_group','vehicle_class','safety_rating',
        'horsepower','engine_cc','drivetrain','total_weight','doors','seats','airbags',
        'transmission','body_type','country_of_origin','co2','green_index','tow_capacity',
        'offroad_equipment','offroad_usage_type','last_offroad_service_date',
        'inspection_report_expiry_date',
        'ownership_hand','ownership_history',
        'is_personal_import','personal_import_type',
        'is_road_removed','road_removed_date',
        'technician_name',
        // Generator detail columns — included ONLY for generators. Gating this
        // on the category keeps non-generator saves from ever sending these
        // columns (e.g. critical_systems=[]), which would otherwise (a) write
        // empty generator data to every car and (b) hard-fail with "column
        // does not exist" on any environment where the SQL migration hasn't
        // run yet. Generators require the migration first (Gate 5).
        ...(isGeneratorCategory ? GENERATOR_DB_COLUMNS : [])];
      const cleanData = { account_id: accountId };
      DB_COLUMNS.forEach(k => { if (data[k] !== undefined && data[k] !== null && data[k] !== '') cleanData[k] = data[k]; });

      // Single attempt — the old MINIMAL fallback silently downgraded saves
      // (e.g. if gov.il enrichment added a field Postgres didn't recognize,
      // the user got a vehicle without their VIN/spec data AND no warning).
      // The whole-row insert either works or raises the real error, which
      // the catch below translates to a friendly Hebrew message.
      const savedVehicle = await dal.run('vehicle.create', cleanData);
      // Invalidate BOTH cache keys. ['vehicles'] is used by per-page
      // useMyVehicles (Accidents, AddAccident, AiAssistant…) while
      // ['my-vehicles', userId, accountId] is the Dashboard's own
      // query against my_vehicles_v (owned ∪ shared). Without both,
      // a newly-added vehicle didn't show on the Dashboard until the
      // user refreshed — exactly the bug reported on TestFlight.
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['my-vehicles'] });

      try { if (user) await trackUserAction(user.id); } catch {}
      draft.clearDraft();
      hapticFeedback('medium');
      setShowSuccess(true);
      // Fire-and-forget. Must not delay the success screen.
      maybeRequestStoreReview(selectedMethod === 'plate' ? 'vehicle_added_plate' : 'vehicle_added');
    } catch (err) {
      console.error('Vehicle save error:', err);
      hapticFeedback('heavy');
      // A vehicle-cap block — the account is full. Show the wall instead of
      // a generic error. Checked first: it is a deliberate policy stop, not
      // a failure.
      if (isVehicleCapError(err)) {
        capacity.refetch?.();
        // ⚠️ WHICH cap fired decides what the wall may say. Without this the
        // plan cap would render the personal wall's ceiling
        // (accounts.vehicle_cap, default 10) after a refusal at a plan cap
        // of 5, and offer a business account that a paid plan already
        // includes. Unknown falls back to 'personal', the pre-existing
        // behaviour.
        setCapKind(vehicleCapKind(err) || 'personal');
        setCapReached(true);
        return;
      }
      // Postgres 23505 = unique_violation on vehicles_plate_unique_per_account.
      // Friendlier message than the generic "save failed" so the user knows
      // exactly what went wrong.
      if (err?.code === '23505' || /plate_unique_per_account|duplicate key/i.test(err?.message || '')) {
        setSystemError('רכב עם מספר הרישוי הזה כבר קיים בחשבון שלך');
      } else {
        setSystemError('אירעה שגיאה בשמירת הרכב');
      }
      reportUserError('create_vehicle', err);
    }
    } finally {
      // Single point of cleanup — any throw or early return inside this
      // function releases the lock & clears the spinner, so a flaky
      // Capacitor plugin or unexpected error can't leave the form stuck.
      setSaving(false);
      submitLockRef.current = false;
    }
  };

  const handleAddAnother = () => {
    setShowSuccess(false);
    resetAll(); // also resets selectedCategory
    setSelectedMethod(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isSelected = (method) => selectedMethod === method;
  // If category has subcategories, require one to be selected before showing step 2+
  const categoryReady = selectedCategory !== null &&
    (!selectedCategory.hasSubcategories || selectedSubcategory !== null);
  useEffect(() => {
    if ((isDroneSubcategory || isGeneratorCategory) && selectedMethod !== 'manual') {
      setSelectedMethod('manual');
    }
  }, [isDroneSubcategory, isGeneratorCategory, selectedMethod]);
  const formVisible = categoryReady && (selectedMethod !== null || isDroneSubcategory || isGeneratorCategory);

  // Quick manufacturer list based on selected sub-category or category
  const quickManufacturers = selectedSubcategory
    ? (MANUFACTURERS_BY_SUBCATEGORY[selectedSubcategory.dbName] ?? null)
    : selectedCategory?.label === 'משאיות'
      ? MANUFACTURERS_BY_SUBCATEGORY['משאית']
      : null; // cars → use full DB-backed popover

  if (!isGuestRole && isViewOnly(role)) {
    return (
      <div dir="rtl" className="flex flex-col items-center justify-center py-20 text-center">
        <div className="rounded-2xl p-6 max-w-sm" style={{ background: C.infoBg, border: '1px solid #93C5FD' }}>
          <p className="font-bold text-lg mb-2" style={{ color: C.infoDark }}>אין לך הרשאה להוסיף כלי תחבורה</p>
          <p className="text-sm mb-4" style={{ color: C.infoDark }}>הצטרפת כחבר, תצוגה בלבד</p>
          <button onClick={() => navigate(-1)} className="px-6 py-2 rounded-xl font-bold text-sm text-white" style={{ background: '#2563EB' }}>חזרה</button>
        </div>
      </div>
    );
  }

  // Show the mini tour only on the user's very first visit to AddVehicle
  // (no existing vehicles). Guests are excluded. tour is for authenticated
  // first-time setup. Storage key is scoped so the dashboard tour and this
  // tour don't share a "seen" flag.
  // Gate on vehiclesLoaded to avoid a race: on mount existingVehicles starts
  // as [] and the DB fetch is async, so without this guard the tour flashes
  // for returning users before the real list arrives.
  const firstVehicleTour = !!isAuthenticated && !isGuest && vehiclesLoaded && existingVehicles.length === 0;

  return (
    <div dir="rtl">
      {/* Re-runs on every mount while the user has zero vehicles. Once
          they add even one, existingVehicles.length > 0 and the tour
          stops appearing. No localStorage flag. skip/finish are only
          in-session and the tour returns the next time they try. */}
      <FirstTimeTour
        enabled={firstVehicleTour}
        steps={ADD_VEHICLE_TOUR_STEPS}
        persistSeen={false}
      />

      <SignUpPromptDialog
        open={showSignUp}
        onClose={() => setShowSignUp(false)}
        reason="הירשם כדי לשמור רכבים לצמיתות ולגשת אליהם מכל מכשיר"
      />

      <VehicleCapReachedModal
        open={capReached}
        kind={capKind}
        planCap={accountPlan?.maxVehicles ?? null}
        onClose={() => setCapReached(false)}
        capacity={capacity}
      />

      <VehicleScanWizard
        open={showScanWizard}
        onClose={() => {
          setShowScanWizard(false);
          if (selectedMethod === 'scan') setSelectedMethod(null);
        }}
        vehicles={existingVehicles}
        accountId={accountId}
        userId={userId}
        onUpdateVehicle={() => {}}
        onExtracted={handleScanExtracted}
      />

      <VesselScanWizard
        open={showVesselScanWizard}
        onClose={() => {
          setShowVesselScanWizard(false);
          if (selectedMethod === 'scan') setSelectedMethod(null);
        }}
        accountId={accountId}
        userId={userId}
        onExtracted={handleVesselScanExtracted}
      />

      {/* Duplicate plate dialog */}
      {duplicateVehicle && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mx-auto">
              <AlertCircle className="h-7 w-7 text-amber-500" />
            </div>
            <h2 className="text-lg font-bold text-gray-900">רכב קיים במערכת</h2>
            <p className="text-gray-500 text-sm leading-relaxed">
              רכב עם מספר הרישוי{' '}
              <span className="font-semibold text-gray-800" dir="ltr">{form.license_plate}</span>{' '}
              כבר קיים במערכת.
              האם ברצונך לעדכן את פרטיו?
            </p>
            <div className="space-y-2 pt-1">
              <Button
                onClick={() => {
                  setDuplicateVehicle(null);
                  navigate(createPageUrl('EditVehicle') + '?id=' + duplicateVehicle.id);
                }}
                className="w-full bg-[#2D5233] hover:bg-[#1E3D24] text-white h-11"
              >
                כן, עדכן פרטים
              </Button>
              <Button
                onClick={() => setDuplicateVehicle(null)}
                variant="outline"
                className="w-full h-11 border-gray-200"
              >
                ביטול
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-match Modal. opens when the same plate digits exist in
          TWO different MoT registries (e.g. plate 229080 = 1965 Triumph
          Herald in inactive-no-model AND 2024 SCHMIDT street sweeper in
          CME). User picks the one they actually own. Visual register is
          INFO (sky blue), not warning (amber) — this isn't an error. */}
      <MultipleMatchDialog
        open={!!multipleMatches}
        plate={multipleMatches?.plate}
        matches={multipleMatches?.matches}
        onChoose={chooseMultiMatch}
        onCancel={cancelMultiMatch}
        titleId="av-multimatch-title"
      />

      {/* Category-mismatch Modal. opens when gov.il says the plate belongs
          to a different vehicle class than the one the user picked. */}
      {typeMismatch && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="mismatch-title">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto"
              style={{ background: C.yellowSoft }}>
              <span className="text-3xl" role="img" aria-label="warning">⚠️</span>
            </div>
            <div className="text-center space-y-2">
              <h2 id="mismatch-title" className="text-lg font-bold text-gray-900">
                סוג הרכב לא תואם לקטגוריה
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: C.gray500 }}>
                המספר <span dir="ltr" className="font-mono font-bold" style={{ color: C.error }}>{typeMismatch.pendingFields.license_plate || plateQuery}</span>
                {' '}שייך לפי משרד התחבורה ל
                <span className="font-bold" style={{ color: C.primary }}>{typeMismatch.detectedLabel}</span>,
                {' '}אבל בחרת בקטגוריה <span className="font-bold">{selectedCategory?.label}</span>.
              </p>
              <p className="text-xs" style={{ color: C.gray400 }}>
                כדי שהטסט, הביטוח והמפרט יהיו נכונים, מומלץ להחליף לקטגוריה הנכונה.
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-2">
              <button onClick={confirmSwitchCategory}
                className="w-full py-3 rounded-2xl font-bold text-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                style={{
                  background: `linear-gradient(135deg, ${C.primary} 0%, #4B7A53 100%)`,
                  color: '#fff',
                  boxShadow: '0 4px 16px rgba(45,82,51,0.25)',
                }}>
                העבר לקטגוריה: {typeMismatch.detectedLabel}
              </button>
              <button onClick={keepCurrentCategory}
                className="w-full py-2.5 rounded-2xl font-bold text-xs transition-all active:scale-[0.98]"
                style={{ background: '#fff', color: C.gray500, border: `1.5px solid ${C.gray200}` }}>
                השאר בקטגוריה "{selectedCategory?.label}" בכל זאת
              </button>
              <button onClick={cancelMismatch}
                className="w-full py-2 text-xs font-medium transition-colors"
                style={{ color: C.error }}>
                ביטול / בדוק את מספר הרישוי
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal */}
      {showSuccess && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="w-18 h-18 rounded-2xl flex items-center justify-center mx-auto"
              style={{ background: T.grad || T.primary, width: 72, height: 72, boxShadow: `0 8px 32px ${T.primary}40` }}>
              <PartyPopper className="h-9 w-9 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">
              {isGeneratorCategory ? 'הגנרטור נוסף' : isVesselCategory ? 'כלי השייט נוסף' : 'הרכב נוסף'}
            </h2>
            <p className="text-gray-500 text-sm leading-relaxed">
              {isGeneratorCategory
                ? 'עכשיו נעקוב יחד אחרי טיפולים, בדיקות, שעות עבודה ומסמכים.'
                : isVesselCategory
                  ? 'עכשיו נעקוב יחד אחרי כושר שייט, ביטוח ימי וטיפולים.'
                  : 'עכשיו נעקוב יחד אחרי טסט, ביטוח וטיפולים.'}
            </p>
            <div className="space-y-2 pt-2">
              <Button
                onClick={() => navigate(createPageUrl('Dashboard'))}
                className="w-full text-white h-11"
                style={{ background: T.primary }}
              >
                למסך הבית
              </Button>
              <Button
                onClick={handleAddAnother}
                variant="outline"
                className="w-full h-11 border-gray-200"
              >
                {isGeneratorCategory ? 'הוסף גנרטור נוסף' : isVesselCategory ? 'הוסף כלי שייט נוסף' : 'הוסף רכב נוסף'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Guest signup prompt - vehicle saved temporarily */}
      {showGuestSignup && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl p-6 max-w-xs w-full text-center shadow-2xl space-y-4">
            <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center"
              style={{ background: T.grad || C.grad, boxShadow: `0 6px 20px ${T.primary}30` }}>
              <CheckCircle2 className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-lg font-bold text-gray-900">{isVesselCategory ? 'כלי השייט נשמר!' : 'הרכב נשמר!'}</h2>
            <p className="text-sm leading-relaxed" style={{ color: C.gray500 }}>
              הפרטים נשמרו זמנית במכשיר שלך.
              <br />
              <strong style={{ color: C.gray700 }}>הירשם בחינם</strong> כדי שיישמרו לצמיתות, תקבל תזכורות ותוכל לגשת מכל מכשיר.
            </p>
            <Button
              onClick={() => { window.location.href = '/Auth'; }}
              className="w-full h-12 text-white rounded-2xl font-bold text-sm"
              style={{ background: T.grad || C.grad, color: '#fff', boxShadow: `0 4px 16px ${T.primary}35` }}
            >
              הירשם בחינם ושמור לצמיתות
            </Button>
            <button
              onClick={() => { setShowGuestSignup(false); navigate(createPageUrl('Dashboard')); }}
              className="w-full text-xs py-1 font-medium"
              style={{ color: C.gray400 }}
            >
              אמשיך כאורח בינתיים
            </button>
          </div>
        </div>
      )}

      {/*  Premium Hero Header  */}
      <div className="rounded-3xl p-4 pb-5 mb-5 relative overflow-hidden" dir="rtl"
        style={{ background: T.grad || C.grad, boxShadow: `0 8px 32px ${T.primary}30` }}>
        <div className="absolute -top-12 -left-12 w-44 h-44 rounded-full" style={{ background: 'rgba(255,255,255,0.07)' }} />
        <div className="absolute -bottom-6 -right-6 w-28 h-28 rounded-full" style={{ background: 'rgba(255,191,0,0.15)' }} />
        <div className="absolute top-8 right-1/3 w-2 h-2 rounded-full bg-white/25 animate-pulse" />
        <div className="absolute top-14 right-1/4 w-1.5 h-1.5 rounded-full" style={{ background: 'rgba(255,191,0,0.5)' }} />
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to={createPageUrl('Dashboard')}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center transition-all active:scale-95"
                style={{ background: 'rgba(255,255,255,0.2)', backdropFilter: 'blur(8px)' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
              </div>
            </Link>
            <div>
              <h1 className="text-lg font-bold text-white">הוספת כלי תחבורה</h1>
              <p className="text-[11px] font-medium" style={{ color: 'rgba(255,255,255,0.65)' }}>בחר סוג ומלא פרטים</p>
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: C.yellow, boxShadow: '0 4px 16px rgba(255,191,0,0.45)' }}>
            <Plus className="w-5 h-5" style={{ color: C.primaryDark }} />
          </div>
        </div>
        {/* Progress bar inside header */}
        <div className="relative z-10 mt-4 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.15)' }}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: !categoryReady ? '33%' : formVisible ? '100%' : '66%', background: C.yellow, boxShadow: '0 0 8px rgba(255,191,0,0.5)' }} />
          </div>
          <span className="text-[10px] font-bold shrink-0" style={{ color: 'rgba(255,255,255,0.7)' }}>
            {!categoryReady ? '1/3' : formVisible ? '3/3' : '2/3'}
          </span>
        </div>
      </div>

      {/*  Step 1: Vehicle type  */}
      <div className="mb-6" data-tour="av-category">
        <h2 className="font-bold text-lg mb-3 text-center" style={{ color: C.text }}>בחר סוג כלי רכב</h2>
        <VehicleTypeSelector
          variant="tabs"
          value={form.vehicle_type_id}
          onChange={handleVehicleTypeChange}
          accountId={accountId}
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => {
            setSelectedCategory(cat);
            setSelectedSubcategory(null);
            setShowAddSub(false);
            setNewSubName('');
            setUsageMetric(cat.usageMetric);
            // reset method if not allowed for this category
            if (selectedMethod && !cat.methods.includes(selectedMethod)) {
              setSelectedMethod(null);
            }
          }}
        />
        {!selectedCategory && (
          <p className="text-xs mt-2" style={{ color: T.muted }}>← בחר סוג כלי רכב כדי להמשיך</p>
        )}
        {/* Sub-category picker */}
        {selectedCategory?.hasSubcategories && (
          <div className="mt-4 rounded-2xl border-2 p-4 transition-all duration-300"
            style={{
              borderColor: !selectedSubcategory ? T.yellow : T.accent,
              background: !selectedSubcategory ? T.yellowSoft : T.light,
            }}>
            <div className="flex items-center gap-2 mb-3" dir="rtl">
              <div className="w-6 h-6 rounded-full text-xs flex items-center justify-center font-bold shrink-0 transition-colors"
                style={{ background: !selectedSubcategory ? T.yellow : T.accent, color: !selectedSubcategory ? T.primaryDark || C.primaryDark : C.card }}>
                {selectedSubcategory
                  ? <Check className="h-3 w-3" />
                  : '!'}
              </div>
              <span className="text-sm font-bold" style={{ color: T.text }}>
                בחר תת-קטגוריה
                {!selectedSubcategory && <span style={{ color: T.yellow }} className="mr-0.5">*</span>}
              </span>
              {!selectedSubcategory && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                  style={{ color: T.primary, background: T.light, border: `1px solid ${T.border}` }}>
                  נדרש להמשך
                </span>
              )}
              {selectedSubcategory && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                  style={{ color: T.primary, background: T.light, border: `1px solid ${T.border}` }}>
                  {selectedSubcategory.label} ✓
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                ...(selectedCategory.label === 'אופנועים'
                  ? MOTO_SUBCATEGORIES
                  : selectedCategory.label === 'כלי שייט'
                    ? BOAT_SUBCATEGORIES
                    : selectedCategory.label === 'כלי שטח'
                      ? OFFROAD_SUBCATEGORIES
                      : selectedCategory.label === 'כלי צמ"ה'
                        ? CME_SUBCATEGORIES
                        : selectedCategory.label === 'כלי טיס'
                          ? AVIATION_SUBCATEGORIES
                          : SPECIAL_SUBCATEGORIES),
                ...(customSubcategories[selectedCategory.label] || []),
              ].map(sub => {
                const active = selectedSubcategory?.label === sub.label;
                return (
                  <button
                    key={sub.label}
                    type="button"
                    onClick={() => {
                      setSelectedSubcategory(sub);
                      setUsageMetric(sub.usageMetric);
                      handleVehicleTypeChange('', sub.dbName, sub.usageMetric);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-medium transition-all duration-150 active:scale-95"
                    style={active
                      ? { background: T.primary, borderColor: T.primary, color: '#fff', boxShadow: `0 2px 8px ${T.primary}30` }
                      : { background: '#fff', borderColor: C.gray300, color: C.gray700 }
                    }
                  >
                    {active && <Check className="h-3 w-3 shrink-0" />}
                    {sub.label}
                  </button>
                );
              })}

              {/* Add custom chip */}
              {showAddSub ? (
                <div className="flex items-center gap-1.5 bg-white border-2 border-[#2D5233] rounded-full px-2 py-0.5">
                  <input
                    autoFocus
                    value={newSubName}
                    onChange={e => setNewSubName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        if (!newSubName.trim()) return;
                        const newSub = { label: newSubName.trim(), dbName: selectedCategory?.dbName || newSubName.trim(), usageMetric: selectedCategory?.usageMetric || 'קילומטרים' };
                        setCustomSubcategories(prev => ({
                          ...prev,
                          [selectedCategory.label]: [...(prev[selectedCategory.label] || []), newSub],
                        }));
                        setSelectedSubcategory(newSub);
                        handleVehicleTypeChange('', newSub.dbName, newSub.usageMetric);
                        setNewSubName('');
                        setShowAddSub(false);
                      }
                      if (e.key === 'Escape') { setShowAddSub(false); setNewSubName(''); }
                    }}
                    placeholder="שם..."
                    className="text-sm w-24 outline-none bg-transparent text-[#2D5233] placeholder:text-[#2D5233]/40"
                  />
                  <button
                    type="button"
                    disabled={!newSubName.trim()}
                    onClick={() => {
                      if (!newSubName.trim()) return;
                      const newSub = { label: newSubName.trim(), dbName: selectedCategory?.dbName || newSubName.trim(), usageMetric: selectedCategory?.usageMetric || 'קילומטרים' };
                      setCustomSubcategories(prev => ({
                        ...prev,
                        [selectedCategory.label]: [...(prev[selectedCategory.label] || []), newSub],
                      }));
                      setSelectedSubcategory(newSub);
                      handleVehicleTypeChange('', newSub.dbName, newSub.usageMetric);
                      setNewSubName('');
                      setShowAddSub(false);
                    }}
                    className="text-[#2D5233] hover:text-[#1E3D24] disabled:opacity-30 font-bold text-xs"
                  >
                    ✓
                  </button>
                  <button type="button" onClick={() => { setShowAddSub(false); setNewSubName(''); }}
                    className="text-gray-400 hover:text-gray-600 text-xs">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAddSub(true)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-gray-300 text-xs text-gray-500 hover:border-[#4B7A53] hover:text-[#4B7A53] transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  הוסף
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/*  Step 2: Method selection. Hidden for generators, which are
          manual-entry only (no plate lookup / no scan) and jump straight
          to the form, so a single-option chooser would be dead UI.  */}
      {!isGeneratorCategory && (
      <div className={`transition-all duration-300 ${categoryReady ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
      <h2 className="font-bold text-lg mb-4 text-center" style={{ color: C.text }}>איך תרצה להוסיף?</h2>
      <div className="space-y-3 mb-6" data-tour="av-methods">

        {/* 1. Plate lookup - only if category supports it */}
        {selectedCategory?.methods.includes('plate') && (
        <div
          data-tour="av-plate-card"
          className={`rounded-2xl border-2 bg-white p-4 transition-all duration-200 ${isSelected('plate') ? 'border-[#003DA5] shadow-md' : 'border-gray-200 hover:border-blue-300 cursor-pointer'}`}
          onClick={() => !isSelected('plate') && setSelectedMethod('plate')}
        >
          {/* Compact header - same layout as cards 2 & 3 */}
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0 border border-blue-100">
              <Search className="h-5 w-5 text-[#003DA5]" />
            </div>
            <div>
              <p className="font-semibold text-gray-800 text-sm">
                {selectedCategory?.label === 'כלי טיס' ? '🔍 חיפוש לפי מספר רישום' : '🔍 חיפוש לפי מספר רכב'}
              </p>
              <p className="text-xs text-gray-500">ממלא את הפרטים אוטומטית</p>
            </div>
          </div>

          {/* Plate input - only shown when this card is selected. Uses the
              shared <VehicleCheckPlateInput /> so the IL strip + flag here
              matches every other plate in the app (LicensePlate display,
              Dashboard hero, VehicleCheck page). */}
          {isSelected('plate') && (
            <div className="mt-4" onClick={e => e.stopPropagation()}>
              <div className="flex gap-2 items-stretch">
                <div className="flex-1">
                  {selectedCategory?.label === 'כלי טיס' ? (
                    <AviationPlateInput
                      value={plateQuery}
                      onChange={v => { setPlateQuery(v); setLookupStatus('idle'); }}
                      onEnter={handleLookup}
                      disabled={lookupStatus === 'loading'}
                      autoFocus
                    />
                  ) : (
                    <VehicleCheckPlateInput
                      value={plateQuery}
                      onChange={v => { setPlateQuery(v); setLookupStatus('idle'); }}
                      onEnter={handleLookup}
                      disabled={lookupStatus === 'loading'}
                      autoFocus
                      compact
                    />
                  )}
                </div>
                <Button
                  type="button"
                  onClick={e => { e.stopPropagation(); handleLookup(); }}
                  disabled={lookupStatus === 'loading' || !plateQuery.trim()}
                  className="bg-[#003DA5] hover:bg-[#002d7a] text-white h-10 px-4 gap-2 shrink-0"
                >
                  {lookupStatus === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  {selectedCategory?.label === 'כלי טיס' ? 'מצא כלי טיס' : 'מצא רכב'}
                </Button>
              </div>
              <p className="text-[11px] text-gray-400 mt-2">
                {selectedCategory?.label === 'כלי טיס'
                  ? 'הנתונים מגיעים ישירות ממאגר רת"א (רשות התעופה האזרחית)'
                  : 'הנתונים מגיעים ישירות ממשרד התחבורה'}
              </p>

              {lookupStatus === 'found' && (
                <div className="mt-2 flex items-center gap-2 text-sm text-green-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  הפרטים מולאו אוטומטית, ניתן לערוך לפני השמירה
                </div>
              )}
              {lookupStatus === 'not_found' && (
                // Richer copy than the original one-liner so a user
                // confronted with "no data" knows the most common
                // reason (no test in 2+ years → ministry drops the
                // record from the public dataset) before deciding
                // whether to retype, fill manually, or contact us.
                <div className="mt-2 flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <div className="flex-1 text-xs leading-relaxed">
                    <p className="font-bold text-sm">לא נמצאו נתונים לרכב הזה</p>
                    <p className="mt-1">בדוק שהמספר שהוקלד נכון. אם הרכב לא עבר טסט מעל שנתיים, משרד התחבורה לא מציג את הנתונים שלו ולכן ככל הנראה לא נמצא. אפשר להמשיך ולמלא ידנית למטה.</p>
                    <a
                      href={createPageUrl('Contact')}
                      className="inline-block mt-2 font-bold underline underline-offset-2 hover:no-underline"
                    >
                      או השאר פנייה ואנחנו נבדוק
                    </a>
                  </div>
                </div>
              )}
              {lookupStatus === 'registry_down' && (
                <div className="mt-2 flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <div className="flex-1 text-xs leading-relaxed">
                    <p className="font-bold text-sm">משרד התחבורה לא זמין כרגע</p>
                    <p className="mt-1">יש תקלה במאגר הרכבים של משרד התחבורה, ולכן אי אפשר למלא את פרטי הרכב אוטומטית. התקלה אצלם ולא אצלנו. אפשר להמשיך ולמלא ידנית למטה, או לנסות שוב מאוחר יותר.</p>
                  </div>
                </div>
              )}
              {lookupStatus === 'error' && (
                <div className="mt-2 flex items-center gap-2 text-sm text-red-600">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  אירעה שגיאה בשליפת הנתונים, ניתן להזין ידנית
                </div>
              )}
              {lookupStatus === 'quota' && (
                <PlateQuotaNotice
                  verdict={quotaVerdict}
                  tail="אפשר להמשיך ולמלא את הפרטים ידנית למטה."
                />
              )}
            </div>
          )}
        </div>
        )}

        {/* 2. AI scan — gated by aiScanAllowed. When the global flag is
            off (admin-controlled via app_config.scan_extraction_enabled),
            the tile renders disabled with a "כרגע לא זמין" badge instead
            of opening a wizard that would just fail at the extract step. */}
        {selectedCategory?.methods.includes('scan') && (
        <div
          className={`rounded-2xl border-2 p-4 transition-all duration-200 ${aiScanAllowed
            ? `bg-white cursor-pointer ${isSelected('scan') ? 'border-amber-400 shadow-md' : 'border-gray-200 hover:border-amber-300'}`
            : 'bg-gray-50 border-gray-200 cursor-not-allowed opacity-70'}`}
          onClick={aiScanAllowed ? () => selectMethod('scan') : undefined}
          aria-disabled={!aiScanAllowed}
          dir="rtl"
        >
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
              style={{ background: aiScanAllowed ? C.warnBg : C.gray100, borderColor: aiScanAllowed ? C.warnBorder : C.gray200 }}>
              <FileText className="h-5 w-5" style={{ color: aiScanAllowed ? C.warn : C.gray400 }} />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-gray-800 text-sm flex items-center gap-1.5 flex-wrap">
                📷 סריקת רישיון רכב
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: C.yellow, color: C.primaryDark }}>AI</span>
                {!aiScanAllowed && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-600">
                    כרגע לא זמין
                  </span>
                )}
              </p>
              <p className="text-xs text-gray-500">{aiScanAllowed ? 'מילוי אוטומטי של הפרטים' : 'נחזור בקרוב — בינתיים השתמש בחיפוש לפי מספר רכב או בהזנה ידנית'}</p>
            </div>
            <ChevronLeft className="w-5 h-5 shrink-0 text-gray-400" />
          </div>
        </div>
        )}

        {/* 3. Manual */}
        <div
          className={`rounded-2xl border-2 bg-white p-4 transition-all duration-200 cursor-pointer ${isSelected('manual') ? 'border-gray-400 shadow-md' : 'border-gray-200 hover:border-gray-300'}`}
          onClick={() => selectMethod('manual')}
          dir="rtl"
        >
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-200">
              <PenLine className="h-5 w-5 text-gray-500" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-gray-800 text-sm">✏️ הוספה ידנית</p>
              <p className="text-xs text-gray-500">הזנת פרטים באופן עצמאי</p>
            </div>
            <ChevronLeft className="w-5 h-5 shrink-0 text-gray-400" />
          </div>
        </div>
      </div>
      </div>
      )}{/* end step-2 wrapper */}

      {/*  Vehicle form (revealed after method selection)  */}
      <div
        ref={formRef}
        className={`transition-all duration-400 ${formVisible ? 'opacity-100 translate-y-0' : 'opacity-0 pointer-events-none translate-y-4'}`}
        style={{ transitionProperty: 'opacity, transform' }}
      >
        {formVisible && (
          <>
            {/* Draft resume prompt */}
            {draft.showResume && (
              <div className="rounded-2xl p-3.5 mb-4 flex items-center justify-between"
                style={{ background: C.warnSubtle, border: `1.5px solid ${C.warnBorder}`, boxShadow: '0 2px 8px rgba(217,119,6,0.08)' }} dir="rtl">
                <p className="text-xs font-bold" style={{ color: C.warnDark }}>רוצה להמשיך מאיפה שהפסקת?</p>
                <div className="flex gap-2">
                  <button onClick={draft.resumeDraft}
                    className="text-[11px] font-bold px-3 py-1.5 rounded-xl transition-all active:scale-95"
                    style={{ background: T.primary, color: '#fff' }}>המשך טיוטה</button>
                  <button onClick={draft.discardDraft}
                    className="text-[11px] font-bold px-3 py-1.5 rounded-xl transition-all active:scale-95"
                    style={{ background: C.gray100, color: C.gray500 }}>התחל מחדש</button>
                </div>
              </div>
            )}

            {/* Step header - premium */}
            <div className="flex items-center justify-between mb-4" dir="rtl">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-xl" style={{ color: T.text }}>{isGeneratorCategory ? 'פרטי הגנרטור' : 'פרטי הרכב'}</h2>
                {draft.showSaved && (
                  <span className="text-[10px] font-bold flex items-center gap-1 draft-saved"
                    style={{ color: '#059669' }}>
                    <Check className="w-3 h-3" /> נשמר
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => { resetAll(); setSelectedMethod(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                className="text-xs flex items-center gap-1.5 font-bold px-3 py-1.5 rounded-full transition-all active:scale-95"
                style={{ background: C.gray100, color: C.gray500 }}
              >
                <X className="h-3 w-3" />
                שנה שיטה
              </button>
            </div>
            {autofillFields.size > 0 && (
              <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded-xl" style={{ background: C.successSubtle, border: `1px solid ${C.successLighter}` }}>
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: '#059669' }} />
                <span className="text-xs font-bold" style={{ color: C.successDark }}>{autofillFields.size} שדות מולאו אוטומטית</span>
              </div>
            )}

            <div className="p-4 sm:p-6 rounded-3xl" style={{ background: '#FAFAF8', border: '1.5px solid #E8E0D4', boxShadow: '0 2px 16px rgba(0,0,0,0.04)' }}>
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* Photo. gallery input on the preview + native camera button below.
                    Capacitor's WebView ignores capture="environment" on <input>, so
                    direct camera access needs the Capacitor Camera plugin (which
                    FileOrCameraUpload wraps). Two tap targets avoids forcing either. */}
                <div className="flex flex-col items-center gap-2">
                  <div className="relative w-full">
                    <label className="cursor-pointer block">
                      <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
                      {photoPreview ? (
                        <img src={photoPreview} alt="" className="w-full h-32 rounded-2xl object-cover border-2 border-gray-200" />
                      ) : (
                        <div className="w-full h-32 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-all duration-200"
                          style={{ borderColor: T.border, background: T.light }}>
                          <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: T.primary }}>
                            <Camera className="h-6 w-6 text-white" />
                          </div>
                          <span className="text-sm font-bold" style={{ color: T.primary }}>צרף תמונה מהגלריה</span>
                          <span className="text-[10px]" style={{ color: T.muted }}>או לחץ למטה לצילום</span>
                        </div>
                      )}
                    </label>
                  </div>
                  <FileOrCameraUpload
                    accept="image/*"
                    onChange={handlePhoto}
                    label={photoPreview ? 'החלף תמונה' : 'בחר מהגלריה'}
                    className="w-full"
                  />
                </div>

                {/*  Form fields  */}
                {isGeneratorCategory ? (
                  <GeneratorFields form={form} handleChange={handleChange} errors={errors} clearError={clearError} />
                ) : (
                <div className="space-y-3" dir="rtl">
                  {/* כינוי + מספר רישוי - 2 columns */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>{isVesselCategory ? 'כינוי' : 'כינוי'}</Label>
                      <Input
                        value={form.nickname}
                        onChange={e => handleChange('nickname', e.target.value)}
                        onClear={() => handleChange('nickname', '')}
                        placeholder={isVesselCategory ? 'היאכטה שלי' : 'הקורולה שלי'}
                      />
                    </div>
                    {/* 2026-05-17: license plate hidden for מוטוקרוס.
                        Track-only motorcycles don't have road registration,
                        so requiring (or even showing) a plate field made no
                        sense and prevented users from saving the vehicle. */}
                    {hasRegistration && (
                      <div data-field="license_plate">
                        <Label>
                          {isVesselCategory
                            ? 'מספר זיהוי'
                            : isAviationCategory
                              ? (isDroneSubcategory ? 'מזהה / מספר סידורי' : 'סימן רישום')
                              : 'מספר רישוי'}
                          {' '}<span className="text-red-400">*</span>
                        </Label>
                        <Input
                          value={form.license_plate}
                          onChange={e => { handleChange('license_plate', e.target.value); clearError('license_plate'); }}
                          onClear={() => handleChange('license_plate', '')}
                          dir="ltr"
                          placeholder={
                            isVesselCategory
                              ? 'IL-12345'
                              : isAviationCategory
                                ? (isDroneSubcategory ? 'DJI-MINI-12345' : '4X-AIU')
                                : '00-000-00'
                          }
                          error={!!errors.license_plate}
                          className={autofillCls('license_plate', autofillFields)}
                        />
                        <AutofillHint name="license_plate" autofillFields={autofillFields} />
                        <FieldError message={errors.license_plate} />
                      </div>
                    )}
                  </div>

                  {/* יצרן + דגם - 2 columns */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>יצרן</Label>
                      {form.manufacturer && !form.manufacturer_id && !quickManufacturers ? (
                        <>
                          <div className="flex gap-2">
                            <Input
                              value={form.manufacturer}
                              onChange={e => handleChange('manufacturer', e.target.value)}
                              className={`flex-1 ${autofillCls('manufacturer', autofillFields)}`}
                            />
                            <Button
                              type="button" variant="outline" size="sm" className="shrink-0 text-xs"
                              onClick={() => { handleChange('manufacturer', ''); setAutofillFields(prev => { const s = new Set(prev); s.delete('manufacturer'); return s; }); }}
                            >שנה</Button>
                          </div>
                          <AutofillHint name="manufacturer" autofillFields={autofillFields} />
                        </>
                      ) : (
                        <ManufacturerSelector
                          value={form.manufacturer_id}
                          selectedName={form.manufacturer}
                          onChange={handleManufacturerChange}
                          accountId={accountId}
                          quickManufacturers={quickManufacturers}
                        />
                      )}
                    </div>
                    <div>
                      <Label>דגם</Label>
                      <Input
                        value={form.model}
                        onChange={e => handleChange('model', e.target.value)}
                        onClear={() => handleChange('model', '')}
                        className={autofillCls('model', autofillFields)}
                      />
                      <AutofillHint name="model" autofillFields={autofillFields} />
                    </div>
                  </div>

                  {/* שנת ייצור + סוג דלק / יצרן מנוע - 2 columns */}
                  <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>שנת ייצור</Label>
                    <SelectWithClear
                      value={form.year ? String(form.year) : ''}
                      onValueChange={v => handleChange('year', v)}
                      onClear={() => handleChange('year', '')}
                      placeholder="בחר שנה"
                      triggerClassName={autofillCls('year', autofillFields)}
                    >
                      <SelectContent className="max-h-60">
                        {Array.from(
                          { length: new Date().getFullYear() - 1950 + 1 },
                          (_, i) => new Date().getFullYear() - i
                        ).map(y => (
                          <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                        ))}
                      </SelectContent>
                    </SelectWithClear>
                    <AutofillHint name="year" autofillFields={autofillFields} />
                    {(() => {
                      // Category hint derived from getTestPolicy (single source
                      // of truth) — never from is_vintage, which is age-based and
                      // wrongly conflated "30+ car" with "collector / 6-monthly".
                      const pol = getTestPolicy(form);
                      if (!pol.label) return null;
                      const freq = pol.frequencyMonths === 6 ? 'טסט כל חצי שנה'
                        : pol.frequencyMonths === 12 ? 'טסט שנתי' : '';
                      return (
                        <p className="text-xs text-purple-600 mt-1 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          {pol.label}{freq ? `, ${freq}` : ''}
                        </p>
                      );
                    })()}
                  </div>
                  <div>
                    {isVesselCategory ? (
                      <>
                        <Label>יצרן מנוע</Label>
                        <SelectWithClear
                          value={form.engine_manufacturer}
                          onValueChange={v => handleChange('engine_manufacturer', v)}
                          onClear={() => handleChange('engine_manufacturer', '')}
                          placeholder="בחר יצרן..."
                        >
                          <SelectContent>
                            {['Yamaha', 'Mercury', 'Volvo Penta', 'Yanmar', 'Honda Marine', 'Suzuki Marine', 'Tohatsu', 'Evinrude', 'Mercruiser', 'Cummins', 'Caterpillar', 'Nanni', 'Vetus', 'אחר'].map(m => (
                              <SelectItem key={m} value={m}>{m}</SelectItem>
                            ))}
                          </SelectContent>
                        </SelectWithClear>
                        {form.engine_manufacturer === 'אחר' && (
                          <Input className="mt-2" placeholder="שם היצרן" value={form.engine_manufacturer_other || ''} onChange={e => handleChange('engine_manufacturer_other', e.target.value)} />
                        )}
                      </>
                    ) : (
                      <>
                        <Label>סוג דלק</Label>
                        <SelectWithClear
                          value={form.fuel_type}
                          onValueChange={v => handleChange('fuel_type', v)}
                          onClear={() => handleChange('fuel_type', '')}
                          placeholder="בחר"
                          triggerClassName={autofillCls('fuel_type', autofillFields)}
                        >
                          <SelectContent>
                            {/* Aviation fuels are functionally a separate
                                taxonomy from road fuels — AVGAS 100LL for
                                piston aircraft, Jet-A1 for turbines, plus
                                a few smaller categories. Showing "בנזין /
                                סולר / חשמלי" for a Cessna would be wrong. */}
                            {(isAviationCategory && !isDroneSubcategory
                              ? ['AVGAS 100LL', 'AVGAS 100', 'Jet-A1', 'MOGAS (95)', 'דיזל אווירי', 'חשמלי']
                              : isDroneSubcategory
                                ? ['חשמלי / סוללה']
                                : ['בנזין', 'סולר', 'חשמלי', 'היברידי', 'גז']
                            ).map(f => (
                              <SelectItem key={f} value={f}>{f}</SelectItem>
                            ))}
                          </SelectContent>
                        </SelectWithClear>
                        <AutofillHint name="fuel_type" autofillFields={autofillFields} />
                      </>
                    )}
                  </div>
                  </div>{/* end grid שנה+דלק/מנוע */}

                  {/* טסט + ביטוח + ק"מ/שעות + חברת ביטוח - 2x2 grid.
                      2026-05-17: השורה של תאריך טסט וחידוש ביטוח מוסתרת
                      למוטוקרוס. הוא לא ניתן לרישוי בכביש, ולכן אין לו
                      טסט שנתי ואין חובת ביטוח חובה. השאר (ק"מ + חברת
                      ביטוח) ממשיך להופיע כי הוא כללי. */}
                  {/* Removed-from-road note: a finally-cancelled vehicle has
                      no valid annual test or compulsory insurance, so we tell
                      the user these fields are optional (they stay visible and
                      fillable — some owners track historical dates). */}
                  {hasRegistration && form.is_road_removed && (
                    <div
                      className="rounded-xl px-3 py-2 text-xs leading-relaxed mb-1"
                      style={{ background: C.warnSubtle, border: `1.5px solid ${C.warnBorder}`, color: C.warnDark }}
                      dir="rtl"
                    >
                      רכב זה מסומן כ<strong>מורד מהכביש</strong> ברישומי משרד התחבורה
                      {form.road_removed_date ? ` (תאריך ביטול: ${form.road_removed_date})` : ''}.
                      {' '}מילוי תאריך טסט או ביטוח אינו חובה.
                    </div>
                  )}
                  {hasRegistration && (
                    <div className={`grid gap-3 ${isAviationCategory ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      {/* Aircraft don't have an annual road-test equivalent
                          this app manages (CofA / annual inspection live in
                          CAMO systems per PM scope), so we drop the date
                          field entirely for aviation and leave only the
                          insurance row. */}
                      {!isAviationCategory && (
                        <div>
                          <Label>{isVesselCategory ? 'כושר שייט' : isCmeCategory ? CME_LICENCE_WORD : 'תאריך טסט'}</Label>
                          <DateInput
                            value={form.test_due_date}
                            onChange={e => handleChange('test_due_date', e.target.value)}
                            className={autofillCls('test_due_date', autofillFields)}
                          />
                          <AutofillHint name="test_due_date" autofillFields={autofillFields} />
                        </div>
                      )}
                      <div>
                        <Label>
                          {isVesselCategory
                            ? 'תוקף ביטוח ימי'
                            : isAviationCategory
                              ? 'תוקף ביטוח אווירי'
                              : 'חידוש ביטוח'}
                        </Label>
                        <DateInput
                          value={form.insurance_due_date}
                          onChange={e => handleChange('insurance_due_date', e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  {/* Inspection report ("תסקיר") — periodic safety
                      certificate required by law for כלי צמ"ה only
                      (forklifts, excavators, telehandlers, cranes,
                      rollers). Hidden for every other category
                      including private cars / motorcycles / vessels —
                      previously the field appeared everywhere and just
                      cluttered the form. NULL = no reminder fires. */}
                  {isCmeCategory && (
                    <div>
                      <Label>תסקיר (אופציונלי)</Label>
                      <DateInput
                        value={form.inspection_report_expiry_date}
                        onChange={e => handleChange('inspection_report_expiry_date', e.target.value)}
                      />
                      <p className="text-[11px] text-gray-500 mt-1">
                        תוקף תסקיר תקינות תקופתי. תקבל/י התראה לפני שהוא פג.
                      </p>
                    </div>
                  )}

                  {/* 2026-05-17: כשמדובר במוטוקרוס, ה-grid עובר לעמודה
                      אחת — חברת ביטוח לא רלוונטית והשדה הוסר. שדה
                      הק"מ או שעות נשאר כי הוא לא תלוי ברישוי. */}
                  <div className={hasRegistration ? "grid grid-cols-2 gap-3" : ""}>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label className="mb-0">{usageMetric === 'שעות מנוע' ? 'שעות מנוע' : 'קילומטראז׳'}</Label>
                        {isOffroadCategory && (
                          <button type="button"
                            onClick={() => setUsageMetric(m => m === 'קילומטרים' ? 'שעות מנוע' : 'קילומטרים')}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full transition-all active:scale-95"
                            style={{ background: C.successSubtle, color: '#059669', border: `1px solid ${C.successLighter}` }}>
                            {usageMetric === 'קילומטרים' ? 'עבור לשעות מנוע' : 'עבור לק"מ'}
                          </button>
                        )}
                      </div>
                      {usageMetric === 'שעות מנוע' ? (
                        <Input type="number" min="0" step="1" inputMode="numeric" value={form.current_engine_hours} onChange={e => handleChange('current_engine_hours', e.target.value)} placeholder="0" dir="ltr" />
                      ) : (
                        <>
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            value={form.current_km}
                            onChange={e => handleChange('current_km', e.target.value)}
                            placeholder="0"
                            dir="ltr"
                            className={autofillCls('current_km', autofillFields)}
                          />
                          <AutofillHint
                            name="current_km"
                            autofillFields={autofillFields}
                            message="ק&quot;מ אחרון מתוצאות הטסט במשרד התחבורה"
                          />
                        </>
                      )}
                    </div>
                    {hasRegistration && (
                      <div>
                        <Label>{isVesselCategory ? 'חברת ביטוח ימי' : 'חברת ביטוח'}</Label>
                        <SelectWithClear
                          value={form.insurance_company}
                          onValueChange={v => handleChange('insurance_company', v)}
                          onClear={() => handleChange('insurance_company', '')}
                          placeholder="בחר חברה..."
                        >
                          <SelectContent>
                            {(() => {
                              const catLabel = selectedCategory?.label;
                              if (catLabel === 'כלי שייט')
                                return ['הכשרה', 'כלל', 'הפניקס', 'הראל', 'איילון', 'מגדל', 'שירביט', 'AIG', 'אחר'];
                              if (catLabel === 'אופנועים')
                                return ['הפול', 'הפניקס', 'הראל', 'מנורה מבטחים', 'כלל', 'AIG', 'אחר'];
                              if (catLabel === 'משאיות')
                                return ['הכשרה', 'הפניקס', 'כלל', 'הראל', 'מגדל', 'איילון', 'שירביט', 'מנורה מבטחים', 'AIG', 'אחר'];
                              if (catLabel === 'כלי שטח')
                                return ['הפניקס', 'כלל', 'הראל', 'מגדל', 'איילון', 'AIG', 'שירביט', 'אחר'];
                              // רכב פרטי + מיוחדים
                              return ['הפניקס', 'כלל', 'ישיר', 'מגדל', 'הראל', 'איילון', 'ליברה', 'שלמה ביטוח', 'ווישור', 'AIG', 'שומרה', 'הכשרה', 'מנורה מבטחים', 'ביטוח חקלאי', 'שירביט', 'אחר'];
                            })().map(c => (
                              <SelectItem key={c} value={c}>{c}</SelectItem>
                            ))}
                          </SelectContent>
                        </SelectWithClear>
                        {form.insurance_company === 'אחר' && (
                          <Input className="mt-2" placeholder="שם החברה" value={form.insurance_company_other} onChange={e => handleChange('insurance_company_other', e.target.value)} />
                        )}
                      </div>
                    )}
                  </div>{/* end grid ק"מ+ביטוח */}

                  {hasRegistration && (
                    <LeasingCompanyField
                      value={form.leasing_company}
                      onChange={(v) => handleChange('leasing_company', v)}
                      highlight={isLeasingOwnership(form.ownership)}
                    />
                  )}

                  {/* גורם מטפל — מוסך / טכנאי / ספק שירות. אופציונלי, לכל סוגי הרכב והחשבונות. */}
                  <div>
                    <Label>גורם מטפל (אופציונלי)</Label>
                    <Input
                      value={form.technician_name || ''}
                      onChange={e => handleChange('technician_name', e.target.value)}
                      placeholder="מוסך / טכנאי / ספק שירות"
                    />
                  </div>

                  {/* דגל + מרינה - vessels only */}
                  {isVesselCategory && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>דגל מדינה</Label>
                        <CountryFlagSelect
                          value={form.flag_country}
                          onChange={v => handleChange('flag_country', v)}
                        />
                      </div>
                      <div>
                        <Label>מרינת עגינה</Label>
                        {!form.marina_abroad ? (
                          <Select value={form.marina} onValueChange={v => {
                            if (v === '__abroad') { handleChange('marina', ''); handleChange('marina_abroad', true); }
                            else { handleChange('marina', v); handleChange('marina_abroad', false); }
                          }}>
                            <SelectTrigger className="h-11"><SelectValue placeholder="בחר מרינה..." /></SelectTrigger>
                            <SelectContent dir="rtl">
                              {['מרינה הרצליה','מרינה אשקלון','מרינה אשדוד','מרינה יפו','מרינה עתלית','מרינה חיפה','מרינה עכו','מרינה אילת','מרינה קיסריה','מרינה נתניה'].map(m => (
                                <SelectItem key={m} value={m}>{m}</SelectItem>
                              ))}
                              <SelectItem value="__abroad">🌍 מרינה בחו"ל...</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <div className="space-y-1.5">
                            <Input placeholder="שם המרינה בחו״ל..."
                              value={form.marina}
                              onChange={e => handleChange('marina', e.target.value)}
                              className="h-11"
                            />
                            <button type="button" onClick={() => { handleChange('marina', ''); handleChange('marina_abroad', false); }}
                              className="text-[10px] font-bold underline text-gray-400">
                              חזרה לרשימת מרינות בישראל
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Safety Equipment - vessels only */}
                  {selectedCategory?.label === 'כלי שייט' && (
                    <div>
                      <div className="border border-cyan-200 bg-cyan-50 rounded-xl p-4 space-y-3">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-base">⚓</span>
                          <span className="font-semibold text-cyan-800 text-sm">בטיחות וציוד</span>
                          <span className="text-xs text-cyan-600 font-normal">(אופציונלי)</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <Label className="text-cyan-900 text-xs font-semibold">🔴 תוקף ציוד פירוטכניקה</Label>
                            <DateInput value={form.pyrotechnics_expiry_date} onChange={e => handleChange('pyrotechnics_expiry_date', e.target.value)} className="mt-1 bg-white border-cyan-200" />
                            <AiDateScan onDateExtracted={d => handleChange('pyrotechnics_expiry_date', d)} label="📷 סרוק תוקף" />
                          </div>
                          <div className="col-span-1 sm:col-span-2">
                            <Label className="text-cyan-900 text-xs font-semibold">🧯 מטפי כיבוי</Label>
                            {(form.fire_extinguishers || [{ date: form.fire_extinguisher_expiry_date || '' }]).map((ext, i) => (
                              <div key={i} className="flex items-center gap-2 mt-1.5">
                                <span className="text-[10px] font-bold text-cyan-700 shrink-0">מטף {i + 1}</span>
                                <DateInput
                                  value={ext.date || ''}
                                  onChange={e => {
                                    const list = [...(form.fire_extinguishers || [{ date: form.fire_extinguisher_expiry_date || '' }])];
                                    list[i] = { ...list[i], date: e.target.value };
                                    handleChange('fire_extinguishers', list);
                                    if (i === 0) handleChange('fire_extinguisher_expiry_date', e.target.value);
                                  }}
                                  className="bg-white border-cyan-200 flex-1"
                                />
                                {i > 0 && (
                                  <button type="button" onClick={() => {
                                    const list = [...(form.fire_extinguishers || [])];
                                    list.splice(i, 1);
                                    handleChange('fire_extinguishers', list);
                                  }} className="text-red-400 text-xs font-bold px-1">✕</button>
                                )}
                              </div>
                            ))}
                            <div className="flex items-center gap-3 mt-2">
                              <button type="button" onClick={() => {
                                const list = [...(form.fire_extinguishers || [{ date: form.fire_extinguisher_expiry_date || '' }])];
                                list.push({ date: '' });
                                handleChange('fire_extinguishers', list);
                              }} className="text-[11px] font-bold text-cyan-700 flex items-center gap-1">
                                + הוסף מטף נוסף
                              </button>
                              <AiDateScan onDateExtracted={d => {
                                const list = [...(form.fire_extinguishers || [{ date: form.fire_extinguisher_expiry_date || '' }])];
                                const emptyIdx = list.findIndex(e => !e.date);
                                if (emptyIdx >= 0) { list[emptyIdx] = { date: d }; }
                                else { list.push({ date: d }); }
                                handleChange('fire_extinguishers', list);
                                if (list[0]?.date) handleChange('fire_extinguisher_expiry_date', list[0].date);
                              }} label="📷 סרוק תוקף מטף" />
                            </div>
                          </div>
                          <div>
                            <Label className="text-cyan-900 text-xs font-semibold">🛟 תוקף אסדת הצלה</Label>
                            <DateInput value={form.life_raft_expiry_date} onChange={e => handleChange('life_raft_expiry_date', e.target.value)} className="mt-1 bg-white border-cyan-200" />
                            <div className="flex items-center justify-between">
                              <p className="text-xs text-cyan-600 mt-0.5">תוקף ל-3 שנים ממועד הרכישה</p>
                              <AiDateScan onDateExtracted={d => handleChange('life_raft_expiry_date', d)} label="📷 סרוק תוקף" />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Tire question — hidden for vessels (no road tires),
                    aviation (we don't manage aircraft tire reminders) and
                    generators (no road tires). */}
                {selectedCategory?.label !== 'כלי שייט' && !isAviationCategory && !isGeneratorCategory && (
                  <div className="rounded-2xl p-5 space-y-3"
                    style={{ background: T.light, border: `1.5px solid ${T.border}` }}>
                    <div className="flex items-center gap-3" dir="rtl">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: T.primary }}>
                        <span style={{ fontSize: '18px', filter: 'grayscale(0)' }}>🔧</span>
                      </div>
                      <div>
                        <p className="font-bold text-sm" style={{ color: C.text }}>החלפת צמיגים לאחרונה?</p>
                        <p className="text-xs" style={{ color: C.muted }}>נעזור לך לעקוב אחר תקינותם</p>
                      </div>
                    </div>
                    <div className="flex gap-3" dir="rtl">
                      <button type="button" onClick={() => setTireQuestion('yes')}
                        className="px-6 py-2.5 rounded-xl text-sm font-bold transition-all"
                        style={{ background: tireQuestion === 'yes' ? T.yellow : '#fff', color: tireQuestion === 'yes' ? C.primaryDark : C.muted, border: '1.5px solid ' + (tireQuestion === 'yes' ? T.yellow : T.border) }}>
                        כן
                      </button>
                      <button type="button" onClick={() => setTireQuestion('no')}
                        className="px-6 py-2.5 rounded-xl text-sm font-bold transition-all"
                        style={{ background: tireQuestion === 'no' ? C.gray200 : '#fff', color: tireQuestion === 'no' ? C.text : C.muted, border: '1.5px solid ' + (tireQuestion === 'no' ? C.gray300 : C.border) }}>
                        לא
                      </button>
                    </div>
                    {tireQuestion === 'yes' && (
                      <>
                        <div className="pt-1">
                          <Label>כמה צמיגים הוחלפו?</Label>
                          <div className="flex gap-2 mt-1.5" dir="rtl">
                            {(isTwoWheeler
                              ? [
                                  { val: 2, label: 'שני הצמיגים' },
                                  { val: 1, label: 'צמיג אחד' },
                                ]
                              : [
                                  { val: 4, label: 'כל ה-4' },
                                  { val: 2, label: '2 צמיגים' },
                                  { val: 1, label: '1 צמיג' },
                                  { val: 3, label: '3 צמיגים' },
                                ]
                            ).map(opt => (
                              <button
                                key={opt.val}
                                type="button"
                                onClick={() => handleChange('tires_changed_count', opt.val)}
                                className="flex-1 px-3 py-2 rounded-xl text-sm font-bold transition-all"
                                style={{
                                  background: form.tires_changed_count === opt.val ? T.primary : '#fff',
                                  color: form.tires_changed_count === opt.val ? '#fff' : C.muted,
                                  border: '1.5px solid ' + (form.tires_changed_count === opt.val ? T.primary : T.border),
                                }}>
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] mt-1" style={{ color: C.muted }}>
                            {isTwoWheeler
                              ? (form.tires_changed_count === 2
                                  ? 'נשער ששני הצמיגים חדשים באותה נקודה'
                                  : 'נעקוב אחר צמיג אחד חדש. לצמיג שלא הוחלף, הגיל נמדד מהרכב עצמו.')
                              : (form.tires_changed_count === 4
                                  ? 'נשער ש-4 צמיגים חדשים באותה נקודה'
                                  : `נעקוב אחר ${form.tires_changed_count} צמיגים חדשים. לצמיגים שלא הוחלפו, הגיל נמדד מהרכב עצמו.`)}
                          </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <Label>מתי בוצעה ההחלפה האחרונה?</Label>
                            <DateInput value={form.last_tire_change_date} onChange={e => handleChange('last_tire_change_date', e.target.value)} />
                          </div>
                          <div>
                            <Label>{usageMetric === 'שעות מנוע' ? 'שעות מנוע בעת ההחלפה (אופציונלי)' : 'קילומטראז׳ בעת ההחלפה (אופציונלי)'}</Label>
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              inputMode="numeric"
                              value={form.km_since_tire_change}
                              onChange={e => handleChange('km_since_tire_change', e.target.value)}
                              placeholder={usageMetric === 'שעות מנוע' ? 'מד שעות המנוע ביום ההחלפה' : 'מד הק״מ ביום ההחלפה'}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Shipyard question - vessels only */}
                {selectedCategory?.label === 'כלי שייט' && (
                  <div className="border border-cyan-200 rounded-xl p-4 space-y-3 bg-cyan-50">
                    <p className="font-medium text-cyan-800">🚢 האם כלי השייט היה במספנה לאחרונה?</p>
                    <div className="flex gap-3">
                      <button type="button" onClick={() => setShipyardQuestion('yes')}
                        className={`px-5 py-2 rounded-lg text-sm font-medium border transition-all ${shipyardQuestion === 'yes' ? 'bg-cyan-100 text-cyan-700 border-cyan-300' : 'bg-white text-gray-600 border-gray-200'}`}>
                        כן
                      </button>
                      <button type="button" onClick={() => setShipyardQuestion('no')}
                        className={`px-5 py-2 rounded-lg text-sm font-medium border transition-all ${shipyardQuestion === 'no' ? 'bg-gray-200 text-gray-700 border-gray-300' : 'bg-white text-gray-600 border-gray-200'}`}>
                        לא
                      </button>
                    </div>
                    {shipyardQuestion === 'yes' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <Label>מתי הייתה הביקור האחרון במספנה?</Label>
                          <DateInput value={form.last_shipyard_date} onChange={e => handleChange('last_shipyard_date', e.target.value)} />
                        </div>
                        <div>
                          <Label>כמה שעות מנוע מאז? (אופציונלי)</Label>
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            value={form.hours_since_shipyard}
                            onChange={e => handleChange('hours_since_shipyard', e.target.value)}
                            placeholder="שעות מנוע"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/*  Off-road equipment section  */}
                {(isOffroadCategory || isJeepOffroad) && (
                  <div className="border border-green-200 bg-green-50 rounded-xl p-4 space-y-3">
                    {isJeepOffroad ? (
                      /* Jeep gets a checkbox to opt into off-road fields */
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" checked={showOffroadSection}
                          onChange={e => setShowOffroadSection(e.target.checked)}
                          className="w-5 h-5 rounded border-green-300 text-green-700 focus:ring-green-500" />
                        <span className="font-semibold text-green-800 text-sm">🏔️ הוסף רובריקת שטח</span>
                      </label>
                    ) : (
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-base">🏔️</span>
                        <span className="font-semibold text-green-800 text-sm">ציוד ושימוש שטח</span>
                        <span className="text-xs text-green-600 font-normal">(אופציונלי)</span>
                      </div>
                    )}

                    {(isJeepOffroad ? showOffroadSection : true) && (
                      <>
                        {/* Equipment chips */}
                        <div>
                          <Label className="text-right block mb-1.5 text-green-800">ציוד מותקן</Label>
                          <div className="flex flex-wrap gap-2">
                            {OFFROAD_EQUIPMENT.map(eq => {
                              const selected = (form.offroad_equipment || []).includes(eq.key);
                              return (
                                <button key={eq.key} type="button"
                                  onClick={() => {
                                    const current = form.offroad_equipment || [];
                                    const next = selected ? current.filter(k => k !== eq.key) : [...current, eq.key];
                                    handleChange('offroad_equipment', next);
                                  }}
                                  className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${
                                    selected
                                      ? 'bg-green-100 text-green-700 border-green-300'
                                      : 'bg-white text-gray-600 border-gray-200'
                                  }`}>
                                  {selected && '✓ '}{eq.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {/* Usage type */}
                        <div>
                          <Label className="text-right block mb-1.5 text-green-800">סוג שימוש</Label>
                          <Select value={form.offroad_usage_type} onValueChange={v => handleChange('offroad_usage_type', v)}>
                            <SelectTrigger><SelectValue placeholder="בחר סוג שימוש..." /></SelectTrigger>
                            <SelectContent>
                              {OFFROAD_USAGE_TYPES.map(t => (
                                <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {/* Last off-road service date */}
                        <div>
                          <Label className="text-right block mb-1.5 text-green-800">תאריך טיפול שטח אחרון</Label>
                          <DateInput value={form.last_offroad_service_date}
                            onChange={e => handleChange('last_offroad_service_date', e.target.value)} />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Aviation-only disclaimer. CAMO (Continuing Airworthiness
                    Management Organisation) is the regulator-sanctioned
                    body that signs off aircraft maintenance; we deliberately
                    don't try to replicate it, and want owners to know that
                    upfront so they don't lean on reminders as a substitute
                    for real maintenance records. */}
                {selectedCategory?.label === 'כלי טיס' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-start gap-2 text-[11px] leading-relaxed text-amber-900 italic">
                    <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 not-italic" aria-hidden="true" />
                    <span>
                      לתזכורות בלבד — האפליקציה אינה תחליף ל-CAMO או לרישומי תחזוקה רשמיים.
                      לתחזוקה רשמית פנה למוסך תעופה מורשה.
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSubmit}
                  // For authenticated users we also gate on vehiclesLoaded
                  // (so the client-side duplicate-plate check has a real
                  // list to compare against) and accountId (submit fails
                  // anyway if missing, but disabling the button avoids the
                  // flash of "save then error toast").
                  disabled={saving
                    || (!form?.vehicle_type_id && !form?.vehicle_type)
                    || (!isGuest && (!vehiclesLoaded || !accountId))}
                  className="w-full h-14 rounded-2xl font-bold text-base transition-all duration-200 active:scale-[0.96] flex items-center justify-center gap-2.5 disabled:opacity-50"
                  style={{
                    background: T.grad || T.primary,
                    color: '#fff',
                    boxShadow: `0 6px 24px ${T.primary}35`
                  }}
                >
                  {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="w-5 h-5" />}
                  {saving
                    ? 'שומר...'
                    : isGeneratorCategory
                      ? 'שמור גנרטור'
                      : selectedCategory?.label === 'כלי טיס'
                        ? (isDroneSubcategory ? 'שמור רחפן' : 'שמור כלי טיס')
                        : isVesselCategory ? 'שמור כלי שייט' : 'שמור רכב'}
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
}