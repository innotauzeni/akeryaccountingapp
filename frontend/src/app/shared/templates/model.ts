import type { SheetData } from '../../features/inventory/sheet';

export type BlockType = 'logo' | 'company' | 'title' | 'party' | 'facts' | 'items' | 'totals' | 'notes' | 'extras' | 'text' | 'image' | 'signature' | 'line' | 'spacer' | 'footer';
export interface Block {
  type: BlockType;
  width: 'full' | 'half' | 'third' | 'two-thirds';
  align: 'left' | 'center' | 'right';
  fontSize: number;
  bold: boolean;
  color: string;
  background: string;
  border: 'none' | 'top' | 'bottom' | 'box' | 'left';
  text: string;
  height: number;
  tableStyle: 'lines' | 'striped' | 'grid' | 'plain';
  src?: string;
}
export interface Template { page: { size: 'A4' | 'letter' | 'receipt'; font: 'sans' | 'serif' | 'mono'; fontSize: number; margin: number; color: string }; blocks: Block[] }

export const BLOCK_NAMES: Record<BlockType, string> = {
  logo: 'Logo', company: 'Company details', title: 'Title and number', party: 'Customer / supplier', facts: 'Dates and reference',
  items: 'Item lines', totals: 'Totals', notes: 'Notes', extras: 'Bank details and terms', text: 'Your own text', image: 'Picture',
  signature: 'Signature line', line: 'Divider', spacer: 'Space', footer: 'Footer',
};

export const DOCUMENT_TYPES: [string, string][] = [
  ['*', 'All documents'], ['invoice', 'Sales invoice'], ['proforma', 'Proforma invoice'], ['quotation', 'Quotation'], ['sales-order', 'Sales order'],
  ['delivery-note', 'Delivery note'], ['credit-note', 'Credit note'], ['purchase-order', 'Purchase order'], ['purchase-receipt', 'Purchase receipt'],
  ['purchase-invoice', 'Purchase invoice'], ['debit-note', 'Debit note'], ['receipt', 'Receipts'], ['transfer-note', 'Transfer notes'],
  ['payslip', 'Payslip'], ['loan-schedule', 'Loan schedule'], ['statement', 'Rent statement'],
];

const TYPE_OF_TITLE: Record<string, string> = {
  'Tax invoice': 'invoice', Invoice: 'invoice', 'Proforma invoice': 'proforma', Quotation: 'quotation', 'Sales order': 'sales-order',
  'Delivery note': 'delivery-note', 'Credit note': 'credit-note', 'Purchase order': 'purchase-order', 'Purchase receipt': 'purchase-receipt',
  'Purchase invoice': 'purchase-invoice', 'Debit note': 'debit-note', 'Currency exchange receipt': 'receipt', 'Repayment receipt': 'receipt',
  'Stock transfer note': 'transfer-note', 'Money transfer note': 'transfer-note', Payslip: 'payslip', 'Loan schedule': 'loan-schedule',
  'Rent statement': 'statement',
};
export const typeOf = (data: SheetData): string => TYPE_OF_TITLE[data.title] ?? '*';

export function block(type: BlockType, extra: Partial<Block> = {}): Block {
  return { type, width: 'full', align: 'left', fontSize: 0, bold: false, color: '', background: '', border: 'none', text: '', height: 0, tableStyle: 'lines', ...extra };
}

const page = (extra: Partial<Template['page']> = {}): Template['page'] => ({ size: 'A4', font: 'sans', fontSize: 12, margin: 12, color: '#0b2a66', ...extra });

/** Starting points. "Classic" is also what prints when no design has been made the default. */
export const PRESETS: { name: string; template: Template }[] = [
  {
    name: 'Classic', template: {
      page: page(), blocks: [
        block('logo', { height: 64 }), block('company', { width: 'half' }), block('title', { width: 'half', align: 'right' }),
        block('line', { color: '#0b2a66', height: 4 }), block('party', { width: 'half' }), block('facts', { width: 'half', align: 'right' }),
        block('items'), block('totals', { width: 'half', align: 'right' }), block('notes'), block('extras'), block('signature'), block('footer', { align: 'center' }),
      ],
    },
  },
  {
    name: 'Modern band', template: {
      page: page({ color: '#0f766e' }), blocks: [
        block('title', { width: 'two-thirds', background: '#0f766e', color: '#ffffff', fontSize: 16 }), block('logo', { width: 'third', align: 'right', height: 72, background: '#0f766e' }),
        block('company', { width: 'half' }), block('facts', { width: 'half', align: 'right', background: '#f0fdfa' }),
        block('party', { border: 'left', color: '#134e4a' }), block('items', { tableStyle: 'striped' }),
        block('extras', { width: 'half' }), block('totals', { width: 'half', align: 'right' }), block('notes'), block('signature'), block('footer', { align: 'center' }),
      ],
    },
  },
  {
    name: 'Minimal', template: {
      page: page({ color: '#111827', font: 'serif' }), blocks: [
        block('logo', { align: 'center', height: 56 }), block('title', { align: 'center' }), block('company', { align: 'center' }), block('line'),
        block('party', { width: 'half' }), block('facts', { width: 'half', align: 'right' }), block('items', { tableStyle: 'plain' }),
        block('totals', { width: 'half', align: 'right' }), block('notes'), block('extras'), block('signature'), block('footer', { align: 'center' }),
      ],
    },
  },
  {
    name: 'Till receipt (80mm)', template: {
      page: page({ size: 'receipt', font: 'mono', fontSize: 10, margin: 3, color: '#000000' }), blocks: [
        block('company', { align: 'center' }), block('title', { align: 'center' }), block('facts'), block('party'), block('line'),
        block('items', { tableStyle: 'plain' }), block('totals'), block('notes'), block('footer', { align: 'center' }),
      ],
    },
  },
];

export const SAMPLE: SheetData = {
  title: 'Tax invoice', number: 'INV/HO/2026/00042', party: ['Bill to', 'Sample Customer (Pvt) Ltd'],
  partyDetails: ['12 Example Road, Harare', 'TIN: 2000000000', 'accounts@example.com'],
  facts: [['Date', '2026-03-05'], ['Due', '2026-04-04'], ['Currency', 'USD'], ['Reference', 'PO-118']],
  headings: ['Description', 'Quantity', 'Unit price', 'Tax %', 'Amount'],
  rows: [['Consulting services', 10, '45.00', '15', '450.00'], ['Network cable, 100 m', 2, '38.50', '15', '77.00'], ['Installation', 1, '120.00', '15', '120.00']],
  totals: [['Net', '647.00'], ['Tax', '97.05'], ['Total USD', '744.05']],
  notes: 'Thank you for your business.',
  blocks: [['Bank details', 'USD: Example Bank, Main branch, 0123456789'], ['Terms', 'Payment within 30 days.']],
  signature: 'Received by',
};
