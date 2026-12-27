import React, { useState, useEffect, useRef } from 'react';
import { isAiScanEnabled } from '@/lib/aiScanGate';
import { compressImage } from '@/lib/imageCompress';
import { db } from '@/lib/supabaseEntities';
import { dal } from '@/lib/dal';
import { supabase } from '@/lib/supabase';
import { openFileUrlSafely, reserveFileTab, DOC_OR_IMAGE_ACCEPT, validateUploadFile } from '@/lib/securityUtils';
import { MEMBER_STATUS } from '@/lib/enums';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, FileText, Upload, Trash2, Eye, Download, Loader2, Sparkles, CheckCircle2, X, ChevronDown, ChevronUp, Camera, Car, Lock, Shield, User, Wrench, Anchor, Paperclip } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import PageHeader from "../components/shared/PageHeader";
import { ListSkeleton } from "../components/shared/Skeletons";
import { hapticFeedback } from "@/lib/capacitor";
import { reportError, reportUserError } from "@/lib/crashReporter";
import { deleteFile } from "@/lib/supabaseStorage";
import { documentStoragePaths } from "@/lib/documentFiles";
import useFileUpload from "@/hooks/useFileUpload";
import { getSignedUrl } from "@/hooks/useSignedUrl";
import EmptyState from "../components/shared/EmptyState";
import SystemErrorBanner from "../components/shared/SystemErrorBanner";
import { formatDateHe, isVessel } from "../components/shared/DateStatusUtils";
import { daysLabel, daysUntil } from "../components/shared/ReminderEngine";
import { trackUserAction } from "../components/shared/ReviewManager";
import VehicleScanWizard from "../components/vehicle/VehicleScanWizard";
import ConfirmDeleteDialog from "../components/shared/ConfirmDeleteDialog";
import { toast } from "sonner";
import { toastError } from "@/lib/userErrorReport";
import { useAuth } from "../components/shared/GuestContext";
import useWorkspaceRole from '@/hooks/useWorkspaceRole';
import useAccountRole from '@/hooks/useAccountRole';
import { documentsListKey } from '@/lib/queryKeys';
import { canEdit } from '@/lib/permissions';
import { isDemoMode } from '@/lib/demoMode';
import { C } from '@/lib/designTokens';

//  Document category definitions 
const DOC_CATEGORIES = [
  { type: 'ביטוח חובה',   emoji: '🛡️', bg: 'bg-blue-50',    text: 'text-blue-700',   border: 'border-blue-200'  },
  { type: 'ביטוח מקיף',   emoji: '🔒', bg: 'bg-indigo-50',  text: 'text-indigo-700', border: 'border-indigo-200'},
  { type: 'ביטוח צד ג',   emoji: '🤝', bg: 'bg-cyan-50',    text: 'text-cyan-700',   border: 'border-cyan-200'  },
  { type: 'רישיון רכב',   emoji: '🚗', bg: 'bg-green-50',   text: 'text-green-700',  border: 'border-green-200' },
  { type: 'רישיון נהיגה', emoji: '👤', bg: 'bg-yellow-50',  text: 'text-yellow-700', border: 'border-yellow-200'},
  { type: 'טסט',          emoji: '🔧', bg: 'bg-orange-50',  text: 'text-orange-700', border: 'border-orange-200'},
  { type: 'טיפול תקופתי', emoji: '⚙️', bg: 'bg-purple-50',  text: 'text-purple-700', border: 'border-purple-200'},
  { type: 'מסמך אחר',     emoji: '📄', bg: 'bg-gray-50',    text: 'text-gray-600',   border: 'border-gray-200'  },
];

const VESSEL_DOC_CATEGORIES = [
  { type: 'ביטוח ימי חובה', emoji: '🛡️', bg: 'bg-cyan-50',    text: 'text-cyan-700',    border: 'border-cyan-200'  },
  { type: 'ביטוח ימי מקיף', emoji: '🔒', bg: 'bg-cyan-50',    text: 'text-cyan-700',    border: 'border-cyan-200'  },
  { type: 'ביטוח צד ג',     emoji: '🤝', bg: 'bg-cyan-50',    text: 'text-cyan-700',    border: 'border-cyan-200'  },
  { type: 'רישיון כלי שייט', emoji: '⚓', bg: 'bg-teal-50',    text: 'text-teal-700',    border: 'border-teal-200'  },
  { type: 'רישיון שייט',     emoji: '👤', bg: 'bg-yellow-50',  text: 'text-yellow-700',  border: 'border-yellow-200'},
  { type: 'כושר שייט',       emoji: '🔧', bg: 'bg-teal-50',    text: 'text-teal-700',    border: 'border-teal-200'  },
  { type: 'טיפול תקופתי',   emoji: '⚙️', bg: 'bg-purple-50',  text: 'text-purple-700',  border: 'border-purple-200'},
  { type: 'מסמך אחר',       emoji: '📄', bg: 'bg-gray-50',    text: 'text-gray-600',    border: 'border-gray-200'  },
];

function getDocCategories(vehicleType, nickname) {
  return isVessel(vehicleType, nickname) ? VESSEL_DOC_CATEGORIES : DOC_CATEGORIES;
}

const docTypes = DOC_CATEGORIES.map(c => c.type);
const allDocTypes = [...new Set([...DOC_CATEGORIES, ...VESSEL_DOC_CATEGORIES].map(c => c.type))];

function getCat(type) {
  return [...DOC_CATEGORIES, ...VESSEL_DOC_CATEGORIES].find(c => c.type === type)
    || DOC_CATEGORIES[DOC_CATEGORIES.length - 1];
}

function renderDocCategoryIcon(cat) {
  const cls = "w-4 h-4";
  if (cat.type.includes('ביטוח')) {
    return cat.type.includes('מקיף') ? <Lock className={cls} /> : <Shield className={cls} />;
  }
  if (cat.type.includes('רישיון') && cat.type.includes('שייט')) return <Anchor className={cls} />;
  if (cat.type.includes('רישיון') && cat.type.includes('נהיגה')) return <User className={cls} />;
  if (cat.type.includes('רישיון')) return <Car className={cls} />;
  if (cat.type.includes('טיפול') || cat.type.includes('טסט') || cat.type.includes('כושר')) return <Wrench className={cls} />;
  return <FileText className={cls} />;
}

