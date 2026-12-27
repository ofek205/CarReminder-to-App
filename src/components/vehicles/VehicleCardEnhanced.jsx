import { toast } from 'sonner';
import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createPageUrl } from '@/utils';
import { Car, Ship, Bike, Truck, ChevronLeft, Gauge, Clock, MoreVertical, Edit, FileText, AlertCircle, RefreshCw, Check, X, Users } from 'lucide-react';
import VehicleAccessModal from '@/components/sharing/VehicleAccessModal';
import { getTheme, getVehicleCategory, C } from '@/lib/designTokens';
import VehicleIcon from '../shared/VehicleIcon';
import VehicleImage, { hasVehiclePhoto } from '../shared/VehicleImage';
import { getDateStatus, usesKm, usesHours, getVehicleLabels, isVessel } from '../shared/DateStatusUtils';
import StatusBadge from '../shared/StatusBadge';
import LicensePlate from '../shared/LicensePlate';
import DisabilityPermitBadge from '../shared/DisabilityPermitBadge';
import useDisabilityPermit from '@/hooks/useDisabilityPermit';
import { dal } from '@/lib/dal';
import { useAuth } from '../shared/GuestContext';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const ICON_MAP = { vessel: Ship, motorcycle: Bike, truck: Truck, car: Car };

//  localStorage helper for mileage update dates 
const MILEAGE_DATES_KEY = 'carreminder_mileage_dates';
function getMileageUpdateDate(vehicleId) {
  try {
    const all = JSON.parse(localStorage.getItem(MILEAGE_DATES_KEY) || '{}');
    return all[vehicleId] || null;
  } catch { return null; }
}
function setMileageUpdateDate(vehicleId) {
  try {
    const all = JSON.parse(localStorage.getItem(MILEAGE_DATES_KEY) || '{}');
    all[vehicleId] = new Date().toISOString();
    localStorage.setItem(MILEAGE_DATES_KEY, JSON.stringify(all));
  } catch {}
}

//  Inline Quick Update (left side button) 
function QuickMileageBtn({ vehicle, T, isKm, onOpenUpdate }) {
  const unit = isKm ? 'ק״מ' : 'שעות';
  const localDate = getMileageUpdateDate(vehicle.id);
  const dbDate = isKm ? vehicle.km_update_date : vehicle.engine_hours_update_date;
  const displayDate = localDate || dbDate;

  return (
    <button
      onClick={e => { e.preventDefault(); e.stopPropagation(); onOpenUpdate(); }}
      className="flex flex-col items-center gap-1 px-2 py-2 rounded-xl transition-all active:scale-[0.95] shrink-0 self-center"
      style={{ background: T.light, border: `1px solid ${T.border}`, minWidth: '56px', minHeight: '44px' }}>
      <RefreshCw className="w-3.5 h-3.5" style={{ color: T.primary }} />
      <span className="text-[9px] font-bold leading-tight" style={{ color: T.primary }}>עדכן {unit}</span>
      {displayDate && (
        <span className="text-[8px] font-medium leading-tight" style={{ color: T.muted }}>
          {new Date(displayDate).toLocaleDateString('he-IL')}
        </span>
      )}
    </button>
  );
}

