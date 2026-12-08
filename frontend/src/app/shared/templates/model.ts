import type { SheetData } from '../../features/inventory/sheet';

export type ElementType = 'text' | 'value' | 'logo' | 'picture' | 'box' | 'line' | 'company' | 'party' | 'details' | 'items'
  | 'totals' | 'notes' | 'extras' | 'signature' | 'qr' | 'fiscal' | 'footer';

/** One thing on the page. Positions and sizes are millimetres from the top left corner; text size is in points. */
export interface Element {
  type: ElementType; x: number; y: number; w: number; h: number; locked: boolean;
  font: 'sans' | 'arial' | 'verdana' | 'trebuchet' | 'georgia' | 'times' | 'mono';
  size: number; color: string; bold: boolean; italic: boolean; underline: boolean; upper: boolean;
  align: 'left' | 'center' | 'right'; valign: 'top' | 'middle' | 'bottom'; spacing: number; lineHeight: number;
  fill: string; fill2: string; gradient: 'right' | 'down' | 'diagonal'; borderColor: string; borderWidth: number; radius: number; padding: number; opacity: number;
  text: string; field: string; shape: 'box' | 'ellipse'; tableStyle: 'lines' | 'striped' | 'grid' | 'plain'; headFill: string; headColor: string; numbers: boolean;
  /** How a logo or picture fills its box. */
  fit: 'contain' | 'cover' | 'stretch';
  src?: string;
}
export interface Template { page: { size: 'A4' | 'letter' | 'receipt'; color: string; accent: string }; elements: Element[] }

export const PAGE_SIZES = { A4: [210, 297], letter: [216, 279], receipt: [80, 200] } as const;

export const FONTS: Record<Element['font'], string> = {
  sans: 'Inter, "Segoe UI", sans-serif', arial: 'Arial, sans-serif', verdana: 'Verdana, sans-serif', trebuchet: '"Trebuchet MS", sans-serif',
  georgia: 'Georgia, serif', times: '"Times New Roman", serif', mono: 'Consolas, "Courier New", monospace',
};

/** What can be added, with its starting size and a word about it. */
export const TOOLS: { type: ElementType; name: string; about: string; icon: string; w: number; h: number }[] = [
  { type: 'text', name: 'Text', about: 'Any words, with {placeholders}', icon: 'pencil', w: 70, h: 8 },
  { type: 'value', name: 'Invoice value', about: 'One value: number, date, total…', icon: 'hash', w: 80, h: 7 },
  { type: 'logo', name: 'Logo', about: 'Your company logo', icon: 'building', w: 50, h: 28 },
  { type: 'picture', name: 'Picture', about: 'Background, stamp, signature', icon: 'download', w: 50, h: 30 },
  { type: 'box', name: 'Box / circle', about: 'Colours, gradients, rounded corners', icon: 'columns', w: 60, h: 25 },
  { type: 'line', name: 'Line', about: 'Divider', icon: 'selector', w: 182, h: 1 },
  { type: 'company', name: 'Company details', about: 'Name, address, contacts, tax numbers', icon: 'home', w: 90, h: 32 },
  { type: 'party', name: 'Customer / supplier', about: 'Who it is addressed to', icon: 'users', w: 90, h: 32 },
  { type: 'details', name: 'Dates and reference', about: 'Date, due, currency, status', icon: 'calendar', w: 80, h: 24 },
  { type: 'items', name: 'Items table', about: 'The lines; grows down the page', icon: 'list', w: 182, h: 45 },
  { type: 'totals', name: 'Totals', about: 'Net, tax and total', icon: 'chart', w: 80, h: 26 },
  { type: 'notes', name: 'Notes', about: 'Notes on the document', icon: 'book', w: 100, h: 12 },
  { type: 'extras', name: 'Bank details and terms', about: 'From your settings', icon: 'cash', w: 100, h: 24 },
  { type: 'signature', name: 'Signature line', about: 'Name, signature and date', icon: 'check', w: 182, h: 14 },
  { type: 'qr', name: 'ZIMRA QR', about: 'Shown once fiscalised', icon: 'qr', w: 28, h: 28 },
  { type: 'fiscal', name: 'Fiscal details', about: 'Receipt numbers and verify link', icon: 'receipt', w: 100, h: 22 },
  { type: 'footer', name: 'Footer', about: 'Your footer note', icon: 'mail', w: 182, h: 8 },
];

export const VALUES: [string, string][] = [
  ['title', 'Document title (Fiscal tax invoice…)'], ['number', 'Document number'], ['date', 'Date'], ['due', 'Due date'], ['currency', 'Currency'],
  ['reference', 'Reference'], ['party', 'Customer / supplier name'], ['partyDetails', 'Customer / supplier address'], ['total', 'Total'],
  ['company', 'Company name'], ['address', 'Company address'], ['phone', 'Company phone'], ['email', 'Company email'], ['website', 'Website'],
  ['tin', 'Company TIN'], ['vat', 'Company VAT number'], ['bp', 'BP number'], ['branch', 'Branch'],
];

