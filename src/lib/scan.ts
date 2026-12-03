/* eslint-disable @typescript-eslint/no-explicit-any */
/* Shared scan pipeline: OCR call, PDF rendering, sanitizing and saving contacts.
   Used by the Scanner page and the background Queue. */
import { supabase } from '@/integrations/supabase/client';
import * as pdfjsLib from 'pdfjs-dist';
// @ts-expect-error Vite worker import provides a Worker constructor
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&module';

export interface ContactData {
  full_name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  address_line: string;
  city: string;
  state_region: string;
  postal_code: string;
  country: string;
  notes: string;
  source_user: string;
  card_type: string;
  // Organization fields
  event_name?: string;
  school_name?: string;
  event_date?: string;
  batch_id?: string;
  // Prospect card specific fields
  gender?: string;
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  preferred_first_name?: string;
  date_of_birth?: string;
  email_confirmation?: string;
  country_of_citizenship?: string;
  current_school?: string;
  year_entering_university?: string;
  entry_status?: string;
}

// Max concurrent OCR requests. Higher = faster batches, but risks edge-function
// rate limits and higher memory on the client (each PDF page is a large PNG).
// Lower = slower but more reliable. 2 is a safe default for mixed batches.
export const MAX_CONCURRENT_OCR = 5;

// Timeout for a single OCR call. Edge function + model can be slow on cold start,
// but anything beyond this is almost certainly hung.
export const OCR_TIMEOUT_MS = 60_000;

// Field length caps applied before insert to protect DB and avoid pathological
// model output. Notes can be longer-form; everything else is short-form.
export const MAX_NOTES_LENGTH = 500;
export const MAX_FIELD_LENGTH = 200;

// Optional fields that should be stored as NULL (not empty string) when blank.
// `event_date` and `date_of_birth` are DATE-ish — empty string will error on insert.
export const OPTIONAL_FIELDS: Array<keyof ContactData> = [
  'event_name', 'school_name', 'event_date', 'batch_id',
  'gender', 'first_name', 'middle_name', 'last_name', 'preferred_first_name',
  'date_of_birth', 'email_confirmation', 'country_of_citizenship',
  'current_school', 'year_entering_university', 'entry_status',
];

// Supabase/Postgres errors carry more detail than .message alone.
// Surface code / details / hint so we can tell the user *why* a save failed.
export const describeDbError = (err: any): string => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  const parts: string[] = [];
  if (err.message) parts.push(err.message);
  if (err.details) parts.push(err.details);
  if (err.hint) parts.push(`Hint: ${err.hint}`);
  if (err.code) parts.push(`[${err.code}]`);
  return parts.length ? parts.join(' — ') : (err.toString?.() ?? 'Unknown error');
};

export const normalizeEmail = (email: unknown): string => {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
};

// Columns in the `contacts` table that are typed DATE in Postgres. Anything
// that doesn't parse to ISO yyyy-mm-dd gets set to null — otherwise the whole
// INSERT fails with 22P02 ("invalid input syntax for type date").
export const DATE_FIELDS: Array<keyof ContactData> = ['date_of_birth', 'event_date'];

export const toIsoDateOrNull = (raw: unknown): string | null => {
  if (raw == null) return null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  // Already ISO yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Try native Date parsing for common formats (mm/dd/yyyy, "Dec 1 2000", etc.)
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    // Reject absurd years (common when model returns "20" or "2 0 2 6")
    if (yyyy >= 1900 && yyyy <= 2100) return `${yyyy}-${mm}-${dd}`;
  }
  console.warn('[toIsoDateOrNull] could not parse date, setting null:', raw);
  return null;
};

// Sanitize parsed OCR output: trim, cap length, coerce non-strings, empty -> null
// for optional fields (including event_date so DATE insert doesn't choke).
export const sanitizeParsed = (parsed: any): ContactData => {
  const out: any = {};
  for (const [key, val] of Object.entries(parsed || {})) {
    if (val === null || val === undefined) {
      out[key] = null;
      continue;
    }
    if (typeof val !== 'string') {
      // Coerce numbers/booleans to string so a model returning e.g.
      // year_entering_university: 2026 doesn't vanish on save.
      if (typeof val === 'number' || typeof val === 'boolean') {
        const asStr = String(val).trim();
        const cap = key === 'notes' ? MAX_NOTES_LENGTH : MAX_FIELD_LENGTH;
        out[key] = asStr.slice(0, cap);
        continue;
      }
      console.warn(`[sanitizeParsed] dropped non-coercible value for "${key}":`, val);
      continue;
    }
    const cap = key === 'notes' ? MAX_NOTES_LENGTH : MAX_FIELD_LENGTH;
    const trimmed = val.trim().slice(0, cap);
    if (trimmed === '' && (OPTIONAL_FIELDS as string[]).includes(key)) {
      out[key] = null;
    } else {
      out[key] = trimmed;
    }
  }
  if (typeof out.email === 'string') {
    out.email = normalizeEmail(out.email);
  }
  if (typeof out.email_confirmation === 'string') {
    out.email_confirmation = normalizeEmail(out.email_confirmation);
  }
  // Coerce DATE fields to ISO or null so Postgres doesn't 22P02 on insert.
  for (const key of DATE_FIELDS) {
    if (key in out) {
      out[key] = toIsoDateOrNull(out[key]);
    }
  }
  return out as ContactData;
};