//  Inline update row (appears below card) 
function QuickMileageInput({ vehicle, T, isKm, onClose }) {
  const [value, setValue] = useState(
    (isKm ? vehicle.current_km : vehicle.current_engine_hours)
      ? String(isKm ? vehicle.current_km : vehicle.current_engine_hours)
      : ''
  );
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  const currentValue = isKm ? vehicle.current_km : vehicle.current_engine_hours;
  const localDate = getMileageUpdateDate(vehicle.id);
  const dbDate = isKm ? vehicle.km_update_date : vehicle.engine_hours_update_date;
  const updateDate = localDate || dbDate;
  const unit = isKm ? 'ק״מ' : 'שעות';
  const Icon = isKm ? Gauge : Clock;

  const handleSave = async (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    const num = Number(value);
    if (!value || isNaN(num) || num < 0) { toast.error('יש להזין מספר תקין'); return; }
    if (currentValue && num < currentValue) {
      toast.error(`הערך החדש (${num.toLocaleString()}) נמוך מהערך הנוכחי (${currentValue.toLocaleString()})`);
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      // Save km/hours value first (always works)
      const coreUpdate = isKm ? { current_km: num } : { current_engine_hours: num };
      await dal.run('vehicle.update', { ...coreUpdate, id: vehicle.id });
      // Try saving the update date too (column may not exist yet)
      try {
        const dateUpdate = isKm ? { km_update_date: now } : { engine_hours_update_date: now };
        await dal.run('vehicle.update', { ...dateUpdate, id: vehicle.id });
      } catch {}
      // Save update date to localStorage (always works, even without DB column)
      setMileageUpdateDate(vehicle.id);
      // Wait for data to refresh before closing - refetchType active forces immediate refetch
      await queryClient.refetchQueries({ queryKey: ['vehicles'] });
      await queryClient.invalidateQueries({ queryKey: ['vehicle', vehicle.id] });
      onClose();
    } catch (err) {
      toast.error('שגיאה בשמירה. נסה שוב.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl p-3 mb-3 transition-all"
      style={{ background: T.light, border: `1.5px solid ${T.border}` }}
      dir="rtl"
      onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4 shrink-0" style={{ color: T.primary }} />
        <span className="text-xs font-bold shrink-0" style={{ color: T.text }}>
          עדכון {isKm ? 'קילומטראז\'' : 'שעות מנוע'}
        </span>
        {updateDate && (
          <span className="text-[10px] font-medium mr-auto" style={{ color: T.muted }}>
            עודכן: {new Date(updateDate).toLocaleDateString('he-IL')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <input
          type="number"
          inputMode="numeric"
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleSave(e); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}
          placeholder={currentValue ? `נוכחי: ${Number(currentValue).toLocaleString()}` : `הזן ${unit}...`}
          className="flex-1 text-sm font-bold bg-white rounded-xl px-3 py-2 outline-none"
          style={{ border: `1.5px solid ${T.border}`, color: C.text }}
          autoFocus
          dir="rtl"
        />
        <span className="text-xs font-bold shrink-0" style={{ color: T.muted }}>{unit}</span>
        <button onClick={handleSave} disabled={saving || !value}
          className="h-11 min-w-[44px] px-3 rounded-xl font-bold text-xs flex items-center gap-1 transition-all disabled:opacity-40"
          style={{ background: T.primary, color: C.card }}>
          <Check className="w-3.5 h-3.5" />
          שמור
        </button>
        <button onClick={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
          className="h-11 w-11 rounded-xl flex items-center justify-center transition-all"
          style={{ background: C.gray100, color: C.gray500 }}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function VehicleCardEnhanced({ vehicle }) {
  const navigate = useNavigate();
  const { isGuest } = useAuth();
  // Drives the "with whom is this shared" small popover/modal triggered
  // by clicking the share badge on the card. Reuses VehicleAccessModal
  // so the flow on cards matches the flow on VehicleDetail (same
  // revoke/leave logic, same copy).
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const category = getVehicleCategory(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);
  const T = getTheme(vehicle.vehicle_type, vehicle.nickname, vehicle.manufacturer);
  const labels = getVehicleLabels(vehicle.vehicle_type, vehicle.nickname);
  const testStatus = getDateStatus(vehicle.test_due_date);
  const insStatus = getDateStatus(vehicle.insurance_due_date);
  // Pass the full vehicle so toggle-able off-road types respect the user's
  // stored unit choice (km vs hours) instead of defaulting to km.
  const isKm = usesKm(vehicle);
  const isHours = usesHours(vehicle);

  const showQuickUpdate = useMemo(() => {
    if (isGuest || vehicle._isDemo || (!isKm && !isHours)) return false;
    const localUpdateDate = getMileageUpdateDate(vehicle.id);
    const dbUpdateDate = isKm ? vehicle.km_update_date : vehicle.engine_hours_update_date;
    const lastUpdateStr = localUpdateDate || dbUpdateDate || null;
    const lastUpdate = lastUpdateStr ? new Date(lastUpdateStr) : null;
    const daysSinceUpdate = lastUpdate ? Math.floor((Date.now() - lastUpdate.getTime()) / (1000 * 60 * 60 * 24)) : Infinity;
    return daysSinceUpdate > 30;
  }, [isGuest, vehicle._isDemo, vehicle.id, isKm, isHours, vehicle.km_update_date, vehicle.engine_hours_update_date]);

  const [updateOpen, setUpdateOpen] = useState(false);

  // Missing fields detection
  const isVesselV = isVessel(vehicle.vehicle_type, vehicle.nickname);
  const { data: disabilityPermit } = useDisabilityPermit(vehicle.license_plate, { enabled: !isVesselV && !vehicle._isDemo });
  // Missing fields. only truly essential ones, adapted per vehicle type
  const missingFields = [];
  if (!vehicle.test_due_date) missingFields.push(labels.testWord);
  if (!vehicle.insurance_due_date) missingFields.push(isVesselV ? 'ביטוח ימי' : 'ביטוח');
  if (!vehicle.license_plate) missingFields.push('מספר רישוי');
  if (!vehicle.manufacturer && !isVesselV) missingFields.push('יצרן');
  if (!vehicle.fuel_type && !isVesselV && !isHours) missingFields.push('סוג דלק');
  if (isKm && !vehicle.current_km) missingFields.push('קילומטראז\'');
  if (isHours && !vehicle.current_engine_hours) missingFields.push('שעות מנוע');
  const hasMissing = missingFields.length > 0 && !vehicle._isDemo;

  // Worst status for card border color
  const worstSt = [testStatus.status, insStatus.status].includes('danger') ? 'danger'
    : [testStatus.status, insStatus.status].includes('warn') ? 'warn' : 'ok';

  const borderColor = worstSt === 'danger' ? C.errorBorder : worstSt === 'warn' ? C.warnBorder : T.border;

  // Title + subtitle. show each piece of info exactly once. If the title
  // (nickname or manufacturer+model) already contains a word from the
  // manufacturer/model, drop it from the subtitle so we don't echo the same
  // text on two lines. Year is always kept. it's unique.
  const name = vehicle.nickname || vehicle.manufacturer || labels.vehicleFallback;
  const titleWords = name.toLowerCase().split(/[\s·]+/).filter(Boolean);
  const isWordInTitle = (s) => (s || '').toLowerCase().split(/\s+/).filter(Boolean).some(w => titleWords.includes(w));
  const subtitleParts = [];
  if (vehicle.manufacturer && !isWordInTitle(vehicle.manufacturer)) subtitleParts.push(vehicle.manufacturer);
  if (vehicle.model && !isWordInTitle(vehicle.model)) subtitleParts.push(vehicle.model);
  if (vehicle.year) subtitleParts.push(vehicle.year);
  const subtitle = subtitleParts.join(' · ');

  return (
    <div>
      <Link to={`${createPageUrl('VehicleDetail')}?id=${vehicle.id}`}>
        <div className="rounded-2xl p-4 mb-0 flex gap-3.5 items-start transition-all active:scale-[0.99] relative"
          style={{
            background: C.card,
            border: `1.5px solid ${borderColor}`,
            borderRight: `4px solid ${T.accent}`,
            boxShadow: `0 2px 16px ${T.primary}08`,
            marginBottom: updateOpen ? '0' : '0',
            borderBottomLeftRadius: updateOpen ? 0 : undefined,
            borderBottomRightRadius: updateOpen ? 0 : undefined,
          }}
          dir="rtl">

          {/* Photo */}
          <div className="w-20 h-20 rounded-2xl overflow-hidden shrink-0" style={{ background: T.light }}>
            {hasVehiclePhoto(vehicle) ? (
              <VehicleImage vehicle={vehicle} alt={name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <VehicleIcon vehicle={vehicle} className="w-8 h-8" style={{ color: T.accent, opacity: 0.5 }} />
              </div>
            )}
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            {/* Name row */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base truncate" style={{ color: C.text }}>{name}</h3>
                  {/* Transferred away. The card stays in the list rather than
                      disappearing, because the whole promise the seller was
                      given is that they KEEP the record — "יעבור לארכיון
                      ויישאר לקריאה בלבד". Hiding it would make that copy false
                      in the other direction. Grey and not a status colour: it
                      is not a warning, it is a car that is no longer theirs. */}
                  {vehicle.lifecycle === 'sold_archive' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                      style={{ background: C.gray100, color: C.gray500, border: `1px solid ${C.gray200}` }}>
                      נמכר
                    </span>
                  )}
                  {vehicle._isDemo && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full shrink-0"
                      style={{ background: C.yellow, color: C.primaryDark }}>
                      לדוגמה
                    </span>
                  )}
                  {/* Sharing badges from my_vehicles_v.
                      - Recipient (is_shared_with_me): "שותפ/ה איתי"
                      - Owner with active shares (share_count > 0): "שותף עם N"
                      Both are clickable — they open VehicleAccessModal,
                      which renders the right list/actions per role
                      (owner sees + revokes participants; sharee sees
                      a leave-share button). stopPropagation so the
                      click doesn't bubble into the card's main link.
                      Mutually exclusive: a row can be owned-or-shared,
                      never both. */}
                  {vehicle.is_shared_with_me ? (
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAccessModalOpen(true); }}
                      className="text-[10px] font-bold px-2 min-h-[44px] rounded-full inline-flex items-center gap-1 shrink-0 transition-all active:scale-95"
                      style={{ background: C.warnBg, color: C.warnDark, border: `1px solid ${C.warnBorder}` }}
                      aria-label="פרטי השיתוף">
                      <Users className="w-3 h-3" />
                      שותפ/ה איתי
                    </button>
                  ) : vehicle.share_count > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAccessModalOpen(true); }}
                      className="text-[10px] font-bold px-2 min-h-[44px] rounded-full inline-flex items-center gap-1 shrink-0 transition-all active:scale-95"
                      style={{ background: C.infoBg, color: C.infoDark, border: `1px solid ${C.info}` }}
                      aria-label="ראה עם מי משותף">
                      <Users className="w-3 h-3" />
                      שותף עם {vehicle.share_count}
                    </button>
                  ) : null}
                </div>
                {subtitle && <p className="text-xs mt-0.5 truncate font-medium" style={{ color: C.muted }}>{subtitle}</p>}
              </div>

              {/* Quick actions */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    onClick={e => { e.preventDefault(); e.stopPropagation(); }}
                    className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 hover:bg-gray-100 transition-all -mt-0.5">
                    <MoreVertical className="w-4 h-4" style={{ color: C.muted }} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" dir="rtl" className="w-40">
                  <DropdownMenuItem onClick={e => { e.stopPropagation(); navigate(`${createPageUrl('EditVehicle')}?id=${vehicle.id}`); }}
                    className="gap-2 text-sm font-medium cursor-pointer">
                    <Edit className="w-4 h-4" /> עריכה
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={e => { e.stopPropagation(); navigate(`${createPageUrl('Documents')}?vehicle_id=${vehicle.id}`); }}
                    className="gap-2 text-sm font-medium cursor-pointer">
                    <FileText className="w-4 h-4" /> מסמכים
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* License plate + metric - single compact line */}
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              {vehicle.license_plate && (
                <LicensePlate value={vehicle.license_plate} size="sm" />
              )}
              {disabilityPermit && (
                <DisabilityPermitBadge type={disabilityPermit.type} variant="icon" />
              )}
              {isKm && vehicle.current_km && (
                <span className="text-[10px] font-medium" style={{ color: C.muted }}>
                  {Number(vehicle.current_km).toLocaleString()} ק״מ
                </span>
              )}
              {isHours && vehicle.current_engine_hours && (
                <span className="text-[10px] font-medium" style={{ color: C.muted }}>
                  {Number(vehicle.current_engine_hours).toLocaleString()} שעות
                </span>
              )}
            </div>

            {/* Status - compact inline */}
            <div className="flex items-center gap-2 mt-2 flex-wrap overflow-hidden">
              <span className="text-[10px] font-bold" style={{ color: C.muted }}>{labels.testWord}:</span>
              <StatusBadge status={testStatus.status} label={testStatus.label} />
              <span className="text-[10px] font-bold" style={{ color: C.muted }}>{labels.insuranceWord || 'ביטוח'}:</span>
              <StatusBadge status={insStatus.status} label={insStatus.label} />
            </div>

            {/* Missing fields chip. Matches the dashboard format: names the
                specific missing fields so the user knows exactly what to fix,
                not just a count. For 1-2 fields lists them inline; for more,
                falls back to "חסרים N פרטים: X, Y…" */}
            {hasMissing && (
              <button
                onClick={e => { e.preventDefault(); e.stopPropagation(); navigate(`${createPageUrl('EditVehicle')}?id=${vehicle.id}`); }}
                title={`חסר: ${missingFields.join(', ')}. לחץ להשלמה`}
                aria-label={`השלם פרטים חסרים: ${missingFields.join(', ')}`}
                className="inline-flex items-center gap-1 mt-2 px-2 min-h-[44px] rounded-full transition-all active:scale-[0.98]"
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

          {/* Left side: quick update button OR chevron */}
          {showQuickUpdate ? (
            <QuickMileageBtn vehicle={vehicle} T={T} isKm={isKm} onOpenUpdate={() => setUpdateOpen(true)} />
          ) : (
            <ChevronLeft className="w-4 h-4 shrink-0 self-center" style={{ color: C.muted, opacity: 0.5 }} />
          )}
        </div>
      </Link>

      {/* Inline update input - appears below card */}
      {updateOpen && (
        <QuickMileageInput vehicle={vehicle} T={T} isKm={isKm} onClose={() => setUpdateOpen(false)} />
      )}

      {/* Spacer when no update open */}
      {!updateOpen && <div className="mb-3" />}

      {/* "Who has access" modal — opened by clicking the share badge.
          isOwner derived from the same flag the badge uses, so a sharee
          gets the leave-share path and an owner gets the revoke list. */}
      <VehicleAccessModal
        open={accessModalOpen}
        onOpenChange={setAccessModalOpen}
        vehicle={vehicle}
        isOwner={!vehicle.is_shared_with_me}
      />
    </div>
  );
}

// Memoize - only re-render if vehicle changes
export default React.memo(VehicleCardEnhanced, (prev, next) => {
  // Cheap shallow compare on key vehicle fields that affect rendering
  const a = prev.vehicle, b = next.vehicle;
  return a.id === b.id &&
    a.nickname === b.nickname &&
    a.manufacturer === b.manufacturer &&
    a.model === b.model &&
    a.test_due_date === b.test_due_date &&
    a.insurance_due_date === b.insurance_due_date &&
    a.current_km === b.current_km &&
    a.current_engine_hours === b.current_engine_hours &&
    a.vehicle_photo === b.vehicle_photo &&
    // Sprint A.B-2: storage_path is the durable identity for the photo;
    // vehicle_photo is just the most-recently-signed URL. If we only
    // diffed vehicle_photo, a freshly-resigned URL (same path, new token)
    // would force a re-render even though the image is unchanged.
    a.vehicle_photo_storage_path === b.vehicle_photo_storage_path &&
    a.license_plate === b.license_plate &&
    // Sharing fields from my_vehicles_v — re-render the badge when the
    // owner adds/removes a sharee or a recipient leaves.
    a.share_count === b.share_count &&
    a.is_shared_with_me === b.is_shared_with_me &&
    // Same reason as the two lines above: without it, a vehicle that has just
    // been transferred away keeps rendering its old card and the "נמכר" badge
    // never appears, because nothing else about the row changed.
    a.lifecycle === b.lifecycle;
});
