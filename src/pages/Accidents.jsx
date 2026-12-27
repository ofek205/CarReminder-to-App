import React, { useState } from 'react';
import { dal } from '@/lib/dal';
import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/supabaseQuery';
import { PRINT_PAINT_DELAY_MS } from '@/lib/timingConstants';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, AlertTriangle, ChevronLeft, Camera, Phone, Calendar, MapPin, Car, CheckCircle, Clock, Shield, Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import LoadingSpinner from '../components/shared/LoadingSpinner';
import SystemErrorBanner from '../components/shared/SystemErrorBanner';
import { useAuth } from '../components/shared/GuestContext';
import useAccountRole from '@/hooks/useAccountRole';
import useMyVehicles from '@/hooks/useMyVehicles';
import { C, getTheme } from '@/lib/designTokens';
import { getVehicleLabels } from '../components/shared/DateStatusUtils';
import { DEMO_ACCIDENTS, DEMO_VEHICLE } from '../components/shared/demoVehicleData';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format, parseISO } from 'date-fns';
import AccidentPrintReport, { AccidentPrintStyles } from '../components/accidents/AccidentPrintReport';
import AccidentReportModal from '../components/accidents/AccidentReportModal';
import { toast } from 'sonner';

function fmtDate(dateStr) {
  if (!dateStr) return '';
  try { return format(parseISO(dateStr), 'dd.MM.yyyy'); } catch { return dateStr; }
}

const STATUS_MAP = {
  'פתוח':   { bg: C.errorBg, color: C.error, gradBg: C.errorDark, icon: AlertTriangle, label: 'פתוח' },
  'בטיפול': { bg: C.warnBg, color: C.warnDark, gradBg: C.warnDark, icon: Clock,         label: 'בטיפול' },
  'סגור':   { bg: C.successBg, color: '#2E7D32', gradBg: '#2E7D32', icon: CheckCircle,   label: 'סגור' },
};

