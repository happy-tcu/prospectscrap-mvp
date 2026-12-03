import React, { useEffect, useState, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from '@/components/ui/sheet';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useProgram } from '@/contexts/ProgramContext';
import { supabase } from '@/integrations/supabase/client';
import {
  Search,
  ArrowLeft,
  Download,
  CreditCard,
  GraduationCap,
  Filter,
  Edit,
  Trash2,
  Calendar,
  School,
  Globe,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Scan,
  Users,
  Mail,
  Package,
} from '@/lib/icons';
import * as XLSX from 'xlsx';
import { exportContacts as exportContactsLib, type ExportContact } from '@/lib/export';
import { toast } from 'sonner';
import { ComposeEmailDialog } from '@/components/ComposeEmailDialog';

interface Contact {
  id: string;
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
  created_at: string;
  card_type: string;
  // Organization fields
  event_name?: string;
  school_name?: string;
  event_date?: string;
  batch_id?: string;
  // Prospect card fields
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

interface ContactsListProps {
  onBack?: () => void;
  onEditContact?: (contact: Contact) => void;
}

type SortKey = 'full_name' | 'email' | null;
type SortDir = 'asc' | 'desc';

const PAGE_SIZE = 25;

const formatRelative = (iso: string): string => {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  const wk = Math.floor(day / 7);
  if (wk < 5) return `${wk}w ago`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return `${mo}mo ago`;
  const yr = Math.floor(day / 365);
  return `${yr}y ago`;
};


// "2026-11-13" is a calendar date, not a moment: parse it as local so it doesn't
// shift a day in time zones behind UTC.
const fmtDateOnly = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString() : new Date(d).toLocaleDateString();
};

// Merge common spellings of the same country (cards are handwritten).
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'United States', us: 'United States', 'u.s.': 'United States', 'u.s.a.': 'United States',
  'united states': 'United States', 'united states of america': 'United States', america: 'United States', american: 'United States',
  uk: 'United Kingdom', 'u.k.': 'United Kingdom', 'great britain': 'United Kingdom', britain: 'United Kingdom', british: 'United Kingdom', england: 'United Kingdom',
  mexican: 'Mexico', japanese: 'Japan', brazilian: 'Brazil', indian: 'India', german: 'Germany', french: 'France',
  swiss: 'Switzerland', austrian: 'Austria', italian: 'Italy', spanish: 'Spain', chinese: 'China', korean: 'South Korea',
  'south korean': 'South Korea', 'republic of korea': 'South Korea', korea: 'South Korea', czech: 'Czech Republic', czechia: 'Czech Republic',
  canadian: 'Canada', russian: 'Russia', ukrainian: 'Ukraine', kazakh: 'Kazakhstan', kazakhstani: 'Kazakhstan', turkish: 'Turkey', turkiye: 'Turkey',
};
const canonicalCountry = (raw: string) => {
  const v = raw.trim();
  if (!v) return '';
  return COUNTRY_ALIASES[v.toLowerCase()] ?? v.replace(/\b\w/g, (ch) => ch.toUpperCase());
};