/* ---------- PDF -> page images ---------- */

let workerReady = false;
const ensurePdfWorker = () => {
  if (workerReady) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (pdfjsLib.GlobalWorkerOptions as any).workerPort = new pdfjsWorker();
  workerReady = true;
};

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export async function pdfToImages(file: File, scale = 2): Promise<File[]> {
  ensurePdfWorker();
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const base = file.name.replace(/\.pdf$/i, '');
  const out: File[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error(`Could not render page ${n}`);
    out.push(new File([blob], `${base}-page-${n}.jpg`, { type: 'image/jpeg' }));
    canvas.width = canvas.height = 0;
  }
  return out;
}

/* ---------- OCR ---------- */

export type OcrOptions = {
  cardType: string;
  eventName?: string;
  schoolName?: string;
  eventDate?: string;
  batchId?: string;
  sourceUser?: string;
};

// Pull the real reason out of a FunctionsHttpError (its body has { error, code }).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function functionErrorMessage(error: any, data?: any): Promise<string> {
  if (data && typeof data === 'object' && data.error) return `${data.error}${data.code ? ` (${data.code})` : ''}`;
  const res: Response | undefined = error?.context;
  if (res && typeof res.clone === 'function') {
    try {
      const body = await res.clone().json();
      if (body?.error) return `${body.error}${body.code ? ` (${body.code})` : ''}`;
    } catch { /* not JSON */ }
  }
  return error?.message || 'OCR extraction failed';
}

export async function ocrImage(file: File, opts: OcrOptions): Promise<ContactData> {
  const fd = new FormData();
  fd.append('image', file);
  fd.append('source_user', opts.sourceUser || '');
  fd.append('card_type', opts.cardType);
  fd.append('event_name', opts.eventName || '');
  fd.append('school_name', opts.schoolName || '');
  fd.append('event_date', opts.eventDate || '');
  fd.append('batch_id', opts.batchId || '');

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error(`Timed out after ${OCR_TIMEOUT_MS / 1000}s`)), OCR_TIMEOUT_MS);
  });
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = (await Promise.race([supabase.functions.invoke('ocr-extract', { body: fd }), timeout])) as any;
    if (error) throw new Error(await functionErrorMessage(error, data));
    if (!data) throw new Error('No data returned');
    if (data.error) throw new Error(await functionErrorMessage(null, data));
    if (!data.parsed) throw new Error('Nothing readable on this page');
    return { ...sanitizeParsed(data.parsed), source_user: opts.sourceUser || '' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ---------- Save with duplicate skipping ---------- */

export type SaveResult = { saved: number; skipped: number; failures: string[] };

export async function saveContacts(contacts: ContactData[], userId: string, programId: string | null): Promise<SaveResult> {
  const normalized = contacts.map((c) => ({ ...c, email: normalizeEmail(c.email) }));
  const emails = Array.from(new Set(normalized.map((c) => c.email).filter(Boolean)));
  let existing = new Set<string>();
  if (emails.length) {
    const { data, error } = await supabase.from('contacts').select('email').eq('user_id', userId).in('email', emails);
    if (error) throw error;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    existing = new Set((data || []).map((r: any) => normalizeEmail(r.email)).filter(Boolean));
  }
  const seen = new Set<string>();
  const toInsert: ContactData[] = [];
  let skipped = 0;
  for (const c of normalized) {
    if (c.email && (existing.has(c.email) || seen.has(c.email))) { skipped++; continue; }
    if (c.email) seen.add(c.email);
    toInsert.push(c);
  }
  const results = await Promise.allSettled(
    toInsert.map((c) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const payload: any = { user_id: userId, program_id: programId, ...c, raw_ocr_text: '' };
      for (const k of DATE_FIELDS) if (k in payload) payload[k] = toIsoDateOrNull(payload[k]);
      for (const k of OPTIONAL_FIELDS) if (payload[k] === '' || payload[k] == null) delete payload[k];
      return supabase.from('contacts').insert(payload);
    })
  );
  const failures: string[] = [];
  let saved = 0;
  results.forEach((r, i) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const err = r.status === 'fulfilled' ? (r.value as any).error : r.reason;
    if (!err) saved++;
    else failures.push(`${toInsert[i].full_name || toInsert[i].email || `Row ${i + 1}`}: ${describeDbError(err)}`);
  });
  return { saved, skipped, failures };
}
