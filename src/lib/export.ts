/* Shared contact export: Excel, CSV, Markdown, JSON, vCard. */
import * as XLSX from 'xlsx';

export type ExportFormat = 'xlsx' | 'csv' | 'md' | 'json' | 'vcf';

export const EXPORT_FORMATS: { value: ExportFormat; label: string }[] = [
  { value: 'xlsx', label: 'Excel (.xlsx)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'json', label: 'JSON (.json)' },
  { value: 'vcf', label: 'vCard (.vcf)' },
];

// Loose contact shape: anything with the usual contact columns.
export type ExportContact = Record<string, unknown> & {
  full_name?: string | null; first_name?: string | null; middle_name?: string | null; last_name?: string | null;
  email?: string | null; phone?: string | null; title?: string | null; company?: string | null;
  address_line?: string | null; city?: string | null; state_region?: string | null; postal_code?: string | null;
  country?: string | null; country_of_citizenship?: string | null; current_school?: string | null;
  school_name?: string | null; year_entering_university?: string | null; event_name?: string | null;
  date_of_birth?: string | null; notes?: string | null; card_type?: string | null; created_at?: string | null;
};

const COLUMNS: [string, (c: ExportContact) => string][] = [
  ['Card type', (c) => (c.card_type === 'prospect_card' ? 'Prospect' : c.card_type === 'business_card' ? 'Business' : '')],
  ['Full name', (c) => c.full_name || [c.first_name, c.middle_name, c.last_name].filter(Boolean).join(' ')],
  ['First name', (c) => c.first_name || ''],
  ['Last name', (c) => c.last_name || ''],
  ['Email', (c) => c.email || ''],
  ['Phone', (c) => c.phone || ''],
  ['Date of birth', (c) => c.date_of_birth || ''],
  ['Title', (c) => c.title || ''],
  ['Company', (c) => c.company || ''],
  ['Current school', (c) => c.current_school || ''],
  ['Year entering university', (c) => c.year_entering_university || ''],
  ['Country of citizenship', (c) => c.country_of_citizenship || ''],
  ['Address', (c) => c.address_line || ''],
  ['City', (c) => c.city || ''],
  ['State/Region', (c) => c.state_region || ''],
  ['Postal code', (c) => c.postal_code || ''],
  ['Country', (c) => c.country || ''],
  ['Event', (c) => c.event_name || ''],
  ['Tagged school', (c) => c.school_name || ''],
  ['Notes', (c) => c.notes || ''],
  ['Date added', (c) => (c.created_at ? new Date(c.created_at).toLocaleDateString() : '')],
];

export const toTable = (list: ExportContact[]) =>
  list.map((c) => Object.fromEntries(COLUMNS.map(([h, f]) => [h, f(c)])));

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function toCsv(list: ExportContact[]) {
  const head = COLUMNS.map(([h]) => h);
  const rows = list.map((c) => COLUMNS.map(([, f]) => csvCell(f(c))).join(','));
  return '\ufeff' + [head.join(','), ...rows].join('\n'); // BOM so Excel reads UTF-8
}

// Markdown: drop columns that are empty for every row so the table stays readable.
export function toMarkdown(list: ExportContact[], title: string) {
  const used = COLUMNS.filter(([, f]) => list.some((c) => f(c)));
  const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const lines = [
    `# ${title}`,
    '',
    `${list.length} contact${list.length === 1 ? '' : 's'}, exported ${new Date().toLocaleString()}`,
    '',
    `| ${used.map(([h]) => h).join(' | ')} |`,
    `| ${used.map(() => '---').join(' | ')} |`,
    ...list.map((c) => `| ${used.map(([, f]) => cell(f(c))).join(' | ')} |`),
    '',
  ];
  return lines.join('\n');
}

const vEsc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

export function toVcf(list: ExportContact[]) {
  return list.map((c) => {
    const first = c.first_name || '', last = c.last_name || '', middle = c.middle_name || '';
    const fn = c.full_name || [first, middle, last].filter(Boolean).join(' ');
    const l = ['BEGIN:VCARD', 'VERSION:3.0'];
    if (fn) l.push(`FN:${vEsc(fn)}`);
    l.push(`N:${vEsc(last)};${vEsc(first)};${vEsc(middle)};;`);
    if (c.company) l.push(`ORG:${vEsc(c.company)}`);
    if (c.title) l.push(`TITLE:${vEsc(c.title)}`);
    if (c.email) l.push(`EMAIL;TYPE=INTERNET:${vEsc(c.email)}`);
    if (c.phone) l.push(`TEL;TYPE=CELL:${vEsc(c.phone)}`);
    if (c.address_line || c.city || c.country) l.push(`ADR:;;${vEsc(c.address_line || '')};${vEsc(c.city || '')};${vEsc(c.state_region || '')};${vEsc(c.postal_code || '')};${vEsc(c.country || '')}`);
    if (c.date_of_birth) l.push(`BDAY:${vEsc(c.date_of_birth)}`);
    const note = [c.notes, c.event_name && `Event: ${c.event_name}`, (c.current_school || c.school_name) && `School: ${c.current_school || c.school_name}`].filter(Boolean).join('; ');
    if (note) l.push(`NOTE:${vEsc(note)}`);
    l.push('END:VCARD');
    return l.join('\r\n');
  }).join('\r\n');
}

export function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'contacts';

/** Export a list of contacts in the given format. Returns the file name. */
export function exportContacts(list: ExportContact[], format: ExportFormat, name: string): string {
  const base = `${slug(name)}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toTable(list)), 'Contacts');
    XLSX.writeFile(wb, `${base}.xlsx`);
    return `${base}.xlsx`;
  }
  const [body, type] =
    format === 'csv' ? [toCsv(list), 'text/csv;charset=utf-8']
    : format === 'md' ? [toMarkdown(list, name), 'text/markdown;charset=utf-8']
    : format === 'json' ? [JSON.stringify(list, null, 2), 'application/json']
    : [toVcf(list), 'text/vcard;charset=utf-8'];
  download(`${base}.${format}`, new Blob([body], { type }));
  return `${base}.${format}`;
}
