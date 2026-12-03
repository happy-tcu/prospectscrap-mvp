import React, { useState, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format } from 'date-fns';
import { CalendarIcon } from '@/lib/icons';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useProgram } from '@/contexts/ProgramContext';
import { supabase } from '@/integrations/supabase/client';
import BatchProgressComponent from '@/components/BatchProgress';
import BatchReviewGrid from '@/components/BatchReviewGrid';
import { Camera, Upload, Scan, Save, User, Building, Mail, Phone, MapPin, FileText, Loader2, Globe, CreditCard, GraduationCap, Edit, ChevronDown, ChevronRight, ImageIcon, QrCode } from '@/lib/icons';
import LiveCameraScanner from '@/components/LiveCameraScanner';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { Checkbox } from '@/components/ui/checkbox';
import * as pdfjsLib from 'pdfjs-dist';
// Use Vite worker import to bundle PDF.js worker (avoids CDN issues)
// @ts-expect-error Vite worker import provides a Worker constructor
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&module';

interface ContactData {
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
const MAX_CONCURRENT_OCR = 5;

// Timeout for a single OCR call. Edge function + model can be slow on cold start,
// but anything beyond this is almost certainly hung.
const OCR_TIMEOUT_MS = 60_000;

// Field length caps applied before insert to protect DB and avoid pathological
// model output. Notes can be longer-form; everything else is short-form.
const MAX_NOTES_LENGTH = 500;
const MAX_FIELD_LENGTH = 200;

// Optional fields that should be stored as NULL (not empty string) when blank.
// `event_date` and `date_of_birth` are DATE-ish — empty string will error on insert.
const OPTIONAL_FIELDS: Array<keyof ContactData> = [
  'event_name', 'school_name', 'event_date', 'batch_id',
  'gender', 'first_name', 'middle_name', 'last_name', 'preferred_first_name',
  'date_of_birth', 'email_confirmation', 'country_of_citizenship',
  'current_school', 'year_entering_university', 'entry_status',
];

// Supabase/Postgres errors carry more detail than .message alone.
// Surface code / details / hint so we can tell the user *why* a save failed.
const describeDbError = (err: any): string => {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  const parts: string[] = [];
  if (err.message) parts.push(err.message);
  if (err.details) parts.push(err.details);
  if (err.hint) parts.push(`Hint: ${err.hint}`);
  if (err.code) parts.push(`[${err.code}]`);
  return parts.length ? parts.join(' — ') : (err.toString?.() ?? 'Unknown error');
};

const normalizeEmail = (email: unknown): string => {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
};

// Columns in the `contacts` table that are typed DATE in Postgres. Anything
// that doesn't parse to ISO yyyy-mm-dd gets set to null — otherwise the whole
// INSERT fails with 22P02 ("invalid input syntax for type date").
const DATE_FIELDS: Array<keyof ContactData> = ['date_of_birth', 'event_date'];

const toIsoDateOrNull = (raw: unknown): string | null => {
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
const sanitizeParsed = (parsed: any): ContactData => {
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

const BusinessCardScanner = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [rawText, setRawText] = useState('');
  const [contactData, setContactData] = useState<ContactData>({
    full_name: '',
    title: '',
    company: '',
    email: '',
    phone: '',
    address_line: '',
    city: '',
    state_region: '',
    postal_code: '',
      country: '',
      notes: '',
      source_user: '',
      card_type: 'business_card'
    });
  const [step, setStep] = useState<'upload' | 'review' | 'saved'>('upload');
  const [detectedLanguage, setDetectedLanguage] = useState<string>('');
  const [translationsMade, setTranslationsMade] = useState<boolean>(false);
  const [cardType, setCardType] = useState<'auto' | 'business_card' | 'prospect_card'>('auto');

  const [showDuplicateDialog, setShowDuplicateDialog] = useState(false);
  const [duplicateContact, setDuplicateContact] = useState<any>(null);
  
  // New batch processing and organization state
  const [batchData, setBatchData] = useState<ContactData[]>([]);
  const [isPdfBatch, setIsPdfBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ 
    total: 0, 
    processed: 0, 
    successful: 0, 
    failed: 0, 
    currentFile: '' 
  });
  const [eventName, setEventName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [batchId] = useState(() => crypto.randomUUID());
  const [failedFiles, setFailedFiles] = useState<Array<{ fileName: string; error: string }>>([]);
  const [editingBatchIndex, setEditingBatchIndex] = useState<number | null>(null);
  const [tempEditData, setTempEditData] = useState<ContactData | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const { currentProgramId } = useProgram();

  // Drag state for the unified drop zone
  const [isDragActive, setIsDragActive] = useState(false);
  const dragCounterRef = useRef(0);

  // Live camera scanner modal (captures a frame → runs OCR)
  const [liveCamOpen, setLiveCamOpen] = useState(false);

  // Object URLs keyed by batch index so the review screen can show the
  // original image next to extracted fields. We revoke them on unmount
  // or when a new batch starts, to avoid leaking blob: URLs.
  const [batchImageUrls, setBatchImageUrls] = useState<Record<number, string>>({});
  const [rawTextOpen, setRawTextOpen] = useState(false);

  // Detect md: breakpoint once on mount so we can default the tag accordion
  // open on desktop and closed on mobile. We don't react to resize — this is
  // just an initial-render default that users can then toggle themselves.
  const [isMdUp] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });

  // Also save the raw (English) OCR text into notes_en when the card was
  // translated from another language. Default on so translated batches
  // retain the original source for audit.
  const [saveOriginalText, setSaveOriginalText] = useState<boolean>(true);

