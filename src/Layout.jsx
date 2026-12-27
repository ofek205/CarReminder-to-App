import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createPageUrl } from "@/utils";
import { supabase, adminSupabase } from '@/lib/supabase';
import { Car, Ship, LayoutDashboard, Settings, Users, User, FileText, FileSignature, Menu, LogOut, Star, UserCircle, AlertTriangle, Mail, UserPlus, MapPin, MessageSquare, Sparkles, ChevronLeft, Receipt, TrendingUp, Briefcase, Truck, Wallet, Bell, ClipboardList, HeartPulse, BarChart3, Home, Bug, Smartphone, Shield, Eye, CreditCard } from 'lucide-react';
import ConfirmDeleteDialog from '@/components/shared/ConfirmDeleteDialog';
import useLogoutWithGuard, { logoutWarningCopy } from '@/hooks/useLogoutWithGuard';
import usePrefetchOfflineEssentials from '@/hooks/usePrefetchOfflineEssentials';
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FontScaleProvider } from "@/components/shared/FontScaleProvider";
import WelcomePopup from "@/components/shared/WelcomePopup";
import ReleaseNotesPopup from "@/components/shared/ReleaseNotesPopup";
import useReleaseAnnouncement from "@/hooks/useReleaseAnnouncement";
import GuestWelcomePopup from "@/components/shared/GuestWelcomePopup";
import MileageReminderPopup from "@/components/shared/MileageReminderPopup";
import AiScanUnavailableDialog from "@/components/shared/AiScanUnavailableDialog";
import AiConsentSheet from "@/components/shared/AiConsentSheet";
import UpdateAvailableBanner from "@/components/shared/UpdateAvailableBanner";
import ReviewManager from "@/components/shared/ReviewManager";
import ReviewPopup from "@/components/shared/ReviewPopup";
import useReviewPromptSchedule from "@/hooks/useReviewPromptSchedule";
import { feedbackPromptAllowed } from "@/lib/storeReview";
import PopupEngine from "@/components/shared/PopupEngine";
import { SafeComponent } from "@/components/shared/SafeComponent";
import { GuestProvider, useAuth } from "@/components/shared/GuestContext";
import EulaConsentGate from "@/components/shared/EulaConsentGate";
import { WorkspaceProvider, useWorkspace } from "@/contexts/WorkspaceContext";
import WorkspaceSwitcher from "@/components/workspace/WorkspaceSwitcher";
import useWorkspaceRole from "@/hooks/useWorkspaceRole";
import { AccessibilityProvider } from "@/components/shared/AccessibilityContext";
import AccessibilityPanel from "@/components/shared/AccessibilityPanel";
import BottomNav from "@/components/shared/BottomNav";
import StagingBanner from "@/components/shared/StagingBanner";
import { isDemoMode, isWriteOnlyRoute, isForbiddenDemoRoute } from "@/lib/demoMode";
import { DEMO_HOME_ID, pathForScreen } from "@/lib/demoScreens";
import MarketingDemoProvider from "@/components/MarketingDemoProvider";
import MarketingDemoGate from "@/components/MarketingDemoGate";
import MarketingDemoBridge from "@/components/MarketingDemoBridge";

const logo = '/marketing/logo.webp';

// One source for where the preview goes home, shared with the entry route and
// the marketing selector so the three can never disagree.
const DEMO_HOME_PATH = pathForScreen(DEMO_HOME_ID);
import OfflineBanner from "@/components/shared/OfflineBanner";
import useIsAdmin from "@/hooks/useIsAdmin";
import useViewAs from "@/hooks/useViewAs";
import ViewAsBanner from "@/components/admin/ViewAsBanner";
import useSharedVehicleRealtime from "@/hooks/useSharedVehicleRealtime";
import { useQuery } from "@tanstack/react-query";
import { withTimeout } from "@/lib/supabaseQuery";
import { C } from '@/lib/designTokens';
// Lazy-load the 568-line bell + its useEffect-heavy data fetching. It
// renders only for authenticated users, so deferring it keeps the
// initial bundle smaller and avoids parsing notification logic for
// guests who'll never see it.
const NotificationBell = React.lazy(() => import("@/components/shared/NotificationBell"));

// Bottom nav paths (duplicated in mobile sidebar. hide from sidebar on mobile)
const BOTTOM_NAV_PATHS = new Set(['Dashboard', 'Documents', 'FindGarage', 'Accidents', 'AiAssistant']);