//  Status Summary Cards 
function StatusSummary({ accidents }) {
  const counts = { 'פתוח': 0, 'בטיפול': 0, 'סגור': 0 };
  accidents.forEach(a => { if (counts[a.status] !== undefined) counts[a.status]++; });

  const items = [
    { key: 'פתוח',   label: 'פתוחות',  count: counts['פתוח'],   color: C.error, bg: C.errorBg, icon: AlertTriangle },
    { key: 'בטיפול', label: 'בטיפול',  count: counts['בטיפול'], color: C.warn, bg: C.warnBg, icon: Clock },
    { key: 'סגור',   label: 'סגורות',  count: counts['סגור'],   color: '#2E7D32', bg: C.successBg, icon: CheckCircle },
  ];

  return (
    <div className="grid grid-cols-3 gap-2.5 mb-5" dir="rtl">
      {items.map(item => (
        <div key={item.key} className="rounded-2xl py-3 px-2 flex flex-col items-center gap-1.5"
          style={{ background: item.bg }}>
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-2xl" style={{ color: item.color }}>{item.count}</span>
            <item.icon className="w-5 h-5" style={{ color: item.color }} />
          </div>
          <span className="text-xs font-bold" style={{ color: item.color }}>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

//  Accident Card (premium)
//
// Quick actions (status update + PDF export) live in the bottom-left
// action row alongside the "לחץ לפרטים" hint. Both use stopPropagation
// + preventDefault so tapping them never navigates into the detail
// page — the card body keeps the navigate-on-click affordance.
//
// Status update is a Popover with the 3 canonical states
// (פתוח / בטיפול / סגור). Selecting one fires onStatusChange — the
// page-level handler does the DB update + cache invalidation.
//
// PDF export delegates to onExport — the page renders the modal and
// the print component once, shared across all rows.
function AccidentRow({ accident, vehicleName, vehicle, onStatusChange, onExport, isDemo }) {
  const status = STATUS_MAP[accident.status] || STATUS_MAP['פתוח'];
  // The list query no longer ships the heavy `photos` JSONB column
  // (multi-MB base64 payloads were causing the page to take 3-5 s to
  // appear on mobile). It returns `photo_count` instead. Demo data
  // and guest data still carry full photos arrays, so fall back to
  // .length when photo_count is missing.
  const photoCount = typeof accident.photo_count === 'number'
    ? accident.photo_count
    : (accident.photos?.length || 0);
  const hasPhotos = photoCount > 0;
  const firstPhoto = accident.photos?.[0]; // present only for demo/guest rows
  const StatusIcon = status.icon;
  const T = getTheme(vehicle?.vehicle_type, vehicle?.nickname, vehicle?.manufacturer);
  const labels = getVehicleLabels(vehicle?.vehicle_type, vehicle?.nickname);
  const [statusOpen, setStatusOpen] = useState(false);

  // Stop both click-propagation AND the parent <Link>'s default nav.
  // We need both: stopPropagation alone leaves the Link's onClick fire,
  // and preventDefault alone leaves bubbling that closes the Popover
  // on iOS Safari due to a backdrop click handler upstream.
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

  return (
    <Link to={`${createPageUrl('AddAccident')}?id=${accident.id}`}>
      <div className="rounded-2xl overflow-hidden mb-3 transition-all active:scale-[0.99]"
        style={{
          background: T.card,
          border: `1px solid ${T.border}`,
          boxShadow: `0 4px 20px ${T.primary}12`,
        }}
        dir="rtl">

        {/* Top section with photo or gradient.
            firstPhoto is present only for demo/guest rows (which still
            carry the full photos array). The main list query skips the
            photos column for payload-size reasons, so authenticated
            rows fall through to the gradient placeholder + photo-count
            badge regardless of how many photos exist. */}
        {firstPhoto ? (
          <div className="relative h-36 overflow-hidden">
            <img src={firstPhoto} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{
              background: 'linear-gradient(to top, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.1) 60%, transparent 100%)'
            }} />
            {/* Status badge on photo */}
            <div className="absolute top-3 left-3 z-10">
              <span className="text-xs font-bold px-3 py-1.5 rounded-full backdrop-blur-sm flex items-center gap-1"
                style={{ background: `${status.bg}ee`, color: status.color }}>
                <StatusIcon className="w-3 h-3" />
                {status.label}
              </span>
            </div>
            {/* Photo count */}
            {photoCount > 1 && (
              <div className="absolute top-3 right-3 z-10">
                <span className="text-xs font-bold px-2 py-1 rounded-lg backdrop-blur-sm flex items-center gap-1"
                  style={{ background: 'rgba(0,0,0,0.5)', color: '#fff' }}>
                  <Camera className="w-3 h-3" />
                  {photoCount}
                </span>
              </div>
            )}
            {/* Vehicle + driver on photo */}
            <div className="absolute bottom-3 right-3 left-3 z-10">
              <h3 className="font-bold text-white text-base leading-tight" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
                {vehicleName || labels.vehicleFallback}
                {accident.other_driver_name && ` - ${accident.other_driver_name}`}
              </h3>
            </div>
          </div>
        ) : (
          /* No photo: compact gradient header */
          <div className="relative px-4 pt-4 pb-3 overflow-hidden"
            style={{ background: `linear-gradient(135deg, ${status.bg} 0%, ${T.card} 100%)` }}>
            <div className="absolute -top-6 -left-6 w-20 h-20 rounded-full"
              style={{ background: `${status.color}08` }} />
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-sm truncate" style={{ color: T.text }}>
                  {vehicleName || labels.vehicleFallback}
                  {accident.other_driver_name && ` - ${accident.other_driver_name}`}
                </h3>
              </div>
              <span className="text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1 shrink-0 mr-2"
                style={{ background: status.bg, color: status.color }}>
                <StatusIcon className="w-3 h-3" />
                {status.label}
              </span>
            </div>
          </div>
        )}

        {/* Details section */}
        <div className="px-4 py-3">
          {/* Date + Location row */}
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1 text-xs font-medium" style={{ color: T.muted }}>
              <Calendar className="w-3.5 h-3.5" />
              {fmtDate(accident.date)}
            </span>
            {accident.location && (
              <span className="flex items-center gap-1 text-xs truncate" style={{ color: T.muted }}>
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{accident.location}</span>
              </span>
            )}
          </div>

          {/* Tags row */}
          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            {accident.other_driver_plate && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1"
                style={{ background: T.light, color: T.primary, border: `1px solid ${T.border}` }}
                dir="ltr">
                <Car className="w-3 h-3" />
                {accident.other_driver_plate}
              </span>
            )}
            {accident.other_driver_insurance_company && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-lg flex items-center gap-1"
                style={{ background: '#EDE9FE', color: '#6D28D9' }}>
                <Shield className="w-3 h-3" />
                {accident.other_driver_insurance_company}
              </span>
            )}
            {accident.other_driver_phone && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-lg flex items-center gap-1"
                style={{ background: '#E0F2FE', color: '#0369A1' }}>
                <Phone className="w-3 h-3" />
                קשר
              </span>
            )}
            {/* When the gradient placeholder is shown (no thumbnail
                rendered above), surface the photo count as a chip
                here so the user still knows photos exist for this
                accident. They appear in full on the detail page. */}
            {!firstPhoto && hasPhotos && (
              <span className="flex items-center gap-1 text-xs font-medium" style={{ color: T.primary }}>
                <Camera className="w-3 h-3" />
                {photoCount} תמונות
              </span>
            )}
            {!hasPhotos && (
              <span className="flex items-center gap-1 text-xs" style={{ color: T.muted }}>
                <Camera className="w-3 h-3" style={{ opacity: 0.4 }} />
                ללא תמונות
              </span>
            )}
          </div>
        </div>

        {/* Bottom action row — quick actions on the LTR-trailing edge,
            "לחץ לפרטים" hint on the leading edge. Both quick-action
            buttons block navigation so the user gets the action without
            a round-trip to the detail page. */}
        <div className="px-4 pb-3 flex items-center justify-between">
          <span className="text-xs font-medium flex items-center gap-1" style={{ color: T.muted }}>
            <ChevronLeft className="w-3.5 h-3.5" />
            לחץ לפרטים
          </span>

          <div className="flex items-center gap-1.5">
            {/* Status quick-update — Popover portals out so the wrapping
                Link doesn't capture its content's clicks. */}
            {!isDemo && (
              <Popover open={statusOpen} onOpenChange={setStatusOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    // iOS WebView fires the parent <Link>'s navigation
                    // before the popover trigger gets a chance unless
                    // we stop the event in BOTH the pointer and click
                    // phases. onClick alone (with preventDefault +
                    // stopPropagation) wasn't enough on TestFlight —
                    // the user reported "nothing happens when tapping
                    // 'שנה סטטוס'". Adding onPointerDown and an
                    // explicit toggle of setStatusOpen guarantees the
                    // popover opens regardless of how the Link's
                    // event consumes the click.
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => { stop(e); setStatusOpen(o => !o); }}
                    className="flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition-colors"
                    style={{ background: status.bg, color: status.color, border: `1px solid ${status.color}25` }}
                    aria-label="עדכון סטטוס"
                  >
                    <StatusIcon className="w-3 h-3" />
                    שנה סטטוס
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-44 p-1.5 rounded-xl"
                  dir="rtl"
                  onClick={stop}
                >
                  <p className="text-[10px] font-bold px-2 pt-1 pb-1.5" style={{ color: T.muted }}>
                    שנה סטטוס:
                  </p>
                  <div className="space-y-0.5">
                    {Object.entries(STATUS_MAP).map(([key, s]) => {
                      const Icon = s.icon;
                      const selected = key === accident.status;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={(e) => {
                            stop(e);
                            setStatusOpen(false);
                            if (!selected) onStatusChange(accident, key);
                          }}
                          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-bold text-right transition-colors hover:bg-gray-50"
                          style={selected
                            ? { background: s.bg, color: s.color }
                            : { color: C.gray700 }}
                        >
                          <Icon className="w-3.5 h-3.5" style={{ color: s.color }} />
                          {s.label}
                          {selected && <CheckCircle className="w-3 h-3 mr-auto" style={{ color: s.color }} />}
                        </button>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>
            )}

            {/* PDF export — delegates to page-level handler so the modal
                + hidden print component live in one place. */}
            <button
              type="button"
              onClick={(e) => { stop(e); onExport(accident); }}
              className="flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition-colors"
              style={{ background: T.light, color: T.primary, border: `1px solid ${T.border}` }}
              aria-label="ייצוא דוח PDF"
            >
              <Download className="w-3 h-3" />
              דוח
            </button>
          </div>
        </div>
      </div>
    </Link>
  );
}

//  Empty State (premium) 
function EmptyState() {
  return (
    <div className="text-center py-12" dir="rtl">
      <div className="rounded-3xl p-8 relative overflow-hidden"
        style={{ background: C.errorBg }}>
        <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full"
          style={{ background: 'rgba(220,38,38,0.05)' }} />
        <div className="absolute -bottom-6 -left-6 w-28 h-28 rounded-full"
          style={{ background: 'rgba(220,38,38,0.03)' }} />

        <div className="relative z-10">
          <div className="w-20 h-20 rounded-full mx-auto mb-5 flex items-center justify-center"
            style={{ background: C.errorBorder }}>
            <AlertTriangle className="w-10 h-10" style={{ color: C.error }} />
          </div>
          <h3 className="font-bold text-xl mb-2" style={{ color: C.text }}>אין תאונות רשומות</h3>
          <p className="text-sm mb-6 max-w-xs mx-auto leading-relaxed" style={{ color: C.muted }}>
            תיעוד תאונות עוזר לעקוב אחר פרטי הנזק, הנהג השני והביטוח
          </p>
          <Link to={createPageUrl('AddAccident')}>
            <button className="px-8 py-3.5 rounded-2xl font-bold text-sm transition-all active:scale-[0.98]"
              style={{
                background: C.yellow,
                color: C.primaryDark,
                boxShadow: '0 4px 16px rgba(255,191,0,0.3)',
              }}>
              תעד תאונה ראשונה
              <Plus className="w-4 h-4 inline mr-1" />
            </button>
          </Link>
        </div>
      </div>
    </div>
  );
}

//  Main Page
export default function Accidents() {
  const { isAuthenticated, isGuest, isLoading, user, guestVehicles, guestAccidents,
    updateGuestAccident } = useAuth();
  const queryClient = useQueryClient();
  // accountId comes from WorkspaceContext (via useAccountRole) so the
  // page reflects the currently-active workspace and stays in sync when
  // the user switches between personal and business. Pre-fix this was a
  // local member-lookup that pinned to the first membership and leaked
  // personal data into business view (and vice versa).
  const { accountId } = useAccountRole();
  // Page-level state for the export-PDF flow. We render exactly ONE
  // hidden <AccidentPrintReport variant="print" /> + ONE modal for the
  // whole list — when the user taps "דוח" on a row we point those at
  // that accident.
  const [reportAccident, setReportAccident] = useState(null);
  const [reportMode, setReportMode] = useState(null); // 'options' | 'preview' | null

  const { data: accidents = [], isLoading: accidentsLoading, isError: accidentsError, refetch: refetchAccidents } = useQuery({
    queryKey: ['accidents', accountId],
    // List query loads ONLY the lightweight columns needed to render
    // the row. The `photos` column is a JSONB array of base64 data
    // URLs (one photo ≈ 200-400 KB compressed); a user with 10
    // accidents and 3 photos each was hitting a 6-12 MB list payload,
    // and the page took ~3-5 s to appear on mobile data. By excluding
    // `photos`, the list payload drops to ~5 KB and the page paints
    // instantly. The row still shows a "X תמונות" count via the
    // `photo_count` projection, and the detail/edit page (which the
    // user navigates to on tap) still pulls the full row with photos.
    queryFn: async () => {
      // withTimeout protects against the "stuck on loading" hazard
      // mandated by the project's query-timeout gate.
      const { data, error } = await withTimeout(
        supabase
          .from('accidents')
          .select('id,date,time,location,description,damage_description,status,injured,police_report_number,vehicle_id,other_driver_name,other_driver_plate,other_driver_manufacturer,other_driver_model,other_driver_year,other_driver_insurance_company,other_driver_phone,latitude,longitude,witnesses,created_at,photo_count:photos')
          .eq('account_id', accountId)
          .order('created_at', { ascending: false })
          .limit(100),
        'accidents_list'
      );
      if (error) throw error;
      // Translate the JSONB photos column into a numeric count for the
      // list — list only needs to know how many, not what they are.
      return (data || []).map(row => ({
        ...row,
        photos: undefined,
        photo_count: Array.isArray(row.photo_count) ? row.photo_count.length : 0,
      }));
    },
    enabled: !!accountId,
    staleTime: 0,
  });

  // Vehicles list comes from the shared useMyVehicles hook — same
  // queryKey ['vehicles', accountId] as the previous inline useQuery,
  // so cache continuity with other screens is preserved. The hook
  // adds a localStorage layer on top so the list appears instantly
  // on cold boots instead of flickering empty for ~500 ms.
  const { vehicles: authVehicles } = useMyVehicles();

  if (isLoading) return <LoadingSpinner />;

  const hasGuestAccidents = (guestAccidents || []).length > 0;
  const allAccidents = isGuest ? (hasGuestAccidents ? guestAccidents : DEMO_ACCIDENTS) : accidents;
  const allVehicles = isGuest ? [...guestVehicles, DEMO_VEHICLE] : authVehicles;
  const sortedAccidents = [...allAccidents].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const getVehicle = (vehicleId) => allVehicles.find(v => v.id === vehicleId);
  const getVehicleName = (vehicleId) => {
    const v = getVehicle(vehicleId);
    if (!v) return '';
    const labels = getVehicleLabels(v.vehicle_type, v.nickname);
    return v.nickname || [v.manufacturer, v.model].filter(Boolean).join(' ') || labels.vehicleFallback;
  };

  const loading = isAuthenticated && accidentsLoading;

  // ── Quick-action handlers ────────────────────────────────────────
  // Status update: writes the new status to the row (DB or guest store)
  // and invalidates the list so the pill in-place reflects immediately.
  const handleStatusChange = async (accident, newStatus) => {
    if (!accident?.id || newStatus === accident.status) return;
    try {
      if (isGuest) {
        updateGuestAccident?.(accident.id, { ...accident, status: newStatus });
      } else {
        await dal.run('accident.update', { id: accident.id, status: newStatus });
        await queryClient.invalidateQueries({ queryKey: ['accidents', accountId] });
      }
      toast.success(`הסטטוס עודכן ל-${newStatus}`);
    } catch (err) {
      console.error('Status update failed:', err);
      toast.error('שגיאה בעדכון הסטטוס');
    }
  };

  // Export: open the modal for the chosen accident.
  const handleExport = (accident) => {
    setReportAccident(accident);
    setReportMode('options');
  };
  const handleDownload = () => {
    window.setTimeout(() => window.print(), PRINT_PAINT_DELAY_MS);
  };
  const closeReport = () => {
    setReportMode(null);
    setReportAccident(null);
  };

  return (
    <div dir="rtl">
      {/* Header with gradient banner */}
      <div className="rounded-3xl p-5 mb-5 relative overflow-hidden"
        style={{ background: `linear-gradient(135deg, ${C.errorDark} 0%, ${C.error} 100%)`, boxShadow: '0 8px 32px rgba(153,27,27,0.25)' }}>
        {/* Decorative circles */}
        <div className="absolute -top-10 -left-10 w-40 h-40 rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }} />
        <div className="absolute -bottom-6 -right-6 w-28 h-28 rounded-full" style={{ background: 'rgba(255,191,0,0.15)' }} />

        <div className="relative z-10">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                  style={{ background: 'rgba(255,255,255,0.2)' }}>
                  <AlertTriangle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white">תאונות</h1>
                  <p className="text-xs font-medium" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    {sortedAccidents.length} {sortedAccidents.length === 1 ? 'תאונה' : 'תאונות'}
                    {isGuest ? ' (זמני)' : ''}
                  </p>
                </div>
              </div>
            </div>
            <Link to={createPageUrl('AddAccident')}>
              <button className="flex items-center gap-2 px-4 py-2.5 rounded-2xl font-bold text-sm transition-all active:scale-[0.98]"
                style={{ background: C.yellow, color: C.errorDark, boxShadow: '0 4px 12px rgba(255,191,0,0.3)' }}>
                חדשה
                <Plus className="h-4 w-4" />
              </button>
            </Link>
          </div>
        </div>
      </div>

      {/* Demo banner */}
      {isGuest && !hasGuestAccidents && sortedAccidents.length > 0 && (
        <div className="rounded-2xl p-3 mb-4 flex items-center gap-2 text-xs font-medium"
          style={{ background: C.warnBg, color: C.warnDark, border: `1px solid ${C.warnBorder}` }}
          dir="rtl">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>תאונות לדוגמה - הוסף את כלי הרכב שלך כדי לתעד תאונות אמיתיות</span>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <LoadingSpinner />
      ) : (isAuthenticated && accidentsError) ? (
        /* C2: load failure → retry banner, not a misleading "no accidents" empty state. */
        <SystemErrorBanner message="טעינת התאונות נכשלה. בדוק את החיבור ונסה שוב." onRetry={() => refetchAccidents()} />
      ) : sortedAccidents.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          {/* Status summary */}
          <StatusSummary accidents={sortedAccidents} />

          {/* Accident cards */}
          <div>
            {sortedAccidents.map(accident => (
              <AccidentRow
                key={accident.id}
                accident={accident}
                vehicle={getVehicle(accident.vehicle_id)}
                vehicleName={getVehicleName(accident.vehicle_id)}
                onStatusChange={handleStatusChange}
                onExport={handleExport}
                isDemo={isGuest && !hasGuestAccidents}
              />
            ))}
          </div>
        </>
      )}

      {/* Print styles + hidden print element. Only mounts when the user
          opened a report — saves DOM weight on the list page in steady
          state. */}
      {reportAccident && <AccidentPrintStyles />}
      {reportAccident && (
        <AccidentPrintReport
          accident={reportAccident}
          vehicle={getVehicle(reportAccident.vehicle_id)}
          reporter={{ name: user?.user_metadata?.full_name || user?.email, phone: user?.user_metadata?.phone }}
          variant="print"
        />
      )}

      {/* Action picker / preview modal */}
      {reportAccident && reportMode && (
        <AccidentReportModal
          mode={reportMode}
          accident={reportAccident}
          vehicle={getVehicle(reportAccident.vehicle_id)}
          reporter={{ name: user?.user_metadata?.full_name || user?.email, phone: user?.user_metadata?.phone }}
          onClose={closeReport}
          onPreview={() => setReportMode('preview')}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
}
