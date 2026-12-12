/**
 * Builds a connector definition from choices made on screen, so nobody writes JSON. It knows what each thing Akery can create needs,
 * guesses which field of the other system fits each one, and writes the steps. It has no Angular in it, so it can be tested alone.
 */
export type Kind = 'text' | 'number' | 'int' | 'date' | 'bool';
export interface Lookup { path: string; match: string[]; label: string }
export interface TargetField { key: string; label: string; kind: Kind; required?: boolean; defaultValue?: string; guess: string[]; help?: string; options?: string[]; lookup?: Lookup }
export interface ListSpec { key: string; label: string; required: boolean; fields: TargetField[] }
export interface Target { id: string; label: string; about: string; path: string; fixed: Record<string, unknown>; fields: TargetField[]; invoice?: boolean; lists?: ListSpec[]; group?: string }
/** One choice for one field: take a field of the other system, write text or a template, or leave it out. */
export type Choice = { mode: 'field'; path: string } | { mode: 'text'; text: string } | { mode: 'lookup'; path: string } | { mode: 'none' };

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

// ---- everything else Akery can create, from the catalogue written from the API's own description

export interface CatField { key: string; label: string; kind: Kind; required: boolean; options?: string[] }
export interface CatList { key: string; label: string; required: boolean; fields: CatField[] }
export interface CatalogEntry { path: string; group: string; label: string; fields: CatField[]; lists: CatList[] }

/** Other names a field is often called, by the field's own name written in small letters without spaces or dashes. */
const SYNONYMS: Record<string, string[]> = {
  name: ['fullname', 'title', 'companyname', 'customername', 'suppliername', 'productname'], fullname: ['name', 'title', 'customername'],
  phone: ['phonenumber', 'telephone', 'mobile', 'cell', 'tel', 'msisdn'], email: ['emailaddress', 'mail'], address: ['street', 'addressline1'], city: ['town'],
  description: ['desc', 'details', 'narration', 'memo', 'title', 'name', 'notes'], notes: ['note', 'comment', 'comments', 'remarks'], purpose: ['reason', 'description'],
  code: ['sku', 'reference', 'ref', 'number', 'accountnumber'], reference: ['ref', 'number', 'no', 'id'], currencycode: ['currency', 'curr'],
  quantity: ['qty'], unitprice: ['price', 'rate'], unitcost: ['cost', 'costprice'], amount: ['total', 'value', 'sum'], debit: ['dr'], credit: ['cr'],
  nationalid: ['idnumber', 'nationalidnumber', 'idno'], dateofbirth: ['dob', 'birthdate', 'birthday'], monthlyincome: ['income', 'salary'], basicsalary: ['salary', 'basic', 'wage'],
  accountnumber: ['accountno', 'accnumber'], employer: ['company', 'workplace'], jobtitle: ['position', 'role', 'title'],
};

/** The name the other system most likely uses for a field, in order of likelihood. */
function namesFor(key: string): string[] {
  const last = norm(key.split('.').pop() ?? key);
  const out = [last, ...(SYNONYMS[last] ?? [])];
  // a field called something-date may take a plain date, but not a due, end, start or birth date, which would be the wrong one
  if (last.endsWith('date') && !/(due|end|start|expiry|birth|first|last|next|from|to)/.test(last.replace(/date$/, ''))) out.push('date');
  return [...new Set(out)];
}

const CUSTOMERS: Lookup = { path: '/api/customers', match: ['code', 'name'], label: 'customer' };
const SUPPLIERS: Lookup = { path: '/api/suppliers', match: ['code', 'name'], label: 'supplier' };
const LOOKUPS: Record<string, Lookup> = {
  customerid: CUSTOMERS, supplierid: SUPPLIERS, productid: { path: '/api/products', match: ['code', 'name'], label: 'product' },
  accountid: { path: '/api/accounts', match: ['code', 'name'], label: 'ledger account' }, bankaccountid: { path: '/api/accounts', match: ['code', 'name'], label: 'ledger account' },
  categoryid: { path: '/api/product-categories', match: ['name', 'code'], label: 'category' }, unitid: { path: '/api/units', match: ['code', 'name'], label: 'unit' },
  branchid: { path: '/api/branches', match: ['code', 'name'], label: 'branch' }, taxcodeid: { path: '/api/tax-codes', match: ['code', 'name'], label: 'tax code' },
  employeeid: { path: '/api/payroll/employees', match: ['fullName', 'nationalId'], label: 'employee' }, clientid: { path: '/api/lending/clients', match: ['fullName', 'nationalId'], label: 'client' },
};