// Side-drawer items in render order. The filter at visibleItems below
// preserves array order, so the order here IS the order in the drawer.
//
// Layout philosophy (UX + product):
//   1. Business-workspace items at TOP — when a manager/driver opens
//      the drawer the first thing they see is "what's my job today".
//      Personal users don't see this block at all (businessOnly).
//   2. Personal vehicle-management block follows. For a personal-only
//      user it floats to the top of THEIR drawer (no businessOnly
//      sections rendered above), preserving their existing experience.
//      For a business manager it sits below the work block, prefaced
//      by an "אישי" divider that only renders in business mode.
//   3. Account-level items (settings, contact) near the bottom.
//   4. Super-admin section ALWAYS last — heavy tools shouldn't dominate
//      day-to-day navigation, even for admins.
//
// Copy rules: short, scannable labels. No "ה" filler ("דף הבית שלי" →
// "דף הבית"). No bureaucratic suffixes ("ניתוחים", "תפעול",
// "החשבון העסקי") when the section header already provides context.
const navItems = [
  // ====================================================================
  // עבודה — business work surfaces. Routes is shared by manager + driver
  // so it sits high up; manager-only and driver-only items render
  // conditionally in the same block.
  // ====================================================================
  { divider: true, title: 'עבודה', businessOnly: true },
  { name: 'BusinessDashboard',  label: 'דשבורד עסקי',  icon: LayoutDashboard, guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'MyVehicles',         label: 'הרכבים שלי',   icon: Truck,           guestAllowed: false, businessOnly: true, driverOnly: true },
  { name: 'Routes',             label: 'משימות',       icon: MapPin,          guestAllowed: false, businessOnly: true },
  { name: 'Fleet',              label: 'צי הרכבים',    icon: Truck,           guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'Drivers',            label: 'נהגים',        icon: Users,           guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'Team',               label: 'הצוות שלי',    icon: Users,           guestAllowed: false, businessOnly: true, driverOnly: true },

  // ====================================================================
  // ניתוח ובקרה — analytical, not action-taking. Driver sees only
  // ActivityLog (the only non-managerOnly item); the orphan-divider
  // filter trims this header for them if no items remain.
  // ====================================================================
  { divider: true, title: 'ניתוח ובקרה', businessOnly: true },
  { name: 'DrivingLog',         label: 'יומן נסיעות', icon: FileText,        guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'Reports',            label: 'דוחות',       icon: TrendingUp,      guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'Expenses',           label: 'הוצאות',      icon: Receipt,         guestAllowed: false, businessOnly: true, managerOnly: true },
  { name: 'ActivityLog',        label: 'יומן פעילות', icon: FileText,        guestAllowed: false, businessOnly: true },

  // ====================================================================
  // Personal-account top items. Each business user ALSO has a personal
  // account, accessible via WorkspaceSwitcher — so we don't duplicate
  // personal screens inside the business sidebar. The whole block is
  // personalOnly; in business context it disappears entirely (no header
  // either, intentionally — there is no "אישי" divider here, so
  // personal users see these items unprefixed at the top of their
  // sidebar, matching the legacy experience).
  // ====================================================================
  { name: 'Dashboard',          label: 'דף הבית', icon: LayoutDashboard, guestAllowed: true, personalOnly: true },
  { name: 'vehicle-check',      label: 'בדוק רכב', icon: Car,             guestAllowed: true, personalOnly: true },
  { name: 'Vehicles',           label: 'רכבים',   icon: Car,             guestAllowed: true, personalOnly: true },
  // Vessels are a private-account feature (no fleet equivalent + the
  // vessel-checklist UX assumes one owner).
  { name: 'Vehicles?category=vessel', label: 'כלי שייט', icon: Ship,    guestAllowed: true, vesselOnly: true, personalOnly: true },

  // ====================================================================
  // תחזוקה — vehicle care. FindGarage moved here from its own "כלים"
  // section; one-item sections waste a divider line and add visual
  // noise without conveying structure.
  // ====================================================================
  { divider: true, title: 'תחזוקה' },
  // "טיפולים" (MaintenanceTemplates) was a per-user dictionary of
  // maintenance + repair type names. Users add the same custom types
  // inline from the vehicle's maintenance/repair dialogs now, so the
  // dedicated entry was effectively unused — removed from the nav
  // per user request ("not relevant, everything is done in the
  // vehicle page"). The page itself is intentionally left in
  // pages.config.js so direct URLs still resolve (and so previously-
  // created custom types are recoverable for the rare user who needs
  // them).
  // { name: 'MaintenanceTemplates', label: 'טיפולים', icon: Wrench, guestAllowed: true },
  // MyExpenses (מחשבון הוצאות) is the PRIVATE-account expenses screen;
  // the page itself redirects business users to /Expenses, so leaving
  // it in the menu was misleading. personalOnly hides it from every
  // business workspace context.
  { name: 'MyExpenses',         label: 'מחשבון הוצאות', icon: Wallet,    guestAllowed: false, personalOnly: true },
  { name: 'Documents',          label: 'מסמכים',  icon: FileText,        guestAllowed: true },
  { name: 'Forms',              label: 'טפסים',   icon: FileSignature,   guestAllowed: false },
  { name: 'Accidents',          label: 'תאונות',  icon: AlertTriangle,   guestAllowed: true },
  { name: 'FindGarage',         label: 'מצא מוסך', icon: MapPin,         guestAllowed: true },
  // NOTE: "בטיחות ילדים" (TripGuard) is intentionally NOT a top-level nav
  // item — its home is inside Settings → התראות (see Settings.jsx). Kept out
  // of the side menu per product decision (set-once safety feature).

  // ====================================================================
  // קהילה — Community + Expert AI. Both are private-flow surfaces with
  // no business equivalent. Hidden from every business context (manager
  // + driver) via personalOnly. A manager who wants them can switch to
  // their personal workspace via WorkspaceSwitcher.
  // ====================================================================
  { divider: true, title: 'קהילה', personalOnly: true },
  { name: 'Community',          label: 'קהילה וייעוץ', icon: Users,    guestAllowed: true, personalOnly: true },
  { name: 'AiAssistant',        label: 'מומחה AI',      icon: Sparkles, guestAllowed: true, personalOnly: true },

  // ====================================================================
  // חשבון — settings, account-level actions. The unified Settings hub
  // replaces three legacy entries (אזור אישי / שיתוף / תזכורות); old
  // deep-links still work, they just aren't surfaced in the drawer.
  // ====================================================================
  { divider: true, title: 'חשבון' },
  // One settings entry only. Business settings (company details, drivers,
  // ownership) + team management now live INSIDE the Settings hub under a
  // clearly-separated "עסקי" group — no more confusing second "הגדרות עסקיות"
  // line. /BusinessSettings stays a valid route, reached from the hub.
  { name: 'Settings',           label: 'הגדרות',         icon: Settings,        guestAllowed: true },
  { name: 'AdminReviews',       label: 'חוות דעת',       icon: Star,            guestAllowed: true },
  { name: 'Contact',            label: 'צור קשר',        icon: MessageSquare,   guestAllowed: true },

  // ====================================================================
  // ניהול מערכת — super-admin (Ofek) only. Always last per project
  // rule: powerful tools shouldn't dominate day-to-day nav.
  // Renamed from "ניהול אדמין" — distinguishes from workspace-level
  // "מנהל" (account manager); this section is system-level admin.
  // ====================================================================
  // CRM-grade regrouping (Phase 0): the 16 flat admin destinations are now
  // organized into 5 sections — בית / אנשים / צמיחה / תקשורת / תפעול. Four
  // of AdminDashboard's tabs (popups, messages, bugs, versions) are exposed
  // here as deep-links (`Name?tab=...`); the nav renderer already handles the
  // '?' form, and AdminDashboard reads the ?tab= param on mount. Nothing is
  // removed — the stats hub stays reachable as "לוח סטטיסטיקה" until the
  // analytics merge (Phase 3). The last group is "תפעול" (not "מערכת") to
  // avoid clashing with the master "ניהול מערכת" header.
  { divider: true, title: 'ניהול מערכת', adminOnly: true },
  { name: 'AdminHome',          label: 'בית',           icon: Home,          guestAllowed: false, adminOnly: true },

  { divider: true, title: 'אנשים', adminOnly: true },
  { name: 'AdminUsers',         label: 'CRM משתמשים',   icon: Users,         guestAllowed: false, adminOnly: true },

  { divider: true, title: 'צמיחה', adminOnly: true },
  { name: 'AdminDashboard',     label: 'לוח סטטיסטיקה', icon: BarChart3,     guestAllowed: false, adminOnly: true },
  { name: 'AdminAnalytics',     label: 'אנליטיקה',      icon: TrendingUp,    guestAllowed: false, adminOnly: true },
  { name: 'AdminAi',            label: 'AI',            icon: Sparkles,      guestAllowed: false, adminOnly: true },

  { divider: true, title: 'תקשורת', adminOnly: true },
  // EmailCenter is now the comms hub — מיילים / פופ-אפים / הודעות live as
  // tabs inside it, so the old ?tab= deep-links are gone.
  { name: 'EmailCenter',        label: 'מרכז תקשורת',   icon: Mail,          guestAllowed: false, adminOnly: true },

  { divider: true, title: 'תפעול', adminOnly: true },
  { name: 'AdminHealth',        label: 'בריאות מערכת',  icon: HeartPulse,    guestAllowed: false, adminOnly: true },
  { name: 'AdminAlerts',        label: 'התראות',        icon: Bell,          guestAllowed: false, adminOnly: true },
  { name: 'AdminAuditLog',      label: 'יומן פעולות',   icon: ClipboardList, guestAllowed: false, adminOnly: true },
  { name: 'AdminViewSessions',  label: 'צפייה בחשבונות', icon: Eye,          guestAllowed: false, adminOnly: true },
  { name: 'AdminDashboard?tab=bugs',     label: 'באגים',   icon: Bug,         guestAllowed: false, adminOnly: true },
  { name: 'AdminDashboard?tab=versions', label: 'גרסאות', icon: Smartphone,  guestAllowed: false, adminOnly: true },
  { name: 'AdminBusinessRequests', label: 'בקשות עסקים', icon: Briefcase,    guestAllowed: false, adminOnly: true },
  // Not behind monetization_ui_enabled, unlike the user-facing /MyPlan row.
  // This screen exists to catch a forgotten grant, so it has to be
  // reachable whenever a grant can exist. Its own RPC checks is_admin() and
  // returns an empty list before the migration, which renders as the
  // "no exceptions" state rather than an error.
  { name: 'AdminPlans',         label: 'מסלולים',       icon: CreditCard,   guestAllowed: false, adminOnly: true },
];