export const DOCUMENT_TYPES: [string, string][] = [
  ['*', 'All documents'], ['invoice', 'Sales invoice'], ['proforma', 'Proforma invoice'], ['quotation', 'Quotation'], ['sales-order', 'Sales order'],
  ['delivery-note', 'Delivery note'], ['credit-note', 'Credit note'], ['customer-debit-note', 'Customer debit note'], ['till-receipt', 'Till receipt (point of sale)'], ['purchase-order', 'Purchase order'], ['purchase-receipt', 'Purchase receipt'],
  ['purchase-invoice', 'Purchase invoice'], ['debit-note', 'Debit note'], ['receipt', 'Receipts'], ['transfer-note', 'Transfer notes'],
  ['payslip', 'Payslip'], ['loan-schedule', 'Loan schedule'], ['statement', 'Rent statement'],
];

const TYPE_OF_TITLE: Record<string, string> = {
  'Fiscal tax invoice': 'invoice', 'Tax invoice': 'invoice', Invoice: 'invoice', 'Proforma invoice': 'proforma', Quotation: 'quotation', 'Sales order': 'sales-order',
  'Delivery note': 'delivery-note', 'Fiscal credit note': 'credit-note', 'Fiscal debit note': 'customer-debit-note', 'Customer debit note': 'customer-debit-note', 'Credit note': 'credit-note', 'Purchase order': 'purchase-order', 'Purchase receipt': 'purchase-receipt',
  'Purchase invoice': 'purchase-invoice', 'Debit note': 'debit-note', 'Currency exchange receipt': 'receipt', 'Repayment receipt': 'receipt',
  'Stock transfer note': 'transfer-note', 'Money transfer note': 'transfer-note', Payslip: 'payslip', 'Loan schedule': 'loan-schedule',
  'Rent statement': 'statement',
};
export const typeOf = (data: SheetData): string => data.type ?? TYPE_OF_TITLE[data.title] ?? '*';

export function element(type: ElementType, x: number, y: number, w: number, h: number, extra: Partial<Element> = {}): Element {
  return {
    type, x, y, w, h, locked: false, font: 'sans', size: 10, color: '#0f172a', bold: false, italic: false, underline: false, upper: false,
    align: 'left', valign: 'top', spacing: 0, lineHeight: 1.35, fill: '', fill2: '', gradient: 'right', borderColor: '', borderWidth: 0, radius: 0,
    padding: 0, opacity: 1, text: '', field: type === 'value' ? 'number' : '', shape: 'box', tableStyle: 'lines', headFill: '', headColor: '#ffffff', numbers: false, fit: 'contain', ...extra,
  };
}

const e = element;
const page = (accent: string, size: Template['page']['size'] = 'A4'): Template['page'] => ({ size, color: '#ffffff', accent });

/** Everything below the items table, shared by the A4 styles. */
const foot = (accent: string, font: Element['font'] = 'sans'): Element[] => [
  e('totals', 116, 168, 80, 26, { font }), e('extras', 14, 168, 96, 24, { font, size: 9 }), e('qr', 14, 198, 28, 28),
  e('fiscal', 46, 198, 120, 28, { font, size: 8, color: '#475569' }), e('notes', 14, 230, 182, 12, { font }),
  e('signature', 14, 246, 182, 14, { font, size: 9 }), e('footer', 14, 266, 182, 8, { font, align: 'center', size: 9, color: accent }),
];

