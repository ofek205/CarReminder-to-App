import React, { useState, useEffect, useMemo } from 'react';
import { SYSTEM_POPUP_IDS, logSystemPopupEvent } from '@/lib/popups/systemPopups';
import { db } from '@/lib/supabaseEntities';
import { dal } from '@/lib/dal';
import { isDemoMode } from '@/lib/demoMode';
import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/supabaseQuery';
import { MEMBER_STATUS, isActiveMember } from '@/lib/enums';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import usePullToRefresh from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/shared/PullToRefreshIndicator';
import { Plus, Car, ChevronLeft, Bell, Calendar, Shield, Wrench, AlertTriangle, Clock, CheckCircle, Ship, Bike, Truck, Mountain, AlertCircle, ArrowUpDown, Search, X, Sparkles } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import LoadingSpinner from "../components/shared/LoadingSpinner";
import VehicleImage, { hasVehiclePhoto } from "../components/shared/VehicleImage";
import SignUpPromptDialog from "../components/shared/SignUpPromptDialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { useAuth } from "../components/shared/GuestContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import useWorkspaceRole from '@/hooks/useWorkspaceRole';
import useViewAs from '@/hooks/useViewAs';
import { daysUntil } from "../components/shared/ReminderEngine";
import { usesHours, usesKm, isCme, CME_LICENCE_WORD } from "../components/shared/DateStatusUtils";
import { DEMO_VEHICLE, DEMO_VESSEL, DEMO_CORK_NOTES, DEMO_VESSEL_CORK_NOTES, DEMO_VESSEL_ISSUES, DEMO_DOCUMENTS, DEMO_VESSEL_DOCUMENTS } from "../components/shared/demoVehicleData";
import { format, parseISO } from 'date-fns';
import { C, getTheme, isVesselType, getVehicleCategory } from '@/lib/designTokens';

// What this screen calls a vehicle's test_due_date. Deliberately not
// getVehicleLabels().testWord: that would also turn generators into "בדיקה"
// here, which nobody asked for. Only צמ"ה changes.
const testWordFor = (vehicleType, isVessel) =>
  isVessel ? 'כושר שייט' : isCme(vehicleType) ? CME_LICENCE_WORD : 'טסט';
import CompleteProfileScreen, { isProfileSkipActive } from '../components/shared/CompleteProfileScreen';
import useUserProfile from '@/hooks/useUserProfile';
import LicensePlate from '../components/shared/LicensePlate';
import FirstTimeTour from '../components/shared/FirstTimeTour';
import PendingInviteBanner from '../components/sharing/PendingInviteBanner';
import SharedIndicator from '@/components/sharing/SharedIndicator';
import { Share2, HelpCircle } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import VehicleCheckPlateInput from '@/components/shared/VehicleCheckPlateInput';
import PlateScanButton from '@/components/shared/PlateScanButton';
import RoadsideHelpCard from '@/components/shared/RoadsideHelpCard';
// Lazy-loaded — only mounts on first card-share-tap so we don't pull
// the dialog + its 9 RPC bindings into the dashboard's first paint.
const ShareVehicleDialog = React.lazy(() => import('@/components/sharing/ShareVehicleDialog'));

// Icon per high-level category. cme uses Wrench (mirrors VehicleTypeSelector
// + Vehicles.jsx), offroad uses Mountain, special falls back to Car. Anything
// missing here ends up with Car too — defensive fallback.
const ICON_MAP = { vessel: Ship, motorcycle: Bike, truck: Truck, car: Car, cme: Wrench, offroad: Mountain };
function getVehicleIcon(vt, nn, mfr) { return ICON_MAP[getVehicleCategory(vt, nn, mfr)] || Car; }

//  Helper: format date nicely 
function fmtDate(dateStr) {
  if (!dateStr) return '';
  try { return format(parseISO(dateStr), 'dd.MM.yyyy'); } catch { return dateStr; }
}

function daysLabel(days) {
  if (days === null) return '';
  if (days < 0) {
    const overdue = Math.abs(days);
    if (overdue === 1) return 'פג לפני יום';
    if (overdue < 30) return `פג לפני ${overdue} ימים`;
    const months = Math.round(overdue / 30);
    return `פג לפני ${months} ${months === 1 ? 'חודש' : 'חודשים'}`;
  }
  if (days === 0) return 'היום';
  if (days === 1) return 'מחר';
  if (days < 30) return `בעוד ${days} ימים`;
  const months = Math.round(days / 30);
  return `בעוד ${months} ${months === 1 ? 'חודש' : 'חודשים'}`;
}

const QUICK_CHECK_PREFILL_KEY = 'vehicle_quick_check_prefill_plate';
function normalizeQuickCheckPlateInput(value) {
  return String(value || '').replace(/\D/g, '').slice(0, 8);
}
function isQuickCheckPlateReady(value) {
  // Mirror validateQuickCheckPlate — 4-8 digits to allow collector
  // and CME plate lookups from the Dashboard hero auto-submit path.
  return value.length >= 4 && value.length <= 8;
}

//  Hero alerts card. Priority element when there's anything actionable —
//  big count on the leading edge, breakdown line under a short headline,
//  and a CTA on the trailing edge. The whole card is tappable so the
//  hit area covers the full hero width on mobile.
function getActionableReminders(reminders) {
  return (reminders || [])
    .map(r => ({ ...r, days: daysUntil(r.date) }))
    .filter(r => r.days !== null && r.days <= 30);
}
function hasUrgentReminders(reminders) {
  return getActionableReminders(reminders).length > 0;
}

function UrgentBanner({ reminders, onView }) {
  const actionable = getActionableReminders(reminders);
  const count = actionable.length;

  useEffect(() => {
    if (count > 0) logSystemPopupEvent(SYSTEM_POPUP_IDS.urgentBanner, 'shown');
  }, [count]);

  if (count <= 0) return null;
  const overdueCount  = actionable.filter(r => r.days < 0).length;
  const upcomingCount = count - overdueCount;
  const isCritical    = overdueCount > 0;

  // Calmer than the previous gradient — single tone with a soft accent
  // gradient. Keeps the urgency without competing visually with the
  // green Quick-Check card directly below it.
  const palette = isCritical
    ? { bg: `linear-gradient(135deg, #B91C1C 0%, ${C.error} 100%)`, shadow: 'rgba(185,28,28,0.32)' }
    : { bg: `linear-gradient(135deg, ${C.warnMid} 0%, ${C.warn} 100%)`, shadow: 'rgba(180,83,9,0.32)' };

  let subtitle;
  if (overdueCount > 0 && upcomingCount > 0) subtitle = `${overdueCount} תזכורות באיחור · ${upcomingCount} קרובות`;
  else if (overdueCount > 0)                 subtitle = `${overdueCount} תזכורות באיחור`;
  else                                       subtitle = `${upcomingCount} תזכורות ב-30 הימים הקרובים`;

  return (
    <button
      type="button"
      onClick={() => {
        logSystemPopupEvent(SYSTEM_POPUP_IDS.urgentBanner, 'clicked');
        onView?.();
      }}
      className="w-full mb-3 rounded-3xl px-4 py-4 flex items-center gap-3 text-right transition-transform active:scale-[0.99]"
      style={{ background: palette.bg, boxShadow: `0 10px 28px ${palette.shadow}` }}
      dir="rtl"
    >
      {/* Big count block — RTL leading edge, separator on its left */}
      <div className="flex flex-col items-center justify-center shrink-0 pl-3 border-l border-white/25 leading-none">
        <span className="text-white font-extrabold text-4xl sm:text-5xl tabular-nums tracking-tight">
          {count}
        </span>
        <span className="text-white/85 text-[10px] font-semibold mt-1 tracking-wide">
          תזכורות
        </span>
      </div>

      {/* Body */}
      <div className="flex-1 min-w-0">
        <p className="text-white font-bold text-base sm:text-lg leading-tight">
          {isCritical ? 'דרושה התייחסות מיידית' : 'דרושה התייחסות'}
        </p>
        <p className="text-white/90 text-xs sm:text-[13px] mt-1 leading-snug">
          {subtitle}
        </p>
      </div>

      {/* CTA — visual only, the whole card is the actual button */}
      <div className="shrink-0 flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-white text-xs sm:text-sm font-bold">
        טפל עכשיו
        <ChevronLeft className="w-4 h-4" />
      </div>
    </button>
  );
}