function daysUntil(dateStr) {
  if (!dateStr) return null;
  const diff = new Date(dateStr) - new Date();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function isBirthdayToday(birthDate) {
  if (!birthDate) return false;
  const today = new Date();
  const bd = new Date(birthDate);
  return today.getMonth() === bd.getMonth() && today.getDate() === bd.getDate();
}

function GuestBanner() {
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-2 px-3 py-1" dir="rtl"
      style={{ background: C.grad, borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
      <p className="text-[10px] font-medium text-white flex-1 truncate">מצב אורח</p>
      <Link
        to={createPageUrl('Auth')}
        className="text-[11px] font-bold text-white/80 underline underline-offset-2 hover:text-white transition-colors py-2 px-2 touch-manipulation shrink-0"
      >
        יש לי חשבון
      </Link>
      <Button onClick={() => navigate(createPageUrl('Auth'))}
        className="text-[11px] font-bold h-8 px-3 gap-1 rounded-full touch-manipulation shrink-0"
        style={{ background: C.yellow, color: C.primaryDark }}>
        <UserPlus className="h-3.5 w-3.5" />
        הירשם
      </Button>
    </div>
  );
}

function UserPopover() {
  const { user } = useAuth();
  const viewAs = useViewAs();
  const [open, setOpen] = useState(false);

  // During an admin view-as session this header must NOT show the admin.
  // useAuth().user is always the signed-in admin — 54fed04 made
  // notifications, profile and reminder settings view-as-aware but never
  // touched the identity in the chrome, so the sidebar kept announcing the
  // admin's own name and email while every panel below it showed someone
  // else's data. That mismatch is what makes view-as read as "I'm seeing my
  // own account".
  //
  // Falls back to empty rather than to `user` on purpose: showing nothing is
  // correct-but-incomplete, showing the admin is actively wrong. ownerEmail
  // is only populated by enterViewAs, not by the boot hydrate path, so after
  // a refresh mid-session the email is legitimately absent.
  const displayName  = viewAs ? (viewAs.targetName || 'חשבון') : (user?.full_name || '...');
  const displayEmail = viewAs ? (viewAs.ownerEmail || '')      : (user?.email || '');

  // Logout now goes through one shared path (useLogoutWithGuard) that warns
  // before discarding unsynced offline writes (§10.1). The localStorage cleanup
  // that used to be duplicated here and in NavContent lives there too — a guard
  // added to one copy and not the other would be worse than none, because the
  // unguarded route would look safe while destroying data.
  const { requestLogout, warnCount, confirmDiscardAndLogout, cancelLogout } = useLogoutWithGuard();
  const handleLogout = requestLogout;

  const warnCopy = warnCount !== null ? logoutWarningCopy(warnCount) : null;

  return (
    <>
    {warnCopy && (
      <ConfirmDeleteDialog
        open
        onConfirm={confirmDiscardAndLogout}
        onCancel={cancelLogout}
        title={warnCopy.title}
        description={warnCopy.description}
        // NOT plain "התנתק": that familiar word would hide the deletion behind
        // it. The verb has to name both consequences, because this is the only
        // moment the user can still choose otherwise.
        confirmLabel="התנתק ומחק"
      />
    )}
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div
          title="פתח אזור אישי"
          className="flex items-center gap-3 cursor-pointer group rounded-xl px-1 py-1 transition-all duration-200 hover:bg-[var(--cr-brand-primary-soft)]"
        >
          <img src={logo} alt="CarReminder" className="w-8 h-8 rounded-lg object-cover shadow-sm transition-transform duration-200 group-hover:scale-105" />
          <div>
            <h1 className="mx-2 text-sm font-bold leading-tight transition-colors duration-200" style={{ color: C.text }}>ניהול כלי תחבורה</h1>
            <p className="mx-2 text-[10px]" style={{ color: C.muted }}>פתח אזור אישי</p>
          </div>
        </div>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0 shadow-lg" dir="rtl">
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: C.light }}>
              <UserCircle className="h-5 w-5" style={{ color: C.primary }} />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate" style={{ color: C.text }}>{displayName}</p>
              <p className="text-xs truncate" style={{ color: C.muted }}>{displayEmail}</p>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-3 flex gap-2">
            <Link to={createPageUrl('UserProfile')} onClick={() => setOpen(false)} className="flex-1">
              <Button size="sm" className="w-full text-xs h-11" style={{ background: C.primary, color: C.card }}>
                אזור אישי
              </Button>
            </Link>
            <Button size="sm" variant="outline" onClick={handleLogout} className="text-xs h-11" style={{ color: C.muted }}>
              התנתקות
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
    </>
  );
}