//  Parse DD/MM/YYYY → YYYY-MM-DD 
function parseDocDate(str) {
  if (!str) return '';
  const parts = str.split('/');
  if (parts.length !== 3) return '';
  const [d, m, y] = parts;
  const fy = y.length === 2 ? '20' + y : y;
  const result = `${fy}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isNaN(new Date(result).getTime()) ? '' : result;
}

// Maximum total attachments per document — 1 primary + 4 extras.
// Product request: "let the user upload more than one file, all
// attached to the same record".
const MAX_FILES_PER_DOCUMENT = 5;

const EMPTY_FORM = {
  document_type: 'מסמך אחר',
  title: '',
  description: '',
  vehicle_id: '',
  issue_date: '',
  expiry_date: '',
  // Primary file — unchanged shape, backward compatible.
  file_url: '',
  storage_path: '',
  // Additional files. Same index across the two arrays — the i-th
  // URL corresponds to the i-th storage path. JSONB columns in the
  // documents table (default '[]'). Existing rows that pre-date
  // multi-file simply read these as empty arrays.
  extra_file_urls: [],
  extra_storage_paths: [],
};

//  Upload dialog (shared logic wrapper) 
function DocUploadDialog({ open, onClose, onSave, vehicleIdParam, vehicles, saving, isGuest = false, accountId = null, userId = null }) {
  const [form, setForm] = useState({ ...EMPTY_FORM, vehicle_id: vehicleIdParam || '' });
  // fileDataUrl holds a base64 data: URL ONLY for the AI vision call —
  // never persisted to the DB. The DB sees `form.file_url` (a Storage
  // signed URL) and `form.storage_path` (the bucket key, used to refresh
  // the URL after 7 days). Sprint A.B keeps base64 strictly in-memory.
  const [fileDataUrl, setFileDataUrl] = useState('');
  const [aiScanning, setAiScanning] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  // Mirror of app_config.scan_extraction_enabled — hides the AI-scan
  // banner inside the upload dialog while the global gate is off so
  // users don't see a "סרוק" button whose only outcome would be the
  // AiScanUnavailableDialog.
  const [aiScanAllowed, setAiScanAllowed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    isAiScanEnabled().then(v => { if (!cancelled) setAiScanAllowed(!!v); });
    return () => { cancelled = true; };
  }, []);
  const [fileName, setFileName] = useState('');

  // Storage upload hook. Wraps validation + (re-)compression + signed
  // URL fetch. We give it mode='doc' (PDF + images) and a 5MB cap that
  // matches the existing UX copy ("PDF / JPG / PNG עד 5MB").
  // accountId is null for guests — guests never call hookUpload, so
  // the hook's "missing accountId" check never fires.
  // Pass current vehicle_id (form or URL param) so the upload lands at
  // {accountId}/{vehicleId}/... — the path the bucket RLS policy
  // expects. With no vehicle yet it lands at {accountId}/uploads, which
  // every member of the account can read; there is no personal-path
  // fallback any more, the hook refuses instead.
  const { upload: hookUpload, uploading, error: uploadError, reset: resetUpload } = useFileUpload({
    accountId,
    vehicleId: form.vehicle_id || vehicleIdParam || undefined,
    mode: 'doc',
    maxMB: 5,
  });

  // Vehicle-aware document categories
  const selectedVehicle = vehicles?.find(v => v.id === (form.vehicle_id || vehicleIdParam));
  const categories = getDocCategories(selectedVehicle?.vehicle_type, selectedVehicle?.nickname);

  useEffect(() => {
    if (!open) {
      setForm({ ...EMPTY_FORM, vehicle_id: vehicleIdParam || '' });
      setAiResult(null);
      setFileName('');
      setFileDataUrl('');
      resetUpload();
    }
  }, [open, vehicleIdParam, resetUpload]);

  // Surface upload errors as toasts so the user understands why the
  // upload card isn't switching to the green "uploaded" state.
  useEffect(() => {
    if (uploadError) toastError(uploadError, { action: 'doc_upload_error' });
  }, [uploadError]);

  // Read a File into a base64 data: URL. ONLY used to feed the AI vision
  // call (handleAiScan). Result is held in component state, never persisted.
  // Kept as a tiny helper because we need it on both the auth and guest
  // paths (auth: AI scan; guest: AI scan + DB-of-localStorage persistence).
  const readAsBase64 = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => resolve(ev.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file); // eslint-disable-line no-restricted-syntax
  });

  const handleFile = async (e) => {
    // Multi-select support: process every picked file. First file
    // becomes the PRIMARY (file_url + storage_path) if no primary
    // exists yet; remaining files append to the extra_file_urls /
    // extra_storage_paths arrays. Hard-capped at MAX_FILES_PER_DOCUMENT
    // total to keep storage cost predictable.
    const picked = Array.from(e.target.files || []);
    if (picked.length === 0) return;

    // Count what's already in the form so the cap is enforced
    // across multiple invocations (user can keep tapping "Add").
    const currentCount = (form.file_url ? 1 : 0) + (form.extra_file_urls?.length || 0);
    const slotsLeft = MAX_FILES_PER_DOCUMENT - currentCount;
    if (slotsLeft <= 0) {
      toastError(`ניתן לצרף עד ${MAX_FILES_PER_DOCUMENT} קבצים למסמך`, { action: 'doc_attach_limit' });
      e.target.value = '';
      return;
    }
    const toProcess = picked.slice(0, slotsLeft);
    if (picked.length > slotsLeft) {
      toast.info(`נצרפו ${slotsLeft} קבצים מתוך ${picked.length} (מגבלת ${MAX_FILES_PER_DOCUMENT}).`);
    }

    if (isGuest) {
      // Guest path is unchanged: their data only ever lives in
      // localStorage, never in our DB or Storage. base64 is the
      // simplest representation. Multi-file works identically — the
      // first becomes the primary and the rest go into extra arrays.
      try {
        const { validateUploadFile } = await import('@/lib/securityUtils');
        for (const file of toProcess) {
          const v = validateUploadFile(file, 'doc', 5);
          if (!v.ok) { toastError(v.error, { action: 'doc_file_validate' }); continue; }
          const base64 = await readAsBase64(file);
          // Use functional update so multiple awaits in this loop
          // see each other's writes.
          setForm(f => {
            if (!f.file_url) {
              return { ...f, file_url: base64, storage_path: '' };
            }
            return {
              ...f,
              extra_file_urls: [...(f.extra_file_urls || []), base64],
              extra_storage_paths: [...(f.extra_storage_paths || []), ''],
            };
          });
          // Track the most recently-added filename for the green
          // "הקובץ הועלה בהצלחה" card; also AI sees this base64.
          setFileName(file.name);
          setFileDataUrl(base64);
        }
      } catch (err) {
        console.error('Guest file read error:', err);
        toastError('שגיאה בקריאת הקובץ', { action: 'doc_file_read', err });
      }
      e.target.value = '';
      return;
    }

    // Auth path: upload each picked file to Supabase Storage in
    // sequence. We don't parallelise because the upload hook tracks
    // a single in-flight state and concurrent uploads would race.
    try {
      for (const file of toProcess) {
        const [uploadResult, base64] = await Promise.all([
          hookUpload(file),
          readAsBase64(file).catch(() => ''),
        ]);
        if (!uploadResult) continue;
        setForm(f => {
          if (!f.file_url) {
            return { ...f, file_url: uploadResult.fileUrl, storage_path: uploadResult.storagePath };
          }
          return {
            ...f,
            extra_file_urls: [...(f.extra_file_urls || []), uploadResult.fileUrl],
            extra_storage_paths: [...(f.extra_storage_paths || []), uploadResult.storagePath],
          };
        });
        setFileName(file.name);
        setFileDataUrl(base64);
      }
    } catch {
      // hookUpload already pushes the message into uploadError →
      // toast effect. Catch here so a thrown promise doesn't bubble
      // into React's error boundary.
    }
    e.target.value = '';
  };

  const handleAiScan = async () => {
    // Read AI source from `fileDataUrl` (in-memory base64), NOT from
    // `form.file_url` (which is a Storage signed URL after Sprint A.B —
    // it would split('') into garbage). Falls back to file_url for the
    // guest path where file_url IS still base64.
    const aiSource = fileDataUrl || form.file_url;
    if (!aiSource || !aiSource.startsWith('data:')) {
      toastError('הקובץ עדיין נטען. נסה שוב בעוד שנייה.', { action: 'doc_ai_not_ready' });
      return;
    }
    setAiScanning(true);
    setAiResult(null);
    try {
      const { aiRequest } = await import('@/lib/aiProxy');
      // Detect real MIME type instead of assuming PNG/JPEG — uploads
      // are often PDFs (contracts, vehicle licenses) or WEBP.
      const mimeMatch = aiSource.match(/^data:([^;]+);base64,/);
      const mediaType = mimeMatch?.[1] || 'image/jpeg';
      const imageData = aiSource.split(',')[1];
      if (!imageData) { toastError('לא ניתן לקרוא את הקובץ', { action: 'doc_ai_read_file' }); setAiScanning(false); return; }
      const isPdf = mediaType === 'application/pdf';
      const sourcePart = isPdf
        ? { type: 'document', source: { type: 'base64', media_type: mediaType, data: imageData } }
        : { type: 'image',    source: { type: 'base64', media_type: mediaType, data: imageData } };

      const json = await aiRequest({
        // Tags this scan so the global gate (app_config.
        // scan_extraction_enabled) can short-circuit it. When the gate
        // is off, aiRequest throws SCAN_EXTRACTION_DISABLED — the catch
        // block below already shows the right Hebrew copy, and the
        // form's manual fields stay fully functional.
        feature: 'scan_extraction',
        surface: 'document_scan',
        model: 'claude-sonnet-4-20250514',
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: [
            sourcePart,
            { type: 'text', text: `סרוק מסמך זה וחלץ פרטים. סוגי מסמכים אפשריים: ${docTypes.join(' / ')}.
החזר JSON בלבד: {"document_type":"סוג", "title":"כותרת/שם מנפיק", "issue_date":"YYYY-MM-DD", "expiry_date":"YYYY-MM-DD"}.
אם לא ניתן לזהות שדה - השאר ריק.` },
          ],
        }],
      });

      const text = json?.content?.[0]?.text || '';
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        const raw = JSON.parse(match[0]);
        const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d).getTime()) ? d : '';
        setAiResult({
          document_type: docTypes.includes(raw.document_type) ? raw.document_type : '',
          title: (raw.title || '').replace(/<[^>]*>/g, '').slice(0, 100),
          issue_date: validDate(raw.issue_date),
          expiry_date: validDate(raw.expiry_date),
        });
      } else {
        toastError('לא הצלחתי לקרוא את המסמך - מלא ידנית', { action: 'doc_ai_no_data' });
      }
    } catch (err) {
      console.error('Document AI scan error:', err?.code, err?.message);
      // When the global gate is off, the singleton AiScanUnavailable
      // dialog (mounted at Layout level) already explains the
      // situation. No need to also fire a toast — would be noisy.
      if (err?.code === 'SCAN_EXTRACTION_DISABLED') {
        setAiScanning(false);
        return;
      }
      let msg;
      switch (err?.code) {
        case 'TIMEOUT':              msg = 'התשובה מהשרת מאחרת. נסה ברשת יציבה יותר.'; break;
        case 'NETWORK':              msg = 'אין חיבור לאינטרנט'; break;
        case 'RATE_LIMIT':           msg = 'יותר מדי סריקות. נסה בעוד דקה'; break;
        case 'UNAUTHORIZED':
        case 'NO_SESSION':           msg = 'ההתחברות פגה. יש להתחבר מחדש'; break;
        case 'PROVIDER_UNAVAILABLE':
        case 'AI_UNAVAILABLE':       msg = 'שירות AI לא זמין כרגע'; break;
        // The consent gate raises these with copy already written for the
        // user. Without the case they fall to `default` and the user who
        // declined permission is told the document was unreadable, which
        // blames their photo for their own choice.
        case 'AI_CONSENT_DECLINED':
        case 'AI_CONSENT_UNAVAILABLE': msg = err.message; break;
        default:                     msg = 'שגיאה בסריקת המסמך';
      }
      toastError(msg, { action: 'doc_ai_scan' });
    } finally {
      setAiScanning(false);
    }
  };

  const applyAiResult = () => {
    setForm(f => ({
      ...f,
      document_type: aiResult.document_type || f.document_type,
      title: aiResult.title || f.title,
      issue_date: aiResult.issue_date || f.issue_date,
      expiry_date: aiResult.expiry_date || f.expiry_date,
    }));
    setAiResult(null);
    toast.success('הפרטים מולאו אוטומטית');
  };

  // Validation rules:
  //   1. A vehicle MUST be selected so the document is filed against the
  //      right asset. Admins have complained that loose documents end up
  //      hard to find.
  //   2. EITHER a meaningful title OR a specific (non-default) category
  //      must be filled so the document is categorised in some way.
  const titleFilled = (form.title || '').trim().length > 0;
  const categoryPicked = form.document_type && form.document_type !== 'מסמך אחר';
  const vehicleSelected = !!(form.vehicle_id || vehicleIdParam);

  const validationErrors = [];
  if (!vehicleSelected)                    validationErrors.push('יש לבחור כלי רכב');
  if (!titleFilled && !categoryPicked)     validationErrors.push('יש למלא כותרת או לבחור קטגוריה ספציפית');

  const handleSave = () => {
    if (validationErrors.length > 0) return; // button is disabled too, this is a belt-and-suspenders
    onSave(form);
  };

  const baseAllow = isGuest ? (form.title || form.document_type) : form.file_url;
  const canSave = baseAllow && validationErrors.length === 0;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle className="text-right">{isGuest ? 'הוסף מסמך' : (aiScanAllowed ? 'סרוק / העלה מסמך' : 'העלה מסמך')}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4" dir="rtl">

          {/*  Guest: AI scan requires registration  */}
          {isGuest && (
            <div className="rounded-2xl p-4 flex items-start gap-3"
              style={{ background: '#F3E5F5', border: '1.5px solid #CE93D8' }}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: '#7B1FA2' }}>
                <Sparkles className="h-5 w-5 text-white" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-bold" style={{ color: '#4A148C' }}>סריקת מסמכים עם AI</p>
                <p className="text-xs mt-0.5" style={{ color: '#7B1FA2' }}>
                  העלאה וסריקה חכמה של מסמכים זמינה לאחר הרשמה. כרגע ניתן להוסיף מסמך ידנית.
                </p>
                <button
                  type="button"
                  onClick={() => window.location.href = '/Auth'}
                  className="mt-2 text-xs font-bold px-3 py-1.5 rounded-lg text-white"
                  style={{ background: '#7B1FA2' }}>
                  הירשם בחינם
                </button>
              </div>
            </div>
          )}

          {/*  Upload zone  */}
          {!isGuest && (
            <div>
              {(() => {
                const totalAttached = (form.file_url ? 1 : 0) + (form.extra_file_urls?.length || 0);
                const canAddMore = totalAttached < MAX_FILES_PER_DOCUMENT;
                return (
                  <label
                    className={`flex flex-col items-center justify-center gap-2 p-5 border-2 border-dashed rounded-2xl transition-colors
                      ${canAddMore ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}
                      ${totalAttached > 0 ? 'border-green-400 bg-green-50' : 'border-gray-300 bg-gray-50 hover:border-[#2D5233] hover:bg-[#FDF6F0]'}`}
                  >
                    {uploading ? (
                      <><Loader2 className="h-8 w-8 text-[#2D5233] animate-spin" /><span className="text-sm text-gray-500">מעלה קובץ...</span></>
                    ) : totalAttached > 0 ? (
                      <>
                        <CheckCircle2 className="h-8 w-8 text-green-600" />
                        <span className="text-sm font-medium text-green-700">
                          {totalAttached} {totalAttached === 1 ? 'קובץ צורף' : 'קבצים צורפו'}
                        </span>
                        <span className="text-xs text-green-500">
                          {canAddMore ? `לחץ להוספה (עד ${MAX_FILES_PER_DOCUMENT} בסה"כ)` : 'הגעת למקסימום'}
                        </span>
                      </>
                    ) : (
                      <><Upload className="h-8 w-8 text-gray-400" /><span className="text-sm font-medium text-gray-600">בחר קבצים להעלאה</span><span className="text-xs text-gray-400">עד {MAX_FILES_PER_DOCUMENT} קבצים · PDF / JPG / PNG עד 5MB כל אחד</span></>
                    )}
                    {/* MIME types instead of dotted extensions so iOS
                        actually offers the Files app alongside Photos.
                        Multiple allows the user to pick more than one
                        attachment in a single picker session; the cap
                        is enforced in handleFile. */}
                    <input
                      type="file"
                      accept={DOC_OR_IMAGE_ACCEPT}
                      multiple
                      disabled={!canAddMore}
                      className="hidden"
                      onChange={handleFile}
                    />
                  </label>
                );
              })()}

              {/* Attached files list — appears once ≥1 file is in
                  the form. Each row shows index, original-or-default
                  name, and a remove button. The primary row removes
                  by clearing file_url + storage_path; extras splice
                  out of the arrays. */}
              {(form.file_url || (form.extra_file_urls?.length || 0) > 0) && (
                <ul className="mt-2 space-y-1.5">
                  {form.file_url && (
                    <li className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs">
                      <span className="truncate flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                        <span className="truncate">{fileName || 'קובץ ראשי'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setForm(f => ({ ...f, file_url: '', storage_path: '' }));
                          setFileName('');
                          setFileDataUrl(null);
                        }}
                        className="text-red-500 text-xs font-bold shrink-0"
                        aria-label="הסר קובץ"
                      >
                        הסר
                      </button>
                    </li>
                  )}
                  {(form.extra_file_urls || []).map((_, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs">
                      <span className="truncate flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                        <span className="truncate">{`קובץ נוסף ${i + 2}`}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setForm(f => ({
                            ...f,
                            extra_file_urls: (f.extra_file_urls || []).filter((_, idx) => idx !== i),
                            extra_storage_paths: (f.extra_storage_paths || []).filter((_, idx) => idx !== i),
                          }));
                        }}
                        className="text-red-500 text-xs font-bold shrink-0"
                        aria-label="הסר קובץ"
                      >
                        הסר
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {/* Camera capture - separate button below the drop zone */}
              {!uploading && (
                <label className={`${buttonVariants({ variant: "outline" })} mt-2 w-full cursor-pointer gap-2 justify-center border-[#2D5233] text-[#2D5233] hover:bg-[#FDF6F0]`}>
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
                  <Camera className="h-4 w-4" />
                  צלם מסמך
                </label>
              )}
            </div>
          )}

          {/*  AI Scan banner — only when the global gate is ON. When off,
               the user uploads the file as a document attachment (still
               possible above) but the auto-extract banner is hidden so
               they don't see a button whose only outcome is the
               unavailable-dialog. */}
          {!isGuest && form.file_url && !aiResult && aiScanAllowed && (
            <div className="flex items-center justify-between gap-3 bg-purple-50 border border-purple-200 rounded-xl px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-purple-800 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" />
                  סריקה חכמה עם AI
                </p>
                <p className="text-xs text-purple-600 mt-0.5">יזהה סוג, תאריכים וכותרת אוטומטית</p>
              </div>
              <Button
                type="button"
                onClick={handleAiScan}
                disabled={aiScanning}
                className="bg-purple-600 hover:bg-purple-700 text-white gap-1.5 shrink-0"
              >
                {aiScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {aiScanning ? 'סורק...' : 'סרוק'}
              </Button>
            </div>
          )}

          {/*  AI result preview  */}
          {aiResult && (
            <div className="border border-green-300 bg-green-50 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-green-800 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  AI זיהה את הפרטים הבאים:
                </p>
                <button type="button" onClick={() => setAiResult(null)} className="flex h-7 w-7 items-center justify-center rounded-2xl bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="text-xs text-green-900 space-y-1 pr-1">
                {aiResult.document_type && <p>סוג: <span className="font-semibold">{aiResult.document_type}</span></p>}
                {aiResult.title && <p>כותרת: <span className="font-semibold">{aiResult.title}</span></p>}
                {aiResult.issue_date && <p>תאריך הנפקה: <span className="font-semibold">{aiResult.issue_date.split('-').reverse().join('/')}</span></p>}
                {aiResult.expiry_date && <p>תאריך תפוגה: <span className="font-semibold">{aiResult.expiry_date.split('-').reverse().join('/')}</span></p>}
              </div>
              <Button type="button" onClick={applyAiResult} className="w-full bg-green-700 hover:bg-green-800 text-white gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                מלא פרטים אוטומטית
              </Button>
            </div>
          )}

          {/*  Category  */}
          <div>
            <Label className="text-right block mb-1.5">קטגוריה</Label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map(cat => (
                <button
                  key={cat.type}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, document_type: cat.type }))}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm text-right transition-all
                    ${form.document_type === cat.type
                      ? `${cat.bg} ${cat.border} ${cat.text} border-2 font-semibold`
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                    }`}
                >
                  {renderDocCategoryIcon(cat)}
                  <span className="truncate">{cat.type}</span>
                </button>
              ))}
            </div>
          </div>

          {/*  Title  */}
          <div>
            <Label className="text-right block mb-1.5">
              כותרת / שם המסמך
              {!categoryPicked && <span className="text-red-500 mr-1">*</span>}
            </Label>
            <Input
              dir="rtl"
              placeholder="לדוגמה: מגדל ביטוח פוליסה 12345"
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              className={!titleFilled && !categoryPicked ? 'border-amber-300 bg-amber-50/30' : ''}
            />
            {!titleFilled && !categoryPicked && (
              <p className="text-[11px] text-amber-700 mt-1">יש למלא כותרת או לבחור קטגוריה ספציפית למעלה</p>
            )}
          </div>

          {/*  Description  */}
          <div>
            <Label className="text-right block mb-1.5">תיאור (אופציונלי)</Label>
            <Textarea
              dir="rtl"
              placeholder="הערות נוספות על המסמך..."
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              className="resize-none"
              rows={2}
            />
          </div>

          {/*  Vehicle selector. Required so every doc is filed against a vehicle. */}
          {!vehicleIdParam && vehicles && vehicles.length > 0 && (
            <div>
              <Label className="text-right block mb-1.5">
                רכב <span className="text-red-500 mr-1">*</span>
              </Label>
              <Select value={form.vehicle_id} onValueChange={v => setForm(f => ({ ...f, vehicle_id: v }))}>
                <SelectTrigger dir="rtl"
                  className={!form.vehicle_id ? 'border-amber-300 bg-amber-50/30' : ''}>
                  <SelectValue placeholder="בחר רכב לשיוך המסמך" />
                </SelectTrigger>
                <SelectContent>
                  {vehicles.map(v => (
                    <SelectItem key={v.id} value={v.id}>{v.nickname || `${v.manufacturer} ${v.model}`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!form.vehicle_id && (
                <p className="text-[11px] text-amber-700 mt-1">כל מסמך חייב להיות משויך לרכב</p>
              )}
            </div>
          )}

          {/*  Dates — stack on mobile, side-by-side on sm+. The native
               iOS date input has an intrinsic min width (~280px) that
               overflowed a narrow grid-cols-2 cell on phones; stacking
               vertically gives each date its full width and switches
               back to a 2-column row from sm breakpoint upward.  */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-right block mb-1.5">תאריך הוצאה</Label>
              <DateInput value={form.issue_date} onChange={e => setForm(f => ({ ...f, issue_date: e.target.value }))} />
            </div>
            <div>
              <Label className="text-right block mb-1.5">תאריך תפוגה</Label>
              <DateInput value={form.expiry_date} onChange={e => setForm(f => ({ ...f, expiry_date: e.target.value }))} />
            </div>
          </div>

          <Button
            onClick={handleSave}
            disabled={saving || !canSave}
            className="w-full bg-[#2D5233] hover:bg-[#1E3D24] text-white"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'שמור מסמך'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

//  Expiry pill helper 
function ExpiryPill({ expiryDate }) {
  if (!expiryDate) return null;
  const dl = daysUntil(expiryDate);
  const label = daysLabel(dl);
  const dateStr = formatDateHe(expiryDate);

  let cls;
  if (dl < 0)       cls = 'bg-red-50 text-red-700 border border-red-200';
  else if (dl <= 14) cls = 'bg-amber-50 text-amber-700 border border-amber-200';
  else               cls = 'bg-emerald-50 text-emerald-700 border border-emerald-200';

  return (
    <div className={`inline-flex flex-col items-end rounded-xl px-2.5 py-1.5 ${cls}`}>
      <span className="text-xs font-semibold leading-tight">{label}</span>
      <span className="text-xs opacity-70 leading-tight">תפוגה: {dateStr}</span>
    </div>
  );
}

//  Document card
//
// Both `onOpen` and `onDownload` accept the full doc and resolve the URL
// internally (parent uses storage_path + getSignedUrl to refresh on demand).
// The card just renders buttons and reports clicks. Falls back gracefully
// when `onDownload` isn't provided (guest path) — uses the inline file_url
// link, which for guests is the base64 data: URL stored locally.
function DocCard({ doc, vehicle, onOpen, onDownload, onDelete, openingId, onAttach, attachingId }) {
  const cat = getCat(doc.document_type);

  // The card has *some* payload to view/download if either column has it.
  // After Sprint A.B, auth rows have file_url+storage_path; legacy rows
  // and guest rows have file_url only.
  const hasFile = !!(doc.file_url || doc.storage_path);

  const handleDownloadClick = async () => {
    if (onDownload) { onDownload(doc); return; }
    // Guest fallback: legacy inline-anchor click on doc.file_url.
    if (!doc.file_url) return;
    // …but an anchor cannot save anything inside a Capacitor WebView: iOS
    // ignores the `download` attribute and neither platform will navigate
    // to a data: URL, which is exactly what a guest's file_url is. Hand it
    // to the OS instead, the same way the authenticated path does.
    // Read the platform SYNCHRONOUSLY from the global the Capacitor runtime
    // installs, the way reserveFileTab already does. Awaiting a dynamic
    // import here spent the click's transient activation before building
    // the anchor, and Safari is strict about programmatic downloads after
    // an await — on the web path nothing needed the await at all.
    const nativeGuess = typeof window !== 'undefined'
      && window.Capacitor?.isNativePlatform?.() === true;
    if (nativeGuess && doc.file_url.startsWith('data:')) {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (Capacitor.isNativePlatform()) {
          await openFileUrlSafely(doc.file_url, null, doc.title);
          return;
        }
      } catch { /* fall through to the anchor below */ }
    }
    const a = document.createElement('a');
    a.href = doc.file_url;
    a.download = doc.title || 'document';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <Card className="p-4 border border-gray-100">
      <div className="flex items-start justify-between gap-3" dir="rtl">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className={`w-10 h-10 rounded-xl ${cat.bg} flex items-center justify-center shrink-0`}>
            {renderDocCategoryIcon(cat)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900 truncate">{doc.title || doc.document_type}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
              <span className={`text-xs font-medium ${cat.text}`}>{doc.document_type}</span>
              {vehicle && (
                <span className="text-xs text-gray-400">• {vehicle.nickname || `${vehicle.manufacturer} ${vehicle.model}`}</span>
              )}
            </div>
            {doc.description && (
              <p className="text-xs text-gray-500 mt-1 line-clamp-2">{doc.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {doc.issue_date && (
                <span className="text-xs text-gray-400 bg-gray-50 px-2 py-1 rounded-lg border border-gray-100">
                  הוצאה: {formatDateHe(doc.issue_date)}
                </span>
              )}
              {doc.expiry_date && <ExpiryPill expiryDate={doc.expiry_date} />}
              {/* No file behind this row. Said out loud, because the card
                  used to render with an empty action column and no
                  explanation: the user tapped it, nothing happened, and
                  that reached us as "documents don't open".

                  Dashed and unfilled on purpose. Every other chip on this
                  card carries a value and is filled (issue date, expiry),
                  so an outline reads as a slot that was never filled
                  rather than as one more detail. Deliberately not amber or
                  red: the row is not broken, its reminder still fires off
                  expiry_date.

                  No hover, no cursor, no handler. The bug this fixes was
                  caused by something that LOOKED tappable and was not. */}
              {!hasFile && (
                <span className="inline-flex items-center gap-1 text-xs text-gray-400 px-2 py-1 rounded-lg border border-dashed border-gray-300">
                  <Paperclip className="w-3 h-3" aria-hidden="true" />
                  ללא קובץ
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex gap-1 shrink-0 mt-0.5">
          {hasFile && onOpen && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-blue-600 border-blue-200 hover:bg-blue-50 h-8 px-2"
                onClick={() => onOpen(doc)}
                disabled={openingId === doc.id}
              >
                {openingId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                <span className="hidden sm:inline text-xs">צפייה</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-green-600 border-green-200 hover:bg-green-50 h-8 px-2"
                onClick={handleDownloadClick}
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline text-xs">הורדה</span>
              </Button>
            </>
          )}
          {/* The row has no file. The STATEMENT lives in the metadata row
              above ("ללא קובץ"); the ACTION belongs here, where every other
              action on this card already is. That split is the point: the
              original bug was an empty action column that taught the user
              to press the card itself. */}
          {!hasFile && onAttach && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-gray-600 border-gray-200 hover:bg-gray-50 h-8 px-2"
              onClick={() => onAttach(doc)}
              disabled={attachingId === doc.id}
              // Below 640px the label is removed from the DOM entirely, so
              // on the primary platform this is a bare paperclip sitting
              // next to a trash can, with no accessible name at all. The
              // eye and download glyphs share the pattern and get away with
              // it because they are near-universal; a paperclip does not,
              // and this card already shows a decorative one in its chip.
              aria-label="צרף קובץ"
            >
              {attachingId === doc.id
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <Paperclip className="h-4 w-4" />}
              <span className="hidden sm:inline text-xs">צרף קובץ</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onDelete(doc.id)}>
            <Trash2 className="h-4 w-4 text-red-500" />
          </Button>
        </div>
      </div>
    </Card>
  );
}

//  Vehicle-grouped wrapper (used on "all vehicles" view) 
// Wraps GroupedDocList inside a per-vehicle section so the user can scan
// "which docs belong to which vehicle" at a glance, instead of a flat
// category list that mixes all vehicles' docs together.
function VehicleGroupedDocList({ docs, vehicles, onOpen, onDownload, onDelete, openingId, onAttach, attachingId }) {
  const [collapsed, setCollapsed] = useState({});

  // Partition docs by vehicle id. "Unassigned" docs (no vehicle_id) fall
  // into a separate trailing section so they don't get lost.
  const byVehicle = new Map();
  const unassigned = [];
  docs.forEach(d => {
    if (d.vehicle_id) {
      if (!byVehicle.has(d.vehicle_id)) byVehicle.set(d.vehicle_id, []);
      byVehicle.get(d.vehicle_id).push(d);
    } else {
      unassigned.push(d);
    }
  });

  // Keep vehicles in the order they appear in the props list.
  const sections = [];
  (vehicles || []).forEach(v => {
    const list = byVehicle.get(v.id);
    if (list && list.length) sections.push({ vehicle: v, docs: list });
  });
  if (unassigned.length) sections.push({ vehicle: null, docs: unassigned });

  if (sections.length === 0) return null;

  return (
    <div className="space-y-5" dir="rtl">
      {sections.map(({ vehicle, docs: vDocs }) => {
        const key = vehicle?.id || '__unassigned';
        const isCollapsed = collapsed[key];
        const name = vehicle
          ? (vehicle.nickname || [vehicle.manufacturer, vehicle.model].filter(Boolean).join(' ') || 'רכב')
          : 'מסמכים ללא רכב משויך';
        const sub = vehicle && vehicle.license_plate ? vehicle.license_plate : null;
        return (
          <div key={key}
            className="rounded-2xl p-3.5"
            style={{ background: C.grayBg, border: `1px solid ${C.gray200}` }}>
            <button type="button"
              className="w-full flex items-center justify-between gap-2 mb-2"
              onClick={() => setCollapsed(c => ({ ...c, [key]: !c[key] }))}>
              <div className="flex items-center gap-2 min-w-0">
                {vehicle ? <Car className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                <div className="text-right min-w-0">
                  <p className="text-sm font-bold truncate" style={{ color: C.text }}>{name}</p>
                  {sub && <p className="text-[10px]" dir="ltr" style={{ color: C.gray400 }}>{sub}</p>}
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full ml-1"
                  style={{ background: C.light, color: C.primary }}>
                  {vDocs.length}
                </span>
              </div>
              {isCollapsed
                ? <ChevronDown className="h-4 w-4 text-gray-400" />
                : <ChevronUp className="h-4 w-4 text-gray-400" />}
            </button>
            {!isCollapsed && (
              <div className="mt-2">
                <GroupedDocList docs={vDocs} vehicles={vehicles}
                  onOpen={onOpen} onDownload={onDownload}
                  onDelete={onDelete} openingId={openingId}
                  onAttach={onAttach} attachingId={attachingId} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

//  Grouped document list 
function GroupedDocList({ docs, vehicles, onOpen, onDownload, onDelete, openingId, onAttach, attachingId }) {
  const [collapsed, setCollapsed] = useState({});

  const allCategories = [...DOC_CATEGORIES, ...VESSEL_DOC_CATEGORIES];
  const seen = new Set();
  const grouped = allCategories.reduce((acc, cat) => {
    if (seen.has(cat.type)) return acc;
    seen.add(cat.type);
    const catDocs = docs.filter(d => d.document_type === cat.type);
    if (catDocs.length > 0) acc.push({ cat, docs: catDocs });
    return acc;
  }, []);

  // Docs with unknown category
  const knownTypes = new Set(allDocTypes);
  const otherDocs = docs.filter(d => !knownTypes.has(d.document_type));
  if (otherDocs.length > 0) {
    grouped.push({ cat: getCat('מסמך אחר'), docs: otherDocs });
  }

  return (
    <div className="space-y-4" dir="rtl">
      {grouped.map(({ cat, docs: catDocs }) => {
        const isCollapsed = collapsed[cat.type];
        return (
          <div key={cat.type}>
            {/* Category header */}
            <button
              type="button"
              className="w-full flex items-center justify-between gap-2 mb-2 group"
              onClick={() => setCollapsed(c => ({ ...c, [cat.type]: !c[cat.type] }))}
            >
              <div className="flex items-center gap-2">
                {renderDocCategoryIcon(cat)}
                <span className={`text-sm font-semibold ${cat.text}`}>{cat.type}</span>
                <span className={`text-xs px-1.5 py-0.5 rounded-full ${cat.bg} ${cat.text} border ${cat.border}`}>
                  {catDocs.length}
                </span>
              </div>
              {isCollapsed
                ? <ChevronDown className="h-4 w-4 text-gray-400" />
                : <ChevronUp className="h-4 w-4 text-gray-400" />
              }
            </button>

            {!isCollapsed && (() => {
              // Sort by expiry_date descending (newest first), then by created_date
              const sorted = [...catDocs].sort((a, b) => {
                const da = a.expiry_date || a.created_date || '';
                const db2 = b.expiry_date || b.created_date || '';
                return db2.localeCompare(da);
              });
              const latest = sorted[0];
              const older = sorted.slice(1);
              const [showOlder, setShowOlder] = [
                collapsed[`${cat.type}_older`],
                (v) => setCollapsed(c => ({ ...c, [`${cat.type}_older`]: v }))
              ];

              return (
                <div className="space-y-2 pr-1">
                  {/* Latest document - always visible */}
                  {latest && (
                    <DocCard
                      key={latest.id}
                      doc={latest}
                      vehicle={vehicles.find(v => v.id === latest.vehicle_id)}
                      onOpen={onOpen}
                      onDownload={onDownload}
                      onDelete={onDelete}
                      openingId={openingId}
                      onAttach={onAttach}
                      attachingId={attachingId}
                    />
                  )}
                  {/* Older documents - collapsed by default */}
                  {older.length > 0 && (
                    <>
                      <button type="button" onClick={() => setShowOlder(!showOlder)}
                        className="flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-lg transition-all"
                        style={{ color: C.gray400 }}>
                        {showOlder ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        הצג ישנים ({older.length})
                      </button>
                      {showOlder && older.map(doc => (
                        <div key={doc.id} style={{ opacity: 0.6 }}>
                          <DocCard
                            doc={doc}
                            vehicle={vehicles.find(v => v.id === doc.vehicle_id)}
                            onOpen={onOpen}
                            onDownload={onDownload}
                            onDelete={onDelete}
                            openingId={openingId}
                            onAttach={onAttach}
                            attachingId={attachingId}
                          />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}

//  Guest Documents 
function GuestDocuments({ vehicleIdParam }) {
  const { guestDocuments, guestVehicles, addGuestDocument, removeGuestDocument, updateGuestDocument, getStoredGuestDocuments } = useAuth();
  const [showAdd, setShowAdd] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showGuestSignup, setShowGuestSignup] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const attachInputRef = useRef(null);
  const attachTargetRef = useRef(null);
  const [attachingId, setAttachingId] = useState(null);

  // A guest's file never leaves the device, so attaching is just writing
  // the base64 into file_url — the shape every other guest document has.
  // No upload, and therefore no failure mode beyond the storage quota,
  // which GuestDataContext already reports through safeSetItem.
  // The public marketing preview mounts MarketingDemoProvider, whose
  // updateGuestDocument is a no-op that opens the sign-up gate, and all six
  // demo documents have no file — so every card there would show a paperclip
  // that opens an OS file picker on a marketing page and saves nothing.
  const attachAllowed = !isDemoMode();

  const handleAttachClick = (doc) => {
    // One hidden input and one target ref serve the whole list, so a second
    // attach started before the first finishes would retarget the ref and
    // land the file on the wrong card. Refuse rather than race.
    if (attachingId) return;
    attachTargetRef.current = doc;
    attachInputRef.current?.click();
  };

  const handleAttachFile = async (e) => {
    const file = e.target.files?.[0];
    const doc = attachTargetRef.current;
    e.target.value = '';
    if (!file || !doc) return;

    // This was the ONLY file input in the app that skipped validation. QA
    // reproduced both consequences: a GIF saved with a success toast and
    // was then permanently unopenable, because isSafeFileUrl rejects
    // image/gif on the way out; and with no size cap two PDFs pushed guest
    // localStorage to 19.5MB against a ~5MB quota. The authenticated path
    // got this for free inside useFileUpload.
    const v = validateUploadFile(file, 'doc', 10);
    if (!v.ok) { toastError(v.error, { action: 'guest_doc_attach_rejected' }); return; }

    setAttachingId(doc.id);
    try {
      const compressed = await compressImage(file);
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        // eslint-disable-next-line no-restricted-syntax -- a guest has no
        // Storage account; base64 in localStorage is the only place their
        // file can live. The rule targets base64 reaching the DATABASE.
        reader.readAsDataURL(compressed);
      });
      updateGuestDocument(doc.id, { file_url: base64 });

      // Read the write back before claiming it worked. updateGuestDocument
      // returns undefined in all three of its implementations, and the two
      // ways it can fail are both silent from here: safeSetItem swallows a
      // QuotaExceededError and returns false, and the marketing demo
      // provider replaces the whole function with a no-op that opens the
      // sign-up gate. Without this check the card flips to view/download,
      // the user is told "הקובץ צורף", and the file is gone on reload.
      const persisted = (getStoredGuestDocuments?.() || [])
        .find(d => d.id === doc.id)?.file_url;
      if (persisted) toast.success('הקובץ צורף');
      else toastError('הקובץ לא נשמר במכשיר. ייתכן שנגמר המקום.', { action: 'guest_doc_attach_not_persisted' });
    } catch (err) {
      toastError('לא הצלחנו לצרף את הקובץ', { action: 'guest_doc_attach_failed', err });
    } finally {
      setAttachingId(null);
      attachTargetRef.current = null;
    }
  };

  // Guests could not open a single document, ever, even one they had just
  // saved with a file. This component passed only `onDelete`, and DocCard
  // renders its view and download buttons behind `hasFile && onOpen`, so
  // the whole block was unreachable. The card's own comment promised a
  // "graceful fallback for the guest path" that nothing could reach.
  //
  // A guest has no Storage and no signed URLs: file_url IS the file, a
  // base64 data: URL. openFileUrlSafely already handles that on both web
  // (blob URL) and native (Filesystem + Share), so there is nothing to
  // resolve first, which is why this is shorter than its authenticated
  // twin rather than a copy of it.
  const handleGuestOpen = async (doc) => {
    if (!doc?.file_url) return;
    // Reserve the tab while the click's user activation is still valid,
    // exactly as the authenticated handler does.
    const tab = reserveFileTab();
    setOpeningId(doc.id);
    try {
      const opened = await openFileUrlSafely(doc.file_url, tab, doc.title);
      if (!opened) toastError('לא ניתן לפתוח את הקובץ', { action: 'guest_doc_open_failed' });
    } catch (err) {
      // openFileUrlSafely owns the tab from the moment it is handed over,
      // and it closes it on every failure exit — but if it throws (the
      // user closed the reserved tab during the await, so location.replace
      // raises) nobody reports it. Without this the failure surfaced as an
      // unhandled rejection and the user saw nothing at all, which is the
      // exact symptom this whole series exists to remove.
      toastError('לא ניתן לפתוח את הקובץ', { action: 'guest_doc_open_threw', err });
    } finally {
      setOpeningId(null);
    }
  };

  const docs = vehicleIdParam
    ? guestDocuments.filter(d => d.vehicle_id === vehicleIdParam)
    : guestDocuments;

  const handleSave = (formData) => {
    if (formData) {
      const vid = formData.vehicle_id || vehicleIdParam || null;
      // Auto-name: if title is empty, use type + date
      if (!formData.title && formData.expiry_date) {
        formData.title = `${formData.document_type} - ${new Date(formData.expiry_date).toLocaleDateString('he-IL')}`;
      }
      // Check for existing document of same type for this vehicle - mark old as superseded
      const existingDocs = guestDocuments.filter(d => d.vehicle_id === vid && d.document_type === formData.document_type);
      if (existingDocs.length > 0 && formData.expiry_date) {
        // Mark all older docs as not latest
        existingDocs.forEach(old => {
          if (!old.expiry_date || new Date(formData.expiry_date) >= new Date(old.expiry_date)) {
            updateGuestDocument?.(old.id, { _superseded: true });
          }
        });
      }
      addGuestDocument({
        ...formData,
        vehicle_id: vid,
        _superseded: false, // This is the latest
      });
    }
    setShowAdd(false);
    setShowGuestSignup(true);
  };

  return (
    <div>
      <PageHeader
        title="מסמכים"
        backPage={vehicleIdParam ? `VehicleDetail?id=${vehicleIdParam}` : undefined}
        actions={
          <Button onClick={() => setShowAdd(true)} className="gap-2 text-xs sm:text-sm rounded-2xl font-bold" style={{ background: C.yellow, color: C.primaryDark }}>
            <Plus className="h-4 w-4" />
            הוסף מסמך
          </Button>
        }
      />

      {/* Guest banner - single combined banner */}
      <div className="mb-4 rounded-2xl p-3.5 flex items-center gap-3"
        style={{ background: `linear-gradient(135deg, ${C.warnBg}, ${C.yellowSoft})`, border: `1.5px solid ${C.warnBorder}` }} dir="rtl">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: C.warnBorder }}>
          {docs.some(d => d._isDemo)
            ? <Eye className="w-4 h-4" style={{ color: C.warnDark }} />
            : <Lock className="w-4 h-4" style={{ color: C.warnDark }} />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold" style={{ color: C.warnDark }}>
            {docs.some(d => d._isDemo) ? 'מסמכים לדוגמה' : 'מסמכים זמניים'}
          </p>
          <p className="text-xs" style={{ color: C.warnMid }}>
            נשמרים במכשיר בלבד.{' '}
            <button onClick={() => window.location.href = '/Auth'} className="underline font-bold">
              הירשם כדי לשמור לצמיתות
            </button>
          </p>
        </div>
      </div>

      {docs.length === 0 ? (
        <EmptyState icon={FileText} title="אין מסמכים" description="הוסף מסמכים כמו רישיון רכב, ביטוח ועוד" />
      ) : vehicleIdParam ? (
        // Viewing one specific vehicle. skip the per-vehicle wrapper and
        // just show the category-grouped list.
        <GroupedDocList
          docs={docs}
          vehicles={guestVehicles}
          onOpen={handleGuestOpen}
          onDelete={id => setDeleteTarget(id)}
          openingId={openingId}
          onAttach={attachAllowed ? handleAttachClick : undefined}
          attachingId={attachingId}
        />
      ) : (
        // "All vehicles" view. group by vehicle first, then by category.
        <VehicleGroupedDocList
          docs={docs}
          vehicles={guestVehicles}
          onOpen={handleGuestOpen}
          onDelete={id => setDeleteTarget(id)}
          openingId={openingId}
          onAttach={attachAllowed ? handleAttachClick : undefined}
          attachingId={attachingId}
        />
      )}

      <input
        ref={attachInputRef}
        type="file"
        accept={DOC_OR_IMAGE_ACCEPT}
        className="hidden"
        onChange={handleAttachFile}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onConfirm={() => { removeGuestDocument(deleteTarget); setDeleteTarget(null); toast.success('הפריט נמחק בהצלחה'); }}
        onCancel={() => setDeleteTarget(null)}
      />

      <DocUploadDialog
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onSave={handleSave}
        vehicleIdParam={vehicleIdParam}
        vehicles={guestVehicles}
        saving={saving}
        isGuest
      />

      {/* Guest signup prompt */}
      {showGuestSignup && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl p-6 max-w-xs w-full text-center shadow-2xl space-y-4">
            <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ background: C.yellowSoft }}>
              <Lock className="w-6 h-6" style={{ color: C.warnDark }} />
            </div>
            <h2 className="text-lg font-bold text-gray-900">הירשם כדי לשמור</h2>
            <p className="text-sm" style={{ color: C.gray500 }}>
              הרשמה בחינם תוך שניות - ותוכל לשמור מסמכים, לקבל תזכורות ולגשת מכל מכשיר
            </p>
            <Button
              onClick={() => { window.location.href = '/Auth'; }}
              className="w-full h-12 rounded-2xl font-bold text-sm"
              style={{ background: C.yellow, color: C.primaryDark }}
            >
              הירשם בחינם
            </Button>
            <button
              onClick={() => setShowGuestSignup(false)}
              className="w-full text-xs py-1 font-medium"
              style={{ color: C.gray300 }}
            >
              חזרה
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

//  Main export 
export default function Documents() {
  const { isGuest } = useAuth();
  const urlParams = new URLSearchParams(window.location.search);
  const vehicleIdParam = urlParams.get('vehicle_id');

  if (isGuest) return <GuestDocuments vehicleIdParam={vehicleIdParam} />;
  return <AuthDocuments vehicleIdParam={vehicleIdParam} />;
}

//  Auth Documents
function AuthDocuments({ vehicleIdParam }) {
  // accountId comes from the active workspace (WorkspaceContext) so the
  // documents list reflects the workspace the user is currently in and
  // re-scopes when they switch. Pre-fix the page did its own member
  // lookup pinned to the first membership and leaked personal docs into
  // business view.
  const { role, accountId } = useAccountRole();
  // Drivers in a business workspace must only see documents that
  // belong to vehicles they're actively assigned to. Without this
  // scoping the page leaks every document a manager uploaded for the
  // whole fleet — privacy + clutter problem.
  const { isBusiness, isDriver, canManageRoutes } = useWorkspaceRole();
  const restrictToDriverAssignments = isBusiness && isDriver && !canManageRoutes;
  const [userId, setUserId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showScanWizard, setShowScanWizard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [openingDocId, setOpeningDocId] = useState(null);
  const [aiScanOn, setAiScanOn] = useState(false);
  const queryClient = useQueryClient();

  // Attaching a file to a row that has none. 124 documents in production
  // are in that state, and until now the only way out was to delete the
  // row and rebuild it, which would also have thrown away the expiry date
  // that still drives its reminder.
  //
  // The hook is built without a vehicleId because one instance serves the
  // whole list and each row belongs to a different vehicle. That lands the
  // file under `{accountId}/uploads`, which the Storage policy accepts and
  // every member of the account can read — the same path AddVehicle uses
  // for a photo picked before the vehicle row exists.
  const attachInputRef = useRef(null);
  const attachTargetRef = useRef(null);
  const [attachingId, setAttachingId] = useState(null);
  const { upload: attachUpload } = useFileUpload({ accountId, mode: 'doc' });

  // Same gate the page's own "הוסף מסמך" action uses. Without it a viewer
  // saw a paperclip, the upload SUCCEEDED (Storage RLS keys on account
  // membership, not on edit role), and only the row update was refused —
  // leaving an orphaned object in the bucket and a raw English PostgREST
  // string in front of a Hebrew user.
  const attachAllowed = canEdit(role);

  const handleAttachClick = (doc) => {
    // One input and one target ref for the whole list: a second attach
    // started mid-flight would retarget the ref and file the picked file
    // against the wrong card. `disabled` guards the SAME row, not a
    // different one, so the guard has to live here.
    if (attachingId) return;
    attachTargetRef.current = doc;
    attachInputRef.current?.click();
  };

  const handleAttachFile = async (e) => {
    const file = e.target.files?.[0];
    const doc = attachTargetRef.current;
    e.target.value = '';           // so picking the same file twice re-fires
    if (!file || !doc) return;

    // The offline refusal that `document.update` declares (offlineCapable:
    // false) can never fire on its own, because the upload runs first and
    // uploadToBucket is a raw Supabase call with no offline guard and no
    // withTimeout. Offline the user would sit on a spinner and then get a
    // raw English fetch error. Check here, where it is still cheap.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toastError('אין חיבור לאינטרנט. אפשר לצרף את הקובץ כשהחיבור יחזור.', { action: 'doc_attach_offline' });
      return;
    }

    setAttachingId(doc.id);
    try {
      const { fileUrl, storagePath } = await attachUpload(file);
      // Only the two file columns. Notably NOT account_id: the row already
      // belongs where it belongs, and the one RLS policy that does not
      // re-validate account_id on update is the editor-share one, so the
      // safest patch is the smallest.
      await dal.run('document.update', {
        id: doc.id,
        file_url: fileUrl,
        storage_path: storagePath,
      });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      toast.success('הקובץ צורף');
    } catch (err) {
      toastError(err?.message || 'לא הצלחנו לצרף את הקובץ', { action: 'doc_attach_failed', err });
    } finally {
      setAttachingId(null);
      attachTargetRef.current = null;
    }
  };

  useEffect(() => {
    async function init() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
    }
    init();
    isAiScanEnabled().then(v => setAiScanOn(!!v));
  }, []);

  // Driver assignments — used to scope both the documents query and
  // the vehicles dropdown so drivers only see what's theirs.
  const { data: driverAssignedVehicleIds = null } = useQuery({
    queryKey: ['driver-assigned-vehicle-ids', accountId, userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('driver_assignments')
        .select('vehicle_id')
        .eq('account_id', accountId)
        .eq('driver_user_id', userId)
        .eq('status', 'active');
      if (error) return [];
      return (data || []).map(a => a.vehicle_id);
    },
    enabled: !!accountId && !!userId && restrictToDriverAssignments,
    staleTime: 60 * 1000,
  });

  const { data: documents = [], isLoading, isError, refetch } = useQuery({
    queryKey: documentsListKey({ accountId, vehicleId: vehicleIdParam, restrictToDriverAssignments, driverAssignedVehicleIds }),
    queryFn: async () => {
      try {
        const filter = { account_id: accountId };
        if (vehicleIdParam) filter.vehicle_id = vehicleIdParam;
        const all = await db.documents.filter(filter, {
          order: { column: 'created_at', ascending: false },
          limit: 200,
        });
        // Driver scoping happens client-side because Supabase's filter
        // helper takes equality only. The result set is already
        // capped at 200 so the post-filter is cheap.
        if (restrictToDriverAssignments) {
          const allowed = new Set(driverAssignedVehicleIds || []);
          return all.filter(d => d.vehicle_id && allowed.has(d.vehicle_id));
        }
        return all;
      } catch (err) {
        // C2: propagate so isError fires and the page shows a retry banner —
        // returning [] here turned a load failure into a misleading "no
        // documents" empty state. (An empty result set is not an error.)
        throw err;
      }
    },
    retry: 1,
    // For drivers we wait for assignments to resolve so the first
    // render isn't a flash of unfiltered manager-style data.
    enabled: !!accountId && (!restrictToDriverAssignments || driverAssignedVehicleIds !== null),
  });

  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles-list', accountId, restrictToDriverAssignments, driverAssignedVehicleIds?.join(',')],
    queryFn: async () => {
      const all = await db.vehicles.filter({ account_id: accountId }, { light: true });
      if (restrictToDriverAssignments) {
        const allowed = new Set(driverAssignedVehicleIds || []);
        return (all || []).filter(v => allowed.has(v.id));
      }
      return all;
    },
    enabled: !!accountId && (!restrictToDriverAssignments || driverAssignedVehicleIds !== null),
  });

  const handleSave = async (form) => {
    setSaving(true);
    try {
      // Re-verify that the current user is actually בעלים/מנהל on the account
      // we're about to write into. the documents RLS policy rejects inserts
      // from שותף (viewers) with a cryptic "row-level security policy"
      // message. Catch it here so the user sees a clear Hebrew explanation
      // instead of the raw Postgres error.
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error('לא מחובר');
      const liveMembers = await db.account_members.filter({ user_id: authUser.id, status: MEMBER_STATUS.ACTIVE });
      const myMember = liveMembers.find(m => m.account_id === accountId);
      if (!myMember) {
        throw new Error('החשבון שלך לא משויך לקבוצה. נסה להתנתק ולהתחבר שוב.');
      }
      if (!['בעלים', 'מנהל'].includes(myMember.role)) {
        throw new Error('רק בעלים או מנהל יכולים להוסיף מסמכים. פנה לבעל החשבון לעלות בהרשאה.');
      }

      // Diagnostic log. helps narrow down RLS rejections. Stripped at build
      // time by Vite since we don't ship to production with NODE_ENV=dev.
      console.info('[Documents.save] authUser=%s accountId=%s role=%s status=%s',
        authUser.id, accountId, myMember.role, myMember.status);

      // Only keep known DB columns. The form field is `description`, which
      // matches the DB column 1:1 — no remapping needed.
      // (Historical note: an earlier version mapped `description` → `notes`
      // on the assumption the DB column was named `notes`. That column does
      // NOT exist in this schema; PostgREST rejected every save where the
      // user populated the description field. Removed during Sprint A.B-1
      // smoke testing — caught by an end-to-end insert that wrote to `notes`
      // and got back: "Could not find the 'notes' column of 'documents'".)
      // Sprint A.B: `storage_path` is now persisted alongside `file_url` so
      // the document viewer can refresh expired signed URLs without losing
      // track of the underlying Storage object.
      const DOC_COLUMNS = ['document_type','title','issue_date','expiry_date','vehicle_id','file_url','storage_path','description'];
      const data = { account_id: accountId };
      DOC_COLUMNS.forEach(k => {
        if (form[k] !== undefined && form[k] !== null && form[k] !== '') data[k] = form[k];
      });
      // Multi-file attachments — only persist when there are any,
      // otherwise leave the columns at their JSONB default ('[]'::
      // jsonb). Storing the arrays even when empty is harmless but
      // we keep the payload tight.
      if (Array.isArray(form.extra_file_urls) && form.extra_file_urls.length > 0) {
        data.extra_file_urls     = form.extra_file_urls;
        data.extra_storage_paths = form.extra_storage_paths || [];
      }

      const created = await dal.run('document.create', data);
      if (!created) throw new Error('שמירה נכשלה');
      if (userId) await trackUserAction(userId);
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.refetchQueries({ queryKey: ['documents', accountId, vehicleIdParam] });
      // Notify shared parties — fire-and-forget. The RPC short-circuits
      // for unshared vehicles. Vehicle id resolution: the form may set
      // its own `vehicle_id` (when adding from Documents page filter),
      // otherwise fall back to the URL param.
      try {
        const targetVehicleId = data?.vehicle_id || vehicleIdParam;
        if (targetVehicleId) {
          const { notifyVehicleChange } = await import('@/lib/notifyVehicleChange');
          const summary = data?.title
            ? `נוסף מסמך: ${data.document_type || 'מסמך'} — ${data.title}`
            : `נוסף מסמך: ${data?.document_type || 'מסמך'}`;
          notifyVehicleChange(targetVehicleId, 'document_added', summary);
        }
      } catch { /* never block the save toast */ }
      setShowAdd(false);
      hapticFeedback('medium');
      toast.success('מסמך נוסף בהצלחה');
    } catch (err) {
      console.error('Document save error:', err);
      hapticFeedback('heavy');
      const msg = err?.message || 'שגיאה לא ידועה';
      toastError('שגיאה בשמירת המסמך: ' + msg, { action: 'doc_save', err });
      reportUserError('save_document', err);
    } finally {
      setSaving(false);
    }
  };

  // Resolve the most-current URL for a document. Sprint A.B rows have a
  // storage_path → we sign a fresh URL each time we open them (the
  // persisted file_url is good for 7 days but we don't want to depend
  // on that). Legacy rows have file_url only (typically a base64 data:
  // URL whitelisted by openFileUrlSafely), so they pass through unchanged.
  const resolveDocUrl = async (doc) => {
    if (doc?.storage_path) {
      try {
        return await getSignedUrl(doc.storage_path);
      } catch (err) {
        console.warn('signed URL refresh failed, falling back to file_url', err);
        return doc.file_url || null;
      }
    }
    return doc?.file_url || null;
  };

  const handleOpenDocument = async (doc) => {
    // Reserve the tab NOW, while the click's user activation is still valid.
    // resolveDocUrl() below awaits a signed-URL round-trip, after which a
    // fresh window.open() gets swallowed by the popup blocker (Safari
    // especially) — that was the "לא ניתן לפתוח את הקובץ" report.
    const tab = reserveFileTab();
    let handedOff = false;
    setOpeningDocId(doc.id);
    try {
      const url = await resolveDocUrl(doc);
      if (!url) {
        toastError('הקובץ לא זמין', { action: 'doc_open_unavailable' });
        return;
      }
      handedOff = true;
      // openFileUrlSafely is now async — on Capacitor native it goes
      // through @capacitor/browser (SafariViewController on iOS, Custom
      // Tabs on Android), which is the only way to open external URLs
      // from WKWebView. Plain `window.open()` returns null silently on
      // iOS and surfaced as the "כתובת לא מאובטחת" toast.
      const opened = await openFileUrlSafely(url, tab, doc.title);
      if (!opened) toastError('לא ניתן לפתוח את הקובץ', { action: 'doc_open_failed' });
    } finally {
      // Never leave a blank reserved tab behind (no URL, or a throw above).
      // Once handed off, openFileUrlSafely owns it.
      if (!handedOff) { try { tab?.close(); } catch { /* noop */ } }
      setOpeningDocId(null);
    }
  };

  // Same URL resolution used by the download button. Returned to DocCard
  // via a callback so the card itself doesn't need to import getSignedUrl.
  //
  // The DOM `<a download>` trick works on the web but iOS WKWebView
  // ignores the `download` attribute for external URLs — it opens the
  // file inline (or fails) instead of triggering a save dialog. For
  // native we route through @capacitor/browser, which opens the file
  // in SafariViewController / Custom Tabs where the user gets the
  // OS-native share sheet (Save to Files, Save Image, …). On web we
  // keep the existing anchor-click flow so desktop browsers preserve
  // their familiar download UX.
  const handleDownloadDocument = async (doc) => {
    const url = await resolveDocUrl(doc);
    if (!url) {
      toastError('הקובץ לא זמין להורדה', { action: 'doc_download_unavailable' });
      return;
    }
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        // A legacy document is a base64 data: URI, and Browser.open cannot
        // open one — SafariViewController and Custom Tabs both take a URL the
        // OS can fetch, which a data: URI is not. Route those through the same
        // file-delivery path the open button now uses; only http(s) URLs go to
        // the browser plugin.
        if (typeof url === 'string' && url.startsWith('data:')) {
          const { openFileUrlSafely } = await import('@/lib/securityUtils');
          await openFileUrlSafely(url, null, doc.title);
          return;
        }
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url, windowName: '_blank' });
        return;
      }
    } catch (err) {
      // Native plugin missing or failed — fall through to the web path.
      console.warn('[documents] native browser open failed:', err);
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.title || 'document';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Remove the files a just-deleted document pointed at.
  //
  // Fire-and-forget by design, and it runs only AFTER the row is gone. Both
  // halves matter: deleting the files first would, if the row delete then
  // failed, leave a document the user can still see and open but whose files
  // 404, trading a leak the user never notices for corruption they do. And
  // never awaiting or throwing means a Storage hiccup cannot turn a delete
  // that genuinely succeeded into an error the user is told to retry, which
  // is the same posture as the receipt cleanup in Expenses.jsx.
  const sweepDocFiles = (id, paths) => {
    if (paths.length === 0) return;
    Promise.allSettled(paths.map(p => deleteFile(p)))
      .then(results => {
        // allSettled preserves input order, so the index still identifies
        // which path each result belongs to.
        const failed = results
          .map((r, i) => ({ reason: r.reason, path: paths[i], ok: r.status === 'fulfilled' }))
          .filter(r => !r.ok);
        if (failed.length === 0) return;
        // Nothing to tell the user: the delete they asked for did happen, and
        // a leftover file is not something they can act on. It is still a real
        // cost that has to reach whoever maintains the bucket, so it is
        // reported with visible:false. reportUserError would file it under
        // "שגיאות שמשתמשים ראו", where it would be a false positive.
        reportError('storage_orphan', failed[0].reason, {
          action: 'doc_delete_file_cleanup',
          severity: 'warning',
          visible: false,
          documentId: id,
          attempted: paths.length,
          // The keys, not just a count: a report saying "one file leaked"
          // cannot be acted on, and these objects are now referenced by no
          // row, so this log is the only remaining record of where they are.
          orphanedPaths: failed.map(r => r.path),
        });
      })
      .catch(() => {});
  };

  const handleDelete = async (id) => {
    // Read the paths BEFORE the delete: invalidateQueries drops the row from
    // the cache, and the row is the only client-side record of which bucket
    // keys belong to this document.
    const paths = documentStoragePaths(documents.find(d => d.id === id));
    try {
      await dal.run('document.delete', { id });
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      toast.success('הפריט נמחק בהצלחה');
      // Without this the row goes and the file stays in the bucket forever:
      // unreachable, listed by no query, and still paid for. Covers the extras
      // of a multi-file document too, not just the primary.
      sweepDocFiles(id, paths);
    } catch (err) {
      console.error('Document delete error:', err);
      toastError('שגיאה במחיקת המסמך', { action: 'doc_delete', err });
      reportUserError('delete_document', err);
    }
  };

  if (!accountId || isLoading) {
    return (
      <div dir="rtl">
        <PageHeader title="מסמכים" subtitle="טוען מסמכים..." />
        <div className="px-3">
          <ListSkeleton count={5} variant="document" />
        </div>
      </div>
    );
  }

  // C2: a load failure must show a retry banner, not a misleading empty state.
  if (isError) {
    return (
      <div dir="rtl">
        <PageHeader title="מסמכים" />
        <div className="px-3 pt-3">
          <SystemErrorBanner message="טעינת המסמכים נכשלה. בדוק את החיבור ונסה שוב." onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="מסמכים"
        backPage={vehicleIdParam ? `VehicleDetail?id=${vehicleIdParam}` : undefined}
        actions={canEdit(role) && (
          <Button onClick={() => setShowAdd(true)} className="gap-2 text-xs sm:text-sm rounded-2xl font-bold" style={{ background: C.yellow, color: C.primaryDark }}>
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{aiScanOn ? 'סרוק / העלה מסמך' : 'העלה מסמך'}</span>
            <span className="sm:hidden">העלה</span>
          </Button>
        )}
      />

      <VehicleScanWizard
        open={showScanWizard}
        onClose={() => setShowScanWizard(false)}
        vehicles={vehicles}
        accountId={accountId}
        onNewVehicleData={() => {}}
        onUpdateVehicle={() => { queryClient.invalidateQueries({ queryKey: ['documents'] }); setShowScanWizard(false); }}
      />

      {documents.length === 0 ? (
        <EmptyState icon={FileText} title="אין מסמכים" description="העלה מסמכים כמו רישיון רכב, ביטוח ועוד" />
      ) : vehicleIdParam ? (
        <GroupedDocList
          docs={documents}
          vehicles={vehicles}
          onOpen={handleOpenDocument}
          onDownload={handleDownloadDocument}
          onDelete={id => setDeleteTarget(id)}
          openingId={openingDocId}
          onAttach={attachAllowed ? handleAttachClick : undefined}
          attachingId={attachingId}
        />
      ) : (
        <VehicleGroupedDocList
          docs={documents}
          vehicles={vehicles}
          onOpen={handleOpenDocument}
          onDownload={handleDownloadDocument}
          onDelete={id => setDeleteTarget(id)}
          openingId={openingDocId}
          onAttach={attachAllowed ? handleAttachClick : undefined}
          attachingId={attachingId}
        />
      )}

      {/* One input for the whole list; the row is remembered in a ref.
          DOC_OR_IMAGE_ACCEPT keeps PDFs first, which is load-bearing on
          Android: a media type first opens the photo picker and a PDF
          cannot be chosen at all. */}
      <input
        ref={attachInputRef}
        type="file"
        accept={DOC_OR_IMAGE_ACCEPT}
        className="hidden"
        onChange={handleAttachFile}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onConfirm={() => { handleDelete(deleteTarget); setDeleteTarget(null); }}
        onCancel={() => setDeleteTarget(null)}
      />

      <DocUploadDialog
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onSave={handleSave}
        vehicleIdParam={vehicleIdParam}
        vehicles={vehicles}
        saving={saving}
        accountId={accountId}
        userId={userId}
      />
    </div>
  );
}