/** The records a field that holds a record's number can be found in, so the other system can give a name or a code instead of our number. */
export function lookupFor(targetPath: string, key: string): Lookup | undefined {
  const last = norm(key.split('.').pop() ?? key);
  if (last === 'partyid') return /\/(bills|debit-notes|payments)$|\/purchasing\//.test(targetPath) ? SUPPLIERS : CUSTOMERS;
  if (last === 'productid' && targetPath.startsWith('/api/lending/')) return { path: '/api/lending/products', match: ['name'], label: 'loan product' };
  return LOOKUPS[last];
}

function toField(f: CatField, targetPath: string, allowLookup: boolean): TargetField {
  const out: TargetField = { key: f.key, label: f.label, kind: f.kind, required: f.required, guess: namesFor(f.key), options: f.options };
  if (f.kind === 'bool') {
    // a yes/no the record insists on is sent as the usual answer when nothing says otherwise: on for active or enabled, off for the rest
    out.guess = [];
    out.defaultValue = /^(active|enabled|isactive)$/i.test(f.key.split('.').pop() ?? '') ? 'true' : 'false';
  }
  const lk = allowLookup && (f.kind === 'int' || f.kind === 'number') ? lookupFor(targetPath, f.key) : undefined;
  if (lk) out.lookup = lk;
  return out;
}

/** An entry of the catalogue as something the mapper can show: its fields, and the lists of lines inside it. */
export function fromCatalog(e: CatalogEntry): Target {
  return {
    id: 'p:' + e.path, label: e.label, about: '', path: e.path, group: e.group, fixed: {},
    fields: e.fields.map(f => toField(f, e.path, true)),
    lists: e.lists.map(l => ({ key: l.key, label: l.label, required: l.required, fields: l.fields.map(f => toField(f, e.path, true)) })),
  };
}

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
export function guessField(paths: string[], names: string[], own?: string): string | null {
  for (const n of names) {
    const hit = paths.find(p => norm(p.split('.').pop() ?? '') === n);
    if (hit) return hit;
  }
  // failing that, a field that ends in the field's own name, when only one does: tax_name for name, tax_code for code
  if (own && own.length >= 3) {
    const ends = paths.filter(p => { const l = norm(p.split('.').pop() ?? ''); return l.length > own.length && l.endsWith(own); });
    if (ends.length === 1) return ends[0];
  }
  return null;
}

/** What the other system calls the thing a record's number stands for: its customer, its product, its account. */
const LOOKUP_NAMES: Record<string, string[]> = {
  customer: ['customer', 'customername', 'customercode', 'client', 'clientname', 'buyer', 'custnumber', 'account'], supplier: ['supplier', 'suppliername', 'suppliercode', 'vendor', 'vendorname'],
  product: ['product', 'productcode', 'productname', 'sku', 'item', 'itemcode', 'partnumber'], 'ledger account': ['account', 'accountcode', 'accountnumber', 'glaccount', 'ledgeraccount'],
  client: ['client', 'clientname', 'borrower', 'nationalid', 'idnumber'], employee: ['employee', 'employeename', 'staff', 'nationalid'], branch: ['branch', 'branchcode', 'branchname', 'shop'],
  category: ['category', 'categoryname'], unit: ['unit', 'uom'], 'tax code': ['tax', 'taxcode', 'vatcode'], 'loan product': ['product', 'loanproduct'],
};

export function guessChoices(fields: TargetField[], paths: string[]): Record<string, Choice> {
  const out: Record<string, Choice> = {};
  for (const f of fields) {
    if (f.lookup) {
      const hit = guessField(paths, LOOKUP_NAMES[f.lookup.label] ?? []);
      out[f.key] = hit ? { mode: 'lookup', path: hit } : { mode: 'none' };
      continue;
    }
    const hit = guessField(paths, f.guess, f.kind === 'text' || f.kind === 'date' ? norm(f.key.split('.').pop() ?? '') : undefined);
    out[f.key] = hit ? { mode: 'field', path: hit } : { mode: 'none' };
  }
  return out;
}

/** The text that goes in the definition for one choice: {{path|filters}}, the text as written, or nothing. */
export function expression(f: TargetField, c: Choice | undefined, defaultValue?: string): string | null {
  if (!c || c.mode === 'none' || c.mode === 'lookup') return defaultValue ? literal(f, defaultValue) : null;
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
  /** For anything from the catalogue: the lists it holds (lines), each fed from a list in the other system's data. */
  lists?: Record<string, { path: string; choices: Record<string, Choice>; defaults: Record<string, string> }>;
  generic?: Target;
  post?: boolean;
}