  // Revoke all tracked URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(batchImageUrls).forEach((u) => {
        try { URL.revokeObjectURL(u); } catch { /* noop */ }
      });
      if (previewUrl && previewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(previewUrl); } catch { /* noop */ }
      }
    };
    // Intentionally empty deps — we only want cleanup on unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetBatchImageUrls = (next: Record<number, string> = {}) => {
    setBatchImageUrls((prev) => {
      Object.values(prev).forEach((u) => {
        try { URL.revokeObjectURL(u); } catch { /* noop */ }
      });
      return next;
    });
  };

  // Configure PDF.js worker - bundled worker (no CDN)
  // @ts-ignore Worker constructor from Vite import
  pdfjsLib.GlobalWorkerOptions.workerPort = new pdfjsWorker();

  const convertPdfToImages = async (file: File): Promise<File[]> => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const images: File[] = [];

    // Strip .pdf extension from the original filename for the per-page name
    const baseName = file.name.replace(/\.pdf$/i, '');

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Failed to get 2D canvas context for PDF rendering');
      }
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      await page.render({
        canvasContext: context,
        viewport: viewport,
        canvas: canvas,
      } as any).promise;

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/png');
      });

      if (!blob) {
        throw new Error(`Failed to encode PDF page ${pageNum} to PNG`);
      }

      const imageFile = new File(
        [blob],
        `${baseName}-page-${pageNum}.png`,
        { type: 'image/png' }
      );
      images.push(imageFile);
    }

    return images;
  };

  const processFilesInParallel = async (files: File[], maxConcurrent: number = MAX_CONCURRENT_OCR) => {
    const processedContacts: ContactData[] = [];
    const failedFiles: Array<{ fileName: string; error: string }> = [];
    let processedCount = 0;

    // Process files in batches of maxConcurrent
    for (let i = 0; i < files.length; i += maxConcurrent) {
      const batch = Array.from(files).slice(i, i + maxConcurrent);
      
      const batchPromises = batch.map(async (file) => {
        setBatchProgress(prev => ({ ...prev, currentFile: file.name }));
        
        try {
          if (file.type === 'application/pdf') {
            // Convert PDF to images and process each page
            const images = await convertPdfToImages(file);
            const pdfResults: ContactData[] = [];
            
            for (const imageFile of images) {
              try {
                const result = await extractWithOCR(imageFile);
                if (result.parsed) {
                  pdfResults.push({ ...sanitizeParsed(result.parsed), source_user: user?.email || '' });
                }
              } catch (error) {
                console.error(`Error processing PDF page:`, error);
                failedFiles.push({
                  fileName: `${file.name} (page)`,
                  error: error instanceof Error ? error.message : 'Unknown error'
                });
              }
            }
            return pdfResults;
          } else {
            // Process image file
            const result = await extractWithOCR(file);
            if (result.parsed) {
              return [{ ...sanitizeParsed(result.parsed), source_user: user?.email || '' }];
            }
            return [];
          }
        } catch (error) {
          console.error(`Error processing file ${file.name}:`, error);
          failedFiles.push({
            fileName: file.name,
            error: error instanceof Error ? error.message : 'Unknown error'
          });
          return [];
        }
      });

      // Wait for current batch to complete
      const batchResults = await Promise.allSettled(batchPromises);
      
      batchResults.forEach((result, index) => {
        processedCount++;
        setBatchProgress(prev => ({
          ...prev,
          processed: processedCount,
          successful: prev.successful + (result.status === 'fulfilled' ? result.value.length : 0),
          failed: prev.failed + (result.status === 'rejected' ? 1 : 0),
          currentFile: ''
        }));

        if (result.status === 'fulfilled') {
          processedContacts.push(...result.value);
        }
      });
    }

    return { processedContacts, failedFiles };
  };

  const processIncomingFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;

    // Build image URL map keyed by batch index. For PDFs we can't easily map
    // per-page back to the original batch index after convertPdfToImages
    // runs inside processFilesInParallel, so in the mixed-batch case we key
    // by the file index — single-PDF path below is handled separately.
    const urlMap: Record<number, string> = {};
    files.forEach((f, idx) => {
      if (f.type.startsWith('image/')) {
        urlMap[idx] = URL.createObjectURL(f);
      }
    });

    // Handle multiple files
    if (files.length > 1) {
      setIsProcessing(true);
      setBatchData([]);
      setIsPdfBatch(false);
      setFailedFiles([]);
      resetBatchImageUrls(urlMap);
      setBatchProgress({
        total: files.length,
        processed: 0,
        successful: 0,
        failed: 0,
        currentFile: ''
      });

      toast({
        title: "Processing Multiple Files",
        description: `Processing ${files.length} files in parallel...`,
      });

      try {
        const { processedContacts, failedFiles: failed } = await processFilesInParallel(Array.from(files));

        setBatchData(processedContacts);
        setFailedFiles(failed);
        setStep('review');
        
        toast({
          title: "Batch Processing Complete",
          description: `Successfully processed ${processedContacts.length} contacts. ${failed.length} files failed.`,
          variant: failed.length > 0 ? "destructive" : "default"
        });
      } catch (error) {
        console.error('Batch processing error:', error);
        toast({
          title: "Batch Processing Failed",
          description: "An error occurred during batch processing.",
          variant: "destructive"
        });
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    // Handle single file (existing logic)
    const file = files[0];
    if (file.type === 'application/pdf') {
      setIsProcessing(true);
      setFailedFiles([]);
      try {
        toast({
          title: "Processing PDF",
          description: "Converting PDF pages to images...",
        });

        const images = await convertPdfToImages(file);
        setBatchData([]);
        setIsPdfBatch(true);
        // Map each rendered PDF page image to an object URL keyed by page index
        const pdfUrlMap: Record<number, string> = {};
        images.forEach((img, i) => {
          pdfUrlMap[i] = URL.createObjectURL(img);
        });
        resetBatchImageUrls(pdfUrlMap);
        setBatchProgress({
          total: images.length,
          processed: 0,
          successful: 0,
          failed: 0,
          currentFile: ''
        });

        toast({
          title: "PDF Converted",
          description: `Processing ${images.length} pages in parallel...`,
        });

        // Process PDF pages in parallel
        const { processedContacts, failedFiles: failed } = await processFilesInParallel(images);
        
        setBatchData(processedContacts);
        setFailedFiles(failed);
        setStep('review');
        
        toast({
          title: "PDF Processing Complete",
          description: `Successfully processed ${processedContacts.length} of ${images.length} pages.`,
          variant: failed.length > 0 ? "destructive" : "default"
        });
      } catch (error) {
        console.error('Error processing PDF:', error);
        toast({
          title: "Error",
          description: "Failed to process PDF. Please try again or upload individual images.",
          variant: "destructive",
        });
      } finally {
        setIsProcessing(false);
      }
    } else {
      // Handle regular image files
      // Revoke previous preview blob to avoid leaks
      if (previewUrl && previewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(previewUrl); } catch { /* noop */ }
      }
      setSelectedFile(file);
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
      setStep('upload');
      setIsPdfBatch(false);
    }
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    await processIncomingFiles(Array.from(files));
    // Allow re-selecting the same file(s) next time
    if (event.target) event.target.value = '';
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragActive(false);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragActive(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length === 0) return;
    // Filter to supported types only
    const supported = dropped.filter((f) =>
      f.type.startsWith('image/') || f.type === 'application/pdf'
    );
    if (supported.length === 0) {
      toast({
        title: 'Unsupported file type',
        description: 'Please drop images (jpg/png/webp/heic) or PDFs.',
        variant: 'destructive',
      });
      return;
    }
    await processIncomingFiles(supported);
  };

  const handleOpenFileDialog = () => {
    if (pdfInputRef.current) pdfInputRef.current.click();
  };

  const handleCameraCapture = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleLiveCapture = async (file: File) => {
    setLiveCamOpen(false);
    await processIncomingFiles([file]);
  };

  // Decode a scanned barcode / QR into contact fields. Handles:
  //   - vCard (BEGIN:VCARD ... END:VCARD) — mapped to known fields
  //   - URL — stored in notes
  const handleFileUpload = () => {
    if (pdfInputRef.current) {
      pdfInputRef.current.click();
    }
  };

  const extractWithOCR = async (file: File): Promise<{
    raw_text?: string;
    parsed?: ContactData;
    detected_language?: string;
    translations_made?: boolean;
    card_type?: string;
    batch?: boolean;
    total_pages?: number;
    results?: any[];
  }> => {
    console.log('Starting OCR extraction for file:', file.name, 'size:', file.size);
    const formData = new FormData();
    formData.append('image', file);
    formData.append('source_user', user?.email || '');
    formData.append('card_type', cardType);
    formData.append('event_name', eventName);
    formData.append('school_name', schoolName);
    formData.append('event_date', eventDate);
    formData.append('batch_id', batchId);

    console.log('Calling ocr-extract function...');

    // 60s hard timeout — the edge function can genuinely take ~30s on cold
    // start, but beyond that it's hung and the user deserves a toast.
    const invokePromise = supabase.functions.invoke('ocr-extract', {
      body: formData,
    });
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`OCR request timed out after ${OCR_TIMEOUT_MS / 1000}s`));
      }, OCR_TIMEOUT_MS);
    });

    let result: any;
    try {
      result = await Promise.race([invokePromise, timeoutPromise]);
    } catch (err) {
      // Toast on timeout so the UI doesn't appear frozen
      const msg = err instanceof Error ? err.message : 'OCR call failed';
      if (/timed out/i.test(msg)) {
        toast({
          title: 'OCR timed out',
          description: `${file.name}: ${msg}`,
          variant: 'destructive',
        });
      }
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }

    const { data, error } = result as { data: any; error: any };

    console.log('OCR function response:', { data, error });

    if (error) {
      console.error('OCR Error details:', error);
      // Backend returns structured { error, code } — prefer that message
      const structured = (data && typeof data === 'object' && (data.error || data.code))
        ? `${data.error || 'OCR failed'}${data.code ? ` (${data.code})` : ''}`
        : null;
      const msg = structured || error.message || 'OCR extraction failed';
      throw new Error(msg);
    }

    if (!data) {
      console.error('No data returned from OCR function');
      throw new Error('No data returned from OCR extraction');
    }

    // Edge function may still return 200 with a structured error body
    if (data && typeof data === 'object' && data.error) {
      throw new Error(`${data.error}${data.code ? ` (${data.code})` : ''}`);
    }

    return data;
  };

  const handleExtractFields = async () => {
    if (!selectedFile || !user) return;
    
    setIsProcessing(true);
    const isPdf = selectedFile.type === 'application/pdf';
    setIsPdfBatch(isPdf);
    
    try {
      const result = await extractWithOCR(selectedFile);
      
      if (result.batch && result.results) {
        // Handle PDF batch processing
        const successfulResults = result.results.filter(r => r.success);
        setBatchData(successfulResults.map(r => ({ ...sanitizeParsed(r.parsed), source_user: user.email || '' })));
        setBatchProgress(prev => ({ ...prev, processed: successfulResults.length, successful: successfulResults.length, total: result.total_pages || 0 }));
        setStep('review');
        
        toast({
          title: "PDF processed",
          description: `Extracted ${successfulResults.length} cards from ${result.total_pages} pages`
        });
      } else if (result.parsed) {
        // Handle single image processing
        setRawText(result.raw_text || '');
        setContactData({ ...sanitizeParsed(result.parsed), source_user: user.email || '' });
        setDetectedLanguage(result.detected_language || 'English');
        setTranslationsMade(result.translations_made || false);
        setStep('review');
        
        const cardTypeText = result.parsed.card_type === 'prospect_card' ? 'prospect card' : 'business card';
        const toastMessage = result.translations_made 
          ? `${cardTypeText} extracted and translated from ${result.detected_language} to English`
          : `${cardTypeText} extracted successfully`;
        
        toast({
          title: "Extraction completed",
          description: toastMessage
        });
      }
    } catch (error) {
      console.error('OCR extraction error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      console.error('Error details:', errorMessage);
      toast({
        title: "Extraction failed",
        description: `Could not extract fields from the ${isPdf ? 'PDF' : 'card'}: ${errorMessage}`,
        variant: "destructive"
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleInputChange = (field: keyof ContactData, value: string) => {
    setContactData(prev => ({ ...prev, [field]: value }));
  };

  const handleSaveClick = () => {
    handleSave();
  };

  const handleSaveBatch = async () => {
    if (!user || batchData.length === 0) return;

    setIsSaving(true);
    try {
      // 1. Normalize emails on every batch entry
      const normalized = batchData.map((c) => ({
        ...c,
        email: normalizeEmail(c.email),
      }));

      // 2. Query existing contacts for this user matching any of the batch emails
      const batchEmails = Array.from(
        new Set(normalized.map((c) => c.email).filter((e) => e && e.length > 0))
      );

      let existingEmails = new Set<string>();
      if (batchEmails.length > 0) {
        const { data: existing, error: lookupError } = await supabase
          .from('contacts')
          .select('email')
          .eq('user_id', user.id)
          .in('email', batchEmails);

        if (lookupError) {
          throw lookupError;
        }
        existingEmails = new Set(
          (existing || [])
            .map((row: any) => normalizeEmail(row.email))
            .filter((e: string) => e.length > 0)
        );
      }

      // 3. Also dedupe within the batch itself (first occurrence wins)
      const seenInBatch = new Set<string>();
      const toInsert: ContactData[] = [];
      let skipped = 0;
      for (const contact of normalized) {
        const email = contact.email;
        if (email && (existingEmails.has(email) || seenInBatch.has(email))) {
          skipped++;
          continue;
        }
        if (email) seenInBatch.add(email);
        toInsert.push(contact);
      }

      if (skipped > 0) {
        toast({
          title: 'Duplicates skipped',
          description: `Skipped ${skipped} duplicate${skipped === 1 ? '' : 's'}.`,
        });
      }

      if (toInsert.length === 0) {
        toast({
          title: 'Nothing to save',
          description: 'All entries were duplicates of existing contacts.',
          variant: 'destructive',
        });
        return;
      }

      // 4. Build sanitized payloads (empty optional fields -> omitted/null)
      const promises = toInsert.map(async (contact) => {
        const payload: any = {
          user_id: user.id,
          program_id: currentProgramId,
          ...contact,
          raw_ocr_text: '',
        };

        // Coerce DATE fields defensively
        for (const key of DATE_FIELDS) {
          if (key in payload) payload[key] = toIsoDateOrNull(payload[key]);
        }
        // Omit any OPTIONAL_FIELDS whose value is '' or null
        for (const key of OPTIONAL_FIELDS) {
          if (payload[key] === '' || payload[key] == null) {
            delete payload[key];
          }
        }

        return supabase.from('contacts').insert(payload);
      });

      const results = await Promise.allSettled(promises);
      const failureReasons: string[] = [];
      let successful = 0;
      results.forEach((r, i) => {
        const name = toInsert[i]?.full_name || toInsert[i]?.email || `Row ${i + 1}`;
        if (r.status === 'fulfilled' && !(r as any).value.error) {
          successful++;
        } else {
          const err = r.status === 'fulfilled' ? (r as any).value.error : (r as any).reason;
          const reason = describeDbError(err);
          failureReasons.push(`${name}: ${reason}`);
          console.error(`[batch save] "${name}" failed:`, err);
        }
      });
      const failed = results.length - successful;

      if (successful > 0) {
        toast({
          title: 'Batch Save Complete',
          description:
            failed > 0
              ? `Saved ${successful}. ${failed} failed: ${failureReasons.slice(0, 3).join('; ')}${failureReasons.length > 3 ? ` (+${failureReasons.length - 3} more — see console)` : ''}`
              : `Saved ${successful} contacts successfully.`,
          variant: failed > 0 ? 'destructive' : 'default',
        });

        if (failed === 0) {
          setStep('saved');
        }
      } else {
        throw new Error(
          `All ${results.length} contacts failed to save. First reason: ${failureReasons[0] ?? 'unknown'}`
        );
      }
    } catch (error) {
      console.error('Batch save error:', error);
      const msg = error instanceof Error ? error.message : 'Could not save contacts.';
      toast({
        title: 'Batch Save Failed',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (forceOverride: boolean = false) => {
    if (!user) return;

    setIsSaving(true);
    try {
      // Normalize email once for both dedupe + insert
      const normalizedEmail = normalizeEmail(contactData.email);

      // Check for duplicates by email only (if not forcing override)
      if (!forceOverride && normalizedEmail) {
        const { data: existingContacts, error: searchError } = await supabase
          .from('contacts')
          .select('id, email, full_name')
          .eq('user_id', user.id)
          .eq('email', normalizedEmail)
          .limit(1);

        if (searchError) {
          throw searchError;
        }

        if (existingContacts && existingContacts.length > 0) {
          setDuplicateContact(existingContacts[0]);
          setShowDuplicateDialog(true);
          return;
        }
      }

      // Save new contact
      // Build insert payload and sanitize DATE / optional fields
      const payload: any = {
        user_id: user.id,
        program_id: currentProgramId,
        ...contactData,
        email: normalizedEmail,
        raw_ocr_text: rawText,
      };
      // Coerce DATE fields (user may have typed non-ISO in Event Date)
      for (const key of DATE_FIELDS) {
        if (key in payload) payload[key] = toIsoDateOrNull(payload[key]);
      }
      // Omit any OPTIONAL_FIELDS whose value is '' or null so DATE columns
      // don't choke on empty strings and so optional text fields stay NULL.
      for (const key of OPTIONAL_FIELDS) {
        if (payload[key] === '' || payload[key] == null) {
          delete payload[key];
        }
      }

      // #22: if the card was translated and the user opted in, persist the
      // raw OCR text (already in the original language) into notes_en. The
      // notes_en column is being added by a parallel migration — if it
      // doesn't exist yet, Postgres returns 42703 (undefined_column); strip
      // the field and retry once so the save still succeeds.
      const shouldSaveOriginal =
        saveOriginalText &&
        !!detectedLanguage &&
        detectedLanguage !== 'English' &&
        !!rawText;
      if (shouldSaveOriginal) {
        payload.notes_en = rawText;
      }

      let { error: insertError } = await supabase
        .from('contacts')
        .insert(payload);

      if (insertError && (insertError as any).code === '42703' && 'notes_en' in payload) {
        console.warn('[save] notes_en column missing (42703) — retrying without it');
        delete payload.notes_en;
        const retry = await supabase.from('contacts').insert(payload);
        insertError = retry.error;
      }

      if (insertError) {
        throw insertError;
      }

      toast({
        title: "Contact saved successfully",
        description: `The ${contactData.card_type === 'prospect_card' ? 'prospect card' : 'business card'} information has been added to your database.`
      });
      setStep('saved');
    } catch (error) {
      console.error('Save error:', error);
      toast({
        title: "Save failed",
        description: describeDbError(error),
        variant: "destructive"
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Batch editing functions
  const handleBatchEditContact = (index: number) => {
    setEditingBatchIndex(index);
    setTempEditData({ ...batchData[index] });
  };

  const handleBatchSaveEdit = () => {
    if (editingBatchIndex !== null && tempEditData) {
      const newBatchData = [...batchData];
      newBatchData[editingBatchIndex] = tempEditData;
      setBatchData(newBatchData);
      setEditingBatchIndex(null);
      setTempEditData(null);
    }
  };

  const handleBatchCancelEdit = () => {
    setEditingBatchIndex(null);
    setTempEditData(null);
  };

  const handleBatchUpdateContact = (index: number, field: keyof ContactData, value: string) => {
    if (editingBatchIndex === index && tempEditData) {
      setTempEditData({ ...tempEditData, [field]: value });
    }
  };

  const handleBatchRemoveContact = (index: number) => {
    const newBatchData = batchData.filter((_, i) => i !== index);
    setBatchData(newBatchData);
    setBatchProgress(prev => ({ 
      ...prev, 
      successful: prev.successful - 1,
      total: prev.total - 1 
    }));
  };

  const handleReset = () => {
    setSelectedFile(null);
    setPreviewUrl('');
    setRawText('');
    setContactData({
      full_name: '',
      title: '',
      company: '',
      email: '',
      phone: '',
      address_line: '',
      city: '',
      state_region: '',
      postal_code: '',
      country: '',
      notes: '',
      source_user: '',
      card_type: 'business_card'
    });
    setDetectedLanguage('');
    setTranslationsMade(false);
    setCardType('auto');
    setShowDuplicateDialog(false);
    setDuplicateContact(null);
    setBatchData([]);
    setFailedFiles([]);
    setEditingBatchIndex(null);
    setTempEditData(null);
    setBatchProgress({ total: 0, processed: 0, successful: 0, failed: 0, currentFile: '' });
    resetBatchImageUrls({});
    setRawTextOpen(false);
    setStep('upload');
  };

  // Confidence hints: compute per-field "needs verification" flags on each
  // render. Purely visual — amber ring + tooltip. Rules:
  //   - email must look like something@something.something
  //   - phone must have >=7 digits
  //   - any single-char value (except gender, which is legit short) is suspect
  const needsVerify = (field: keyof ContactData, value: string | undefined): boolean => {
    const v = (value ?? '').trim();
    if (!v) return false;
    if (field === 'email' || field === 'email_confirmation') {
      return !/^\S+@\S+\.\S+$/.test(v);
    }
    if (field === 'phone') {
      return v.replace(/\D/g, '').length < 7;
    }
    if (field === 'gender') return false;
    return v.length === 1;
  };

  const fieldRingClass = (field: keyof ContactData, value: string | undefined): string =>
    needsVerify(field, value) ? 'ring-1 ring-warning/50' : '';

  // Wrap an Input in a tooltip that only appears when the field needs
  // verification. Keeps JSX at the call site readable.
  const VerifyWrapper: React.FC<{
    field: keyof ContactData;
    value: string | undefined;
    children: React.ReactNode;
  }> = ({ field, value, children }) => {
    if (!needsVerify(field, value)) return <>{children}</>;
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div>{children}</div>
        </TooltipTrigger>
        <TooltipContent>Verify this field</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
    <div className="space-y-6 max-w-5xl">
      <LiveCameraScanner
        open={liveCamOpen}
        onClose={() => setLiveCamOpen(false)}
        onCapture={handleLiveCapture}
      />
        {/* Camera Input for Photos */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelect}
          className="hidden"
        />

        {/* File Input for PDFs and Multiple Files */}
        <input
          ref={(el) => { pdfInputRef.current = el; }}
          type="file"
          accept="application/pdf,image/*,.heic,.heif"
          multiple
          onChange={handleFileSelect}
          className="hidden"
        />

        {step === 'upload' && (
          <Card className="border shadow-sm">
            <CardHeader className="px-6 py-6">
              <CardTitle className="flex items-center gap-3 text-xl">
                <Scan className="h-5 w-5" />
                Scan Card
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 px-6 pb-6">
              {/* Card Type Selection */}
              <div className="space-y-3">
                <Label className="text-sm font-medium">Card Type</Label>
                <RadioGroup value={cardType} onValueChange={(value) => setCardType(value as 'auto' | 'business_card' | 'prospect_card')} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex items-center space-x-3 p-3 rounded-lg border hover:bg-muted/50 cursor-pointer">
                    <RadioGroupItem value="auto" id="auto" />
                    <Label htmlFor="auto" className="flex items-center gap-2 cursor-pointer flex-1">
                      <Scan className="h-4 w-4" />
                      Auto-detect
                    </Label>
                  </div>
                  <div className="flex items-center space-x-3 p-3 rounded-lg border hover:bg-muted/50 cursor-pointer">
                    <RadioGroupItem value="business_card" id="business" />
                    <Label htmlFor="business" className="flex items-center gap-2 cursor-pointer flex-1">
                      <CreditCard className="h-4 w-4" />
                      Business Card
                    </Label>
                  </div>
                  <div className="flex items-center space-x-3 p-3 rounded-lg border hover:bg-muted/50 cursor-pointer">
                    <RadioGroupItem value="prospect_card" id="prospect" />
                    <Label htmlFor="prospect" className="flex items-center gap-2 cursor-pointer flex-1">
                      <GraduationCap className="h-4 w-4" />
                      Prospect Card
                    </Label>
                  </div>
                </RadioGroup>
              </div>

              {/* Organization Information — collapsed on mobile, open on md+ */}
              <Accordion
                type="single"
                collapsible
                defaultValue={isMdUp ? 'tag-batch' : undefined}
                className="border rounded-lg bg-muted/20 px-4"
              >
                <AccordionItem value="tag-batch" className="border-0">
                  <AccordionTrigger className="text-sm font-medium hover:no-underline">
                    <span className="flex items-center gap-2">
                      <Building className="h-4 w-4" />
                      Tag this batch (optional)
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 pb-2">
                      <div>
                        <Label htmlFor="event-name" className="text-sm">Event Name</Label>
                        <Input
                          id="event-name"
                          value={eventName}
                          onChange={(e) => setEventName(e.target.value)}
                          placeholder="Career Fair 2024"
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="school-name" className="text-sm">School Name</Label>
                        <Input
                          id="school-name"
                          value={schoolName}
                          onChange={(e) => setSchoolName(e.target.value)}
                          placeholder="University of Technology"
                          className="mt-1"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label htmlFor="event-date" className="text-sm">Event Date</Label>
                        <Input
                          id="event-date"
                          type="date"
                          value={eventDate}
                          onChange={(e) => setEventDate(e.target.value)}
                          className="mt-1"
                        />
                      </div>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              {!selectedFile ? (
                <div className="space-y-4">
                  <div
                    onDragEnter={handleDragEnter}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={handleOpenFileDialog}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenFileDialog();
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label="Drop images or PDFs, or click to browse"
                    className={cn(
                      'cursor-pointer text-center py-12 px-6 border-2 border-dashed rounded-lg transition-colors outline-none',
                      'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      isDragActive
                        ? 'border-primary bg-accent-soft'
                        : 'border-border bg-muted/20 hover:bg-muted/40'
                    )}
                  >
                    <Upload
                      className={cn(
                        'h-12 w-12 mx-auto mb-4',
                        isDragActive ? 'text-primary' : 'text-muted-foreground'
                      )}
                    />
                    <p className="text-base font-medium text-foreground mb-1">
                      Drop images or PDFs, or click to browse
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Supports batch upload — jpg, png, webp, heic, pdf
                    </p>
                  </div>
                  <div className="flex justify-center gap-2">
                    <Button
                      onClick={handleCameraCapture}
                      variant="outline"
                      size="sm"
                    >
                      <Camera className="h-4 w-4 mr-2" />
                      Take Photo
                    </Button>
                    <Button
                      onClick={() => setLiveCamOpen(true)}
                      variant="outline"
                      size="sm"
                    >
                      <Scan className="h-4 w-4 mr-2" />
                      Scan Card
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="relative overflow-hidden rounded-lg border bg-muted/20">
                    <img
                      src={previewUrl}
                      alt="Scanned document preview"
                      className="w-full h-64 object-contain"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <Button
                      onClick={handleExtractFields}
                      disabled={isProcessing}
                      className="flex-1"
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          <FileText className="h-4 w-4 mr-2" />
                          Extract Data
                        </>
                      )}
                    </Button>
                    <Button 
                      onClick={handleReset} 
                      variant="outline"
                    >
                      Reset
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {step === 'review' && batchData.length > 0 && (
          <div className="space-y-6">
            {/* Batch Progress */}
            <BatchProgressComponent 
              progress={batchProgress}
              isProcessing={isProcessing}
              failedFiles={failedFiles}
            />

            {/* Batch Review Grid */}
            <BatchReviewGrid
              contacts={batchData}
              onUpdateContact={handleBatchUpdateContact}
              onRemoveContact={handleBatchRemoveContact}
              editingIndex={editingBatchIndex}
              onEditContact={handleBatchEditContact}
              onSaveEdit={handleBatchSaveEdit}
              onCancelEdit={handleBatchCancelEdit}
              onSaveBatch={handleSaveBatch}
              isSaving={isSaving}
            />

            <div className="flex justify-between">
              <Button onClick={handleReset} variant="outline">
                Start Over
              </Button>
            </div>
          </div>
        )}

        {step === 'review' && batchData.length === 0 && (
          <div className="grid md:grid-cols-5 gap-6">
            {/* Image preview — md: 40% */}
            <Card className="border shadow-sm md:col-span-2 h-fit">
              <CardHeader className="px-6 py-6">
                <CardTitle className="flex items-center gap-3 text-xl">
                  <ImageIcon className="h-5 w-5" />
                  Card Image
                </CardTitle>
                {translationsMade && (
                  <div className="flex items-center gap-2 text-sm text-success">
                    <Globe className="h-4 w-4" />
                    Translated from {detectedLanguage} to English
                  </div>
                )}
                {!translationsMade && detectedLanguage && detectedLanguage !== 'English' && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Globe className="h-4 w-4" />
                    Detected language: {detectedLanguage}
                  </div>
                )}
              </CardHeader>
              <CardContent className="px-6 pb-6 space-y-4">
                {previewUrl ? (
                  <Dialog>
                    <DialogTrigger asChild>
                      <button
                        type="button"
                        className="block w-full rounded-lg border bg-muted/20 overflow-hidden hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label="Open full-size image"
                      >
                        <img
                          src={previewUrl}
                          alt="Scanned card"
                          className="w-full max-h-96 object-contain"
                        />
                      </button>
                    </DialogTrigger>
                    <DialogContent className="max-w-5xl">
                      <img
                        src={previewUrl}
                        alt="Scanned card full size"
                        className="w-full max-h-[85vh] object-contain"
                      />
                    </DialogContent>
                  </Dialog>
                ) : (
                  <div className="rounded-lg border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
                    No image preview available.
                  </div>
                )}

                {rawText && (
                  <Collapsible open={rawTextOpen} onOpenChange={setRawTextOpen}>
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" size="sm" className="w-full justify-start">
                        {rawTextOpen ? (
                          <ChevronDown className="h-4 w-4 mr-2" />
                        ) : (
                          <ChevronRight className="h-4 w-4 mr-2" />
                        )}
                        <FileText className="h-4 w-4 mr-2" />
                        {rawTextOpen ? 'Hide' : 'Show'} raw OCR text
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="mt-2">
                      <div className="bg-muted/50 p-4 rounded-lg border max-h-72 overflow-auto">
                        <pre className="whitespace-pre-wrap text-xs font-mono">{rawText}</pre>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </CardContent>
            </Card>

            {/* Editable Fields — md: 60% */}
            <Card className="border shadow-sm md:col-span-3">
              <CardHeader className="px-6 py-6">
                <CardTitle className="flex items-center gap-3 text-xl">
                  <User className="h-5 w-5" />
                  Contact Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 px-6 pb-6">
                {/* Grouped review tabs: Identity / Contact / Address / Prospect / Metadata */}
                <Tabs defaultValue="identity" className="w-full">
                  <TabsList
                    className={cn(
                      'grid w-full',
                      contactData.card_type === 'prospect_card' ? 'grid-cols-5' : 'grid-cols-4'
                    )}
                  >
                    <TabsTrigger value="identity">Identity</TabsTrigger>
                    <TabsTrigger value="contact">Contact</TabsTrigger>
                    <TabsTrigger value="address">Address</TabsTrigger>
                    {contactData.card_type === 'prospect_card' && (
                      <TabsTrigger value="prospect">Prospect</TabsTrigger>
                    )}
                    <TabsTrigger value="metadata">Metadata</TabsTrigger>
                  </TabsList>

                  {/* --- IDENTITY --- */}
                  <TabsContent value="identity" className="space-y-4 pt-4">
                    <div>
                      <Label htmlFor="full_name" className="flex items-center gap-2 text-sm">
                        <User className="h-3 w-3 sm:h-4 sm:w-4" />
                        Full Name
                      </Label>
                      <VerifyWrapper field="full_name" value={contactData.full_name}>
                        <Input
                          id="full_name"
                          value={contactData.full_name}
                          onChange={(e) => handleInputChange('full_name', e.target.value)}
                          className={cn('mt-1', fieldRingClass('full_name', contactData.full_name))}
                        />
                      </VerifyWrapper>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      <div>
                        <Label htmlFor="first_name" className="text-sm">First Name</Label>
                        <VerifyWrapper field="first_name" value={contactData.first_name}>
                          <Input
                            id="first_name"
                            value={contactData.first_name || ''}
                            onChange={(e) => handleInputChange('first_name', e.target.value)}
                            className={cn('mt-1', fieldRingClass('first_name', contactData.first_name))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="middle_name" className="text-sm">Middle Name</Label>
                        <VerifyWrapper field="middle_name" value={contactData.middle_name}>
                          <Input
                            id="middle_name"
                            value={contactData.middle_name || ''}
                            onChange={(e) => handleInputChange('middle_name', e.target.value)}
                            className={cn('mt-1', fieldRingClass('middle_name', contactData.middle_name))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="last_name" className="text-sm">Last Name</Label>
                        <VerifyWrapper field="last_name" value={contactData.last_name}>
                          <Input
                            id="last_name"
                            value={contactData.last_name || ''}
                            onChange={(e) => handleInputChange('last_name', e.target.value)}
                            className={cn('mt-1', fieldRingClass('last_name', contactData.last_name))}
                          />
                        </VerifyWrapper>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="preferred_first_name" className="text-sm">Preferred First Name</Label>
                      <VerifyWrapper field="preferred_first_name" value={contactData.preferred_first_name}>
                        <Input
                          id="preferred_first_name"
                          value={contactData.preferred_first_name || ''}
                          onChange={(e) => handleInputChange('preferred_first_name', e.target.value)}
                          className={cn('mt-1', fieldRingClass('preferred_first_name', contactData.preferred_first_name))}
                        />
                      </VerifyWrapper>
                    </div>
                    <div>
                      <Label className="text-sm">Gender</Label>
                      <RadioGroup value={contactData.gender || ''} onValueChange={(value) => handleInputChange('gender', value)} className="flex gap-4 mt-1">
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="Male" id="male" />
                          <Label htmlFor="male" className="cursor-pointer">Male</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="Female" id="female" />
                          <Label htmlFor="female" className="cursor-pointer">Female</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  </TabsContent>

                  {/* --- CONTACT --- */}
                  <TabsContent value="contact" className="space-y-4 pt-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div>
                        <Label htmlFor="email" className="flex items-center gap-2 text-sm">
                          <Mail className="h-3 w-3 sm:h-4 sm:w-4" />
                          Email
                        </Label>
                        <VerifyWrapper field="email" value={contactData.email}>
                          <Input
                            id="email"
                            type="email"
                            value={contactData.email}
                            onChange={(e) => handleInputChange('email', e.target.value)}
                            className={cn('mt-1', fieldRingClass('email', contactData.email))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="email_confirmation" className="text-sm">Confirm Email</Label>
                        <VerifyWrapper field="email_confirmation" value={contactData.email_confirmation}>
                          <Input
                            id="email_confirmation"
                            type="email"
                            value={contactData.email_confirmation || ''}
                            onChange={(e) => handleInputChange('email_confirmation', e.target.value)}
                            className={cn('mt-1', fieldRingClass('email_confirmation', contactData.email_confirmation))}
                          />
                        </VerifyWrapper>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div>
                        <Label htmlFor="phone" className="flex items-center gap-2 text-sm">
                          <Phone className="h-3 w-3 sm:h-4 sm:w-4" />
                          Phone
                        </Label>
                        <VerifyWrapper field="phone" value={contactData.phone}>
                          <Input
                            id="phone"
                            value={contactData.phone}
                            onChange={(e) => handleInputChange('phone', e.target.value)}
                            className={cn('mt-1', fieldRingClass('phone', contactData.phone))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="title" className="text-sm">Title</Label>
                        <VerifyWrapper field="title" value={contactData.title}>
                          <Input
                            id="title"
                            value={contactData.title}
                            onChange={(e) => handleInputChange('title', e.target.value)}
                            className={cn('mt-1', fieldRingClass('title', contactData.title))}
                          />
                        </VerifyWrapper>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="company" className="flex items-center gap-2 text-sm">
                        <Building className="h-3 w-3 sm:h-4 sm:w-4" />
                        Company
                      </Label>
                      <VerifyWrapper field="company" value={contactData.company}>
                        <Input
                          id="company"
                          value={contactData.company}
                          onChange={(e) => handleInputChange('company', e.target.value)}
                          className={cn('mt-1', fieldRingClass('company', contactData.company))}
                        />
                      </VerifyWrapper>
                    </div>
                  </TabsContent>

                  {/* --- ADDRESS --- */}
                  <TabsContent value="address" className="space-y-4 pt-4">
                    <div>
                      <Label htmlFor="address_line" className="flex items-center gap-2 text-sm">
                        <MapPin className="h-3 w-3 sm:h-4 sm:w-4" />
                        Address
                      </Label>
                      <VerifyWrapper field="address_line" value={contactData.address_line}>
                        <Input
                          id="address_line"
                          value={contactData.address_line}
                          onChange={(e) => handleInputChange('address_line', e.target.value)}
                          className={cn('mt-1', fieldRingClass('address_line', contactData.address_line))}
                        />
                      </VerifyWrapper>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      <div>
                        <Label htmlFor="city" className="text-sm">City</Label>
                        <VerifyWrapper field="city" value={contactData.city}>
                          <Input
                            id="city"
                            value={contactData.city}
                            onChange={(e) => handleInputChange('city', e.target.value)}
                            className={cn('mt-1', fieldRingClass('city', contactData.city))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="state_region" className="text-sm">State / Region</Label>
                        <VerifyWrapper field="state_region" value={contactData.state_region}>
                          <Input
                            id="state_region"
                            value={contactData.state_region}
                            onChange={(e) => handleInputChange('state_region', e.target.value)}
                            className={cn('mt-1', fieldRingClass('state_region', contactData.state_region))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="postal_code" className="text-sm">Postal Code</Label>
                        <VerifyWrapper field="postal_code" value={contactData.postal_code}>
                          <Input
                            id="postal_code"
                            value={contactData.postal_code}
                            onChange={(e) => handleInputChange('postal_code', e.target.value)}
                            className={cn('mt-1', fieldRingClass('postal_code', contactData.postal_code))}
                          />
                        </VerifyWrapper>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="country" className="text-sm">Country</Label>
                      <VerifyWrapper field="country" value={contactData.country}>
                        <Input
                          id="country"
                          value={contactData.country}
                          onChange={(e) => handleInputChange('country', e.target.value)}
                          className={cn('mt-1', fieldRingClass('country', contactData.country))}
                        />
                      </VerifyWrapper>
                    </div>
                  </TabsContent>

                  {/* --- PROSPECT (only for prospect_card) --- */}
                  {contactData.card_type === 'prospect_card' && (
                    <TabsContent value="prospect" className="space-y-4 pt-4">
                      <div>
                        <Label className="text-sm">Date of Birth</Label>
                        <VerifyWrapper field="date_of_birth" value={contactData.date_of_birth}>
                          <Input
                            value={contactData.date_of_birth || ''}
                            onChange={(e) => handleInputChange('date_of_birth', e.target.value)}
                            placeholder="MM/DD/YYYY"
                            className={cn('mt-1', fieldRingClass('date_of_birth', contactData.date_of_birth))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="country_of_citizenship" className="text-sm">Country of Citizenship</Label>
                        <VerifyWrapper field="country_of_citizenship" value={contactData.country_of_citizenship}>
                          <Input
                            id="country_of_citizenship"
                            value={contactData.country_of_citizenship || ''}
                            onChange={(e) => handleInputChange('country_of_citizenship', e.target.value)}
                            className={cn('mt-1', fieldRingClass('country_of_citizenship', contactData.country_of_citizenship))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="current_school" className="text-sm">Current School</Label>
                        <VerifyWrapper field="current_school" value={contactData.current_school}>
                          <Input
                            id="current_school"
                            value={contactData.current_school || ''}
                            onChange={(e) => handleInputChange('current_school', e.target.value)}
                            className={cn('mt-1', fieldRingClass('current_school', contactData.current_school))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label htmlFor="year_entering_university" className="text-sm">Year Entering University</Label>
                        <VerifyWrapper field="year_entering_university" value={contactData.year_entering_university}>
                          <Input
                            id="year_entering_university"
                            value={contactData.year_entering_university || ''}
                            onChange={(e) => handleInputChange('year_entering_university', e.target.value)}
                            className={cn('mt-1', fieldRingClass('year_entering_university', contactData.year_entering_university))}
                          />
                        </VerifyWrapper>
                      </div>
                      <div>
                        <Label className="text-sm">Entry Status</Label>
                        <RadioGroup value={contactData.entry_status || ''} onValueChange={(value) => handleInputChange('entry_status', value)} className="flex gap-4 mt-1">
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem value="First Year" id="first_year" />
                            <Label htmlFor="first_year" className="cursor-pointer">First Year</Label>
                          </div>
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem value="Transfer" id="transfer" />
                            <Label htmlFor="transfer" className="cursor-pointer">Transfer</Label>
                          </div>
                        </RadioGroup>
                      </div>
                    </TabsContent>
                  )}

                  {/* --- METADATA --- */}
                  <TabsContent value="metadata" className="space-y-4 pt-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div>
                        <Label htmlFor="event_name_rev" className="text-sm">Event Name</Label>
                        <Input
                          id="event_name_rev"
                          value={contactData.event_name || ''}
                          onChange={(e) => handleInputChange('event_name', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="school_name_rev" className="text-sm">School Name</Label>
                        <Input
                          id="school_name_rev"
                          value={contactData.school_name || ''}
                          onChange={(e) => handleInputChange('school_name', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="event_date_rev" className="text-sm">Event Date</Label>
                        <Input
                          id="event_date_rev"
                          type="date"
                          value={contactData.event_date || ''}
                          onChange={(e) => handleInputChange('event_date', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="source_user_rev" className="text-sm">Source User</Label>
                        <Input
                          id="source_user_rev"
                          value={contactData.source_user || ''}
                          onChange={(e) => handleInputChange('source_user', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="card_type_rev" className="text-sm">Card Type</Label>
                        <Input
                          id="card_type_rev"
                          value={contactData.card_type || ''}
                          onChange={(e) => handleInputChange('card_type', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="batch_id_rev" className="text-sm">Batch ID</Label>
                        <Input
                          id="batch_id_rev"
                          value={contactData.batch_id || ''}
                          onChange={(e) => handleInputChange('batch_id', e.target.value)}
                          className="mt-1"
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="notes" className="text-sm">Notes</Label>
                      <Textarea
                        id="notes"
                        value={contactData.notes}
                        onChange={(e) => handleInputChange('notes', e.target.value)}
                        rows={3}
                        className="mt-1"
                      />
                    </div>
                  </TabsContent>
                </Tabs>

                {/* Translate-on-save toggle: only surfaces when OCR detected a
                    non-English card. The parsed fields are already English;
                    this lets us also persist the raw English OCR text into
                    notes_en for audit. */}
                {detectedLanguage && detectedLanguage !== 'English' && (
                  <div className="flex items-start gap-2 pt-2">
                    <Checkbox
                      id="save-original-text"
                      checked={saveOriginalText}
                      onCheckedChange={(v) => setSaveOriginalText(Boolean(v))}
                    />
                    <Label htmlFor="save-original-text" className="text-sm leading-tight cursor-pointer">
                      Also save original-language text
                      <span className="block text-xs text-muted-foreground">
                        Stores the raw OCR into notes_en (detected: {detectedLanguage}).
                      </span>
                    </Label>
                  </div>
                )}

                {/* Sticky on mobile so the user never has to scroll a long form
                    to reach Save. Reverts to static layout at md:. */}
                <div className="sticky bottom-0 -mx-6 px-6 py-3 bg-background/80 backdrop-blur border-t md:static md:mx-0 md:px-0 md:py-0 md:bg-transparent md:backdrop-blur-none md:border-t-0">
                  <div className="flex flex-col sm:flex-row gap-4 pt-0 md:pt-4">
                    <Button
                      onClick={handleSaveClick}
                      disabled={isSaving}
                      className="flex-1"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="h-4 w-4 mr-2" />
                          Save Contact
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={handleReset}
                      variant="outline"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {step === 'saved' && (
          <Card className="border shadow-sm text-center">
            <CardContent className="py-12 px-6">
              <div className="w-16 h-16 bg-success rounded-lg flex items-center justify-center mx-auto mb-6">
                <Save className="h-8 w-8 text-success-foreground" />
              </div>
              <h3 className="text-2xl font-bold mb-3 text-foreground">
                Contact Saved Successfully!
              </h3>
              <p className="text-muted-foreground mb-8 max-w-md mx-auto">
                The contact information has been saved to your database.
              </p>
              <Button 
                onClick={handleReset} 
                className="px-8"
              >
                Scan Another Card
              </Button>
            </CardContent>
          </Card>
        )}

      {/* Duplicate Contact Dialog */}
      <AlertDialog open={showDuplicateDialog} onOpenChange={setShowDuplicateDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duplicate Contact Detected</AlertDialogTitle>
            <AlertDialogDescription>
              A contact with the email "{duplicateContact?.email}" already exists ({duplicateContact?.full_name}). 
              Would you like to save this contact anyway?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => {
              setShowDuplicateDialog(false);
              setDuplicateContact(null);
            }}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              setShowDuplicateDialog(false);
              setDuplicateContact(null);
              handleSave(true); // Force override
            }}>
              Save Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </TooltipProvider>
  );
};

export default BusinessCardScanner;