/** Starting points. "Classic" is also what prints when no design has been made the default. */
export const PRESETS: { name: string; template: Template }[] = [
  {
    name: 'Classic', template: {
      page: page('#0b2a66'), elements: [
        e('logo', 14, 10, 45, 22), e('company', 14, 34, 95, 34), e('value', 110, 10, 86, 11, { field: 'title', size: 20, bold: true, upper: true, align: 'right', color: '#0b2a66' }),
        e('value', 110, 22, 86, 7, { field: 'number', bold: true, align: 'right', size: 11 }), e('line', 14, 71, 182, 1.2, { fill: '#0b2a66' }),
        e('party', 14, 76, 95, 32), e('details', 116, 76, 80, 32, { align: 'right' }), e('items', 14, 112, 182, 50, { tableStyle: 'lines' }), ...foot('#64748b'),
      ],
    },
  },
  {
    name: 'Fiscal rose', template: {
      page: page('#9d174d'), elements: [
        e('box', 0, 0, 210, 44, { fill: '#fdf2f8', fill2: '#fce7f3' }), e('logo', 14, 9, 48, 26),
        e('value', 68, 10, 128, 12, { field: 'company', font: 'georgia', size: 22, bold: true, upper: true, spacing: 0.15, color: '#831843' }),
        e('text', 68, 25, 128, 7, { text: 'Your slogan here', font: 'georgia', italic: true, size: 11, color: '#9d174d' }),
        e('text', 14, 48, 182, 16, { text: '{address}\nTIN: {tin}   VAT: {vat}\n{phone}  {email}', color: '#831843', fill: '#fdf2f8', radius: 3, padding: 2, size: 9 }),
        e('value', 36, 68, 138, 11, { field: 'title', font: 'georgia', size: 18, bold: true, upper: true, spacing: 0.2, align: 'center', valign: 'middle', color: '#ffffff', fill: '#9d174d', fill2: '#db2777', radius: 6 }),
        e('party', 14, 83, 105, 30, { borderColor: '#f9a8d4', borderWidth: 0.3, radius: 3, padding: 3 }),
        e('box', 122, 83, 74, 30, { fill: '#fdf2f8', radius: 3 }), e('value', 125, 86, 68, 7, { field: 'number', text: 'Invoice No:' }),
        e('value', 125, 93, 68, 7, { field: 'date', text: 'Invoice Date:' }), e('value', 125, 100, 68, 7, { field: 'currency', text: 'Currency:' }),
        e('items', 14, 117, 182, 45, { tableStyle: 'striped', numbers: true }), ...foot('#9d174d'),
      ],
    },
  },
  {
    name: 'Modern band', template: {
      page: page('#0f766e'), elements: [
        e('box', 0, 0, 210, 38, { fill: '#0f766e', fill2: '#115e59', gradient: 'diagonal' }),
        e('value', 14, 9, 120, 13, { field: 'title', size: 24, bold: true, upper: true, color: '#ffffff' }),
        e('value', 14, 23, 120, 8, { field: 'number', size: 12, color: '#ccfbf1' }), e('logo', 146, 7, 50, 24, { align: 'right' }),
        e('company', 14, 43, 95, 34), e('details', 116, 43, 80, 28, { align: 'right', fill: '#f0fdfa', radius: 2, padding: 3 }),
        e('party', 14, 80, 120, 28, { borderColor: '#0f766e', padding: 3 }), e('items', 14, 112, 182, 50, { tableStyle: 'striped' }), ...foot('#0f766e'),
      ],
    },
  },
  {
    name: 'Minimal', template: {
      page: page('#111827'), elements: [
        e('logo', 80, 8, 50, 18, { align: 'center' }), e('value', 14, 29, 182, 10, { field: 'title', font: 'georgia', size: 18, align: 'center', upper: true, spacing: 0.25 }),
        e('value', 14, 40, 182, 7, { field: 'number', font: 'georgia', align: 'center' }), e('company', 14, 50, 182, 28, { font: 'georgia', align: 'center', size: 9 }),
        e('line', 14, 80, 182, 0.4, { fill: '#111827' }), e('party', 14, 84, 100, 26, { font: 'georgia' }), e('details', 120, 84, 76, 26, { font: 'georgia', align: 'right' }),
        e('items', 14, 114, 182, 48, { tableStyle: 'plain', font: 'georgia' }), ...foot('#111827', 'georgia'),
      ],
    },
  },
  {
    name: 'Till receipt (80mm)', template: {
      page: page('#000000', 'receipt'), elements: [
        e('company', 3, 3, 74, 28, { font: 'mono', align: 'center', size: 8 }), e('value', 3, 33, 74, 6, { field: 'title', font: 'mono', align: 'center', bold: true, upper: true }),
        e('value', 3, 39, 74, 5, { field: 'number', font: 'mono', align: 'center', size: 8 }), e('details', 3, 45, 74, 16, { font: 'mono', size: 8 }),
        e('party', 3, 62, 74, 12, { font: 'mono', size: 8 }), e('items', 3, 76, 74, 30, { font: 'mono', size: 7, tableStyle: 'plain' }),
        e('totals', 3, 108, 74, 20, { font: 'mono', size: 9 }), e('qr', 26, 130, 28, 28), e('fiscal', 3, 160, 74, 22, { font: 'mono', size: 7, align: 'center' }),
        e('footer', 3, 184, 74, 8, { font: 'mono', size: 8, align: 'center' }),
      ],
    },
  },
];

export const SAMPLE: SheetData = {
  title: 'Fiscal tax invoice', number: 'INV/HO/2026/00042', party: ['Bill to', 'Sample Customer (Pvt) Ltd'],
  partyDetails: ['12 Example Road, Harare', 'TIN: 9876543210', 'accounts@example.com'],
  facts: [['Date', '2026-03-05'], ['Due', '2026-04-04'], ['Currency', 'USD'], ['Reference', 'PO-118']],
  headings: ['Description', 'HS Code', 'Quantity', 'Unit price', 'Tax %', 'Amount'],
  rows: [['Sample product A', '85456852', 2, '50.00', '15', '100.00'], ['Sample product B (exempt)', '19059010', 1, '20.00', 'Exempt', '20.00']],
  totals: [['Net', '120.00'], ['Tax', '15.00'], ['Total USD', '135.00']],
  notes: 'Thank you for your business.',
  blocks: [['Bank details', 'USD: Example Bank, Main branch, 0123456789'], ['Terms', 'Payment within 30 days.']],
  signature: 'Received by',
  fiscal: { deviceId: '39178', receiptGlobalNo: 1234, fiscalDayNo: 3, receiptId: '987654', qrUrl: 'https://fdmstest.zimra.co.zw/000003917805032026000000123489AB12CD34EF5670' },
};