const ContactsList: React.FC<ContactsListProps> = ({ onBack, onEditContact }) => {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [cardTypeFilter, setCardTypeFilter] = useState<'all' | 'business_card' | 'prospect_card'>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [groupByEvent, setGroupByEvent] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('prospectscrap.compact') === '1';
  });
  const [batchPickerOpen, setBatchPickerOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('prospectscrap.compact', compact ? '1' : '0');
  }, [compact]);

  // Sheet state
  const [sheetContact, setSheetContact] = useState<Contact | null>(null);
  const [sheetMode, setSheetMode] = useState<'view' | 'edit'>('view');
  const [composeOpen, setComposeOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<Partial<Contact>>({});
  const [saving, setSaving] = useState(false);

  const { user } = useAuth();
  const { currentProgramId } = useProgram();

  const uniqueEvents = useMemo(() => {
    const events = new Set<string>();
    contacts.forEach((contact) => {
      if (contact.event_name) {
        const eventKey = contact.event_date
          ? `${contact.event_name} (${fmtDateOnly(contact.event_date)})`
          : contact.event_name;
        events.add(eventKey);
      }
    });
    return Array.from(events).sort();
  }, [contacts]);

  useEffect(() => {
    fetchContacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, currentProgramId]);

  const fetchContacts = async () => {
    if (!user) return;

    try {
      let query = (supabase as any)
        .from('contacts')
        .select('*')
        .order('created_at', { ascending: false });
      if (currentProgramId) {
        query = query.eq('program_id', currentProgramId);
      } else {
        query = query.is('program_id', null).eq('user_id', user.id);
      }
      const { data, error } = await query;

      if (error) throw error;
      setContacts(data || []);
    } catch (error) {
      console.error('Error fetching contacts:', error);
      const message = error instanceof Error ? error.message : 'Failed to load contacts.';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  // Country = address country, else citizenship. School = current school, else tagged school.
  const countryOf = (c: Contact) => canonicalCountry(c.country || c.country_of_citizenship || '');
  const schoolOf = (c: Contact) => (c.current_school || c.school_name || '').trim();
  // Group case- and accent-insensitively ("TASIS" = "Tasis", "Léman" = "Leman");
  // show the most common spelling. Filter values are these normalized keys.
  const normKey = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const optionsFor = (get: (c: Contact) => string) => {
    const m = new Map<string, { count: number; spellings: Map<string, number> }>();
    contacts.forEach((c) => {
      const v = get(c);
      if (!v) return;
      const k = normKey(v);
      const e = m.get(k) ?? { count: 0, spellings: new Map() };
      e.count++;
      e.spellings.set(v, (e.spellings.get(v) ?? 0) + 1);
      m.set(k, e);
    });
    return Array.from(m.entries())
      .map(([key, e]) => ({ key, value: [...e.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const countryOptions = useMemo(() => optionsFor(countryOf), [contacts]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const schoolOptions = useMemo(() => optionsFor(schoolOf), [contacts]);

  const filteredContacts = useMemo(() => {
    return contacts.filter((contact) => {
      const matchesSearch =
        contact.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        contact.company?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        contact.email?.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesType =
        cardTypeFilter === 'all' || (contact.card_type || 'business_card') === cardTypeFilter;

      const matchesEvent =
        eventFilter === 'all' ||
        (eventFilter === 'no-event' && !contact.event_name) ||
        (contact.event_name &&
          (eventFilter === contact.event_name ||
            eventFilter ===
              `${contact.event_name} (${
                contact.event_date ? fmtDateOnly(contact.event_date) : ''
              })`));

      const matchesCountry =
        countryFilter === 'all' ||
        (countryFilter === 'unknown' ? !countryOf(contact) : normKey(countryOf(contact)) === countryFilter);
      const matchesSchool =
        schoolFilter === 'all' ||
        (schoolFilter === 'unknown' ? !schoolOf(contact) : normKey(schoolOf(contact)) === schoolFilter);

      return matchesSearch && matchesType && matchesEvent && matchesCountry && matchesSchool;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, searchTerm, cardTypeFilter, eventFilter, countryFilter, schoolFilter]);

  const sortedContacts = useMemo(() => {
    if (!sortKey) return filteredContacts;
    const copy = [...filteredContacts];
    copy.sort((a, b) => {
      const av = (a[sortKey] || '').toString().toLowerCase();
      const bv = (b[sortKey] || '').toString().toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return copy;
  }, [filteredContacts, sortKey, sortDir]);

  // Reset page when filters/sort change
  useEffect(() => {
    setPage(1);
  }, [searchTerm, cardTypeFilter, eventFilter, countryFilter, schoolFilter, sortKey, sortDir, groupByEvent]);

  const totalPages = Math.max(1, Math.ceil(sortedContacts.length / PAGE_SIZE));
  const pagedContacts = useMemo(() => {
    if (groupByEvent) return sortedContacts; // pagination disabled in grouped view
    const start = (page - 1) * PAGE_SIZE;
    return sortedContacts.slice(start, start + PAGE_SIZE);
  }, [sortedContacts, page, groupByEvent]);

  const groupedPaged = useMemo(() => {
    if (!groupByEvent) return null;
    const groups: Record<string, Contact[]> = {};
    sortedContacts.forEach((contact) => {
      const eventKey = contact.event_name
        ? contact.event_date
          ? `${contact.event_name} (${fmtDateOnly(contact.event_date)})`
          : contact.event_name
        : 'No Event';
      if (!groups[eventKey]) groups[eventKey] = [];
      groups[eventKey].push(contact);
    });
    return groups;
  }, [sortedContacts, groupByEvent]);

  const toggleSort = (key: Exclude<SortKey, null>) => {
    if (sortKey === key) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const sortIcon = (key: Exclude<SortKey, null>) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3 w-3 ml-1 inline opacity-50" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 ml-1 inline" />
    ) : (
      <ArrowDown className="h-3 w-3 ml-1 inline" />
    );
  };

  const buildExportRows = (list: Contact[], type: 'all' | 'business_card' | 'prospect_card') => {
    const source =
      type === 'all'
        ? list
        : list.filter((c) => (c.card_type || 'business_card') === type);

    const bySchool = source.reduce((acc, contact) => {
      const schoolKey = contact.school_name || contact.current_school || 'Other';
      if (!acc[schoolKey]) acc[schoolKey] = [];
      acc[schoolKey].push(contact);
      return acc;
    }, {} as Record<string, Contact[]>);

    const workbook = XLSX.utils.book_new();
    Object.entries(bySchool).forEach(([schoolName, schoolContacts]) => {
      const exportData =
        type === 'prospect_card'
          ? schoolContacts.map((contact) => ({
              Gender: contact.gender || '',
              'First Name': contact.first_name || '',
              'Middle Name': contact.middle_name || '',
              'Last Name': contact.last_name || '',
              'Preferred First Name': contact.preferred_first_name || '',
              'Date of Birth': contact.date_of_birth || '',
              Email: contact.email || '',
              'Email Confirmation': contact.email_confirmation || '',
              'Country of Citizenship': contact.country_of_citizenship || '',
              'Current School': contact.current_school || '',
              'Year Entering University': contact.year_entering_university || '',
              'Entry Status': contact.entry_status || '',
              'Event Name': contact.event_name || '',
              'School Name': contact.school_name || '',
              'Event Date': contact.event_date || '',
              Notes: contact.notes || '',
              'Date Added': new Date(contact.created_at).toLocaleDateString(),
            }))
          : schoolContacts.map((contact) => ({
              'Full Name': contact.full_name || '',
              Title: contact.title || '',
              Company: contact.company || '',
              Email: contact.email || '',
              Phone: contact.phone || '',
              Address: contact.address_line || '',
              City: contact.city || '',
              'State/Region': contact.state_region || '',
              'Postal Code': contact.postal_code || '',
              Country: contact.country || '',
              'Event Name': contact.event_name || '',
              'School Name': contact.school_name || '',
              'Event Date': contact.event_date || '',
              Notes: contact.notes || '',
              'Date Added': new Date(contact.created_at).toLocaleDateString(),
            }));
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const sheetName = schoolName.substring(0, 31);
      XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    });
    return workbook;
  };

  const exportToExcel = (type: 'all' | 'business_card' | 'prospect_card' = 'all') => {
    const wb = buildExportRows(contacts, type);
    const filePrefix =
      type === 'business_card'
        ? 'business-cards'
        : type === 'prospect_card'
        ? 'prospect-cards'
        : 'all-contacts';
    const fileName = `${filePrefix}-by-school-${new Date().toISOString().split('T')[0]}.xlsx`;
    XLSX.writeFile(wb, fileName);
    toast.success(`Exported ${fileName}`);
  };

  // --- Multi-format export helpers ---------------------------------------

  const flatRows = (list: Contact[], type: 'all' | 'business_card' | 'prospect_card') => {
    const source =
      type === 'all'
        ? list
        : list.filter((c) => (c.card_type || 'business_card') === type);
    return source.map((c) => ({
      id: c.id,
      card_type: c.card_type || 'business_card',
      full_name: c.full_name || '',
      first_name: c.first_name || '',
      middle_name: c.middle_name || '',
      last_name: c.last_name || '',
      preferred_first_name: c.preferred_first_name || '',
      gender: c.gender || '',
      date_of_birth: c.date_of_birth || '',
      title: c.title || '',
      company: c.company || '',
      email: c.email || '',
      email_confirmation: c.email_confirmation || '',
      phone: c.phone || '',
      address_line: c.address_line || '',
      city: c.city || '',
      state_region: c.state_region || '',
      postal_code: c.postal_code || '',
      country: c.country || '',
      country_of_citizenship: c.country_of_citizenship || '',
      current_school: c.current_school || '',
      year_entering_university: c.year_entering_university || '',
      entry_status: c.entry_status || '',
      event_name: c.event_name || '',
      school_name: c.school_name || '',
      event_date: c.event_date || '',
      notes: c.notes || '',
      source_user: c.source_user || '',
      created_at: c.created_at,
    }));
  };

  const triggerDownload = (filename: string, blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filename}`);
  };

  const csvEscape = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const exportCsv = (type: 'all' | 'business_card' | 'prospect_card', filenameHint?: string) => {
    const rows = flatRows(contacts, type);
    if (rows.length === 0) {
      toast.info('Nothing to export for that filter.');
      return;
    }
    const headers = Object.keys(rows[0]);
    const body = rows
      .map((r) => headers.map((h) => csvEscape((r as any)[h])).join(','))
      .join('\n');
    const csv = '\ufeff' + headers.join(',') + '\n' + body; // BOM for Excel UTF-8
    const prefix =
      filenameHint ||
      (type === 'business_card'
        ? 'business-cards'
        : type === 'prospect_card'
        ? 'prospect-cards'
        : 'all-contacts');
    triggerDownload(
      `${prefix}-${new Date().toISOString().split('T')[0]}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    );
  };

  const exportJson = (type: 'all' | 'business_card' | 'prospect_card', filenameHint?: string) => {
    const rows = flatRows(contacts, type);
    if (rows.length === 0) {
      toast.info('Nothing to export for that filter.');
      return;
    }
    const prefix =
      filenameHint ||
      (type === 'business_card'
        ? 'business-cards'
        : type === 'prospect_card'
        ? 'prospect-cards'
        : 'all-contacts');
    triggerDownload(
      `${prefix}-${new Date().toISOString().split('T')[0]}.json`,
      new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
    );
  };

  const vcardEscape = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

  const contactToVcf = (c: Contact) => {
    const lines: string[] = ['BEGIN:VCARD', 'VERSION:3.0'];
    const first = c.first_name || '';
    const last = c.last_name || '';
    const middle = c.middle_name || '';
    const fn = c.full_name || [first, middle, last].filter(Boolean).join(' ');
    if (fn) lines.push(`FN:${vcardEscape(fn)}`);
    lines.push(`N:${vcardEscape(last)};${vcardEscape(first)};${vcardEscape(middle)};;`);
    if (c.title || c.company) {
      if (c.company) lines.push(`ORG:${vcardEscape(c.company)}`);
      if (c.title) lines.push(`TITLE:${vcardEscape(c.title)}`);
    }
    if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${vcardEscape(c.email)}`);
    if (c.phone) lines.push(`TEL;TYPE=CELL:${vcardEscape(c.phone)}`);
    if (c.address_line || c.city || c.state_region || c.postal_code || c.country) {
      lines.push(
        `ADR;TYPE=WORK:;;${vcardEscape(c.address_line || '')};${vcardEscape(c.city || '')};${vcardEscape(c.state_region || '')};${vcardEscape(c.postal_code || '')};${vcardEscape(c.country || '')}`
      );
    }
    if (c.date_of_birth) lines.push(`BDAY:${vcardEscape(c.date_of_birth)}`);
    const noteParts: string[] = [];
    if (c.notes) noteParts.push(c.notes);
    if (c.event_name) noteParts.push(`Event: ${c.event_name}`);
    if (c.school_name || c.current_school) noteParts.push(`School: ${c.school_name || c.current_school}`);
    if (noteParts.length) lines.push(`NOTE:${vcardEscape(noteParts.join(' — '))}`);
    lines.push('END:VCARD');
    return lines.join('\r\n');
  };

  const exportVcf = (type: 'all' | 'business_card' | 'prospect_card', filenameHint?: string) => {
    const source =
      type === 'all'
        ? contacts
        : contacts.filter((c) => (c.card_type || 'business_card') === type);
    if (source.length === 0) {
      toast.info('Nothing to export for that filter.');
      return;
    }
    const vcf = source.map(contactToVcf).join('\r\n');
    const prefix =
      filenameHint ||
      (type === 'business_card'
        ? 'business-cards'
        : type === 'prospect_card'
        ? 'prospect-cards'
        : 'all-contacts');
    triggerDownload(
      `${prefix}-${new Date().toISOString().split('T')[0]}.vcf`,
      new Blob([vcf], { type: 'text/vcard;charset=utf-8;' })
    );
  };

  type ExportFormat = 'xlsx' | 'csv' | 'md' | 'json' | 'vcf';
  type ExportType = 'all' | 'business_card' | 'prospect_card';
  const exportAs = (format: ExportFormat, type: ExportType) => {
    if (format === 'xlsx') exportToExcel(type);
    else if (format === 'csv') exportCsv(type);
    else if (format === 'json') exportJson(type);
    else if (format === 'vcf') exportVcf(type);
    else if (format === 'md') {
      const src = type === 'all' ? contacts : contacts.filter((c) => (c.card_type || 'business_card') === type);
      if (!src.length) { toast.info('Nothing to export for that filter.'); return; }
      const name = type === 'business_card' ? 'Business cards' : type === 'prospect_card' ? 'Prospect cards' : 'All contacts';
      toast.success(`Exported ${exportContactsLib(src as unknown as ExportContact[], 'md', name)}`);
    }
  };

  const chosenSelected = () => contacts.filter((c) => selected.has(c.id));

  // Export an arbitrary subset (selection / batch) in any format.
  const exportSubsetAs = (subset: Contact[], prefix: string, format: ExportFormat) => {
    if (subset.length === 0) {
      toast.info('Nothing to export.');
      return;
    }
    const stamp = new Date().toISOString().split('T')[0];
    if (format === 'xlsx') {
      const wb = buildExportRows(subset, 'all');
      XLSX.writeFile(wb, `${prefix}-${stamp}.xlsx`);
      toast.success(`Exported ${prefix}-${stamp}.xlsx`);
    } else if (format === 'csv') {
      const rows = flatRows(subset, 'all');
      const headers = Object.keys(rows[0] || {});
      const body = rows.map((r) => headers.map((h) => csvEscape((r as any)[h])).join(',')).join('\n');
      const csv = '﻿' + headers.join(',') + '\n' + body;
      triggerDownload(`${prefix}-${stamp}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    } else if (format === 'json') {
      triggerDownload(`${prefix}-${stamp}.json`, new Blob([JSON.stringify(flatRows(subset, 'all'), null, 2)], { type: 'application/json' }));
    } else if (format === 'md') {
      toast.success(`Exported ${exportContactsLib(subset as unknown as ExportContact[], 'md', prefix)}`);
    } else if (format === 'vcf') {
      const vcf = subset.map(contactToVcf).join('\r\n');
      triggerDownload(`${prefix}-${stamp}.vcf`, new Blob([vcf], { type: 'text/vcard;charset=utf-8;' }));
    }
  };

  const exportSelectedAs = (format: ExportFormat) =>
    exportSubsetAs(chosenSelected(), 'selected-contacts', format);

  // Batch helpers (#19)
  const filteredBatches = useMemo(() => {
    const map = new Map<string, { id: string; count: number; firstDate: string }>();
    filteredContacts.forEach((c) => {
      if (!c.batch_id) return;
      const existing = map.get(c.batch_id);
      if (existing) {
        existing.count += 1;
        if (c.created_at < existing.firstDate) existing.firstDate = c.created_at;
      } else {
        map.set(c.batch_id, { id: c.batch_id, count: 1, firstDate: c.created_at });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.firstDate.localeCompare(a.firstDate));
  }, [filteredContacts]);

  const exportBatchAs = (batchId: string, format: ExportFormat) => {
    const rows = filteredContacts.filter((c) => c.batch_id === batchId);
    const shortId = batchId.slice(0, 8);
    exportSubsetAs(rows, `batch-${shortId}`, format);
  };
  // Keep legacy name used elsewhere (defaults to xlsx).
  const exportBatch = (batchId: string) => exportBatchAs(batchId, 'xlsx');

  const clearFilters = () => {
    setSearchTerm('');
    setCardTypeFilter('all');
    setEventFilter('all');
    setCountryFilter('all');
    setSchoolFilter('all');
  };

  const hasActiveFilters =
    searchTerm !== '' || cardTypeFilter !== 'all' || eventFilter !== 'all' ||
    countryFilter !== 'all' || schoolFilter !== 'all';

  // Selection helpers
  const pageIds = pagedContacts.map((c) => c.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const togglePageSelection = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  };
  const toggleRowSelection = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Sheet handlers
  const openSheet = (contact: Contact) => {
    setSheetContact(contact);
    setSheetMode('view');
    setEditDraft(contact);
  };

  const closeSheet = () => {
    setSheetContact(null);
    setSheetMode('view');
    setEditDraft({});
  };

  const handleEditFieldChange = (field: keyof Contact, value: string) => {
    setEditDraft((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (!sheetContact) return;
    setSaving(true);
    const { id, created_at, source_user, ...updatable } = editDraft as Contact;
    try {
      const { error } = await supabase
        .from('contacts')
        .update(updatable)
        .eq('id', sheetContact.id);
      if (error) throw error;
      // Optimistic update
      setContacts((prev) =>
        prev.map((c) => (c.id === sheetContact.id ? { ...c, ...updatable } : c)),
      );
      setSheetContact((prev) => (prev ? { ...prev, ...updatable } : prev));
      setSheetMode('view');
      toast.success('Contact updated');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save contact.';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!sheetContact) return;
    try {
      const { error } = await supabase.from('contacts').delete().eq('id', sheetContact.id);
      if (error) throw error;
      setContacts((prev) => prev.filter((c) => c.id !== sheetContact.id));
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(sheetContact.id);
        return next;
      });
      toast.success('Contact deleted');
      closeSheet();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete contact.';
      toast.error(message);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading contacts...</p>
        </div>
      </div>
    );
  }

  const CardTypeBadge: React.FC<{ type?: string }> = ({ type }) =>
    type === 'prospect_card' ? (
      <Badge variant="default" className="text-xs">
        <GraduationCap className="h-3 w-3 mr-1" />
        Prospect
      </Badge>
    ) : (
      <Badge variant="outline" className="text-xs">
        <CreditCard className="h-3 w-3 mr-1" />
        Business
      </Badge>
    );

  const cellPad = compact ? 'py-1 px-2' : '';
  const cellText = compact ? 'text-xs' : 'text-sm';

  const renderTableRows = (rows: Contact[]) =>
    rows.map((contact) => {
      const school = contact.school_name || contact.current_school || '';
      const companyOrSchool = school || contact.company || '';
      const eventLabel = contact.event_name
        ? contact.event_date
          ? `${contact.event_name} (${fmtDateOnly(contact.event_date)})`
          : contact.event_name
        : '';
      return (
        <TableRow
          key={contact.id}
          className="cursor-pointer"
          onClick={() => openSheet(contact)}
        >
          <TableCell
            className={`w-10 ${cellPad}`}
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <Checkbox
              checked={selected.has(contact.id)}
              onCheckedChange={() => toggleRowSelection(contact.id)}
              aria-label="Select row"
            />
          </TableCell>
          <TableCell className={`font-medium ${cellPad} ${compact ? 'text-xs' : ''}`}>
            {contact.full_name || 'Unknown Name'}
            {contact.title && (
              <div className={`${compact ? 'text-[10px]' : 'text-xs'} text-muted-foreground truncate`}>
                {contact.title}
              </div>
            )}
          </TableCell>
          <TableCell className={`${cellText} ${cellPad}`}>{contact.email || '—'}</TableCell>
          <TableCell className={`${cellText} ${cellPad}`}>{contact.phone || '—'}</TableCell>
          <TableCell className={`${cellText} ${cellPad}`}>{companyOrSchool || '—'}</TableCell>
          <TableCell className={`${cellText} ${cellPad}`}>{eventLabel || '—'}</TableCell>
          <TableCell className={cellPad}>
            <CardTypeBadge type={contact.card_type} />
          </TableCell>
          <TableCell className={`${cellText} ${cellPad} text-muted-foreground whitespace-nowrap`}>
            {formatRelative(contact.created_at)}
          </TableCell>
        </TableRow>
      );
    });

  const tableHeader = (
    <TableHeader>
      <TableRow>
        <TableHead className="w-10">
          <Checkbox
            checked={allPageSelected}
            onCheckedChange={togglePageSelection}
            aria-label="Select all on page"
          />
        </TableHead>
        <TableHead>
          <button
            type="button"
            className="inline-flex items-center hover:text-foreground"
            onClick={() => toggleSort('full_name')}
          >
            Name {sortIcon('full_name')}
          </button>
        </TableHead>
        <TableHead>
          <button
            type="button"
            className="inline-flex items-center hover:text-foreground"
            onClick={() => toggleSort('email')}
          >
            Email {sortIcon('email')}
          </button>
        </TableHead>
        <TableHead>Phone</TableHead>
        <TableHead>School / Company</TableHead>
        <TableHead>Event</TableHead>
        <TableHead>Card type</TableHead>
        <TableHead>Created</TableHead>
      </TableRow>
    </TableHeader>
  );

  return (
    <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-4 sm:py-8">
          {onBack && (
            <Button onClick={onBack} variant="outline" size="sm" className="self-start sm:self-center">
              <ArrowLeft className="h-4 w-4 mr-2" />
              <span className="hidden sm:inline">Back to Scanner</span>
              <span className="sm:hidden">Back</span>
            </Button>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl sm:text-4xl font-bold bg-gradient-primary bg-clip-text text-transparent">
              My Cards
            </h1>
            <p className="text-muted-foreground text-sm sm:text-lg">
              {filteredContacts.length} of {contacts.length} card{contacts.length !== 1 ? 's' : ''}
              {eventFilter !== 'all' && ` • Filtered by: ${eventFilter}`}
            </p>
          </div>
          <div className="flex gap-2">
            {contacts.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Download className="h-4 w-4 mr-2" />
                    <span className="hidden sm:inline">Export</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-popover border z-50 w-56">
                  <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">
                    Export set
                  </DropdownMenuLabel>
                  {([
                    { key: 'all', label: 'All cards' },
                    { key: 'business_card', label: 'Business cards only' },
                    { key: 'prospect_card', label: 'Prospect cards only' },
                  ] as const).map(({ key, label }) => (
                    <DropdownMenuSub key={key}>
                      <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="bg-popover border z-50">
                        <DropdownMenuItem onClick={() => exportAs('xlsx', key)}>
                          Excel (.xlsx)
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => exportAs('csv', key)}>
                          CSV (.csv)
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => exportAs('md', key)}>
                          Markdown (.md)
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => exportAs('json', key)}>
                          JSON (.json)
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => exportAs('vcf', key)}>
                          vCard (.vcf)
                        </DropdownMenuItem>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  ))}
                  {filteredBatches.length === 1 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                          <Package className="h-4 w-4 mr-2" />
                          This batch ({filteredBatches[0].count} rows)
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="bg-popover border z-50">
                          <DropdownMenuItem onClick={() => exportBatchAs(filteredBatches[0].id, 'xlsx')}>Excel (.xlsx)</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportBatchAs(filteredBatches[0].id, 'csv')}>CSV (.csv)</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportBatchAs(filteredBatches[0].id, 'md')}>Markdown (.md)</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportBatchAs(filteredBatches[0].id, 'json')}>JSON (.json)</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportBatchAs(filteredBatches[0].id, 'vcf')}>vCard (.vcf)</DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    </>
                  )}
                  {filteredBatches.length > 1 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setBatchPickerOpen(true)}>
                        <Package className="h-4 w-4 mr-2" />
                        Export this batch...
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Search and Filter */}
        <Card className="shadow-card">
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-col gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search cards..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="default" className="sm:w-auto w-full">
                      <Filter className="h-4 w-4 mr-2" />
                      {cardTypeFilter === 'all'
                        ? 'All Cards'
                        : cardTypeFilter === 'business_card'
                        ? 'Business Cards'
                        : 'Prospect Cards'}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="bg-popover border z-50">
                    <DropdownMenuItem onClick={() => setCardTypeFilter('all')}>
                      <Filter className="h-4 w-4 mr-2" />
                      All Cards
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setCardTypeFilter('business_card')}>
                      <CreditCard className="h-4 w-4 mr-2" />
                      Business Cards
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setCardTypeFilter('prospect_card')}>
                      <GraduationCap className="h-4 w-4 mr-2" />
                      Prospect Cards
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="default" className="sm:w-auto w-full">
                      <Calendar className="h-4 w-4 mr-2" />
                      {eventFilter === 'all'
                        ? 'All Events'
                        : eventFilter === 'no-event'
                        ? 'No Event'
                        : eventFilter.length > 20
                        ? eventFilter.substring(0, 20) + '...'
                        : eventFilter}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="bg-popover border z-50 max-w-80">
                    <DropdownMenuItem onClick={() => setEventFilter('all')}>
                      <Calendar className="h-4 w-4 mr-2" />
                      All Events
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setEventFilter('no-event')}>
                      <Filter className="h-4 w-4 mr-2" />
                      No Event
                    </DropdownMenuItem>
                    {uniqueEvents.length > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        {uniqueEvents.map((event) => (
                          <DropdownMenuItem key={event} onClick={() => setEventFilter(event)}>
                            <School className="h-4 w-4 mr-2" />
                            <span className="truncate">{event}</span>
                          </DropdownMenuItem>
                        ))}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                {([
                  { label: 'Countries', icon: Globe, value: countryFilter, set: setCountryFilter, options: countryOptions },
                  { label: 'Schools', icon: School, value: schoolFilter, set: setSchoolFilter, options: schoolOptions },
                ] as const).map(({ label, icon: Icon, value, set, options }) => (
                  <DropdownMenu key={label}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="default" className="sm:w-auto w-full">
                        <Icon className="h-4 w-4 mr-2" />
                        {value === 'all'
                          ? `All ${label}`
                          : value === 'unknown'
                          ? `Unknown ${label.slice(0, -1).replace(/ie$/, 'y').toLowerCase()}`
                          : (() => {
                              const shown = options.find((o) => o.key === value)?.value ?? value;
                              return shown.length > 20 ? shown.substring(0, 20) + '...' : shown;
                            })()}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="bg-popover border z-50 max-w-80 max-h-80 overflow-y-auto">
                      <DropdownMenuItem onClick={() => set('all')}>All {label.toLowerCase()}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => set('unknown')}>Unknown</DropdownMenuItem>
                      {options.length > 0 && <DropdownMenuSeparator />}
                      {options.map((o) => (
                        <DropdownMenuItem key={o.key} onClick={() => set(o.key)}>
                          <span className="truncate flex-1">{o.value}</span>
                          <span className="ml-3 font-mono text-xs text-muted-foreground">{o.count}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ))}

                <div className="flex items-center gap-4 sm:ml-auto">
                  <div className="flex items-center gap-2">
                    <Switch
                      id="group-by-event"
                      checked={groupByEvent}
                      onCheckedChange={setGroupByEvent}
                    />
                    <Label htmlFor="group-by-event" className="text-sm">
                      Group by event
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      id="compact-rows"
                      checked={compact}
                      onCheckedChange={setCompact}
                    />
                    <Label htmlFor="compact-rows" className="text-sm">
                      Compact
                    </Label>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Selection bar */}
        {selected.size > 0 && (
          <div className="flex items-center justify-between rounded-md border bg-muted/50 px-4 py-2">
            <div className="text-sm">
              <span className="font-medium">{selected.size}</span> selected
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm">
                    <Download className="h-4 w-4 mr-2" />
                    Export selected
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-popover border z-50">
                  <DropdownMenuItem onClick={() => exportSelectedAs('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportSelectedAs('csv')}>CSV (.csv)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportSelectedAs('md')}>Markdown (.md)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportSelectedAs('json')}>JSON (.json)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportSelectedAs('vcf')}>vCard (.vcf)</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )}

        {/* Table */}
        {filteredContacts.length === 0 ? (
          <Card className="shadow-card">
            <CardContent className="py-12 sm:py-16 text-center px-4 sm:px-6">
              {hasActiveFilters ? (
                <div className="flex flex-col items-center gap-3">
                  <Search className="h-12 w-12 text-muted-foreground opacity-60" />
                  <h3 className="text-lg font-semibold">No contacts match these filters</h3>
                  <Button onClick={clearFilters} variant="outline" className="mt-2">
                    Clear filters
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex items-end gap-2">
                    <Users className="h-8 w-8 text-muted-foreground opacity-60" />
                    <Scan className="h-14 w-14 text-primary" />
                    <Mail className="h-8 w-8 text-muted-foreground opacity-60" />
                  </div>
                  <h3 className="text-lg font-semibold">No contacts yet</h3>
                  <p className="text-sm text-muted-foreground">
                    Scan your first card to get started
                  </p>
                  {onBack && (
                    <Button onClick={onBack} className="mt-2">
                      <ArrowLeft className="h-4 w-4 mr-2" />
                      Back to scanner
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ) : groupByEvent && groupedPaged ? (
          <div className="space-y-6">
            {Object.entries(groupedPaged).map(([groupName, groupContacts]) => (
              <Card key={groupName} className="shadow-card">
                <CardContent className="p-0">
                  <div className="flex items-center gap-2 px-4 py-3 border-b">
                    {groupName === 'No Event' ? (
                      <Filter className="h-4 w-4" />
                    ) : (
                      <Calendar className="h-4 w-4" />
                    )}
                    <h3 className="font-semibold">{groupName}</h3>
                    <Badge variant="secondary" className="ml-2">
                      {groupContacts.length}
                    </Badge>
                  </div>
                  <Table>
                    {tableHeader}
                    <TableBody>{renderTableRows(groupContacts)}</TableBody>
                  </Table>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="shadow-card">
            <CardContent className="p-0">
              <Table>
                {tableHeader}
                <TableBody>{renderTableRows(pagedContacts)}</TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Pagination */}
        {!groupByEvent && sortedContacts.length > PAGE_SIZE && (
          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              Page {page} of {totalPages} • {sortedContacts.length} results
            </div>
            <Pagination className="mx-0 w-auto justify-end">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setPage((p) => Math.max(1, p - 1));
                    }}
                    className={page === 1 ? 'pointer-events-none opacity-50' : ''}
                  />
                </PaginationItem>
                <PaginationItem>
                  <PaginationLink href="#" isActive>
                    {page}
                  </PaginationLink>
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      setPage((p) => Math.min(totalPages, p + 1));
                    }}
                    className={page === totalPages ? 'pointer-events-none opacity-50' : ''}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        )}

      {/* Batch picker dialog */}
      <Dialog open={batchPickerOpen} onOpenChange={setBatchPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export a batch</DialogTitle>
            <DialogDescription>
              Pick a batch to export. Batches are computed from the current filtered rows.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 overflow-y-auto divide-y">
            {filteredBatches.map((b) => (
              <div
                key={b.id}
                className="w-full flex items-center justify-between py-3 px-2 hover:bg-muted/50"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Package className="h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      Batch {b.id.slice(0, 8)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      First: {new Date(b.firstDate).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="secondary">{b.count}</Badge>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline">
                        <Download className="h-3.5 w-3.5 mr-1.5" />
                        Export
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="bg-popover border z-50">
                      <DropdownMenuItem onClick={() => { exportBatchAs(b.id, 'xlsx'); setBatchPickerOpen(false); }}>Excel (.xlsx)</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { exportBatchAs(b.id, 'csv'); setBatchPickerOpen(false); }}>CSV (.csv)</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { exportBatchAs(b.id, 'md'); setBatchPickerOpen(false); }}>Markdown (.md)</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { exportBatchAs(b.id, 'json'); setBatchPickerOpen(false); }}>JSON (.json)</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { exportBatchAs(b.id, 'vcf'); setBatchPickerOpen(false); }}>vCard (.vcf)</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchPickerOpen(false)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Contact detail/edit sheet */}
      <Sheet open={!!sheetContact} onOpenChange={(open) => !open && closeSheet()}>
        <SheetContent side="right" className="sm:max-w-xl w-full overflow-y-auto">
          {sheetContact && (
            <>
              <SheetHeader>
                <div className="flex items-start justify-between gap-3 pr-8">
                  <SheetTitle className="truncate">
                    {sheetContact.full_name || 'Unknown Name'}
                  </SheetTitle>
                  <CardTypeBadge type={sheetContact.card_type} />
                </div>
              </SheetHeader>

              <div className="mt-6 space-y-6">
                {sheetMode === 'view' ? (
                  <>
                    <section>
                      <h4 className="text-sm font-semibold mb-2 text-muted-foreground uppercase tracking-wide">
                        Contact Info
                      </h4>
                      <dl className="grid grid-cols-3 gap-y-2 text-sm">
                        <dt className="text-muted-foreground">Title</dt>
                        <dd className="col-span-2">{sheetContact.title || '—'}</dd>
                        <dt className="text-muted-foreground">Company</dt>
                        <dd className="col-span-2">{sheetContact.company || '—'}</dd>
                        <dt className="text-muted-foreground">Email</dt>
                        <dd className="col-span-2 break-all">{sheetContact.email || '—'}</dd>
                        <dt className="text-muted-foreground">Phone</dt>
                        <dd className="col-span-2">{sheetContact.phone || '—'}</dd>
                      </dl>
                    </section>

                    <section>
                      <h4 className="text-sm font-semibold mb-2 text-muted-foreground uppercase tracking-wide">
                        Address
                      </h4>
                      <dl className="grid grid-cols-3 gap-y-2 text-sm">
                        <dt className="text-muted-foreground">Address</dt>
                        <dd className="col-span-2">{sheetContact.address_line || '—'}</dd>
                        <dt className="text-muted-foreground">City</dt>
                        <dd className="col-span-2">{sheetContact.city || '—'}</dd>
                        <dt className="text-muted-foreground">State/Region</dt>
                        <dd className="col-span-2">{sheetContact.state_region || '—'}</dd>
                        <dt className="text-muted-foreground">Postal Code</dt>
                        <dd className="col-span-2">{sheetContact.postal_code || '—'}</dd>
                        <dt className="text-muted-foreground">Country</dt>
                        <dd className="col-span-2">{sheetContact.country || '—'}</dd>
                      </dl>
                    </section>

                    {sheetContact.card_type === 'prospect_card' && (
                      <section>
                        <h4 className="text-sm font-semibold mb-2 text-muted-foreground uppercase tracking-wide">
                          Prospect
                        </h4>
                        <dl className="grid grid-cols-3 gap-y-2 text-sm">
                          <dt className="text-muted-foreground">Gender</dt>
                          <dd className="col-span-2">{sheetContact.gender || '—'}</dd>
                          <dt className="text-muted-foreground">First Name</dt>
                          <dd className="col-span-2">{sheetContact.first_name || '—'}</dd>
                          <dt className="text-muted-foreground">Middle Name</dt>
                          <dd className="col-span-2">{sheetContact.middle_name || '—'}</dd>
                          <dt className="text-muted-foreground">Last Name</dt>
                          <dd className="col-span-2">{sheetContact.last_name || '—'}</dd>
                          <dt className="text-muted-foreground">Preferred First</dt>
                          <dd className="col-span-2">
                            {sheetContact.preferred_first_name || '—'}
                          </dd>
                          <dt className="text-muted-foreground">Date of Birth</dt>
                          <dd className="col-span-2">{sheetContact.date_of_birth || '—'}</dd>
                          <dt className="text-muted-foreground">Citizenship</dt>
                          <dd className="col-span-2">
                            {sheetContact.country_of_citizenship || '—'}
                          </dd>
                          <dt className="text-muted-foreground">Current School</dt>
                          <dd className="col-span-2">{sheetContact.current_school || '—'}</dd>
                          <dt className="text-muted-foreground">Entry Year</dt>
                          <dd className="col-span-2">
                            {sheetContact.year_entering_university || '—'}
                          </dd>
                          <dt className="text-muted-foreground">Entry Status</dt>
                          <dd className="col-span-2">{sheetContact.entry_status || '—'}</dd>
                        </dl>
                      </section>
                    )}

                    <section>
                      <h4 className="text-sm font-semibold mb-2 text-muted-foreground uppercase tracking-wide">
                        Metadata
                      </h4>
                      <dl className="grid grid-cols-3 gap-y-2 text-sm">
                        <dt className="text-muted-foreground">Event</dt>
                        <dd className="col-span-2">{sheetContact.event_name || '—'}</dd>
                        <dt className="text-muted-foreground">Event Date</dt>
                        <dd className="col-span-2">{sheetContact.event_date || '—'}</dd>
                        <dt className="text-muted-foreground">School</dt>
                        <dd className="col-span-2">{sheetContact.school_name || '—'}</dd>
                        <dt className="text-muted-foreground">Created</dt>
                        <dd className="col-span-2">
                          {new Date(sheetContact.created_at).toLocaleString()}
                        </dd>
                        <dt className="text-muted-foreground">Notes</dt>
                        <dd className="col-span-2 whitespace-pre-wrap">
                          {sheetContact.notes || '—'}
                        </dd>
                      </dl>
                    </section>
                  </>
                ) : (
                  <form
                    className="space-y-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSave();
                    }}
                  >
                    {(
                      [
                        ['full_name', 'Full Name'],
                        ['title', 'Title'],
                        ['company', 'Company'],
                        ['email', 'Email'],
                        ['phone', 'Phone'],
                        ['address_line', 'Address'],
                        ['city', 'City'],
                        ['state_region', 'State/Region'],
                        ['postal_code', 'Postal Code'],
                        ['country', 'Country'],
                        ['event_name', 'Event Name'],
                        ['event_date', 'Event Date'],
                        ['school_name', 'School Name'],
                        ['notes', 'Notes'],
                      ] as Array<[keyof Contact, string]>
                    ).map(([field, label]) => (
                      <div key={field} className="space-y-1">
                        <Label htmlFor={`edit-${field}`} className="text-xs">
                          {label}
                        </Label>
                        <Input
                          id={`edit-${field}`}
                          value={(editDraft[field] as string) || ''}
                          onChange={(e) => handleEditFieldChange(field, e.target.value)}
                        />
                      </div>
                    ))}
                    {sheetContact.card_type === 'prospect_card' &&
                      (
                        [
                          ['gender', 'Gender'],
                          ['first_name', 'First Name'],
                          ['middle_name', 'Middle Name'],
                          ['last_name', 'Last Name'],
                          ['preferred_first_name', 'Preferred First Name'],
                          ['date_of_birth', 'Date of Birth'],
                          ['country_of_citizenship', 'Country of Citizenship'],
                          ['current_school', 'Current School'],
                          ['year_entering_university', 'Year Entering University'],
                          ['entry_status', 'Entry Status'],
                        ] as Array<[keyof Contact, string]>
                      ).map(([field, label]) => (
                        <div key={field} className="space-y-1">
                          <Label htmlFor={`edit-${field}`} className="text-xs">
                            {label}
                          </Label>
                          <Input
                            id={`edit-${field}`}
                            value={(editDraft[field] as string) || ''}
                            onChange={(e) => handleEditFieldChange(field, e.target.value)}
                          />
                        </div>
                      ))}
                  </form>
                )}
              </div>

              <SheetFooter className="mt-8 flex-row justify-between gap-2 sm:justify-between">
                {sheetMode === 'view' ? (
                  <>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" size="sm">
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete contact?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This permanently removes {sheetContact.full_name || 'this contact'}.
                            This action cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                    <div className="flex gap-2 flex-wrap">
                      <Button variant="outline" size="sm" onClick={closeSheet}>
                        Close
                      </Button>
                      {sheetContact.email && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setComposeOpen(true)}
                        >
                          <Mail className="h-4 w-4 mr-2" />
                          Send email
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => {
                          setEditDraft(sheetContact);
                          setSheetMode('edit');
                        }}
                      >
                        <Edit className="h-4 w-4 mr-2" />
                        Edit
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditDraft(sheetContact);
                        setSheetMode('view');
                      }}
                      disabled={saving}
                    >
                      Cancel
                    </Button>
                    <Button size="sm" onClick={handleSave} disabled={saving}>
                      {saving ? 'Saving...' : 'Save'}
                    </Button>
                  </>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      {sheetContact?.email && (
        <ComposeEmailDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          contactId={sheetContact.id}
          toEmail={sheetContact.email}
          toName={sheetContact.full_name}
        />
      )}
    </div>
  );
};

export default ContactsList;
