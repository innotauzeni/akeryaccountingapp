/**
 * Builds a connector definition from choices made on screen, so nobody writes JSON. It knows what each thing Akery can create needs,
 * guesses which field of the other system fits each one, and writes the steps. It has no Angular in it, so it can be tested alone.
 */
export type Kind = 'text' | 'number' | 'int' | 'date' | 'bool';
export interface TargetField { key: string; label: string; kind: Kind; required?: boolean; defaultValue?: string; guess: string[]; help?: string }
export interface Target { id: string; label: string; about: string; path: string; fixed: Record<string, unknown>; fields: TargetField[]; invoice?: boolean }
/** One choice for one field: take a field of the other system, write text or a template, or leave it out. */
export type Choice = { mode: 'field'; path: string } | { mode: 'text'; text: string } | { mode: 'none' };

const PARTY_FIELDS: TargetField[] = [
  { key: 'name', label: 'Name', kind: 'text', required: true, guess: ['name', 'fullname', 'customername', 'suppliername', 'companyname', 'company', 'title'] },
  { key: 'code', label: 'Code (leave out to number it automatically)', kind: 'text', guess: ['code', 'customercode', 'suppliercode', 'accountnumber', 'accountno', 'custnumber', 'reference'] },
  { key: 'email', label: 'Email', kind: 'text', guess: ['email', 'emailaddress', 'mail'] },
  { key: 'phone', label: 'Phone', kind: 'text', guess: ['phone', 'phonenumber', 'telephone', 'mobile', 'cell', 'tel'] },
  { key: 'address', label: 'Address', kind: 'text', guess: ['address', 'street', 'addressline1'] },
  { key: 'city', label: 'City', kind: 'text', guess: ['city', 'town'] },
  { key: 'country', label: 'Country', kind: 'text', guess: ['country'] },
  { key: 'tin', label: 'Tax number (TIN)', kind: 'text', guess: ['tin', 'taxnumber', 'taxid'] },
  { key: 'paymentTermsDays', label: 'Days to pay', kind: 'int', defaultValue: '30', guess: ['terms', 'paymentterms', 'paymenttermsdays', 'daystopay'] },
];

export const TARGETS: Target[] = [
  {
    id: 'customer', label: 'Customers', about: 'A customer for each item', path: '/api/customers', fixed: { active: true },
    fields: [...PARTY_FIELDS, { key: 'creditLimit', label: 'Credit limit', kind: 'number', defaultValue: '0', guess: ['creditlimit', 'limit', 'credit'] }],
  },
  { id: 'supplier', label: 'Suppliers', about: 'A supplier for each item', path: '/api/suppliers', fixed: { active: true }, fields: PARTY_FIELDS },
  {
    id: 'product', label: 'Products', about: 'A product for each item', path: '/api/products', fixed: { productType: 'GOODS', active: true },
    fields: [
      { key: 'code', label: 'Code', kind: 'text', required: true, guess: ['sku', 'code', 'productcode', 'partnumber', 'itemcode', 'id'] },
      { key: 'name', label: 'Name', kind: 'text', required: true, guess: ['name', 'title', 'productname', 'description'] },
      { key: 'description', label: 'Description', kind: 'text', guess: ['description', 'details', 'category'] },
      { key: 'salesPrice', label: 'Selling price', kind: 'number', defaultValue: '0', guess: ['price', 'unitprice', 'sellingprice', 'salesprice', 'retailprice'] },
      { key: 'purchasePrice', label: 'Buying price', kind: 'number', defaultValue: '0', guess: ['cost', 'costprice', 'purchaseprice', 'buyingprice'] },
      { key: 'barcode', label: 'Barcode', kind: 'text', guess: ['barcode', 'ean', 'upc', 'gtin'] },
      { key: 'trackStock', label: 'Keep a stock count', kind: 'bool', defaultValue: 'false', guess: [] },
    ],
  },
  {
    id: 'invoice', label: 'Sales invoices, with lines', about: 'An invoice for an existing customer, with its lines, posted if you choose', path: '/api/trade/invoices', fixed: { taxInclusive: false }, invoice: true,
    fields: [
      { key: 'customer', label: 'Customer (their name or code, to find them here)', kind: 'text', required: true, guess: ['customername', 'customer', 'client', 'customercode', 'custnumber', 'buyer'] },
      { key: 'documentDate', label: 'Invoice date', kind: 'date', required: true, guess: ['date', 'invoicedate', 'orderdate', 'docdate', 'created', 'createdat'] },
      { key: 'dueDate', label: 'Due date', kind: 'date', guess: ['duedate', 'reqdate', 'paymentdue'] },
      { key: 'currencyCode', label: 'Currency', kind: 'text', defaultValue: 'USD', guess: ['currency', 'currencycode'] },
      { key: 'reference', label: 'Their reference', kind: 'text', guess: ['reference', 'ref', 'number', 'ordernumber', 'orderno', 'invoiceno', 'id'] },
      { key: 'notes', label: 'Notes', kind: 'text', guess: ['notes', 'note', 'comment', 'comments'] },
    ],
  },
];