function NavContent({ currentPath, onItemClick, hasVessel, isMobile = false }) {
  const { isAuthenticated, isGuest, user } = useAuth();
  const navigate = useNavigate();
  // Source of truth for admin status is the server-side is_admin() RPC
  // (via useIsAdmin hook) — matches every admin page's own check. The
  // old inline `role==='admin' || email==='ofek205@gmail.com'` fallback
  // could drift from the RPC's allow-list, making the sidebar link visible
  // for users the page would block, or vice-versa.
  const adminCheck = useIsAdmin();
  // While viewing-as a customer account, hide the admin nav entirely so the
  // admin can't wander into admin tools (which act on explicit ids) while the
  // client is pointed at someone else's account. Exit first, then administer.
  const viewAs = useViewAs();
  const isViewAs = viewAs !== null;
  const isAdmin = adminCheck === true && !isViewAs;

  // Same rule as UserPopover: the identity in the chrome follows the session,
  // never the signed-in admin. See the comment there for why this falls back
  // to empty instead of to `user`.
  const navName  = viewAs ? (viewAs.targetName || 'חשבון') : (user?.full_name || 'ניהול כלי תחבורה');
  const navEmail = viewAs ? (viewAs.ownerEmail || '')      : (user?.email || '');

  // Unacknowledged admin alerts — drives the red dot on the "התראות" nav
  // item (Stream 7). Refreshes every 60s alongside the AdminAlerts page so
  // the count stays warm without aggressive polling.
  const { data: unackAlertCount = 0 } = useQuery({
    queryKey: ['admin-alerts-unack-count'],
    queryFn: async () => {
      // adminSupabase: `enabled` below already stops this from running during
      // a view session, so today it cannot reach the impersonated plane. That
      // is a property of a condition three lines away, though, and the next
      // person to touch `enabled` has no reason to know it. Asking for the
      // admin client makes the call correct on its own terms.
      const { data, error } = await withTimeout(
        adminSupabase.rpc('admin_alert_count_unacknowledged'),
        'admin_alert_count_unacknowledged'
      );
      if (error) throw error;
      return data || 0;
    },
    enabled: isAdmin,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  // Phase 6 — workspace-aware nav gating. isBusiness becomes true only
  // when the active workspace is a business workspace; private users
  // never see businessOnly items.
  // Phase 9 step 8 — owners-only items + driver-hide flags driven by
  // accounts.business_meta toggles set in /BusinessSettings.
  const { isBusiness, isDriver, isOwner, canManageRoutes, canDriveRoutes, businessMeta, isLoading: roleLoading } = useWorkspaceRole();
  const businessAccess = canManageRoutes || canDriveRoutes;
  // While role is still resolving, don't render any nav items —
  // otherwise a driver in a business workspace briefly sees the
  // personal-flow items (Dashboard / Vehicles / Community / AI) before
  // the filter kicks in and hides them. Empty array = empty drawer
  // for ~200ms instead of a flash of the wrong content.
  // (Empty results below still render the chrome / dividers, just no
  // links until role is known.)
  // On mobile, hide items that are already in the bottom nav
  const visibleItems = roleLoading ? [] : navItems.filter(item =>
    (item.divider ? (
      (!item.adminOnly    || isAdmin) &&
      (!item.businessOnly || (isBusiness && businessAccess)) &&
      // Personal-only dividers (e.g. "קהילה") disappear in every
      // business context; the orphan-divider trim further down would
      // also remove them, but explicit is clearer.
      (!item.personalOnly || !isBusiness)
    ) : (
      (isAuthenticated || item.guestAllowed) &&
      (!item.adminOnly     || isAdmin) &&
      (!item.businessOnly  || (isBusiness && businessAccess)) &&
      (!item.managerOnly   || canManageRoutes) &&
      (!item.driverOnly    || canDriveRoutes) &&
      (!item.ownerOnly     || isOwner) &&
      (!item.vesselOnly    || hasVessel) &&
      // Personal-flow items that have no business equivalent or have
      // a business equivalent elsewhere. Hidden for every business
      // workspace context (manager + driver) — the user can switch to
      // a personal workspace via WorkspaceSwitcher to access them.
      (!item.personalOnly  || !isBusiness) &&
      // Driver in business workspace — hide items the manager flagged.
      !(isBusiness && isDriver && item.driverHidesIfFlag && businessMeta?.[item.driverHidesIfFlag]) &&
      // Items with no business semantics for a driver (the personal
      // Dashboard / Vehicles surface every workspace vehicle, which
      // breaks the assignment model). MyVehicles takes their place.
      !(isBusiness && isDriver && item.hideForBusinessDriver) &&
      (!isMobile || !BOTTOM_NAV_PATHS.has(item.name))
    ))
  // Remove dividers that have no items after them (orphan dividers)
  ).filter((item, i, arr) => {
    if (!item.divider) return true;
    // Keep divider only if there's a non-divider item after it before the next divider
    for (let j = i + 1; j < arr.length; j++) {
      if (arr[j].divider) return false;
      return true;
    }
    return false;
  });

  // The same shared logout path as UserPopover. This copy used to duplicate the
  // whole cleanup body; both now go through one function, so the unsynced-writes
  // warning cannot exist on one route and be missing from the other.
  const { requestLogout, warnCount, confirmDiscardAndLogout, cancelLogout } = useLogoutWithGuard();
  const handleLogout = requestLogout;
  const warnCopy = warnCount !== null ? logoutWarningCopy(warnCount) : null;

  return (
    <div className="flex flex-col h-full">
      {warnCopy && (
        <ConfirmDeleteDialog
          open
          onConfirm={confirmDiscardAndLogout}
          onCancel={cancelLogout}
          title={warnCopy.title}
          description={warnCopy.description}
          confirmLabel="התנתק ומחק"
        />
      )}
      {/* Header */}
      <div className="p-4 pt-12 border-b border-gray-100 shrink-0">
        {isAuthenticated ? (
          <Link to={createPageUrl('Settings') + '?tab=profile'} onClick={onItemClick}
            className="flex items-center gap-3 rounded-xl -m-2 p-2 transition-colors hover:bg-gray-50 active:bg-gray-100"
            aria-label="הגדרות ופרופיל">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: C.light }}>
              <User className="h-5 w-5" style={{ color: C.primary }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate" style={{ color: C.text }}>{navName}</p>
              <p className="text-[10px] truncate" style={{ color: C.muted }}>{navEmail}</p>
            </div>
            <ChevronLeft className="h-4 w-4 shrink-0" style={{ color: C.muted }} aria-hidden="true" />
          </Link>
        ) : (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center shrink-0">
              <User className="h-5 w-5" style={{ color: C.muted }} />
            </div>
            <div>
              <h1 className="text-sm font-bold" style={{ color: C.text }}>מצב אורח</h1>
              <p className="text-[10px]" style={{ color: C.muted }}>הירשם כדי לשמור נתונים</p>
            </div>
          </div>
        )}
        {isAuthenticated && !isMobile && <WorkspaceSwitcher />}
      </div>

      {/* Navigation - scrollable.
          `min-h-0` is the key bit: flex children default to min-height: auto,
          which means a `flex-1` element refuses to shrink below the height
          of its own content. With ~13 nav items + dividers, on shorter
          windows the nav grew taller than its container and the bottom
          items (admin section, footer) clipped offscreen with no scroll.
          min-h-0 unblocks flex-shrink so overflow-y-auto can kick in. */}
      <nav className={`flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5 ${isMobile ? 'pb-4' : ''}`} dir="rtl">
        {visibleItems.map((item, i) => {
          if (item.divider) {
            // The admin area gets a distinct visual zone so it never blends
            // into the regular app features (user feedback: "looks the same").
            // The master "ניהול מערכת" divider renders as a bold tinted zone
            // header (shield + אדמין badge); its sub-group dividers use the
            // slate admin accent so they read as part of that zone, and the
            // admin nav items below switch to a slate palette (vs the app's
            // green) — see the Link styling.
            if (item.adminOnly && item.title === 'ניהול מערכת') {
              return (
                <div key={`div-${i}`} className="mt-4 mb-1 mx-1 px-3 py-2 rounded-xl flex items-center gap-2"
                  style={{ background: '#EEF1F5', borderTop: '1px solid #D7DEE7' }}>
                  <Shield className="h-3.5 w-3.5 shrink-0" style={{ color: '#475569' }} />
                  <p className="text-[11px] font-bold" style={{ color: '#334155' }}>{item.title}</p>
                  <span className="ms-auto text-[9px] font-bold px-1.5 py-0.5 rounded"
                    style={{ background: '#475569', color: '#fff' }}>אדמין</span>
                </div>
              );
            }
            return (
              <div key={`div-${i}`} className="pt-3 pb-1 px-3">
                <p className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: item.adminOnly ? '#64748B' : '#B0B8C1' }}>{item.title}</p>
              </div>
            );
          }
          const itemUrl = item.name.includes('?') ? `/${item.name}` : createPageUrl(item.name);
          const currentSearch = window.location.search || '';
          let isActive;
          if (item.vesselOnly) {
            isActive = currentPath.includes('/Vehicles') && currentSearch.includes('category=vessel');
          } else if (item.name === 'Vehicles') {
            isActive = currentPath.includes('/Vehicles') && !currentSearch.includes('category=vessel');
          } else {
            isActive = currentPath.includes(createPageUrl(item.name));
          }
          return (
            <Link
              key={item.name}
              to={itemUrl}
              onClick={onItemClick}
              className={`flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-xl text-[13px] font-medium transition-all duration-150 min-w-0
                ${isActive
                  ? (item.adminOnly ? 'bg-slate-200 text-slate-800' : '')
                  : (item.adminOnly ? 'text-slate-500 active:bg-slate-100' : 'active:bg-gray-50')}`
              }
              style={!item.adminOnly ? { background: isActive ? C.light : 'transparent', color: isActive ? C.primary : C.muted } : undefined}>
              <item.icon className={`h-[18px] w-[18px] shrink-0 ${isActive && item.adminOnly ? 'text-slate-700' : (!isActive && item.adminOnly ? 'text-slate-400' : '')}`}
                style={!item.adminOnly ? { color: isActive ? C.primary : C.muted } : undefined} />
              <span className="truncate">{item.label}</span>
              {item.name === 'AdminAlerts' && unackAlertCount > 0 && (
                <span
                  className="ms-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full text-white shrink-0"
                  style={{ background: C.error }}
                  aria-label={`${unackAlertCount} התראות לא טופלו`}
                >
                  {unackAlertCount > 9 ? '9+' : unackAlertCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer */}
      <div className={`p-3 border-t border-gray-100 space-y-1.5 shrink-0 ${isMobile ? 'pb-20' : ''}`} dir="rtl">
        {isAuthenticated ? (
          <button
            onClick={handleLogout}
            className="px-3 py-2 min-h-[44px] text-[13px] font-medium rounded-xl flex items-center gap-3 hover:bg-gray-50 w-full transition-all"
            style={{ color: C.muted }}>
            <LogOut className="h-4 w-4" style={{ color: C.muted }} />
            התנתקות
          </button>
        ) : (
          <button
            onClick={() => navigate(createPageUrl('Auth'))}
            className="px-3 py-2 min-h-[44px] text-[13px] font-medium rounded-xl flex items-center gap-3 w-full transition-all"
            style={{ background: C.primary, color: C.card }}>
            <UserPlus className="h-4 w-4" />
            הירשם / התחבר
          </button>
        )}
        {/* Version footer — mirrors the one inside UserProfile.jsx but lives
            in the sidebar so guests (who can't reach UserProfile) can read
            their installed app version. Critical for triaging "which build
            is this user on?" support questions, especially right after a
            Play Store rollout when half the install base is on the new
            version and half is still on the old one. Sourced from
            package.json via the __APP_VERSION__ Vite define. */}
        <p className="text-center text-[10px] pt-2" style={{ color: C.gray400 }}>
          CarReminder &middot; גרסה {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '—'}
        </p>
      </div>
    </div>
  );
}

function DraggableA11yButton({ onClick }) {
  // Initial resting spot: bottom-left, lifted high enough to clear the
  // tallest fixed bottom UI. On the AI-expert chat the fixed composer
  // sits ~82px + inset above the bottom and is ~64px tall, so its top
  // edge reaches ~150px. At the old y (innerHeight - 160) the button's
  // lower edge landed right on the input row and overlapped it. Starting
  // at innerHeight - 210 puts the button comfortably above the composer
  // (and well above the ~77px nav on every other screen). Still fully
  // draggable — this only sets where it first appears.
  const [pos, setPos] = useState({ x: 20, y: window.innerHeight - 210 });
  const dragging = useRef(false);
  const offset = useRef({ x: 0, y: 0 });
  const moved = useRef(false);

  const clamp = (x, y) => ({
    x: Math.max(0, Math.min(window.innerWidth - 40, x)),
    y: Math.max(0, Math.min(window.innerHeight - 120, y)),
  });

  const startDrag = (clientX, clientY) => {
    dragging.current = true;
    moved.current = false;
    offset.current = { x: clientX - pos.x, y: clientY - pos.y };
  };

  const moveDrag = (clientX, clientY) => {
    if (!dragging.current) return;
    moved.current = true;
    setPos(clamp(clientX - offset.current.x, clientY - offset.current.y));
  };

  const endDrag = () => { dragging.current = false; };

  useEffect(() => {
    // Mouse events (desktop)
    const onMouseMove = (e) => moveDrag(e.clientX, e.clientY);
    const onMouseUp = endDrag;
    // Touch events (mobile).
    //
    // 2026-05-15 production scroll-lock bug: the previous version only
    // listened to `touchend` to reset dragging. On Android (especially
    // edge-to-edge target SDK 36), the OS frequently CANCELS a touch
    // sequence instead of ending it — when a back-gesture is detected,
    // when the system nav bar intercepts the swipe, when a multi-touch
    // race happens, or when focus leaves the WebView mid-drag. In all
    // those cases `touchend` never fires, only `touchcancel` does.
    // With dragging stuck true, the touchmove handler called
    // preventDefault() on EVERY subsequent touchmove anywhere in the
    // app — symptom: the entire app appears scroll-locked.
    //
    // Two-part fix:
    //   (1) Listen to `touchcancel` AND reset dragging there too.
    //   (2) Watchdog timer: any touchmove that fires more than 1000ms
    //       after the last move-while-dragging auto-resets dragging.
    //       Real drag gestures fire touchmoves continuously; a 1s gap
    //       is impossible during an active drag, so the false-positive
    //       rate is zero while the recovery rate from a missed
    //       touchcancel is 100%.
    let watchdog = null;
    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => { dragging.current = false; }, 1000);
    };
    const disarmWatchdog = () => {
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    };
    const onTouchMove = (e) => {
      if (!dragging.current) return;
      e.preventDefault();
      const t = e.touches[0];
      moveDrag(t.clientX, t.clientY);
      armWatchdog();
    };
    const onTouchEnd = () => { disarmWatchdog(); endDrag(); };
    const onTouchCancel = onTouchEnd;

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchCancel);
    return () => {
      disarmWatchdog();
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  return (
    <button
      onMouseDown={(e) => { e.preventDefault(); startDrag(e.clientX, e.clientY); }}
      onTouchStart={(e) => { const t = e.touches[0]; startDrag(t.clientX, t.clientY); }}
      onClick={() => { if (!moved.current) onClick(); }}
      aria-label="פתח הגדרות נגישות"
      style={{ left: pos.x, top: pos.y, position: 'fixed', cursor: 'grab', touchAction: 'none' }}
      className="z-50 text-3xl leading-none select-none focus-visible:outline-none"
    >
      ♿
    </button>
  );
}


// Small wrapper around ReviewPopup that owns the scheduling hook.
// Lives as its own component so the hook only runs when the guard above
// actually mounts it — we don't want the schedule evaluated on routes
// where the user isn't authenticated yet.
function ScheduledReviewPrompt({ user }) {
  const { shouldPrompt, markPrompted } = useReviewPromptSchedule(user);
  // Same session as a native store review: keep this popup closed.
  // The schedule itself is unchanged, so a later session can still show it.
  const open = feedbackPromptAllowed(shouldPrompt);
  return (
    <ReviewPopup
      open={open}
      onClose={markPrompted}
      userId={user?.id}
      userEmail={user?.email}
      userName={user?.user_metadata?.full_name || ''}
    />
  );
}

function LayoutInner({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuBtnRef = useRef(false);
  const [a11yOpen, setA11yOpen] = useState(false);

  // Warm the offline cache with data the user has not opened yet, so a first
  // visit to Documents with no signal shows their documents instead of an
  // empty list. Online-only and best-effort; see the hook for why drivers are
  // skipped and why the query key has to match the page part for part.
  usePrefetchOfflineEssentials();

  // Close hamburger + a11y when any other top-level popup opens
  useEffect(() => {
    const onClosePopups = () => { setOpen(false); setA11yOpen(false); };
    window.addEventListener('cr:close-popups', onClosePopups);
    return () => window.removeEventListener('cr:close-popups', onClosePopups);
  }, []);

  // Push-notification tap handler. pushNotifications.js fires `cr:push-tapped`
  // when the user taps a native push banner; the `detail` is the FCM/APNs
  // `data` payload we attached server-side (type, post_id, vehicle_id, …).
  // We resolve the deep-link via the same APP_NOTIF_CONFIG used by the
  // bell + Notifications page so the routing stays in lock-step across
  // surfaces. Falls through silently if the type is unknown — a stray
  // push without a known type just opens the app to its current screen.
  useEffect(() => {
    let cancelled = false;
    const onPushTapped = async (e) => {
      try {
        const data = e?.detail || {};
        const type = data?.type;
        if (!type) return;
        const { configForType } = await import('@/lib/appNotificationConfig');
        if (cancelled) return;
        const href = configForType(type)?.buildHref?.(data);
        if (href) navigate(href);
      } catch { /* swallow — push tap should never crash the app */ }
    };
    window.addEventListener('cr:push-tapped', onPushTapped);
    return () => {
      cancelled = true;
      window.removeEventListener('cr:push-tapped', onPushTapped);
    };
  }, [navigate]);
  const [welcomeState, setWelcomeState] = useState(null);
  const [guestPopupClosed, setGuestPopupClosed] = useState(
    () => sessionStorage.getItem('guest_popup_closed') === '1'
  );
  const [mileageReminderOpen, setMileageReminderOpen] = useState(false);
  const [mileageCheckDone, setMileageCheckDone] = useState(false);
  const { isAuthenticated, isGuest, isLoading, user, guestVehicles } = useAuth();
  // Admin-published "what's new" announcement (replaces the old automatic
  // daily welcome popup). Shown once per user. Skip the fetch entirely for
  // guests; the render is additionally gated below so it never stacks on the
  // onboarding welcome / mileage / review / popup-engine sequence.
  const releaseAnn = useReleaseAnnouncement(isAuthenticated && !isGuest);
  const { activeWorkspace } = useWorkspace();
  const [hasVessel, setHasVessel] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  // Real-time sync between participants of a shared vehicle. The hook
  // self-gates on `isGuest`/`!user` so it's a no-op for guests; when
  // mounted by an authenticated user it subscribes to their app
  // notifications + their vehicle_shares rows and invalidates the
  // affected query caches the moment a peer makes a change. Without
  // this, the recipient would only see edits after manual refresh.
  useSharedVehicleRealtime();

  // Side menu stays open across navigation. BottomNav is lifted above the
  // sheet so the user can route between tabs while the drawer is visible.
  // Explicit closers (X button, overlay click, menu item onClick) handle
  // intentional dismissal. we don't want to slam the drawer shut every
  // time the route changes.

  // Track page views for BI dashboard. Normalizes /VehicleDetail?id=... style
  // routes down to just "/VehicleDetail" so we aggregate per feature, not per
  // resource. Fires once per distinct pathname per session to avoid inflating
  // counts when React re-renders the same page.
  useEffect(() => {
    const key = `pv:${location.pathname}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    // Public static pages aren't features. skip to keep the dashboard clean.
    const SKIP = ['/', '/Auth', '/PrivacyPolicy', '/TermsOfService', '/DeleteAccount'];
    if (SKIP.includes(location.pathname) || location.pathname.startsWith('/website')) return;
    // The analytics table aggregates per (event, date). so encode the page
    // into the event name to get one row per (page, day).
    const page = location.pathname.replace(/^\//, '').split('?')[0] || 'root';
    import('@/lib/analytics').then(({ trackEvent }) => {
      trackEvent(`page_view:${page}`);
    });
  }, [location.pathname]);

  // Remember where the user is so the next cold launch can route them
  // back to the same screen. RootGate reads `cr_last_route` from
  // sessionStorage on `/` and Navigates there if it looks safe. We
  // store only pathname (no query/hash) so we don't accidentally
  // re-open a stale modal or carry over a one-shot intent (`?next=…`
  // style params). Public/auth routes are skipped — there's no point
  // restoring a signed-in user to `/Auth`. Errors are swallowed; an
  // unwritable sessionStorage just means RootGate falls back to
  // `/Dashboard`, which is the default anyway.
  useEffect(() => {
    const REMEMBER_SKIP = ['/', '/Auth', '/PrivacyPolicy', '/TermsOfService', '/DeleteAccount'];
    if (REMEMBER_SKIP.includes(location.pathname) || location.pathname.startsWith('/website')) return;
    try {
      sessionStorage.setItem('cr_last_route', location.pathname);
    } catch {}
  }, [location.pathname]);

  // Detect if user has vessels
  const VESSEL_TYPES = ['כלי שייט','מפרשית','סירה מנועית','אופנוע ים','סירת גומי','יאכטה מנועית'];
  const VESSEL_MFRS = ['beneteau','jeanneau','sea-doo','yamaha marine','zodiac','highfield','brig','sea ray','boston whaler'];
  const isVesselVehicle = (v) => {
    if (VESSEL_TYPES.includes(v.vehicle_type)) return true;
    const mfr = (v.manufacturer || '').toLowerCase();
    return VESSEL_MFRS.some(m => mfr.includes(m));
  };

  // Re-check vessels on navigation (catches add/edit vehicle).
  // Cached per accountId for 60s so rapid navigation doesn't trigger a
  // Supabase round-trip on every route change. TTL is short enough that
  // adding a first vessel and waiting briefly will repaint the sidebar
  // without an explicit invalidation hook.
  const vesselCacheRef = useRef({ accountId: null, hasVessel: false, ts: 0 });
  const VESSEL_CACHE_TTL_MS = 60 * 1000;
  useEffect(() => {
    if (isGuest) {
      setHasVessel((guestVehicles || []).some(isVesselVehicle));
      return;
    }
    if (!isAuthenticated || !user) return;
    const accountId = activeWorkspace?.account_id;
    if (!accountId) {
      setHasVessel(false);
      return;
    }
    const cached = vesselCacheRef.current;
    if (cached.accountId === accountId && (Date.now() - cached.ts) < VESSEL_CACHE_TTL_MS) {
      setHasVessel(cached.hasVessel);
      return;
    }
    (async () => {
      try {
        const { data, error } = await supabase
          .from('vehicles')
          .select('id, vehicle_type, manufacturer')
          .eq('account_id', accountId);
        if (error) throw error;
        const result = (data || []).some(isVesselVehicle);
        vesselCacheRef.current = { accountId, hasVessel: result, ts: Date.now() };
        setHasVessel(result);
      } catch (err) {
        console.warn('[layout] vessel detection failed:', err?.message || err);
        setHasVessel(false);
      }
    })();
  }, [isGuest, isAuthenticated, user, guestVehicles, activeWorkspace?.account_id, location.pathname]);

  // Pages that don't require authentication (legal/compliance pages for app stores).
  // /dev/components is the design-system style guide — kept public so you can
  // open it on any browser/device without juggling logins, including on staging
  // QA devices that might not have a workspace yet.
  // /Contact is public so the App Store's "Support URL" (car-reminder.app/Contact)
  // resolves to a real support page for App Review reviewers, who are never signed in.
  // Apple 1.5 rejection (May 2026) was caused by an auth gate sending the reviewer
  // to /Auth instead of letting them see contact info.
  //
  // /VehicleTransfer is public for a different reason from the rest, and the
  // reason is the whole point of the feature. Someone being handed a car
  // arrives on a link from WhatsApp or email with no account and no app. If
  // the gate below bounced them to /Auth they would be asked to register
  // before seeing what they are being offered, which is the one order that
  // guarantees they do not. So the page renders the offer first — counts and
  // a date range only, never row content and never the licence plate, which
  // is why preview_vehicle_transfer is granted to `anon` — and registering is
  // what it asks for next. ACCEPTING still requires a signed-in user whose
  // own email matches the invited address; the database enforces that, and
  // being on this list changes nothing about it.
  const PUBLIC_PAGES = ['/Auth', '/', '/PrivacyPolicy', '/TermsOfService', '/DeleteAccount', '/vehicle-check', '/dev/components', '/Contact', '/VehicleTransfer'];
  const isMarketingRoute = location.pathname === '/website' || location.pathname.startsWith('/website/');
  const isPublicRoute = PUBLIC_PAGES.includes(location.pathname) || isMarketingRoute;
  const isAuthRoute = location.pathname === '/Auth' || location.pathname === '/';

  // Unauthenticated non-guest users → redirect to Auth (except public pages)
  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest && !isPublicRoute) {
      navigate(createPageUrl('Auth'), { replace: true });
    }
  }, [isLoading, isAuthenticated, isGuest, isPublicRoute, navigate]);

  // Authenticated popup. show at most once per calendar day (local time).
  // Stored as YYYY-MM-DD in localStorage so subsequent logins on the same day
  // are silent, and the next login after midnight shows the popup again.
  // Returning-user detection is based on account age, so first-hour accounts
  // get the onboarding variant even on subsequent same-day logins.
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const storageKey = `welcome_popup_last_shown_${user.id}`;
    const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local tz
    try {
      if (localStorage.getItem(storageKey) === today) return;
    } catch {}
    const createdAt = user.created_at ? new Date(user.created_at).getTime() : 0;
    const ageMs = createdAt ? Date.now() - createdAt : Infinity;
    const isFirstTime = ageMs < 60 * 60 * 1000; // account < 1h old
    // Product decision 2026-06-04: RETURNING users no longer get an automatic
    // daily "טוב שחזרת / מה חדש" popup (it fired every day with hardcoded,
    // non-editable content). "What's new" is now an admin-published release
    // announcement, shown once per user via ReleaseNotesPopup. Only brand-new
    // accounts still get the one-time onboarding welcome.
    if (!isFirstTime) {
      try { localStorage.setItem(storageKey, today); } catch {}
      return;
    }
    setWelcomeState({ isReturning: false, userName: user.full_name || '' });
    try { localStorage.setItem(storageKey, today); } catch {}
    // Close the side drawer (and any other open popovers) so the welcome
    // modal isn't covered by the menu sheet. New users on a phone often
    // tap the hamburger before they realise the welcome popup is meant
    // to be the focal point — the cr:close-popups listener inside the
    // drawer state hook handles the dismiss.
    try { window.dispatchEvent(new CustomEvent('cr:close-popups')); } catch {}
  }, [isAuthenticated, user]);

  // Broadcast welcome-popup transitions so other components (specifically
  // the FirstTimeTour mounted inside Dashboard) can sequence themselves
  // after it. We can't lift the tour up here because its `enabled`
  // condition depends on Dashboard-local data (whether the user has a
  // vehicle yet), so we keep it where it is and bridge via a window
  // event + a synchronous mirror flag.
  //
  // 2026-05-17 — added because the first-time tour was opening on top
  // of the welcome popup ("טוב שחזרת") and stacking two onboarding
  // layers in the same moment. Now Dashboard listens for these events
  // and defers the tour until welcome is fully dismissed.
  useEffect(() => {
    if (welcomeState !== null) {
      window.__crWelcomeActive = true;
      try { window.dispatchEvent(new CustomEvent('cr:welcome-open')); } catch {}
    } else if (window.__crWelcomeActive) {
      window.__crWelcomeActive = false;
      try { window.dispatchEvent(new CustomEvent('cr:welcome-closed')); } catch {}
    }
  }, [welcomeState]);

  // Mileage reminder. skip for now (database not migrated yet)
  useEffect(() => {
    if (!isAuthenticated) return;
    setMileageCheckDone(true);
  }, [isAuthenticated]);

  // Guest guard: if guest hasn't confirmed entry via Auth screen, redirect there (skip public pages)
  //
  // Exempt for the marketing preview, and it cannot be satisfied instead of
  // exempted. The guard asks "did this person choose guest mode?", which the
  // preview's visitor never did: the frame forced it on them. Writing
  // `guest_confirmed` to satisfy it would be worse than the redirect, because
  // sessionStorage is shared across the whole origin, so a marketing page
  // would be silently changing how the real app treats the visitor's next
  // visit. Without this the preview redirected to /Auth on its first hop and
  // showed a sign-in screen, which the spec forbids outright.
  const demoMode = isDemoMode();
  useEffect(() => {
    if (demoMode) return;
    if (isGuest && !isAuthRoute && !isPublicRoute && !sessionStorage.getItem('guest_confirmed')) {
      navigate(createPageUrl('Auth'), { replace: true });
    }
  }, [demoMode, isGuest, isAuthRoute, isPublicRoute, navigate]);

  // Auth page + public legal pages render standalone - no chrome, no auth required
  const STANDALONE_PAGES = ['/Auth', '/', '/PrivacyPolicy', '/TermsOfService', '/DeleteAccount', '/vehicle-check', '/dev/components'];
  // Guests on /vehicle-check used to lose this branch the moment auth
  // resolved, which painted the full app chrome and fetched the 680KB
  // logo. Public standalone pages stay chrome-free for every signed-out
  // visitor, guest or anonymous.
  if (STANDALONE_PAGES.includes(location.pathname) && !isAuthenticated) {
    return <>{children}</>;
  }
  // The marketing site renders without the app shell, but it must still say
  // which environment it is. This early return sits ABOVE the StagingBanner
  // in the main tree, so without this the staging preview served marketing
  // pages that were pixel-identical to production, and the one place where
  // "am I looking at prod?" is easiest to get wrong is a page that has no
  // chrome to tell you apart. StagingBanner renders null unless the hostname
  // contains `git-staging`, so production and localhost are untouched, which
  // also keeps the QA screenshots clean. Non-sticky: see the prop's comment.
  if (isMarketingRoute) {
    return <><StagingBanner sticky={false} />{children}</>;
  }
  // /dev/components is a developer-facing style guide. Render it raw —
  // no chrome, no welcome popup, no guest banner — even when the visitor
  // happens to be authenticated or in guest mode. Otherwise the screenshots
  // and design checks get polluted with the app shell. It gets no staging
  // banner either: a colour swatch page is graded on pixels.
  if (location.pathname === '/dev/components') {
    return <>{children}</>;
  }
  // Auth page for guests too
  if (isAuthRoute && !isAuthenticated) {
    return <>{children}</>;
  }

  return (
    <div>
      <StagingBanner />
      {/* Directly below StagingBanner so on a staging preview the two stack
          instead of overlapping. Renders null whenever the user is online. */}
      <OfflineBanner />
      {/* Every app popup is suppressed in the marketing preview. They are all
          written for someone who chose to be here: a welcome, a what's-new,
          a review request, an admin campaign. Inside a 390px frame on a
          marketing page they are an interruption on top of an interruption,
          and the preview already has exactly one thing it wants to say, the
          conversion dialog.
          GuestWelcomePopup is the one that would certainly fire, since the
          preview is a guest by construction, and PopupEngine is the one that
          could fire with anything: admin campaigns can target user_type
          'guest', so an unrelated promo could appear inside the phone. Its
          onClose here also writes to sessionStorage, which is shared with the
          real app on this origin, so suppressing it avoids that too. */}
      <SafeComponent label="GuestWelcomePopup">
        <GuestWelcomePopup open={!demoMode && !isPublicRoute && isGuest && !guestPopupClosed} onClose={() => { setGuestPopupClosed(true); sessionStorage.setItem('guest_popup_closed', '1'); }} />
      </SafeComponent>
      <SafeComponent label="WelcomePopup">
        <WelcomePopup open={welcomeState !== null} isReturningUser={welcomeState?.isReturning ?? false} userName={welcomeState?.userName ?? ''} onClose={() => setWelcomeState(null)} />
      </SafeComponent>
      {/* Admin-published "what's new" — shown once per user, only when an
          announcement exists. Gated to logged-in non-guest users and held
          back while the first-time onboarding welcome is on screen so the
          two never stack. */}
      <SafeComponent label="ReleaseNotesPopup">
        <ReleaseNotesPopup
          open={isAuthenticated && !isGuest && welcomeState === null && mileageCheckDone && releaseAnn.show}
          title={releaseAnn.announcement?.title}
          body={releaseAnn.announcement?.body}
          onClose={releaseAnn.dismiss}
        />
      </SafeComponent>
      <SafeComponent label="MileageReminderPopup">
        <MileageReminderPopup
          open={mileageReminderOpen}
          onClose={() => { setMileageReminderOpen(false); setMileageCheckDone(true); }}
        />
      </SafeComponent>
      {/* AiScanUnavailableDialog — singleton, self-managed via the
          aiScanGate event subscription. No props: it listens for
          gated `scan_extraction` calls anywhere in the app and shows
          itself ONCE per browser session. Mounted unconditionally so
          even unauthenticated users (e.g., VehicleCheck guest flow,
          if it ever calls a scan endpoint) get the explanation. */}
      <SafeComponent label="AiScanUnavailableDialog">
        <AiScanUnavailableDialog />
      </SafeComponent>
      {/* AiConsentSheet — sister to the dialog above and mounted the
          same way: a singleton with no props that listens for any AI
          call needing permission (App Store 5.1.2(i)). The difference
          is that this one is part of a request's control flow, not a
          notice: aiRequest awaits the user's answer here before the
          payload leaves the device.

          ⚠️ Must stay mounted app-wide. AI is reachable from the chat,
          the community, the vehicle screens and the scan wizards, and
          an ask with nothing listening resolves as "no answer" and
          fails the request. */}
      <SafeComponent label="AiConsentSheet">
        <AiConsentSheet />
      </SafeComponent>
      {/* UpdateAvailableBanner — sister to AppUpdateGate. The gate
          hard-blocks the app when below *_min_version; this banner
          softly nudges when below *_latest_version. Renders only on
          native + when versions differ + snooze hasn't fired. Self-
          contained — useUpdateAvailable handles all the gating;
          mounting it everywhere is fine because it returns null when
          there's nothing to show. */}
      {/* Suppressed in the preview: "a new version is available, reload" is
          addressed to someone running the app, and inside the marketing frame
          it is both meaningless and a reload invitation that would drop demo
          mode (the flag is URL-derived and does not survive a reload). */}
      {!demoMode && (
        <SafeComponent label="UpdateAvailableBanner">
          <UpdateAvailableBanner />
        </SafeComponent>
      )}
      {isAuthenticated && mileageCheckDone && <SafeComponent label="ReviewManager"><ReviewManager /></SafeComponent>}
      {/* Scheduled review prompt.
       *
       * Gating (see useReviewPromptSchedule.js):
       *   day 10  → first prompt
       *   day 30  → second prompt (only if dismissed without submitting)
       *   every 90 days after → quarterly nudge (until they submit once)
       *
       * Guarded so it can't overlap the welcome popup on fresh logins:
       * we wait until both welcomeState has cleared AND mileageCheckDone.
       * That keeps the sequence one-popup-at-a-time. */}
      {isAuthenticated && !isGuest && welcomeState === null && mileageCheckDone && !releaseAnn.show && user && (
        <SafeComponent label="ReviewPrompt">
          <ScheduledReviewPrompt user={user} />
        </SafeComponent>
      )}
      {/* Admin-managed popup engine. Mounted once, gated on the same
       * "welcomeState is clear" sequence so it can't stack on top of the
       * welcome popup. The engine itself enforces a 15-minute global
       * throttle + per-popup frequency, so even with many active popups
       * the user sees at most one at a time. */}
      {!demoMode && (isAuthenticated || isGuest) && welcomeState === null && mileageCheckDone && !releaseAnn.show && (
        <SafeComponent label="PopupEngine">
          <PopupEngine />
        </SafeComponent>
      )}
      {/* Both suppressed in the preview. The floating accessibility button is
          a draggable control that belongs to someone using the app on their
          own device, and the real page around the frame has its own
          accessibility affordances, so inside a 390px marketing mockup it is
          just a thing sitting on top of the screenshot. Removing the button
          removes the only way to open the panel, so the panel goes with it. */}
      {!demoMode && <AccessibilityPanel open={a11yOpen} onOpenChange={setA11yOpen} />}
      {!demoMode && <DraggableA11yButton onClick={() => { window.dispatchEvent(new CustomEvent('cr:close-popups')); setA11yOpen(true); }} />}
      <div className="min-h-screen flex" style={{ background: C.bg }}>
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 border-l flex-col fixed right-0 top-0 bottom-0 z-30" style={{ background: C.card, borderColor: C.gray100 }}>
        <NavContent currentPath={location.pathname} hasVessel={hasVessel} />
      </aside>

      {/* Desktop notification bell — fixed top-left, parallel to the
          right-side sidebar. The same NotificationBell component renders
          its own dropdown panel; we just need to anchor it on the
          opposite corner from the sidebar so the bell + bell-popover
          don't overlap. Hidden on mobile because the mobile top bar
          below has its own bell already. */}
      {isAuthenticated && isDesktop && (
        <div className="hidden lg:block fixed top-4 left-4 z-40">
          <React.Suspense fallback={<div className="w-10 h-10" />}>
            <NotificationBell />
          </React.Suspense>
        </div>
      )}

      {/* Mobile top bar.
          Horizontal env(safe-area-inset-*) padding mirrors BottomNav —
          WKWebView 100vw includes the device's curved corner region,
          so without horizontal safe-area the inner row (hamburger,
          logo, workspace switcher, bell) clipped under the rounded
          corners on iPhone 14+ Pro Dynamic Island devices (TestFlight
          153). In portrait the values are 0 on most devices so layout
          is unchanged; landscape clears the notch correctly.

          background:${C.primary} paints the safe-area-inset-top region
          (~59pt on Dynamic Island devices) opaque. Without it, the
          area above the white inner bar was transparent and revealed
          the page content (e.g. vehicle hero image) bleeding into the
          iOS status bar zone — and iOS StatusBar style 'LIGHT' (white
          text) became unreadable against the light page content.
          This matches the StatusBar.backgroundColor configured in
          capacitor.config.ts, so the status bar zone and the
          Capacitor-painted status bar share one continuous color. */}
      <div className="lg:hidden fixed inset-x-0 top-0" style={{
        // Use the unified --inset-* vars so on Android (edge-to-edge) the
        // value matches what MainActivity injected — avoids a 1-2px seam
        // between the green status-bar paint and the system status-bar
        // icons. Falls back to env() on iOS / web.
        paddingTop:   'var(--inset-top,   env(safe-area-inset-top,   0px))',
        paddingLeft:  'var(--inset-left,  env(safe-area-inset-left,  0px))',
        paddingRight: 'var(--inset-right, env(safe-area-inset-right, 0px))',
        background: C.primary,
        zIndex: 9998,
      }}>
        {/* Suppressed in the preview, and this was a real escape hatch rather
            than cosmetics. The banner carries a "יש לי חשבון" Link straight to
            /Auth plus a "הירשם" button, on EVERY screen, so the preview was one
            tap from a sign-in screen that a marketing visitor can neither use
            nor leave. It also competed with the conversion dialog, which the
            previous round settled as the preview's single conversion moment. */}
        {isGuest && !demoMode && <GuestBanner />}
        <div className="border-b px-3 py-2 flex items-center gap-2.5" style={{ background: C.card, borderColor: C.gray100 }} dir="rtl">
          {(() => {
            // Ref prevents race condition: overlay close + button toggle fighting
            const btnClicked = menuBtnRef;
            return (
              <>
                <button
                  data-tour="menu"
                  onClick={() => {
                    btnClicked.current = true;
                    const next = !open;
                    if (next) window.dispatchEvent(new CustomEvent('cr:close-popups'));
                    setOpen(next);
                    setTimeout(() => { btnClicked.current = false; }, 150);
                  }}
                  className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-90"
                  style={{ background: open ? C.gray200 : C.gray100, position: 'relative', zIndex: 10001 }}
                  aria-label={open ? 'סגור תפריט' : 'פתח תפריט'}
                  aria-expanded={open}
                  aria-haspopup="menu">
                  <Menu className="h-5 w-5" style={{ color: C.muted }} aria-hidden="true" />
                </button>
                <Sheet open={open} onOpenChange={(v) => {
                  if (btnClicked.current) return; // ignore overlay close when hamburger was clicked
                  setOpen(v);
                }}>
                  <SheetContent side="right" className="p-0 w-[78vw] max-w-[300px] !top-0 flex flex-col">
                    <NavContent currentPath={location.pathname} onItemClick={() => setOpen(false)} hasVessel={hasVessel} isMobile />
                  </SheetContent>
                </Sheet>
              </>
            );
          })()}
          <Link to={createPageUrl('Dashboard')} className="flex items-center gap-2 shrink-0">
            <img src={logo} alt="CarReminder" className="h-8 w-8 rounded-lg object-cover shadow-sm" />
            <span className="hidden md:inline text-sm font-bold text-gray-900">CarReminder</span>
          </Link>
          <div className="flex-1 min-w-0" />
          {isAuthenticated && <WorkspaceSwitcher />}
          {isAuthenticated && !isDesktop && (
            <React.Suspense fallback={<div className="w-10 h-10" />}>
              <NotificationBell />
            </React.Suspense>
          )}
        </div>
      </div>

      {/* Main content */}
      {/*
        2026-05-15 production scroll-lock fix (sev-5):
        Removed `style={{ overflowX: 'clip' }}` from BOTH this <main>
        and its inner <div>. Original intent was to clip decorative
        absolutely-positioned elements that extend past the viewport.
        That intent is ALREADY covered globally by `html, body { overflow-x: hidden }`
        in src/index.css — so these two lines were always redundant.
        On certain Android WebView versions (Chromium 120+ on flexbox
        children that grow via flex-1), `overflow-x: clip` establishes
        a clipping context that also INHIBITS VERTICAL scroll inside
        the element. Symptom: the entire app feels unscrollable on
        Android, but iOS WKWebView and desktop Chrome are unaffected
        because their clip implementations are CSS-spec compliant.
        Removing the redundant per-element clip restores normal flex-
        layout vertical scroll behaviour on every WebView, while the
        body-level overflow-x:hidden still catches horizontal bleed.
      */}
      {/* The extra top padding exists to clear the GuestBanner, so it has to
          follow the banner rather than `isGuest`. In the preview the banner is
          suppressed while isGuest stays true, and without this the pt-24 left
          a strip of dead space above every screen in the frame. */}
      <main className={`flex-1 min-w-0 lg:mr-64 ${isGuest && !demoMode ? 'pt-24 lg:pt-10' : 'pt-14 lg:pt-0'} pb-0`}>
        <ViewAsBanner />
        <div className="max-w-5xl mx-auto p-4 lg:p-8 min-w-0">
          {children}
        </div>
        {/* Spacer so content never hides behind fixed BottomNav on mobile.
            BottomNav: ~78px content (icon 44px + label + py padding + border)
            + safe-area-inset-bottom (up to 34px on iPhone X+). Use calc so
            iPhone with home indicator gets full clearance, while older devices
            stay tight. lg+ uses h-0 because BottomNav is hidden on lg. */}
        <div className="h-[calc(78px+var(--inset-bottom,env(safe-area-inset-bottom,4px)))] lg:h-0 shrink-0" aria-hidden="true" />
      </main>

      {/* Bottom navigation. mobile only. `sheetOpen` lifts it above the
          side-menu sheet so the user can tap a tab (e.g. מצא מוסך) straight
          from an open menu instead of having to close + re-tap. */}
      <BottomNav sheetOpen={open} />
      </div>
    </div>
  );
}

export default function Layout({ children }) {
  // The marketing preview needs its decision made HERE, above GuestProvider,
  // not inside a screen. forceGuest stops the auth bootstrap from ever
  // running, and MarketingDemoProvider shadows the localStorage-backed guest
  // store, so a signed-in visitor can neither see their own data in the
  // frame nor have their session touched by it. Both guarantees come from
  // the provider tree rather than from screens remembering to check.
  const demo = isDemoMode();
  const [gateOpen, setGateOpen] = React.useState(false);
  const demoLocation = useLocation();
  const demoNavigate = useNavigate();

  // Stop the preview at the door of a write-only screen instead of letting
  // the visitor fill a form that can never be submitted. Bouncing back to
  // the home screen keeps them somewhere they can keep exploring, rather
  // than on a form skeleton behind a modal.
  React.useEffect(() => {
    if (!demo) return;
    if (!isWriteOnlyRoute(demoLocation.pathname)) return;
    setGateOpen(true);
    demoNavigate(DEMO_HOME_PATH, { replace: true });
  }, [demo, demoLocation.pathname, demoNavigate]);

  /**
   * A forbidden route bounces home AND opens the conversion dialog.
   *
   * This started out silent, on the reasoning that a visitor who arrived at a
   * sign-in screen by accident should not be sold anything. Then the audit
   * found how they actually get there, and it is not by accident: the app
   * scatters guest conversion prompts across its screens, "הירשם / התחבר" on
   * every one, plus "הירשם לשמירת הנתונים" and "הירשם כדי לשמור לצמיתות". All
   * of them head for /Auth, and all of them are deliberate taps.
   *
   * Silently bouncing turned every one into a button that visibly does
   * nothing. Answering with the dialog turns them into what they were always
   * trying to be, and it covers prompts nobody has found yet, including ones
   * added later, without having to hunt each one down at its source.
   */
  React.useEffect(() => {
    if (!demo) return;
    if (!isForbiddenDemoRoute(demoLocation.pathname)) return;
    setGateOpen(true);
    demoNavigate(DEMO_HOME_PATH, { replace: true });
  }, [demo, demoLocation.pathname, demoNavigate]);

  // Stable identity: MarketingDemoProvider memoises its context value on this
  // callback, so a new function each render would rebuild the value and
  // re-render every screen in the preview.
  const openDemoGate = React.useCallback(() => setGateOpen(true), []);
  const closeDemoGate = React.useCallback(() => setGateOpen(false), []);
  return (
    <AccessibilityProvider>
      <FontScaleProvider>
        <GuestProvider forceGuest={demo}>
          {demo ? (
            <MarketingDemoProvider onBlockedWrite={openDemoGate}>
              <WorkspaceProvider>
                <LayoutInner>{children}</LayoutInner>
                <MarketingDemoGate open={gateOpen} onClose={closeDemoGate} />
                {/* Renders nothing. Reports this frame's route to the
                    marketing page and accepts its screen requests. */}
                <MarketingDemoBridge />
              </WorkspaceProvider>
            </MarketingDemoProvider>
          ) : (
            <WorkspaceProvider>
              {/* Post-auth EULA gate: OAuth can mint a session without the
                  signup checkbox (login-screen Apple/Google, web redirect,
                  native deep link). Block the app until current versions
                  are on record. */}
              <EulaConsentGate>
                <LayoutInner>{children}</LayoutInner>
              </EulaConsentGate>
            </WorkspaceProvider>
          )}
        </GuestProvider>
      </FontScaleProvider>
    </AccessibilityProvider>
  );
}