// Quick-Check hero on the dashboard. Mirrors the dedicated /VehicleCheck
// page layout (pill badge → centered heading → centered subtitle → grid
// row with plate on the RTL leading edge and a Search-iconed button on
// the trailing edge), just at smaller proportions so it fits inside the
// dashboard alongside the alerts banner and vehicle list.
//   - expanded (compact=false): hero look, primary on the dashboard when
//     nothing urgent is happening.
//   - compact  (compact=true):  same layout, tighter typography/padding,
//     used when the UrgentBanner is leading the page.
function VehicleCheckHero({ plate, onPlateChange, onSubmit, submitting, compact = false }) {
  // Mirror validateQuickCheckPlate — accept 4-8 digits so collector cars
  // (vintage 4-6 digit plates, e.g. Triumph Herald 229080) and CME
  // equipment (mispar_tzama, often 4-5 digits) can be looked up from
  // the Dashboard hero too, not just from the dedicated VehicleCheck
  // page. Previously hardcoded 7-8 only and left these users with a
  // dead button.
  const plateDigits = String(plate || '').replace(/\D/g, '');
  const plateReady  = plateDigits.length >= 4 && plateDigits.length <= 8;
  const disabled    = submitting || !plateReady;
  return (
    <section
      className={`rounded-3xl border bg-white text-center mb-4 ${compact ? 'p-4' : 'p-5 sm:p-6'}`}
      style={{ borderColor: C.border, boxShadow: `0 4px 16px ${C.primary}0F` }}
      dir="rtl"
    >
      {/* Pill badge */}
      <div
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-bold ${
          compact ? 'text-[10px] mb-2' : 'text-[11px] sm:text-xs mb-3'
        }`}
        style={{ background: C.light, color: C.primary }}
      >
        <Sparkles className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        בדיקה חכמה תוך שניות
      </div>

      {/* Heading */}
      <h2
        className={`font-bold leading-tight mb-1.5 ${
          compact ? 'text-lg' : 'text-xl sm:text-2xl'
        }`}
        style={{ color: C.text }}
      >
        בדיקת רכב לפי מספר רישוי
      </h2>

      {/* Subtitle */}
      <p
        className={`leading-relaxed mx-auto max-w-md ${
          compact ? 'text-[11px] mb-3' : 'text-xs sm:text-sm mb-4'
        }`}
        style={{ color: C.muted }}
      >
        הזן מספר רישוי וקבל סיכום מובנה, תובנות ומפרט טכני.
      </p>

      {/* Plate (RTL leading) + CTA (RTL trailing). Single column on mobile
          so neither element gets squeezed; side-by-side from sm: up. */}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-center">
        <VehicleCheckPlateInput
          value={plate}
          onChange={onPlateChange}
          onEnter={onSubmit}
          disabled={submitting}
          compact
        />
        <button
          type="button"
          onClick={() => onSubmit?.()}
          disabled={disabled}
          aria-label={plateReady ? 'בדוק רכב' : 'הזן 4 עד 8 ספרות לבדיקה'}
          title={plateReady ? '' : 'הזן 4 עד 8 ספרות לבדיקה'}
          className="h-11 rounded-xl px-4 font-bold transition-colors disabled:opacity-60 active:scale-[0.99] flex items-center justify-center gap-2 shrink-0 text-sm"
          style={{ background: C.primary, color: C.card, boxShadow: `0 4px 12px ${C.primary}2E` }}
        >
          <Search className="w-4 h-4" />
          {submitting ? 'מעביר...' : 'בדוק רכב'}
        </button>
      </div>

      {/* Optional plate-photo shortcut — same component as /VehicleCheck,
          compact variant for the hero. Fills the plate input via
          onPlateChange; the user still taps "בדוק רכב". */}
      <div className="mt-2.5">
        <PlateScanButton onPlateDetected={onPlateChange} disabled={submitting} size="compact" />
      </div>
    </section>
  );
}

//  Hero Vehicle Card (premium design - photo background)
function VehicleCard({ vehicle, isDemo, isGuestVehicle }) {
  const T = getTheme(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);
  const isVessel = isVesselType(vehicle.vehicle_type, vehicle.nickname);
  const VehicleIcon = getVehicleIcon(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);
  // Share dialog state. lifted into each card so the dialog mounts
  // on demand (lazy import above keeps it out of the first paint).
  // Owner-only — sharees can't re-share, demo/guest cards have no
  // real DB row to share against. The button is hidden in those
  // cases so the affordance never lies about what it does.
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const canShare = !isDemo && !isGuestVehicle && !vehicle.is_shared_with_me;

  const testDays    = daysUntil(vehicle.test_due_date);
  const insDays     = daysUntil(vehicle.insurance_due_date);
  const needsAction = (testDays !== null && testDays <= 60) || (insDays !== null && insDays <= 60);

  const statusBadge = needsAction
    ? { label: 'תחזוקה נדרשת', bg: T.yellow, color: C.primaryDark }
    : { label: 'תקין', bg: T.successBg, color: T.success };

  const name = vehicle.nickname || [vehicle.manufacturer, vehicle.model].filter(Boolean).join(' ') || (isVessel ? 'כלי שייט' : 'רכב');
  const make = vehicle.manufacturer || '';
  const model = vehicle.model || '';
  const detailUrl = `${createPageUrl('VehicleDetail')}?id=${vehicle.id}`;

  const hasPhoto = hasVehiclePhoto(vehicle);

  return (
    <>
    <Link to={detailUrl}>
      <div className="rounded-3xl overflow-hidden mb-5"
        style={{ boxShadow: `0 8px 32px ${T.primary}25` }}>

        {/* Hero image section */}
        <div className="relative" style={{ height: '220px' }}>
          {/* Background */}
          {hasPhoto ? (
            <VehicleImage vehicle={vehicle} alt={name}
              loading="lazy" decoding="async"
              className="absolute inset-0 w-full h-full object-cover"
              style={{ objectPosition: '50% 55%' }} />
          ) : (
            <div className="absolute inset-0" style={{ background: T.grad }} />
          )}

          {/* Dark gradient overlay */}
          <div className="absolute inset-0" style={{
            background: hasPhoto
              ? 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.2) 50%, rgba(0,0,0,0.1) 100%)'
              : 'none'
          }} />

          {/* Status badge */}
          <div className="absolute top-4 right-4 z-10">
            <span className="text-xs font-bold px-3 py-1.5 rounded-full backdrop-blur-sm"
              style={{ background: statusBadge.bg, color: statusBadge.color }}>
              {statusBadge.label}
            </span>
          </div>

          {/* Demo / Guest badge */}
          {(isDemo || isGuestVehicle) && (
            <div className="absolute top-4 left-4 z-10">
              <span className="text-xs font-bold px-3 py-1.5 rounded-full backdrop-blur-md flex items-center gap-1"
                style={isDemo
                  ? { background: C.yellow, color: C.primaryDark, boxShadow: '0 2px 8px rgba(255,191,0,0.4)' }
                  : { background: 'rgba(255,255,255,0.9)', color: C.primary, boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }
                }>
                {isDemo ? 'לדוגמה' : 'שמור זמנית'}
              </span>
            </div>
          )}

          {/* Share controls cluster (top-left).
              - Share button: owner-only, primary amber CTA. Tapping
                opens the share dialog without navigating into the
                vehicle detail page (preventDefault + stopPropagation
                to stop the wrapping <Link>).
              - SharedIndicator pill: shown beneath when the vehicle
                already has accepted shares OR is shared *with* the
                current user. Same component as VehicleDetail so the
                visual language stays consistent. */}
          {(canShare || vehicle.share_count > 0 || vehicle.is_shared_with_me) && (
            <div className="absolute top-4 left-4 z-10 flex flex-col items-start gap-1.5">
              {canShare && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShareDialogOpen(true);
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 transition-all active:scale-95 backdrop-blur-md"
                  style={{ background: C.yellow, color: C.primaryDark, boxShadow: `0 4px 12px ${C.yellow}73` }}
                  aria-label="שתף את כלי התחבורה"
                  title="שיתוף">
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="text-xs font-bold">שיתוף</span>
                </button>
              )}
              {(vehicle.share_count > 0 || vehicle.is_shared_with_me) && (
                <SharedIndicator
                  shareCount={vehicle.share_count || 0}
                  isSharedWithMe={!!vehicle.is_shared_with_me}
                  size="sm"
                />
              )}
            </div>
          )}

          {/* Vehicle name on image */}
          <div className="absolute bottom-4 right-4 left-4 z-10" dir="rtl">
            <h3 className="font-bold text-white leading-tight" style={{ fontSize: '1.75rem', textShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
              {name}
            </h3>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <p className="text-base font-semibold" style={{ color: 'rgba(255,255,255,0.85)' }}>
                {[make, model, vehicle.year].filter(Boolean).join(' · ')}
              </p>
              {vehicle.license_plate && !isVessel && (
                <LicensePlate value={vehicle.license_plate} size="sm" showCopy={false} />
              )}
            </div>
          </div>

          {/* Vehicle icon for no-photo */}
          {!hasPhoto && (
            <div className="absolute inset-0 flex items-center justify-center">
              <VehicleIcon className="w-20 h-20" style={{ color: 'rgba(255,255,255,0.15)' }} />
            </div>
          )}
        </div>

        {/* Stats bar — use usesHours() instead of isVessel so off-road
            and CME vehicles edited into engine-hours mode show "שעות
            מנוע" with their engine hours instead of "קילומטראז'" with
            an empty / stale km. */}
        <div className="grid grid-cols-3" style={{ background: T.card }} dir="rtl">
          {[
            { label: usesHours(vehicle) ? 'שעות מנוע' : 'קילומטראז\'', value: usesHours(vehicle) ? (vehicle.current_engine_hours ? Number(vehicle.current_engine_hours).toLocaleString() : '-') : (vehicle.current_km ? Number(vehicle.current_km).toLocaleString() : '-') },
            { label: 'שנת יצור', value: vehicle.year || '-' },
            { label: isVessel ? 'כושר שייט' : 'טיפול הבא', value: testDays !== null ? daysLabel(testDays) : '-' },
          ].map((stat, i) => (
            <div key={i} className={`py-4 px-3 text-center ${i < 2 ? 'border-l' : ''}`}
              style={{ borderColor: T.border }}>
              <p className="font-bold text-base sm:text-lg" style={{ color: T.text }}>{stat.value}</p>
              <p className="text-sm mt-1 font-bold" style={{ color: T.muted }}>{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </Link>
    {/* Share dialog. RENDERED OUTSIDE the <Link> on purpose: even
        though Radix Dialog portals to document.body, React's synthetic
        events still bubble through the React tree — so a click inside
        the dialog (or its backdrop) would otherwise propagate to the
        wrapping Link and navigate the user away. Sibling-of-Link
        keeps the click semantics clean. Lazy-loaded so the dialog +
        its 9 RPC bindings only download after first share-tap. */}
    {shareDialogOpen && (
      <React.Suspense fallback={null}>
        <ShareVehicleDialog
          open={shareDialogOpen}
          onOpenChange={setShareDialogOpen}
          vehicle={vehicle}
        />
      </React.Suspense>
    )}
    </>
  );
}

//  Info Tile (premium)
function InfoTile({ icon: Icon, label, value, status }) {
  const isOk = status === 'ok';
  const isWarn = status === 'warn';
  const bg = isOk ? C.greenDark : isWarn ? C.warnDark : C.errorDark;
  const lightBg = isOk ? C.successBg : isWarn ? C.warnBg : C.errorBg;
  const color = C.card;

  return (
    <div className="flex-1 rounded-3xl p-4 flex flex-col gap-3 relative overflow-hidden"
      style={{ background: bg, boxShadow: '0 4px 20px rgba(0,0,0,0.12)' }}>
      <div className="absolute -top-6 -left-6 w-20 h-20 rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
      <div className="w-10 h-10 rounded-xl flex items-center justify-center"
        style={{ background: 'rgba(255,255,255,0.2)' }}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div dir="rtl" className="relative z-10">
        <p className="text-sm font-bold" style={{ color: 'rgba(255,255,255,0.8)' }}>{label}</p>
        <p className="font-bold text-lg mt-1 text-white">{value}</p>
      </div>
    </div>
  );
}

//  Reminder Row (premium) 
function ReminderRow({ reminder, vehicles }) {
  const days = daysUntil(reminder.date);
  const urgency = days !== null && days < 0 ? 'danger' : days !== null && days <= 14 ? 'warn' : 'ok';
  const urgencyColor = { ok: C.success, warn: C.warn, danger: C.error }[urgency];
  const urgencyBg    = { ok: C.successBg, warn: C.warnBg, danger: C.errorBg }[urgency];
  const icons = { insurance: Shield, test: Calendar, maintenance: Wrench };
  const Icon = icons[reminder.type] || Bell;

  // Resolve which vehicle this reminder belongs to so the row can (a) show a
  // recognizable label ("הוויטארה 🚙" beats "טסט שנתי") and (b) deep-link into
  // that vehicle's detail page. reminder.subtitle is already the nickname/
  // manufacturer where available; vehicle_type is a useful fallback for
  // vehicles the user never renamed.
  const vehicle = vehicles?.find(v => v.id === reminder.vehicle_id);
  const vehicleLabel = reminder.subtitle
    || vehicle?.nickname
    || [vehicle?.manufacturer, vehicle?.model].filter(Boolean).join(' ')
    || vehicle?.vehicle_type
    || null;

  const body = (
    <div className={`flex items-center gap-3 p-3 mb-2 rounded-2xl transition-all ${vehicle ? 'hover:brightness-[0.98] active:scale-[0.99] cursor-pointer' : ''}`}
      style={{ background: urgencyBg }} dir="rtl">
      <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
        style={{ background: urgencyColor, boxShadow: `0 4px 12px ${urgencyColor}40` }}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-base truncate" style={{ color: C.text }}>{reminder.title}</p>
        {vehicleLabel && (
          <p className="text-xs mt-0.5 font-semibold truncate" style={{ color: C.muted }}>{vehicleLabel}</p>
        )}
        <p className="text-sm mt-0.5 font-bold" style={{ color: urgencyColor }}>{daysLabel(days)}</p>
      </div>
      <div className="text-left shrink-0">
        <p className="font-bold text-base" style={{ color: C.text }}>{fmtDate(reminder.date)}</p>
      </div>
    </div>
  );

  return vehicle
    ? <Link to={`${createPageUrl('VehicleDetail')}?id=${vehicle.id}`}>{body}</Link>
    : body;
}

//  Status Summary (authenticated multi-vehicle) 
// Each card is tappable: opens a small popover listing the vehicles in that
// bucket with the specific reason (טסט / ביטוח + date/days), each row links
// to /VehicleDetail?id=<id>.
function StatusSummary({ vehicles }) {
  const [drill, setDrill] = useState(null); // 'ok' | 'soon' | 'overdue' | null

  // Classify every vehicle into a bucket AND capture the specific reasons so
  // the drill-down can show "טסט פג לפני 3 ימים" instead of just the plate.
  const buckets = useMemo(() => {
    const ok = [], soon = [], overdue = [];
    vehicles.forEach(v => {
      const testD = daysUntil(v.test_due_date);
      const insD  = daysUntil(v.insurance_due_date);
      const worst = Math.min(
        testD !== null ? testD : 999,
        insD  !== null ? insD  : 999
      );
      const isVessel = isVesselType(v.vehicle_type, v.nickname);
      const reasons = [];
      if (testD !== null) {
        reasons.push({ kind: testWordFor(v.vehicle_type, isVessel), days: testD, date: v.test_due_date });
      }
      if (insD !== null) {
        reasons.push({ kind: isVessel ? 'ביטוח ימי' : 'ביטוח', days: insD, date: v.insurance_due_date });
      }
      const row = { vehicle: v, reasons, worst };
      if (worst < 0) overdue.push(row);
      else if (worst <= 60) soon.push(row);
      else ok.push(row);
    });
    // Sort each bucket. most urgent first (smallest "worst" first).
    const byUrgency = (a, b) => a.worst - b.worst;
    overdue.sort(byUrgency);
    soon.sort(byUrgency);
    ok.sort((a, b) => b.worst - a.worst); // highest days-left first for "ok"
    return { ok, soon, overdue };
  }, [vehicles]);

  const items = [
    { key: 'ok',      label: 'תקין',   count: buckets.ok.length,      icon: CheckCircle,   color: C.success, bg: C.successBg },
    { key: 'soon',    label: 'בקרוב',  count: buckets.soon.length,    icon: Clock,         color: C.warn, bg: C.warnBg },
    { key: 'overdue', label: 'באיחור', count: buckets.overdue.length, icon: AlertTriangle, color: C.error, bg: C.errorBg },
  ];

  return (
    <>
      <p className="text-[11px] font-bold mb-2" dir="rtl" style={{ letterSpacing: '0.05em', color: C.muted }}>
        סטטוס רכבים
      </p>
      <div className="grid grid-cols-3 gap-2.5 mb-5" dir="rtl">
        {items.map(item => {
          const clickable = item.count > 0;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => clickable && setDrill(item.key)}
              disabled={!clickable}
              aria-label={`הצג רכבים במצב ${item.label}`}
              className="rounded-2xl py-3 px-2 flex flex-col items-center gap-1.5 transition-transform active:scale-[0.97] disabled:cursor-default"
              style={{ background: item.bg, opacity: clickable ? 1 : 0.7 }}>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-2xl" style={{ color: item.color }}>{item.count}</span>
                <item.icon className="w-5 h-5" style={{ color: item.color }} />
              </div>
              <span className="text-xs font-bold" style={{ color: item.color }}>{item.label}</span>
            </button>
          );
        })}
      </div>

      <StatusDrilldownDialog
        open={drill !== null}
        status={drill}
        rows={drill ? buckets[drill] : []}
        onClose={() => setDrill(null)}
      />
    </>
  );
}

// Drill-down popup that lists vehicles in the tapped status bucket.
// Each row is a link to the vehicle's detail page.
function StatusDrilldownDialog({ open, status, rows, onClose }) {
  const STATUS_META = {
    ok:      { title: 'רכבים תקינים',  color: C.success, bg: C.successBg, icon: CheckCircle },
    soon:    { title: 'עומד לפוג',     color: C.warn, bg: C.warnBg, icon: Clock },
    overdue: { title: 'פג תוקף',       color: C.error, bg: C.errorBg, icon: AlertTriangle },
  };
  const meta = STATUS_META[status] || STATUS_META.ok;
  const Icon = meta.icon;

  // Label a single reason as a short Hebrew status line.
  const reasonLine = (r) => {
    if (r.days === null || r.days === undefined) return r.kind;
    if (r.days < 0)  return `${r.kind} פג לפני ${Math.abs(r.days)} ימים`;
    if (r.days === 0) return `${r.kind} פג היום`;
    if (r.days === 1) return `${r.kind} פג מחר`;
    return `${r.kind} פג בעוד ${r.days} ימים`;
  };

  // Filter each row's reasons to the ones matching this bucket, so we don't
  // show "ok" reasons when the user clicked "overdue".
  const filteredReasons = (row) => {
    return row.reasons.filter(r => {
      if (status === 'overdue') return r.days !== null && r.days < 0;
      if (status === 'soon')    return r.days !== null && r.days >= 0 && r.days <= 60;
      return r.days !== null && r.days > 60;
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        dir="rtl"
        className="max-w-sm w-[calc(100vw-32px)] max-h-[60vh] p-0 overflow-y-auto overflow-x-hidden rounded-3xl border-0">
        <VisuallyHidden.Root>
          <DialogTitle>{meta.title}</DialogTitle>
        </VisuallyHidden.Root>

        {/* Header. pr-14 leaves room for the absolute-positioned X button
            (top-right in RTL, 32px × 32px + 16px gutter). */}
        <div className="px-4 pr-14 py-3.5 flex items-center gap-2 border-b"
          style={{ background: meta.bg, borderColor: meta.color + '20' }}>
          <Icon className="w-5 h-5 shrink-0" style={{ color: meta.color }} />
          <p className="font-bold text-[15px] leading-tight" style={{ color: meta.color }}>{meta.title}</p>
          <span className="mr-auto text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0"
            style={{ color: meta.color, background: C.card }}>
            {rows.length}
          </span>
        </div>

        {/* List */}
        <div className="divide-y divide-gray-100">
          {rows.length === 0 && (
            <p className="px-4 py-8 text-center text-xs" style={{ color: C.muted }}>אין רכבים במצב זה</p>
          )}
          {rows.map(({ vehicle, reasons }) => {
            const r = filteredReasons({ reasons });
            const title = vehicle.nickname || [vehicle.manufacturer, vehicle.model].filter(Boolean).join(' ') || 'רכב';
            return (
              <Link
                key={vehicle.id}
                to={createPageUrl('VehicleDetail') + `?id=${encodeURIComponent(vehicle.id)}`}
                onClick={onClose}
                className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm text-gray-900 truncate">{title}</p>
                  {vehicle.license_plate && (
                    <p className="text-[11px] font-mono mt-0.5" style={{ color: C.muted }} dir="ltr">{vehicle.license_plate}</p>
                  )}
                  <div className="mt-1 space-y-0.5">
                    {r.length === 0
                      ? <p className="text-[11px]" style={{ color: meta.color }}>ללא פרטים</p>
                      : r.map((reason, i) => (
                          <p key={i} className="text-[11px] flex items-center gap-1" style={{ color: meta.color }}>
                            <span className="w-1 h-1 rounded-full" style={{ background: meta.color }} />
                            {reasonLine(reason)}
                          </p>
                        ))
                    }
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 shrink-0" style={{ color: C.muted }} />
              </Link>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

//  Compact Vehicle Row (for multi-vehicle authenticated view) 
function VehicleRow({ vehicle }) {
  const navigate = useNavigate();
  const T = getTheme(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);
  const isVessel = isVesselType(vehicle.vehicle_type, vehicle.nickname);
  const VehicleIcon = getVehicleIcon(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);

  const testDays = daysUntil(vehicle.test_due_date);
  const insDays  = daysUntil(vehicle.insurance_due_date);
  const worstDays = Math.min(
    testDays !== null ? testDays : 999,
    insDays  !== null ? insDays  : 999
  );
  const isOverdue = worstDays < 0;
  const isSoon    = worstDays >= 0 && worstDays <= 60;

  // Title + subtitle. avoid repeating info the user can already read from
  // the title. Two scenarios to handle:
  //   (a) nickname exists → title=nickname, subtitle=mfr+model+year. But if
  //       the nickname already contains a word from the manufacturer (e.g.
  //       "ניסאן ניסאן" + manufacturer "ניסאן יפן"), drop the mfr from subtitle.
  //   (b) no nickname → title=mfr+model, subtitle=year only (showing mfr+model
  //       again in the subtitle would just echo the same line twice).
  const name = vehicle.nickname || [vehicle.manufacturer, vehicle.model].filter(Boolean).join(' ') || (isVessel ? 'כלי שייט' : 'רכב');
  const titleWords = name.toLowerCase().split(/[\s·]+/).filter(Boolean);
  const isWordInTitle = (s) => (s || '').toLowerCase().split(/\s+/).filter(Boolean).some(w => titleWords.includes(w));
  const subtitleParts = [];
  if (vehicle.manufacturer && !isWordInTitle(vehicle.manufacturer)) subtitleParts.push(vehicle.manufacturer);
  if (vehicle.model && !isWordInTitle(vehicle.model)) subtitleParts.push(vehicle.model);
  if (vehicle.year) subtitleParts.push(vehicle.year);
  const subtitle = subtitleParts.join(' · ');

  // Hours vs km — usesHours covers vessels, RZR/מיול AND every CME
  // subtype (forklifts, excavators, rollers, tractors). Without this
  // a Hyster forklift was flaring "חסר: קילומטראז'" because the only
  // hours-mode branch was isVessel.
  const isHoursVehicle = usesHours(vehicle);
  const isKmVehicle    = usesKm(vehicle);

  // Missing fields. reduced list: only the fields that matter for reminders.
  // Cosmetic gaps (photo / fuel type / insurance company) are no longer flagged
  // here because every card lacking a photo was flaring the warning banner and
  // turning the whole dashboard into a wall of orange. Those still appear in
  // the Edit screen where the user actually fills them in.
  const missingFields = [];
  if (!vehicle.test_due_date) missingFields.push(testWordFor(vehicle.vehicle_type, isVessel));
  if (!vehicle.insurance_due_date) missingFields.push(isVessel ? 'ביטוח ימי' : 'ביטוח');
  if (!vehicle.license_plate) missingFields.push('מספר רישוי');
  if (!vehicle.manufacturer) missingFields.push('יצרן');
  if (isKmVehicle    && !vehicle.current_km)            missingFields.push("קילומטראז'");
  if (isHoursVehicle && !vehicle.current_engine_hours)  missingFields.push('שעות מנוע');
  const hasMissing = missingFields.length > 0 && !vehicle._isDemo;

  // Status badges
  const badges = [];
  if (testDays !== null) {
    const tStatus = testDays < 0 ? 'overdue' : testDays <= 30 ? 'soon' : 'ok';
    badges.push({ label: testWordFor(vehicle.vehicle_type, isVessel), date: fmtDate(vehicle.test_due_date), status: tStatus });
  }
  if (insDays !== null) {
    const iStatus = insDays < 0 ? 'overdue' : insDays <= 30 ? 'soon' : 'ok';
    badges.push({ label: isVessel ? 'ביטוח ימי' : 'ביטוח', date: fmtDate(vehicle.insurance_due_date), status: iStatus });
  }

  const badgeStyles = {
    ok:      { bg: T.successBg, color: T.success, text: 'תקין' },
    soon:    { bg: T.warnBg,    color: T.warn,    text: 'בקרוב' },
    overdue: { bg: T.errorBg,   color: T.error,   text: 'באיחור' },
  };

  return (
    <Link to={`${createPageUrl('VehicleDetail')}?id=${vehicle.id}`}>
      <div className="rounded-2xl p-3 mb-3 flex gap-3 items-center transition-all active:scale-[0.99]"
        style={{
          background: T.card,
          border: `1px solid ${isOverdue ? C.errorBorder : isSoon ? C.warnBorder : T.border}`,
          boxShadow: `0 2px 12px ${T.primary}10`,
        }}
        dir="rtl">

        {/* Vehicle thumbnail */}
        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0"
          style={{ background: T.light }}>
          {hasVehiclePhoto(vehicle) ? (
            <VehicleImage vehicle={vehicle} alt={name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <VehicleIcon className="w-7 h-7" style={{ color: T.accent, opacity: 0.6 }} />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-base truncate" style={{ color: T.text }}>{name}</h3>
          <p className="text-sm mt-0.5 truncate font-medium" style={{ color: T.muted }}>{subtitle}</p>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {isHoursVehicle ? (
              vehicle.current_engine_hours && (
                <p className="text-xs" style={{ color: T.muted }}>
                  {Number(vehicle.current_engine_hours).toLocaleString()} שעות מנוע
                </p>
              )
            ) : (
              vehicle.current_km && (
                <p className="text-xs" style={{ color: T.muted }}>
                  {Number(vehicle.current_km).toLocaleString()} ק"מ
                </p>
              )
            )}
            {vehicle.license_plate && !isVessel && (
              <LicensePlate value={vehicle.license_plate} size="sm" showCopy={false} />
            )}
          </div>
          {hasMissing && (
            // Button (not Link) because this whole row is already wrapped in a
            // <Link>. Nesting <a> inside <a> is invalid HTML and produces the
            // validateDOMNesting warning in React. Programmatic navigate keeps
            // the same behavior; stopPropagation prevents the row's Link from
            // firing instead.
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const fieldParam = {
                  'טסט': 'test_due_date',
                  'כושר שייט': 'test_due_date',
                  [CME_LICENCE_WORD]: 'test_due_date',
                  'ביטוח': 'insurance_due_date',
                  'ביטוח ימי': 'insurance_due_date',
                  'מספר רישוי': 'license_plate',
                  'יצרן': 'manufacturer',
                  'קילומטראז\'': 'current_km',
                  'שעות מנוע': 'current_engine_hours',
                }[missingFields[0]] || '';
                navigate(`${createPageUrl('EditVehicle')}?id=${vehicle.id}&field=${encodeURIComponent(fieldParam)}`);
              }}
              className="inline-flex items-center gap-1 mt-1.5 px-2 min-h-[44px] rounded-full hover:bg-orange-100 transition-colors"
              title={`חסר: ${missingFields.join(', ')}. לחץ להשלמה`}
              style={{ background: C.orangeBg, border: `1px solid ${C.warnBorder}` }}>
              <AlertCircle className="w-3 h-3 shrink-0" style={{ color: C.orange }} aria-hidden="true" />
              <span className="text-[10px] font-bold" style={{ color: C.orange }}>
                {missingFields.length <= 2
                  ? `חסר: ${missingFields.join(', ')}`
                  : `חסרים ${missingFields.length} פרטים: ${missingFields.slice(0, 2).join(', ')}…`}
              </span>
            </button>
          )}
        </div>

        {/* Status badges */}
        <div className="flex flex-col gap-1 shrink-0">
          {badges.map(b => {
            const s = badgeStyles[b.status];
            return (
              <span key={b.label} className="text-xs font-bold px-2 py-1 rounded-lg text-center whitespace-nowrap"
                style={{ background: s.bg, color: s.color }}>
                {b.label}: {s.text}
              </span>
            );
          })}
        </div>

        <ChevronLeft className="w-4 h-4 shrink-0" style={{ color: T.muted }} />
      </div>
    </Link>
  );
}

// BottomNav moved to Layout - shared across all pages

//  Main Dashboard 
import useNotificationScheduler from '@/hooks/useNotificationScheduler';

export default function Dashboard() {
  // getStoredGuestVehicles / getStoredGuestDocuments /
  // getStoredGuestReminderSettings / clearGuestData were dropped with the
  // duplicate migration below: the last two were already dead, and keeping
  // clearGuestData reachable from this screen is what made the data loss
  // possible in the first place.
  const { isAuthenticated, isGuest, isLoading, user, guestVehicles,
    migrateGuestDataIfNeeded, isDemoDismissed } = useAuth();
  // Phase 9 step 5: when active workspace is business, route by role.
  //   manager / viewer / owner → /BusinessDashboard
  //   driver                   → /MyVehicles  (their assigned vehicles)
  // Without the driver branch, drivers fell through BusinessDashboard's
  // manager-only guard and saw "אין הרשאה לדשבורד" — and crucially,
  // they never reached the per-driver vehicle filter, so the personal
  // Dashboard ended up showing them every vehicle in the workspace.
  const navigateRef = useNavigate();
  const { activeWorkspace, activeWorkspaceId } = useWorkspace();
  const viewAs = useViewAs();
  const { isDriver, canManageRoutes } = useWorkspaceRole();
  const { profile: cachedProfile, isLoading: profileLoading } = useUserProfile();
  useEffect(() => {
    if (isGuest) return;
    if (activeWorkspace?.account_type !== 'business') return;
    // Prefetch the destination chunk synchronously with the navigate.
    // BusinessDashboard and MyVehicles are React.lazy() in pages.config,
    // so a direct navigate would trigger React Suspense and the user
    // would see the bundle-load fallback ("טוען...") between Dashboard's
    // skeleton and the destination's first paint. Calling import() here
    // starts the network fetch immediately; by the time React renders
    // the new route, the chunk has usually already landed and the
    // fallback never appears. Fire-and-forget — failures are handled by
    // Suspense's normal flow.
    if (isDriver && !canManageRoutes) {
      import('@/pages/MyVehicles').catch(() => {});
      navigateRef(createPageUrl('MyVehicles'), { replace: true });
    } else {
      import('@/pages/BusinessDashboard').catch(() => {});
      navigateRef(createPageUrl('BusinessDashboard'), { replace: true });
    }
  }, [activeWorkspace, isGuest, isDriver, canManageRoutes, navigateRef]);
  const [accountId, setAccountId] = useState(null);
  // Re-sync accountId when the user switches workspace mid-session.
  // The init() effect below only runs on mount/auth; without this, the
  // local accountId would stay pinned to whatever init resolved and
  // queries (whose keys include accountId) would keep returning data
  // from the OLD workspace even after the switcher fired.
  useEffect(() => {
    if (activeWorkspaceId && activeWorkspaceId !== accountId) {
      setAccountId(activeWorkspaceId);
    }
  }, [activeWorkspaceId, accountId]);
  const [filteredVehicles, setFilteredVehicles] = useState(null);
  // Dashboard list sort. Default: newest-added first.
  // Options: 'newest' | 'name' | 'status' | 'year' | 'updated'
  const [sortBy, setSortBy] = useState(() => {
    try { return localStorage.getItem('cr_dashboard_sort') || 'newest'; } catch { return 'newest'; }
  });
  useEffect(() => {
    try { localStorage.setItem('cr_dashboard_sort', sortBy); } catch {}
  }, [sortBy]);
  // Free-text search across nickname / manufacturer / model / year / plate.
  const [searchQuery, setSearchQuery] = useState('');
  const [showSignUp, setShowSignUp] = useState(false);
  const [showCompleteProfile, setShowCompleteProfile] = useState(false);
  const [profileMissing, setProfileMissing] = useState(false);
  const [quickCheckPlate, setQuickCheckPlate] = useState('');
  const [quickCheckSubmitting, setQuickCheckSubmitting] = useState(false);
  // Sequencing flag: while the daily WelcomePopup ("טוב שחזרת") is on
  // screen, defer the FirstTimeTour so two onboarding layers don't stack
  // on the same render. Layout.jsx broadcasts `cr:welcome-open` /
  // `cr:welcome-closed` whenever its internal welcomeState transitions,
  // and mirrors the same state synchronously on window.__crWelcomeActive
  // so this component can read it on first mount before the events fire.
  const [welcomeBlocking, setWelcomeBlocking] = useState(
    () => typeof window !== 'undefined' && !!window.__crWelcomeActive
  );
  useEffect(() => {
    const onOpen = () => setWelcomeBlocking(true);
    const onClosed = () => setWelcomeBlocking(false);
    window.addEventListener('cr:welcome-open', onOpen);
    window.addEventListener('cr:welcome-closed', onClosed);
    return () => {
      window.removeEventListener('cr:welcome-open', onOpen);
      window.removeEventListener('cr:welcome-closed', onClosed);
    };
  }, []);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const openQuickCheck = (plateValue = quickCheckPlate) => {
    // Defensive: if a SyntheticEvent slips in (e.g. an `onClick={onSubmit}`
    // wiring elsewhere), fall back to the controlled state instead of
    // silently failing on String(event) → empty digits.
    const safeValue = typeof plateValue === 'string' ? plateValue : quickCheckPlate;
    const normalized = normalizeQuickCheckPlateInput(safeValue);
    if (!isQuickCheckPlateReady(normalized)) return;
    try { sessionStorage.setItem(QUICK_CHECK_PREFILL_KEY, normalized); } catch {}
    setQuickCheckSubmitting(true);
    navigate(createPageUrl('vehicle-check'));
  };

  // Pull-to-refresh
  const { pulling, progress } = usePullToRefresh(async () => {
    await queryClient.invalidateQueries({ queryKey: ['my-vehicles', user?.id, accountId] });
    await new Promise(r => setTimeout(r, 500));
  });


  //  Authenticated init (Supabase)
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    // Never run during an admin view-as session. Both halves of init() are
    // wrong while impersonating:
    //
    //   1. It resolves accountId from account_members WHERE user_id =
    //      user.id — the ADMIN's memberships — and calls setAccountId with
    //      the result. The effect above already syncs accountId from
    //      activeWorkspaceId, which points at the TARGET. Two async effects
    //      writing the same state means whichever lands last wins, so the
    //      dashboard rendered a mix of the admin's account and the target's
    //      depending on network timing. That race is the "it mixes with
    //      mine" symptom.
    //   2. It migrates guest vehicles out of localStorage into the DB. Those
    //      rows belong to whoever used this browser as a guest — writing
    //      them mid-impersonation is a write nobody asked for.
    //
    // During view-as the sync effect above owns accountId outright, so
    // skipping this leaves the page correctly scoped to the target.
    if (viewAs) return;
    async function init() {
      try {
        // Find existing account membership. We pull ALL rows first so a
        // legacy row with status NULL / 'active' / 'ממתין' doesn't send us
        // down the "create a fresh account" branch — that path hits the
        // accounts_insert RLS policy or the account_members UNIQUE
        // constraint and left some users stuck on an infinite loading
        // spinner (Ilan/Eyal bug). Prefer 'פעיל' if present; otherwise
        // fall back to any row before creating a new account.
        const allMembers = await db.account_members.filter({ user_id: user.id });
        // Skip explicitly-removed rows; prefer active; tie-break by role
        // so a multi-membership user lands on the בעלים account.
        const usable = allMembers.filter(isActiveMember);
        const ROLE_PRIORITY = { 'בעלים': 0, 'מנהל': 1, 'שותף': 2 };
        const sortByRole = (a, b) => (ROLE_PRIORITY[a.role] ?? 9) - (ROLE_PRIORITY[b.role] ?? 9);
        let members = usable.filter(m => m.status === MEMBER_STATUS.ACTIVE).sort(sortByRole);
        if (members.length === 0 && usable.length > 0) {
          members = [...usable].sort(sortByRole);  // legacy/migration rows
        }
        let finalAccountId;
        if (members.length > 0) {
          // Prefer the workspace the user is currently in (from
          // WorkspaceContext) over "first membership". Without this,
          // a user with two personal memberships (e.g. shared family
          // car + own) lands on whichever account the DB returns first
          // every refresh, even if they switched in-session.
          const activeMatch = activeWorkspaceId
            ? members.find(m => m.account_id === activeWorkspaceId)
            : null;
          finalAccountId = (activeMatch || members[0]).account_id;
        } else {
          // No usable membership yet. First try to claim a pre-migrated Base44
          // account mapped to this email (SECURITY DEFINER RPC — direct
          // membership inserts are RLS-locked; the RPC links the owner
          // membership, marks the mapping claimed, and pre-fills the profile).
          // If there's no migration, ensure_user_account creates a fresh
          // personal account + owner membership atomically (avoids the orphan-
          // account storm the old client-side double-write caused).
          let claimedId = null;
          try {
            const { data: cid } = await dal.run('account.claimMigrated', {});
            claimedId = cid || null;
          } catch { /* no migration / table absent → fall through */ }

          if (claimedId) {
            finalAccountId = claimedId;
          } else {
            const { data: ensuredId, error: ensureErr } = await dal.run('account.ensure', {});
            if (ensureErr) throw ensureErr;
            finalAccountId = ensuredId;
          }
        }
        setAccountId(finalAccountId);

        // Profile-completion popup — moved to a separate useEffect that
        // reads from the shared useUserProfile hook (cached by React Query).
        // This eliminates a redundant Supabase round-trip on every Dashboard
        // mount that was generating slow_query_storm alerts.

        // Guest → authenticated migration.
        //
        // ⚠️ DELEGATED, NOT DUPLICATED, AND THE DUPLICATE WAS DESTROYING DATA.
        //   This used to be a second, older copy of the migration: a
        //   vehicles-only loop followed by clearGuestData(), which removes
        //   documents, accidents, vessel issues, cork notes and reminder
        //   settings that this path never migrated at all. That is the
        //   pre-C4 behaviour. The fix to migrate dependents too landed in
        //   GuestDataContext and this copy was left behind with the original
        //   bug, still holding the giveaway: getStoredGuestDocuments and
        //   getStoredGuestReminderSettings were destructured here and never
        //   used.
        //
        //   It was reachable whenever this path won the race against the
        //   auth-triggered migration, which is precisely when the account did
        //   not exist yet at sign-in, so the loss hit NEW users only.
        //
        //   The old loop also had no per-vehicle catch: one refusal from the
        //   phase 4 plan-cap trigger aborted the batch before clearGuestData,
        //   stranding storage and re-inserting duplicates on the next mount
        //   until the plate-unique constraint failed forever, silently.
        //
        // Safe to call again here, in all three states of the auth-triggered
        // run: still in flight, its own re-entry guard makes this a no-op;
        // already finished, there is nothing stored and it returns at once;
        // aborted because no membership had appeared within ~9s, which is the
        // case this call exists to rescue, its guard was reset on that abort.
        // By this point the account has just been ensured, so the membership
        // it waits for is already committed. It resolves its own account id,
        // bumps and syncs the personal cap, and reports what did not fit.
        if (user) {
          if (typeof migrateGuestDataIfNeeded === 'function') {
            await migrateGuestDataIfNeeded(user);
          } else {
            // Loud on purpose. useAuth() merges as { ...guestData, ...auth },
            // so an `auth` key of the same name would shadow the real
            // function and this delegation would become a no-op. The fallback
            // loop that used to cover that case is gone, so a silent failure
            // here means new users stop having their guest data migrated at
            // all, and the enclosing catch would only console.error it.
            console.error('[Dashboard] migrateGuestDataIfNeeded missing from useAuth(); guest data was NOT migrated');
          }
        }
      } catch (err) {
        console.error('Dashboard init error:', err);
      }
    }
    init();
  }, [isAuthenticated, user, viewAs]);

  // Profile-completion popup — reads from shared useUserProfile cache.
  // Previously this was inlined inside init() which meant a raw Supabase
  // round-trip on every Dashboard mount. Now the hook's React Query cache
  // (staleTime 2 min) deduplicates the fetch across Bell, Notifications,
  // and Dashboard.
  useEffect(() => {
    // Wait for the real profile to load. useUserProfile returns null BOTH
    // while loading AND when there's no row, so we must gate on isLoading —
    // not `cachedProfile === undefined` (which was never true, so the popup
    // fired on the initial null and showed even for users who already have
    // a phone, then never auto-hid once the profile loaded).
    if (profileLoading) return;
    const hasPhone = !!cachedProfile?.phone;
    if (hasPhone) {
      localStorage.setItem('profile_completed', '1');
      setShowCompleteProfile(false); // already complete → ensure it's hidden
    } else if (!isProfileSkipActive()) {
      setShowCompleteProfile(true);
    } else {
      setProfileMissing(true);
    }
  }, [cachedProfile, profileLoading]);

  // my_vehicles_v = owned ∪ accepted-shared rows. The legacy
  // account-scoped filter excluded vehicles shared with the user via
  // vehicle_shares, so sharees would see an empty Dashboard even after
  // accepting an invite. The view also exposes is_shared_with_me +
  // share_role columns so card components can render the indicator.
  // localStorage snapshot key — scoped to the user + workspace so a
  // different account in the same browser doesn't see leaked data.
  // 30-minute freshness cap is well under the realtime invalidation
  // window (useSharedVehicleRealtime cleans the cache on every share /
  // notification event), so even a "stale" hydration corrects itself
  // within seconds of a real change.
  const VEHICLES_CACHE_KEY = (user?.id && accountId)
    ? `cr-vehicles-cache:${user.id}:${accountId}`
    : null;
  const VEHICLES_CACHE_TTL_MS = 30 * 60 * 1000;

  // Synchronous read on render. Used as initialData below so the first
  // paint after a cold app launch shows the cached vehicle list
  // immediately instead of a full-screen spinner. Bug reported by
  // users 2026-05-17: entering the app showed a long loading state,
  // but a quick round-trip to Documents and back was instant — the
  // difference was React Query's in-memory cache, which dies on every
  // page reload. Persisting a slim copy to localStorage closes the
  // gap. Returns { data, ts } | null. Caller compares ts against
  // VEHICLES_CACHE_TTL_MS so an abandoned tab doesn't render a
  // months-old list.
  const readVehiclesCache = () => {
    if (!VEHICLES_CACHE_KEY) return null;
    try {
      const raw = localStorage.getItem(VEHICLES_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || !Array.isArray(parsed.data)) return null;
      if (Date.now() - parsed.ts > VEHICLES_CACHE_TTL_MS) return null;
      return parsed;
    } catch {
      return null;
    }
  };
  const cachedVehicles = readVehiclesCache();

  const { data: vehicles = [], isLoading: vehiclesLoading, isError: vehiclesError, refetch: refetchVehicles } = useQuery({
    // !!viewAs is part of the key: entering or leaving a session changes what
    // the filter below keeps, and accountId alone doesn't always move (an
    // admin can view an account they are also a member of).
    queryKey: ['my-vehicles', user?.id, accountId, !!viewAs],
    queryFn: async () => {
      const { data, error } = await withTimeout(
        supabase.from('my_vehicles_v').select('*'),
        'my_vehicles_v'
      );
      if (error) throw error;
      // Phase 9 fix: scope to the active workspace so a user with both
      // personal + business memberships doesn't see vehicles from the
      // other workspace mixed into the personal Dashboard. Shared
      // vehicles (vehicle_shares) keep showing because they're a
      // personal-flow feature; business workspace users are redirected
      // to /BusinessDashboard above so this filter only runs in
      // personal context.
      // The is_shared_with_me escape is deliberately dropped during view-as.
      // my_vehicles_v's second branch returns vehicles shared with
      // auth.uid(), and auth.uid() stays the ADMIN for the whole session —
      // so without this the admin's own shared vehicles render inside the
      // customer's dashboard. Confirmed in production: an admin viewing an
      // account with zero vehicles saw a car belonging to a third party who
      // had shared it with them, which reads exactly like a data leak even
      // though every row was one the admin is entitled to.
      //
      // Sharing is a personal-flow feature, so outside view-as the escape
      // stays — a sharee must still see their shared cars regardless of
      // which workspace is active.
      return (data || []).filter(v =>
        (!viewAs && v.is_shared_with_me) || v.account_id === accountId
      );
    },
    enabled: !!user?.id && !!accountId,
    retry: 1,
    retryDelay: 500,
    // Bumped from 2 min → 10 min. Real changes invalidate the cache
    // immediately via useSharedVehicleRealtime (it listens on
    // vehicle_shares + app_notifications and invalidates 'my-vehicles'
    // on every event), so the staleTime only governs how often the
    // cache is treated as stale on tab refocus / background refetches.
    // 10 min cuts background refetches by 5× while real-time freshness
    // stays exact for actual edits.
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: true,
    // Seed React Query with the localStorage snapshot so the user
    // doesn't see a full-screen spinner on cold app launch. The
    // staleTime above kicks in immediately if the snapshot is fresh
    // (no background refetch); if it's older, React Query refetches
    // silently behind the still-rendered list.
    initialData: cachedVehicles ? cachedVehicles.data : undefined,
    initialDataUpdatedAt: cachedVehicles ? cachedVehicles.ts : undefined,
  });

  // Persist successful fetches to localStorage so the NEXT cold start
  // can hydrate from disk. Skipped when the data is empty AND fresh
  // from cache (avoid clobbering a real list with an empty array
  // during the brief moment before the query resolves). Wrapped in
  // try/catch because Safari Private mode + iOS Capacitor occasionally
  // throw QuotaExceededError, and a logging failure must not crash
  // the dashboard.
  useEffect(() => {
    if (!VEHICLES_CACHE_KEY) return;
    if (!Array.isArray(vehicles)) return;
    // Never persist during view-as. This is a SECOND vehicle cache, separate
    // from the useMyVehicles/vehiclesCache.js path — and it was missed when
    // that one was hardened, so it kept writing the impersonated customer's
    // plates and models to the admin's disk under the admin's own user id
    // (auth is never impersonated) and the target's account id. clearVehicles-
    // Cache() could not remove them either: its key shape is the underscored
    // cr_vehicles_v2:… while this one is the hyphenated cr-vehicles-cache:…
    // Not writing is the primary fix; the exit sweep now also matches this
    // prefix as a second layer. Mirrors the same guard in vehiclesCache.js.
    if (viewAs) return;
    // Don't overwrite a populated cache with [] during the very first
    // mount before the query resolves — empty + no data = uninteresting.
    if (vehicles.length === 0 && !cachedVehicles) return;
    try {
      localStorage.setItem(VEHICLES_CACHE_KEY, JSON.stringify({
        ts: Date.now(),
        data: vehicles,
      }));
    } catch {
      // Quota / Private mode — silent, the in-memory React Query cache
      // continues to work for the current session.
    }
    // VEHICLES_CACHE_KEY is derived from user.id + accountId so
    // changing accounts re-evaluates it and re-writes under the new
    // key. cachedVehicles is read once at mount; intentionally NOT
    // a dep to avoid infinite re-write on every snapshot.

  }, [vehicles, VEHICLES_CACHE_KEY, viewAs]);

  // Schedule device notifications for authenticated users.
  // Pass the FULL vehicle list (not filteredVehicles) so the user's UI
  // filter doesn't silently suppress pushes for filtered-out vehicles.
  const { unreadCount } = useNotificationScheduler(vehicles || [], accountId);

  // Auth context still booting — would have been a full-screen
  // LoadingSpinner pre-RootGate. With RootGate now sending authenticated
  // users straight to /Dashboard before the auth context has resolved,
  // this branch fires for the brief window between Navigate and the
  // auth bootstrap finishing. A skeleton (instead of a centred logo +
  // spinner) keeps the visual rhythm continuous with the cached-data
  // path and avoids a second "loading" surface inside one boot.
  if (isLoading) {
    return (
      <div className="px-4 pt-4 pb-24" dir="rtl">
        <div className="h-7 w-44 rounded-lg mb-4 animate-pulse" style={{ background: C.gray200 }} />
        {[0, 1, 2].map(i => (
          <div key={i}
            className="mb-3 rounded-2xl overflow-hidden animate-pulse"
            style={{ background: C.card, border: `1px solid ${C.gray200}` }}
            aria-hidden="true"
          >
            <div className="flex items-center gap-3 p-4">
              <div className="w-14 h-14 rounded-xl shrink-0" style={{ background: C.gray200 }} />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-32 rounded" style={{ background: C.gray200 }} />
                <div className="h-3 w-24 rounded" style={{ background: C.gray100 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }
  // Driver in business workspace — the redirect useEffect above sends
  // them to /MyVehicles, but it runs after the first paint. Without
  // this short-circuit they briefly see the manager-style vehicle
  // list (every car in the workspace) before the URL changes. Return
  // a spinner so nothing leaks during that one render.
  if (activeWorkspace?.account_type === 'business' && isDriver && !canManageRoutes) {
    return <LoadingSpinner />;
  }

  //  GUEST MODE 
  if (isGuest) {
    // Seed demo data on first visit (synchronous - no useEffect needed)
    if (guestVehicles.length === 0 && !isDemoDismissed) {
      const stored = localStorage.getItem('fleet_guest_vehicles');
      if (!stored || stored === '[]') {
        localStorage.setItem('fleet_guest_vehicles', JSON.stringify([DEMO_VEHICLE, DEMO_VESSEL]));
        localStorage.setItem('fleet_guest_cork_notes', JSON.stringify([...DEMO_CORK_NOTES, ...DEMO_VESSEL_CORK_NOTES]));
        localStorage.setItem('fleet_guest_vessel_issues', JSON.stringify(DEMO_VESSEL_ISSUES));
        localStorage.setItem('fleet_guest_documents', JSON.stringify([...DEMO_DOCUMENTS, ...DEMO_VESSEL_DOCUMENTS]));
        // Force reload to pick up seeded data from GuestContext
        window.location.reload();
        return <LoadingSpinner />;
      }
    }

    const hasGuestVehicles = guestVehicles.length > 0;
    const vehiclesToShow = hasGuestVehicles ? guestVehicles : [DEMO_VEHICLE, DEMO_VESSEL];
    // The two demo notices below (the yellow "these are sample vehicles"
    // strip and the "sign up to keep your data" button) are conversion
    // prompts aimed at a guest who is about to lose their work. Inside the
    // marketing preview neither is true: the visitor has no data to lose,
    // and the page already captions the frame with "הנתונים להמחשה בלבד".
    // Same reasoning that already suppresses GuestBanner, the welcome popup
    // and the update banner in demo mode.
    const isShowingDemo = !isDemoMode() && vehiclesToShow.some(v => v._isDemo);

    // Build reminders from vehicle dates.
    //
    // subtitle must identify *the vehicle* so the user can tell which row
    // belongs to which car. Earlier we were using v.insurance_company for
    // the insurance subtitle, which printed things like "ליברה" / "הפניקס"
    // — useful information but confusing next to "חידוש ביטוח" because it
    // answered the wrong question ("which insurer" instead of "which car").
    // Unified rule for both reminder types: nickname → "manufacturer model"
    // → manufacturer alone.
    const vehicleLabel = v => v.nickname
      || [v.manufacturer, v.model].filter(Boolean).join(' ')
      || v.manufacturer
      || '';
    const reminders = vehiclesToShow.flatMap(v => {
      const vc = getVehicleCategory(v.vehicle_type, v.nickname, v.manufacturer);
      const isV = isVesselType(v.vehicle_type, v.nickname);
      const vtw = isV ? 'כושר שייט' : isCme(v.vehicle_type) ? CME_LICENCE_WORD : vc === 'motorcycle' ? 'טסט אופנוע' : vc === 'truck' ? 'טסט משאית' : vc === 'offroad' ? `טסט ${v.vehicle_type || 'כלי שטח'}` : 'טסט שנתי';
      const iw = isV ? 'ביטוח ימי' : 'חידוש ביטוח';
      const vLabel = vehicleLabel(v);
      return [
        v.test_due_date      && { id: `${v.id}_test`, vehicle_id: v.id, title: vtw, date: v.test_due_date, type: 'test', subtitle: vLabel },
        v.insurance_due_date && { id: `${v.id}_ins`,  vehicle_id: v.id, title: iw,  date: v.insurance_due_date, type: 'insurance', subtitle: vLabel },
      ].filter(Boolean);
    });

    const upcomingReminders = reminders
      .filter(r => daysUntil(r.date) !== null)
      .sort((a, b) => daysUntil(a.date) - daysUntil(b.date))
      .slice(0, 4);

    const testDays = daysUntil(vehiclesToShow[0]?.test_due_date);
    const insDays  = daysUntil(vehiclesToShow[0]?.insurance_due_date);

    return (
      <div className="-mx-4 -mt-4 pb-4" style={{ background: C.bg, minHeight: '100dvh', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
        <SignUpPromptDialog open={showSignUp} onClose={() => setShowSignUp(false)}
          reason="כדי לשמור את הרכבים שלך לצמיתות ולגשת אליהם מכל מכשיר" />

        {/* The plate-check block is the first ~430px of this screen, which is
            wrong for the marketing preview: it opens the demo on a form the
            visitor cannot use and pushes the vehicle cards, the thing the copy
            beside the frame is describing, below an inner fold that costs 897px
            of scrolling inside a scaled-down phone. Hidden in demo mode only, so
            the preview opens on exactly what the text promises. Real guests keep
            it: for them it is the fastest way to add a first vehicle. */}
        <div className="px-4 pt-6">
          {!isDemoMode() && <VehicleCheckHero
            hasVehicles={hasGuestVehicles}
            plate={quickCheckPlate}
            onPlateChange={setQuickCheckPlate}
            onSubmit={openQuickCheck}
            submitting={quickCheckSubmitting}
            compact={hasUrgentReminders(upcomingReminders)}
          />}

          {/* Section header */}
          <div className="flex items-center justify-between mb-4" dir="rtl">
            <h2 className="font-bold text-2xl" style={{ color: C.text }}>כלי התחבורה שלי</h2>
            <Link to={createPageUrl('Vehicles')}
              className="flex items-center gap-1 text-base font-bold" style={{ color: C.green }}>
              ניהול <ChevronLeft className="w-4 h-4" />
            </Link>
          </div>

          {/* Urgent reminders banner — placed under the section header
              so the license-plate hero leads the page. */}
          <UrgentBanner
            reminders={upcomingReminders}
            onView={() => {
              const remindersTitle = document.getElementById('dashboard-reminders-title');
              remindersTitle?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          {/* Demo banner - prominent */}
          {isShowingDemo && (
            <div className="rounded-2xl p-4 mb-4 relative overflow-hidden"
              style={{ background: `linear-gradient(135deg, ${C.warnBg}, ${C.yellowSoft})`, border: `1.5px solid ${C.warnBorder}` }}>
              <div className="flex items-center gap-3" dir="rtl">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: C.yellow }}>
                  <Car className="w-5 h-5" style={{ color: C.warnDark }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold" style={{ color: C.warnDark }}>אלו רכבים לדוגמה בלבד</p>
                  <p className="text-xs mt-0.5" style={{ color: C.warnMid }}>כך ייראה המסך שלך - הוסף את כלי התחבורה האמיתי שלך</p>
                </div>
              </div>
            </div>
          )}

          {/* Vehicles list - each card gets its own demo/guest status */}
          {vehiclesToShow.map(v => (
            <VehicleCard key={v.id} vehicle={v} isDemo={!!v._isDemo} isGuestVehicle={!v._isDemo && v.id?.startsWith('guest_')} />
          ))}

          {/* Add vehicle button */}
          <Link to={createPageUrl('AddVehicle')} data-tour="add-vehicle">
            <button className="w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 mb-6 transition-all active:scale-[0.98]"
              style={{ background: C.yellow, color: C.primaryDark }}>
              הוספת כלי תחבורה חדש
              <Plus className="w-4 h-4" />
            </button>
          </Link>

          {/* Upcoming reminders */}
          {upcomingReminders.length > 0 && (
            <div>
              <h2 id="dashboard-reminders-title" className="font-bold text-2xl mb-4" style={{ color: C.text }} dir="rtl">
                טיפולים קרובים
              </h2>
              <div>
                {upcomingReminders.map(r => <ReminderRow key={r.id} reminder={r} vehicles={vehiclesToShow} />)}
              </div>
            </div>
          )}

          {/* Sign up prompt */}
          {isShowingDemo && (
            <button onClick={() => setShowSignUp(true)}
              className="w-full mt-4 py-4 rounded-2xl font-bold text-base border-2 transition-all"
              style={{ borderColor: C.greenDark, color: C.greenDark, background: 'transparent' }}>
              הירשם לשמירת הנתונים
            </button>
          )}
        </div>

        {/* BottomNav is now in Layout */}
      </div>
    );
  }

  //  Complete Profile Screen (one-time) 
  if (showCompleteProfile && user) {
    return <CompleteProfileScreen user={user} onDone={() => { setShowCompleteProfile(false); setProfileMissing(false); }} />;
  }

  //  AUTHENTICATED MODE
  // vehiclesError: query timed out (or failed twice via retry config).
  // Without this branch a stuck network leaves the page on a permanent
  // spinner — the gate that exists since fix(stuck-loading) commits
  // protects useWorkspaces but not the my_vehicles_v query that gates
  // this very render.
  if (vehiclesError) {
    return (
      <div dir="rtl" className="max-w-3xl mx-auto py-12 px-4 text-center">
        <p className="text-sm text-gray-600 mb-3">לא הצלחנו לטעון את הרכבים. בדקי את החיבור ונסי שוב.</p>
        <button
          onClick={() => refetchVehicles()}
          className="text-sm font-bold underline underline-offset-2"
          style={{ color: C.primary }}
        >
          נסה שוב
        </button>
      </div>
    );
  }
  // Loading state — show a Skeleton with the actual Dashboard chrome
  // shape instead of a full-screen centred spinner. The chrome
  // (header + bottom nav) already comes from Layout, so the user
  // sees the app frame populated immediately and only the data area
  // animates with placeholder cards. This is the difference between
  // "the app is loading" (spinner = nothing useful yet) and "your
  // content is on the way" (skeleton = the app is there, just
  // populating). Per the v4.6.4 hydration path the cached case
  // already skips this branch entirely — this only fires when the
  // user has NO cached snapshot, i.e. first launch after install,
  // after logout-then-login, or a different account on the same
  // browser. Acceptable to keep one fallback path.
  if (!accountId || vehiclesLoading) {
    return (
      <div className="px-4 pt-4 pb-24" dir="rtl">
        {/* Greeting line placeholder — same spacing as the real
            header inside Dashboard's success render. */}
        <div className="h-7 w-44 rounded-lg mb-4 animate-pulse" style={{ background: C.gray200 }} />
        {/* Vehicle card placeholders — three cards, sized to match
            VehicleCard's outer dimensions so the layout doesn't jump
            when the real data arrives. animate-pulse from Tailwind
            gives the standard "loading" treatment. */}
        {[0, 1, 2].map(i => (
          <div key={i}
            className="mb-3 rounded-2xl overflow-hidden animate-pulse"
            style={{ background: C.card, border: `1px solid ${C.gray200}` }}
            aria-hidden="true"
          >
            <div className="flex items-center gap-3 p-4">
              <div className="w-14 h-14 rounded-xl shrink-0" style={{ background: C.gray200 }} />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-32 rounded" style={{ background: C.gray200 }} />
                <div className="h-3 w-24 rounded" style={{ background: C.gray100 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Status severity used when the user sorts by status. most urgent first.
  // Matches the intent on /Vehicles: expired > upcoming > ok.
  const statusRank = (v) => {
    const dates = [v.test_due_date, v.insurance_due_date].map(daysUntil).filter(d => d !== null);
    if (dates.length === 0) return 3;           // no dates → sort last
    const min = Math.min(...dates);
    if (min < 0) return 0;                      // expired
    if (min <= 30) return 1;                    // upcoming
    return 2;                                   // ok
  };

  // Apply search + sort on top of any active category filter.
  const baseList = filteredVehicles !== null ? filteredVehicles : vehicles;
  const q = searchQuery.trim().toLowerCase();
  // Strip dashes/spaces so "1234567" matches a plate stored as "12-345-67".
  const qDigits = q.replace(/\D/g, '');
  const searched = !q ? baseList : baseList.filter(v => {
    const hay = [v.nickname, v.manufacturer, v.model, v.year, v.license_plate]
      .filter(Boolean).join(' ').toLowerCase();
    if (hay.includes(q)) return true;
    // Plate-only fallback: compare digit-by-digit so hyphenation doesn't block.
    if (qDigits.length >= 3 && v.license_plate) {
      const plateDigits = String(v.license_plate).replace(/\D/g, '');
      if (plateDigits.includes(qDigits)) return true;
    }
    return false;
  });
  const sortVehicles = (list) => {
    const arr = [...list];
    switch (sortBy) {
      case 'name':
        return arr.sort((a, b) =>
          String(a.nickname || a.manufacturer || '').localeCompare(String(b.nickname || b.manufacturer || ''), 'he'));
      case 'status':
        return arr.sort((a, b) => statusRank(a) - statusRank(b));
      case 'year':
        return arr.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
      case 'type':
        // Group by vehicle_type (subcategory), then by name within each group.
        // Hebrew-aware locale compare so 'אופנוע' / 'כלי שייט' sort naturally.
        return arr.sort((a, b) => {
          const typeA = String(a.vehicle_type || 'רכב');
          const typeB = String(b.vehicle_type || 'רכב');
          const byType = typeA.localeCompare(typeB, 'he');
          if (byType !== 0) return byType;
          const nameA = String(a.nickname || a.manufacturer || '');
          const nameB = String(b.nickname || b.manufacturer || '');
          return nameA.localeCompare(nameB, 'he');
        });
      case 'updated':
        return arr.sort((a, b) =>
          new Date(b.updated_at || b.created_at || b.created_date || 0) -
          new Date(a.updated_at || a.created_at || a.created_date || 0));
      case 'newest':
      default:
        return arr.sort((a, b) =>
          new Date(b.created_at || b.created_date || 0) -
          new Date(a.created_at || a.created_date || 0));
    }
  };
  const displayedVehicles = sortVehicles(searched);

  // Same vehicle-identification rule as the guest-mode reminders above —
  // subtitle must identify which vehicle, never the insurance company.
  const allReminders = vehicles.flatMap(v => {
    const vc = getVehicleCategory(v.vehicle_type, v.nickname, v.manufacturer);
    const isV = isVesselType(v.vehicle_type, v.nickname);
    const vtw = isV ? 'כושר שייט' : isCme(v.vehicle_type) ? CME_LICENCE_WORD : vc === 'motorcycle' ? 'טסט אופנוע' : vc === 'truck' ? 'טסט משאית' : vc === 'offroad' ? `טסט ${v.vehicle_type || 'כלי שטח'}` : 'טסט שנתי';
    const iw = isV ? 'ביטוח ימי' : 'חידוש ביטוח';
    const vLabel = v.nickname
      || [v.manufacturer, v.model].filter(Boolean).join(' ')
      || v.manufacturer
      || '';
    return [
      v.test_due_date      && { id: `${v.id}_test`, vehicle_id: v.id, title: vtw, date: v.test_due_date,      type: 'test',      subtitle: vLabel },
      v.insurance_due_date && { id: `${v.id}_ins`,  vehicle_id: v.id, title: iw,  date: v.insurance_due_date, type: 'insurance', subtitle: vLabel },
    ].filter(Boolean);
  }).sort((a, b) => daysUntil(a.date) - daysUntil(b.date));

  return (
    <div className="-mx-4 -mt-4 pb-4" style={{ background: C.bg, minHeight: '100dvh', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <PullToRefreshIndicator pulling={pulling} progress={progress} />
      {/* First-time user tooltip tour. narrowly targeted so we don't annoy
          engaged users. Shown only when:
            (a) The account was created within the last 24h, AND
            (b) The user has zero vehicles (still in onboarding), AND
            (c) The daily WelcomePopup ("טוב שחזרת") is no longer on screen.
          The hook self-gates with localStorage so a user who skipped it
          once never sees it again.

          2026-05-17 product decision: the previous "stuck for 10+ days
          with no vehicles" branch was removed. The tour is a first-run
          aid only — users that have been around for over a week and
          still haven't added a vehicle aren't going to be convinced
          by a tooltip walkthrough, and the tour stacking on top of
          the welcome popup was confusing them on every login. */}
      {(() => {
        const createdAt = user?.created_at ? new Date(user.created_at).getTime() : 0;
        const ageMs = createdAt ? Date.now() - createdAt : 0;
        const dayMs = 24 * 60 * 60 * 1000;
        const noVehicles = (vehicles?.length || 0) === 0;
        const justRegistered = createdAt > 0 && ageMs < dayMs && noVehicles;
        const shouldTour = isAuthenticated && !isGuest && justRegistered && !welcomeBlocking;
        return <FirstTimeTour enabled={shouldTour} />;
      })()}
      <div className="px-4 pt-6">
        {/* Account invitations awaiting this user. Sits above the hero
            because a pending invite is time-boxed — expire_pending_invites()
            deletes the row after 14 days — and the notification bell was
            previously the only place it appeared. */}
        <PendingInviteBanner />
        <VehicleCheckHero
          hasVehicles={vehicles.length > 0}
          plate={quickCheckPlate}
          onPlateChange={setQuickCheckPlate}
          onSubmit={openQuickCheck}
          submitting={quickCheckSubmitting}
          compact={hasUrgentReminders(allReminders)}
        />

        {/* Header with vehicle count */}
        <div className="flex items-center justify-between mb-3" dir="rtl">
          <div>
            <h2 className="font-bold text-2xl" style={{ color: C.text }}>כלי התחבורה שלי</h2>
          </div>
          <Link to={createPageUrl('Vehicles')}
            className="flex items-center gap-1 text-sm font-bold" style={{ color: C.green }}>
            ניהול <ChevronLeft className="w-4 h-4" />
          </Link>
        </div>

        {/* Urgent reminders banner — placed under the "כלי התחבורה שלי"
            header so the license-plate hero leads the page and the
            urgency strip groups visually with the vehicle list. */}
        <UrgentBanner
          reminders={allReminders}
          onView={() => navigate(createPageUrl('Notifications'))}
        />

        {/* Search + sort. visually identical to the /Vehicles page for
            consistency. Only rendered when there are 2+ vehicles to filter. */}
        {vehicles.length > 1 && (
          <div className="flex items-center gap-2 mb-4" dir="rtl">
            <div className="relative flex-1">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: C.muted }} />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="חפש רכב / מספר רישוי..."
                dir="rtl"
                className="w-full h-10 pr-9 pl-3 rounded-xl border text-sm font-medium outline-none transition-all focus:ring-2"
                style={{ background: C.card, borderColor: C.border, color: C.text, '--tw-ring-color': C.primary }}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center hover:bg-gray-100"
                  aria-label="נקה חיפוש">
                  <X className="w-3 h-3" style={{ color: C.muted }} />
                </button>
              )}
            </div>
            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger className="w-[110px] h-11 rounded-xl text-xs font-bold shrink-0"
                style={{ borderColor: C.border, color: C.text }}>
                <ArrowUpDown className="w-3.5 h-3.5 shrink-0" style={{ color: C.muted }} />
                <SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="newest" className="text-sm">מהחדש לישן</SelectItem>
                <SelectItem value="name" className="text-sm">שם</SelectItem>
                <SelectItem value="type" className="text-sm">סוג</SelectItem>
                <SelectItem value="status" className="text-sm">סטטוס</SelectItem>
                <SelectItem value="year" className="text-sm">שנת ייצור</SelectItem>
                <SelectItem value="updated" className="text-sm">עודכן לאחרונה</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {vehicles.length === 0 ? (
          <div className="text-center py-16">
            <Car className="w-16 h-16 mx-auto mb-4" style={{ color: C.muted }} />
            <p className="font-bold text-lg mb-1" style={{ color: C.text }}>אין כלי תחבורה עדיין</p>
            <p className="text-sm mb-6" style={{ color: C.muted }}>הוסף את כלי התחבורה הראשון שלך</p>
            <Link to={createPageUrl('AddVehicle')} data-tour="add-vehicle">
              <button className="px-8 py-3 rounded-2xl font-bold"
                style={{ background: C.yellow, color: C.primaryDark }}>
                הוסף כלי תחבורה
              </button>
            </Link>
          </div>
        ) : (
          <>
            {/* Status summary cards */}
            <StatusSummary vehicles={vehicles} />

            {/* Compact vehicle list. The first row gets a data-tour hook
                for the post-first-save walkthrough. */}
            {displayedVehicles.map((vehicle, idx) => (
              <div key={vehicle.id} data-tour={idx === 0 ? 'dash-first-vehicle' : undefined}>
                <VehicleRow vehicle={vehicle} />
              </div>
            ))}

            {/* Add vehicle button */}
            <Link to={createPageUrl('AddVehicle')} data-tour="add-vehicle">
              <button className="w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 mb-6 transition-all active:scale-[0.98]"
                style={{ background: C.yellow, color: C.primaryDark }}>
                הוספת כלי תחבורה חדש
                <Plus className="w-4 h-4" />
              </button>
            </Link>

            {/* Upcoming reminders from all vehicles */}
            {allReminders.length > 0 && (
              <div>
                <h2 id="dashboard-reminders-title" className="font-bold text-2xl mb-4" style={{ color: C.text }} dir="rtl">
                  תזכורות קרובות
                </h2>
                <div className="rounded-3xl px-4" style={{ background: C.card, border: `1px solid ${C.border}`, boxShadow: '0 2px 16px rgba(45,82,51,0.07)' }}>
                  {allReminders.slice(0, 6).map(r => <ReminderRow key={r.id} reminder={r} vehicles={vehicles} />)}
                </div>
              </div>
            )}
          </>
        )}

        {/* Quick-dial grid — pinned at the bottom of the home page, shown for
            every user (incl. guests / no vehicles). More numbers drop in as
            square tiles next to ידידים. */}
        <div className="mt-6" dir="rtl">
          <h2 className="font-bold text-lg mb-3" style={{ color: C.text }}>חיוג מהיר</h2>
          {/* Card + its "?" explainer grouped together (the "?" sits right
              next to the card, not off by the title). */}
          <div className="flex items-center justify-center gap-2">
            <RoadsideHelpCard />
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label="מה זה ידידים?" className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full" style={{ color: C.primary, background: C.light }}>
                  <HelpCircle className="w-4 h-4" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="center" dir="rtl" className="w-64 text-xs leading-relaxed">
                <b>ידידים</b> הוא ארגון מתנדבים שעוזר בחינם בתקלות בדרך: פנצ'ר, מצבר ריק,
                מפתחות שננעלו ברכב, דלק שנגמר ועוד. זמינים מסביב לשעון בחיוג 1230.
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>
      {/* BottomNav is in Layout */}
    </div>
  );
}