/** The lines of an invoice. */
export const LINE_FIELDS: TargetField[] = [
  { key: 'description', label: 'Description', kind: 'text', required: true, guess: ['description', 'desc', 'name', 'title', 'product', 'productname', 'item', 'partdesc'] },
  { key: 'quantity', label: 'Quantity', kind: 'number', required: true, guess: ['quantity', 'qty'] },
  { key: 'unitPrice', label: 'Price of one', kind: 'number', required: true, guess: ['unitprice', 'price', 'rate', 'amount'] },
  { key: 'discountPercent', label: 'Discount %', kind: 'number', defaultValue: '0', guess: ['discount', 'discountpercent', 'discountperc'] },
];

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Every single value in an item, as a path like address.city, down to three levels. Lists are left out; see {@link listPaths}. */
export function fieldPaths(item: unknown, prefix = '', depth = 0): string[] {
  if (item === null || typeof item !== 'object' || Array.isArray(item) || depth > 2) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object') {
      if (!Array.isArray(v)) out.push(...fieldPaths(v, p, depth + 1));
    } else {
      out.push(p);
    }
  }
  return out;
}

/** Where lists of objects are inside an item: the lines of an order, for example. */
export function listPaths(item: unknown, prefix = '', depth = 0): string[] {
  if (item === null || typeof item !== 'object' || Array.isArray(item) || depth > 2) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') out.push(p);
    else if (v !== null && typeof v === 'object' && !Array.isArray(v)) out.push(...listPaths(v, p, depth + 1));
  }
  return out;
}

export interface Found { itemsPaths: string[]; itemsPath: string; item: unknown }

/** Looks at a sample to find the list of items: the sample itself when it is a list, or the lists inside it. */
export function find(sample: unknown): Found {
  if (Array.isArray(sample)) return { itemsPaths: [''], itemsPath: '', item: sample[0] };
  const lists: string[] = [];
  if (sample && typeof sample === 'object') {
    for (const [k, v] of Object.entries(sample as Record<string, unknown>)) if (Array.isArray(v) && v.length && typeof v[0] === 'object') lists.push(k);
  }
  if (lists.length) return { itemsPaths: lists, itemsPath: lists[0], item: ((sample as Record<string, unknown>)[lists[0]] as unknown[])[0] };
  return { itemsPaths: [''], itemsPath: '', item: sample };
}

/** The first field whose last word matches one of the usual names, in the order the names are listed. */
export function guessField(paths: string[], names: string[]): string | null {
  for (const n of names) {
    const hit = paths.find(p => norm(p.split('.').pop() ?? '') === n);
    if (hit) return hit;
  }
  return null;
}

export function guessChoices(fields: TargetField[], paths: string[]): Record<string, Choice> {
  const out: Record<string, Choice> = {};
  for (const f of fields) {
    const hit = guessField(paths, f.guess);
    out[f.key] = hit ? { mode: 'field', path: hit } : { mode: 'none' };
  }
  return out;
}