function setDeep(obj: Record<string, unknown>, key: string, value: unknown): void {
  const parts = key.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {}) as Record<string, unknown>;
  o[parts[parts.length - 1]] = value;
}

function body(fields: TargetField[], choices: Record<string, Choice>, defaults: Record<string, string>, found: Record<string, number | string> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const c = choices[f.key];
    // a field found by a lookup is filled from the answer of the lookup step
    const hit = found[f.key];
    const e = c?.mode === 'lookup' && hit !== undefined ? (typeof hit === 'number' ? `{{steps[${hit}].id}}` : `{{${hit}}}`) : expression(f, c, defaults[f.key] ?? f.defaultValue);
    if (e === null) continue;
    // a fixed default for a number or a yes/no is sent as the real thing, not as text
    let v: unknown = e;
    if (!e.includes('{{') && (f.kind === 'number' || f.kind === 'int')) v = Number(e);
    else if (!e.includes('{{') && f.kind === 'bool') v = e === 'true';
    setDeep(out, f.key, v);
  }
  return out;
}

/** The definition (without where the data comes from; the screen adds that). */
export function buildSpec(plan: Plan): Record<string, unknown> {
  const t = plan.generic ?? TARGETS.find(x => x.id === plan.target);
  if (!t) throw new Error('Choose what to create');
  const spec: Record<string, unknown> = {};
  if (plan.itemsPath) spec['itemsPath'] = plan.itemsPath;
  if (plan.keyPath) spec['key'] = `${(t.path.split('/').pop() ?? 'rec').replace(/[^a-z]/gi, '').slice(0, 4).toLowerCase()}-{{${plan.keyPath}}}`;
  if (!t.invoice) {
    const steps: Record<string, unknown>[] = [];
    const found: Record<string, number> = {};
    for (const f of t.fields) {
      const c = plan.choices[f.key];
      if (c?.mode === 'lookup' && f.lookup) {
        found[f.key] = steps.length;
        steps.push({ lookup: { path: f.lookup.path, value: `{{${c.path}}}`, match: f.lookup.match } });
      }
    }
    const main = { ...body(t.fields, plan.choices, plan.defaults, found), ...t.fixed };
    for (const l of t.lists ?? []) {
      const chosen = plan.lists?.[l.key];
      if (!chosen?.path) continue;
      // a line that names a record (an account, a product) has it found once for each line before the document is made
      const temp: Record<string, string> = {};
      for (const f of l.fields) {
        const c = chosen.choices[f.key];
        if (c?.mode === 'lookup' && f.lookup) {
          temp[f.key] = '_' + f.key.replace(/\./g, '_');
          steps.splice(steps.length, 0, { enrich: { list: chosen.path, as: temp[f.key], lookup: { path: f.lookup.path, value: `{{${c.path}}}`, match: f.lookup.match } } });
        }
      }
      main[l.key] = { $each: chosen.path, as: body(l.fields, chosen.choices, chosen.defaults, temp) };
    }
    steps.push({ method: 'POST', path: t.path, body: main });
    spec['steps'] = steps;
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
  const who = customer.mode === 'field' ? `{{${customer.path}}}` : customer.mode === 'text' ? customer.text : '';
  const steps: Record<string, unknown>[] = [
    { lookup: { path: '/api/customers', value: who, match: ['code', 'name'] } },
    { method: 'POST', path: t.path, body: { partyId: '{{steps[0].id}}', ...header, ...t.fixed, lines: { $each: lines.path, as: lineBody } } },
  ];
  if (plan.post !== false) steps.push({ method: 'POST', path: `${t.path}/{{steps[1].id}}/post` });
  spec['steps'] = steps;
  return spec;
}

/** What is still missing before the definition can be used, in words. Empty when it is ready. */
export function missing(plan: Plan): string[] {
  const t = plan.generic ?? TARGETS.find(x => x.id === plan.target);
  if (!t) return ['Choose what to create'];
  const out: string[] = [];
  for (const f of t.fields) {
    const c = plan.choices[f.key];
    if (f.required && (!c || c.mode === 'none' || c.mode === 'text' && !c.text.trim()) && !plan.defaults[f.key]) out.push(f.label);
  }
  for (const l of t.lists ?? []) {
    const chosen = plan.lists?.[l.key];
    if (l.required && !chosen?.path) out.push('Where the ' + l.label.toLowerCase() + ' are');
    if (chosen?.path) {
      for (const f of l.fields) {
        const c = chosen.choices[f.key];
        if (f.required && (!c || c.mode === 'none' || c.mode === 'text' && !c.text.trim()) && !chosen.defaults[f.key]) out.push(l.label + ': ' + f.label);
      }
    }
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