/** The text that goes in the definition for one choice: {{path|filters}}, the text as written, or nothing. */
export function expression(f: TargetField, c: Choice | undefined, defaultValue?: string): string | null {
  if (!c || c.mode === 'none') return defaultValue ? literal(f, defaultValue) : null;
  if (c.mode === 'text') return c.text.trim() || null;
  const filters = { text: '', number: '|number', int: '|int', date: '|date', bool: '|bool' }[f.kind];
  const dflt = defaultValue !== undefined && defaultValue !== '' ? `|default:${defaultValue}` : '';
  return `{{${c.path}${filters}${dflt}}}`;
}

function literal(f: TargetField, v: string): string | null {
  return f.kind === 'text' || f.kind === 'date' ? v : v;
}

export interface Plan {
  target: string;
  itemsPath: string;
  keyPath: string;
  choices: Record<string, Choice>;
  defaults: Record<string, string>;
  lines?: { path: string; choices: Record<string, Choice>; defaults: Record<string, string>; taxCodeId: number | null };
  post?: boolean;
}

function body(fields: TargetField[], choices: Record<string, Choice>, defaults: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const e = expression(f, choices[f.key], defaults[f.key] ?? f.defaultValue);
    if (e === null) continue;
    // a fixed default for a number or a yes/no is sent as the real thing, not as text
    if (!e.includes('{{') && (f.kind === 'number' || f.kind === 'int')) out[f.key] = Number(e);
    else if (!e.includes('{{') && f.kind === 'bool') out[f.key] = e === 'true';
    else out[f.key] = e;
  }
  return out;
}

/** The definition (without where the data comes from; the screen adds that). */
export function buildSpec(plan: Plan): Record<string, unknown> {
  const t = TARGETS.find(x => x.id === plan.target);
  if (!t) throw new Error('Choose what to create');
  const spec: Record<string, unknown> = {};
  if (plan.itemsPath) spec['itemsPath'] = plan.itemsPath;
  if (plan.keyPath) spec['key'] = `${t.id.slice(0, 3)}-{{${plan.keyPath}}}`;
  if (!t.invoice) {
    spec['steps'] = [{ method: 'POST', path: t.path, body: { ...body(t.fields, plan.choices, plan.defaults), ...t.fixed } }];
    return spec;
  }
  const customer = plan.choices['customer'];
  if (!customer || customer.mode === 'none') throw new Error('Say which field names the customer');
  const lines = plan.lines;
  if (!lines || !lines.path) throw new Error('Say where the lines of the invoice are');
  const headerFields = t.fields.filter(f => f.key !== 'customer');
  const header = body(headerFields, plan.choices, plan.defaults);
  const lineBody = body(LINE_FIELDS, lines.choices, lines.defaults);
  if (lines.taxCodeId) lineBody['taxCodeId'] = lines.taxCodeId;
  const who = customer.mode === 'field' ? `{{${customer.path}|urlencode}}` : encodeURIComponent(customer.text);
  const steps: Record<string, unknown>[] = [
    { method: 'GET', path: `/api/customers?q=${who}` },
    { method: 'POST', path: t.path, body: { partyId: '{{steps[0].items[0].id}}', ...header, ...t.fixed, lines: { $each: lines.path, as: lineBody } } },
  ];
  if (plan.post !== false) steps.push({ method: 'POST', path: `${t.path}/{{steps[1].id}}/post` });
  spec['steps'] = steps;
  return spec;
}

/** What is still missing before the definition can be used, in words. Empty when it is ready. */
export function missing(plan: Plan): string[] {
  const t = TARGETS.find(x => x.id === plan.target);
  if (!t) return ['Choose what to create'];
  const out: string[] = [];
  for (const f of t.fields) {
    const c = plan.choices[f.key];
    if (f.required && (!c || c.mode === 'none' || c.mode === 'text' && !c.text.trim())) out.push(f.label);
  }
  if (t.invoice) {
    if (!plan.lines?.path) out.push('Where the lines are');
    for (const f of LINE_FIELDS) {
      const c = plan.lines?.choices[f.key];
      if (f.required && (!c || c.mode === 'none' || c.mode === 'text' && !c.text.trim())) out.push('Line: ' + f.label);
    }
  }
  return out;
}
