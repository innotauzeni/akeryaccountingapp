/** One entry describes a whole list screen: columns, filters, form and row actions. ResourcePage renders any of them. */
export interface Field {
  key: string;
  label: string;
  type?: 'text' | 'password' | 'number' | 'checkbox' | 'select' | 'date' | 'status' | 'suggest';
  required?: boolean;
  /** fixed choices, or the name of a list returned by optionsUrl */
  options?: string[] | string;
  createOnly?: boolean;
  default?: unknown;
  sortable?: boolean;
  hidden?: boolean; // column hidden until chosen
}

export interface Resource {
  key: string;
  code: string; // sub module code; permissions are `${code}.ACTION`
  title: string;
  subtitle: string;
  url: string;
  columns: Field[];
  filters?: Field[];
  fields?: Field[];
  create?: boolean;
  edit?: boolean;
  remove?: string; // button label; needs `${code}.DELETE`
  search?: string; // placeholder
  dateRange?: boolean;
  optionsUrl?: string;
  resetPassword?: boolean;
  resetTwoStep?: boolean; // a button that removes a person's two-step sign-in (lost phone); needs `${code}.RESET_PASSWORD`
  toggleActive?: boolean;
  signInAs?: boolean;
  openTenant?: boolean;
  detailUrl?: string; // the eye button loads the full record from here
  formSuffix?: string;
  viewRoute?: string; // the eye button opens this page instead of the details pop-up
  importCustomers?: boolean;
  importProducts?: boolean;
  resolve?: boolean; // a "mark resolved" button on rows whose status is not RESOLVED; needs `${code}.EDIT`
  bulk?: { label: string; url: string; ask: string; permission: string }[]; // buttons that act on many rows at once
  formRoute?: string; // Add and Edit open a full page instead of the pop-up
  rowTest?: boolean; // a "test connection" button; needs `${code}.EDIT`
  defaultSort?: string;
  statusLabels?: [string, string]; // shown for active true / false
  action?: { label: string; url: string }; // toolbar button; needs `${code}.CREATE`
}

const col = (key: string, label: string, extra: Partial<Field> = {}): Field => ({ key, label, ...extra });
const sorted = (key: string, label: string, extra: Partial<Field> = {}) => col(key, label, { sortable: true, ...extra });
const active: Field = { key: 'active', label: 'Active', type: 'checkbox', default: true };
const activeColumn = col('active', 'Status', { type: 'status' });
const activeFilter: Field = { key: 'active', label: 'Active', options: ['true', 'false'] };
const choice = (key: string, label: string, options: string[] | string): Field => ({ key, label, options });
const when = sorted('createdAt', 'When', { type: 'date' });
const who = sorted('userEmail', 'User');
const client = [col('ipAddress', 'IP address'), col('deviceId', 'Device', { hidden: true }), col('userAgent', 'Browser')];
const LOOKUPS = '/api/public/lookups';
const LEDGER = '/api/ledger/options';
const TRADE = '/api/trade-options';
const PRODUCT = '/api/product-options';

export const RESOURCES: Resource[] = [
  {
    key: 'companies', code: 'ORG.COMPANY', title: 'Companies', subtitle: 'Legal entities with their own books', url: '/api/companies',
    create: true, edit: true, formRoute: '/companies', formSuffix: '/edit', viewRoute: '/companies', search: 'Search code, name, VAT number', optionsUrl: LOOKUPS,
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), sorted('baseCurrency', 'Currency'), col('vatNumber', 'VAT number'), col('taxNumber', 'TIN', { hidden: true }), col('address', 'Address', { hidden: true }), activeColumn],
    filters: [choice('baseCurrency', 'Currency', 'currencies'), choice('businessCategoryId', 'Business type', 'categories'), activeFilter],
  },
  {
    key: 'branches', code: 'ORG.BRANCH', title: 'Branches', subtitle: 'Branches of the selected company', url: '/api/branches',
    create: true, edit: true, formRoute: '/branches', formSuffix: '/edit', viewRoute: '/branches', search: 'Search code, name, address',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), col('address', 'Address'), col('headOffice', 'Head office', { type: 'checkbox' }), activeColumn],
    filters: [choice('headOffice', 'Head office', ['true', 'false']), activeFilter],
  },
  {
    key: 'users', code: 'SEC.USER', title: 'Users', subtitle: 'People in this organisation', url: '/api/users',
    create: true, edit: true, resetPassword: true, resetTwoStep: true, search: 'Search name, email, username',
    columns: [sorted('fullName', 'Name'), sorted('email', 'Email'), col('username', 'Username'), sorted('lastLoginAt', 'Last sign-in', { type: 'date' }), activeColumn],
    filters: [activeFilter],
    fields: [
      { key: 'email', label: 'Email', required: true }, { key: 'fullName', label: 'Full name', required: true },
      { key: 'password', label: 'Password', type: 'password', required: true, createOnly: true }, active,
    ],
  },
  {
    key: 'access', code: 'SEC.ACCESS', title: 'Branch access', subtitle: 'Who works where, and with which role', url: '/api/access',
    create: true, remove: 'Remove access', search: 'Search user, branch, role', optionsUrl: '/api/access/options',
    columns: [col('user', 'User'), col('branch', 'Branch'), col('role', 'Role')],
    fields: [
      { key: 'userId', label: 'User', type: 'select', options: 'users', required: true },
      { key: 'branchId', label: 'Branch (empty = all branches)', type: 'select', options: 'branches' },
      { key: 'roleId', label: 'Role', type: 'select', options: 'roles', required: true },
    ],
  },
  {
    key: 'sessions', code: 'SEC.SESSION', title: 'Active sessions', subtitle: 'Signed-in users and devices', url: '/api/sessions',
    remove: 'End session', search: 'Search user, IP, browser',
    columns: [col('user', 'User'), col('ipAddress', 'IP address'), col('userAgent', 'Browser'), col('createdAt', 'Signed in', { type: 'date' }), col('lastSeenAt', 'Last renewed', { type: 'date' })],
  },
  {
    key: 'visits', code: 'LOG.VISIT', title: 'Page visits', subtitle: 'Screens opened and time spent', url: '/api/visits',
    search: 'Search user, page, IP', dateRange: true,
    columns: [when, who, col('title', 'Screen'), sorted('route', 'Page'), sorted('activeSeconds', 'Active seconds'), ...client],
  },
  {
    key: 'errors', detailUrl: '/api/errors', code: 'LOG.ERROR', title: 'System errors', subtitle: 'Problems in every organisation. Only the system owner sees this', url: '/api/errors',
    edit: true, resolve: true, remove: 'Delete this error', search: 'Search message, page, reference', dateRange: true,
    bulk: [
      { label: 'Mark all resolved', url: '/api/errors/resolve-all', ask: 'Mark every open error as resolved?', permission: 'EDIT' },
      { label: 'Delete resolved', url: '/api/errors/clear-resolved', ask: 'Permanently delete every resolved error? Open ones are kept.', permission: 'DELETE' },
    ],
    columns: [col('createdAt', 'When', { type: 'date' }), col('organisation', 'Organisation'), col('severity', 'Severity'), col('source', 'Source'), col('status', 'Status', { type: 'status' }), col('message', 'Message'), col('endpoint', 'Where'), col('userEmail', 'User'), col('correlationId', 'Reference')],
    filters: [choice('status', 'Status', ['NEW', 'INVESTIGATING', 'RESOLVED']), choice('source', 'Source', ['SERVER', 'BROWSER'])],
    fields: [
      { key: 'status', label: 'Status', type: 'select', options: ['NEW', 'INVESTIGATING', 'RESOLVED'], required: true },
      { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'platform-audit', code: 'PLT.AUDIT', title: 'All audit logs', subtitle: 'Changes made in every organisation', url: '/api/platform/audit',
    detailUrl: '/api/platform/audit', search: 'Search organisation, user, record, IP', dateRange: true,
    columns: [col('createdAt', 'When', { type: 'date' }), col('organisation', 'Organisation'), col('userEmail', 'User'), col('action', 'Action'), col('entity', 'Record'), col('entityId', 'ID'), col('ipAddress', 'IP address')],
    filters: [choice('action', 'Action', ['CREATE', 'UPDATE', 'DELETE', 'SAVE', 'POST', 'REVERSE', 'APPROVE', 'RESET_PASSWORD', 'SIGN_IN_AS'])],
  },
  {
    key: 'assets', code: 'FAS.ASSET', title: 'Asset register', subtitle: 'Buy the asset with a bill or Spend Money into its asset account, then register it here', url: '/api/assets',
    create: true, edit: true, search: 'Search code, name, serial', optionsUrl: '/api/asset-options', defaultSort: 'code,asc',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), sorted('acquiredOn', 'Acquired'), sorted('cost', 'Cost'), col('accumulated', 'Depreciation to date'), col('bookValue', 'Book value'), col('depreciatedTo', 'Charged up to'), col('serialNumber', 'Serial', { hidden: true }), activeColumn],
    filters: [activeFilter],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'code', label: 'Code (empty = automatic)' }, { key: 'serialNumber', label: 'Serial number' },
      { key: 'acquiredOn', label: 'Date acquired', type: 'date', required: true },
      { key: 'cost', label: 'Cost (base currency)', type: 'number', required: true },
      { key: 'residualValue', label: 'Value at end of life', type: 'number', required: true, default: 0 },
      { key: 'usefulLifeMonths', label: 'Useful life (months)', type: 'number', required: true, default: 60 },
      { key: 'accumulatedAccountId', label: 'Accumulated depreciation account', type: 'select', options: 'assetAccounts', required: true },
      { key: 'expenseAccountId', label: 'Depreciation expense account', type: 'select', options: 'expenseAccounts', required: true }, active,
    ],
  },
  {
    key: 'tenants', code: 'PLT.TENANT', title: 'Organisations', subtitle: 'Every subscriber on the platform', url: '/api/platform/tenants',
    search: 'Search organisation', toggleActive: true, openTenant: true,
    columns: [sorted('name', 'Name'), col('countryCode', 'Country'), col('companies', 'Companies'), col('users', 'Users'), sorted('createdAt', 'Joined', { type: 'date' }), activeColumn],
    filters: [activeFilter],
  },
  {
    key: 'platform-users', code: 'PLT.USER', title: 'All users', subtitle: 'Users of every organisation', url: '/api/platform/users',
    search: 'Search name, email, username', toggleActive: true, resetPassword: true, signInAs: true,
    columns: [sorted('fullName', 'Name'), sorted('email', 'Email'), col('username', 'Username'), col('organisation', 'Organisation'), sorted('lastLoginAt', 'Last sign-in', { type: 'date' }), activeColumn],
    filters: [activeFilter],
  },
  {
    key: 'currencies', code: 'PLT.CURRENCY', title: 'Currencies', subtitle: 'Currencies companies can use', url: '/api/platform/currencies',
    create: true, edit: true, search: 'Search code or name',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), col('symbol', 'Symbol'), col('decimalPlaces', 'Decimals'), activeColumn],
    filters: [activeFilter],
    fields: [
      { key: 'code', label: 'ISO code', required: true }, { key: 'name', label: 'Name', required: true }, { key: 'symbol', label: 'Symbol' },
      { key: 'decimalPlaces', label: 'Decimal places', type: 'number', default: 2, required: true }, active,
    ],
  },
  {
    key: 'categories', code: 'PLT.CATEGORY', title: 'Business categories', subtitle: 'Types of business', url: '/api/platform/categories',
    create: true, edit: true, search: 'Search name',
    columns: [sorted('name', 'Name'), activeColumn], filters: [activeFilter],
    fields: [{ key: 'name', label: 'Name', required: true }, active],
  },
  {
    key: 'rates', code: 'FIN.RATE', title: 'Exchange rates', subtitle: 'One unit of the currency in company base currency', url: '/api/rates',
    create: true, edit: true, search: 'Search currency', optionsUrl: LEDGER, defaultSort: 'rateDate,desc',
    columns: [sorted('rateDate', 'From date'), sorted('currencyCode', 'Currency'), col('rate', 'Rate')],
    filters: [choice('currencyCode', 'Currency', 'currencies')],
    fields: [
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true },
      { key: 'rateDate', label: 'From date', type: 'date', required: true },
      { key: 'rate', label: 'Rate', type: 'number', required: true },
    ],
  },
  {
    key: 'periods', code: 'FIN.PERIOD', title: 'Fiscal periods', subtitle: 'Adding creates a year of twelve months; closed periods reject postings', url: '/api/periods',
    create: true, toggleActive: true, search: 'Search period', defaultSort: 'startDate,asc', statusLabels: ['Open', 'Closed'],
    columns: [col('year', 'Fiscal year'), sorted('name', 'Period'), sorted('startDate', 'Starts'), col('endDate', 'Ends'), activeColumn],
    fields: [{ key: 'name', label: 'Fiscal year name', required: true }, { key: 'startDate', label: 'First day', type: 'date', required: true }],
  },
  {
    key: 'numbering', code: 'SET.NUMBERING', title: 'Document numbering', subtitle: 'Write your own format. Example: IN-{SEQ:9} starting at 100000001 gives IN-100000001', url: '/api/numbering',
    create: true, edit: true, search: 'Search document or pattern', optionsUrl: LEDGER,
    columns: [col('documentType', 'Document'), col('branch', 'Branch'), col('pattern', 'Pattern'), col('preview', 'Looks like'), col('resetPeriod', 'Restarts'), col('assignOn', 'Numbered on'), col('startNumber', 'Starts at')],
    fields: [
      { key: 'documentType', label: 'Document', type: 'select', options: 'numberedTypes', required: true },
      { key: 'branchId', label: 'Branch (empty = all branches)', type: 'select', options: 'branches' },
      { key: 'pattern', label: 'Your format: any text, plus {SEQ:digits} {YYYY} {YY} {MM} {BRANCH} {COMPANY}', required: true },
      { key: 'resetPeriod', label: 'Restarts', type: 'select', options: ['NEVER', 'YEAR', 'MONTH'], required: true, default: 'YEAR' },
      { key: 'assignOn', label: 'Number given on (POST leaves no gaps)', type: 'select', options: ['SAVE', 'POST'], required: true, default: 'SAVE' },
      { key: 'startNumber', label: 'First number', type: 'number', required: true, default: 1 },
    ],
  },
  {
    key: 'approval-rules', formRoute: '/approval-rules', code: 'APR.RULE', title: 'Approval matrix', subtitle: 'Who must approve, by document, branch and amount', url: '/api/approval-rules',
    create: true, edit: true, search: 'Search rule',
    columns: [col('name', 'Rule'), col('documentType', 'Document'), col('priority', 'Priority'), col('appliesTo', 'Applies to'), col('minAmount', 'From'), col('maxAmount', 'To'), col('levels', 'Steps (approvals)'), col('defaultRule', 'Default', { type: 'checkbox' }), activeColumn],
  },
  ...[
    { key: 'customers', code: 'AR.CUSTOMER', title: 'Customers' },
    { key: 'suppliers', code: 'AP.SUPPLIER', title: 'Suppliers' },
  ].map((p): Resource => ({
    key: p.key, code: p.code, title: p.title, subtitle: 'Use the eye button to see the full profile and history', url: `/api/${p.key}`,
    create: true, edit: true, search: 'Search code, name, contact, city, TIN, email', defaultSort: 'name,asc',
    formRoute: `/${p.key}`, formSuffix: '/edit', viewRoute: `/${p.key}`, importCustomers: p.key === 'customers' || p.key === 'suppliers',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), col('customerType', 'Type'), col('contactName', 'Contact'), col('phone', 'Phone'), col('email', 'Email'), col('city', 'City'), col('vatNumber', 'VAT number'), col('tin', 'TIN', { hidden: true }), col('bpNumber', 'BP number', { hidden: true }), col('creditLimit', 'Credit limit', { hidden: true }), activeColumn],
    filters: [choice('customerType', 'Type', ['Business', 'Individual']), activeFilter],
  })),
  {
    key: 'fiscal-receipts', code: 'FIS.RECEIPT', title: 'Fiscal receipts', subtitle: 'Invoices and credit notes sent to FiscalHub', url: '/api/fiscal-receipts',
    search: 'Search number, customer, status',
    columns: [col('number', 'Document'), col('type', 'Type'), col('date', 'Date'), col('customer', 'Customer'), col('total', 'Total'), col('currency', 'Currency'), col('status', 'Status'), col('receiptNo', 'Fiscal no.'), col('error', 'Problem'), col('qrUrl', 'Verification link', { hidden: true })],
  },
  {
    key: 'tax-codes', code: 'FIN.TAX', title: 'Tax codes', subtitle: 'The rates you are registered for. Changing the rate of a used code keeps the old one for past documents and moves your products to the new rate', url: '/api/tax-codes',
    create: true, edit: true, search: 'Search code or name', optionsUrl: TRADE, defaultSort: 'code,asc',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), sorted('rate', 'Rate %'), col('fiscalTaxId', 'Fiscal tax ID'), activeColumn],
    filters: [activeFilter],
    fields: [
      { key: 'code', label: 'Code', required: true }, { key: 'name', label: 'Name', required: true },
      { key: 'rate', label: 'Rate %', type: 'number', required: true },
      { key: 'outputAccountId', label: 'Account for tax on sales (empty = default)', type: 'select', options: 'accounts' },
      { key: 'inputAccountId', label: 'Account for tax on purchases (empty = default)', type: 'select', options: 'accounts' },
      { key: 'fiscalTaxId', label: 'Fiscal device tax ID', type: 'number' }, active,
    ],
  },
  {
    key: 'posting-accounts', code: 'FIN.POSTING', title: 'Posting accounts', subtitle: 'Accounts that invoices, receipts and payments post to', url: '/api/posting-accounts',
    edit: true, search: 'Search', optionsUrl: TRADE,
    columns: [col('name', 'Used for'), col('account', 'Account')],
    fields: [{ key: 'accountId', label: 'Account', type: 'select', options: 'accounts', required: true }],
  },
  {
    key: 'menus', code: 'PLT.MENU', title: 'Menu setup', subtitle: 'Add, rename, reorder or switch off menus. Give new screens to roles under Roles & Permissions', url: '/api/platform/menus',
    create: true, edit: true, search: 'Search menu', optionsUrl: '/api/platform/menu-options',
    columns: [col('level', 'Level'), col('name', 'Name'), col('parent', 'Under'), col('groupName', 'Folder'), col('route', 'Link'), col('sortOrder', 'Order'), activeColumn],
    fields: [
      { key: 'level', label: 'What to add', type: 'select', options: ['Section', 'Main menu', 'Submenu'], required: true, createOnly: true },
      { key: 'name', label: 'Name', required: true },
      { key: 'parentKey', label: 'Under (main menu: a section; submenu: a main menu)', type: 'select', options: 'parents', createOnly: true },
      { key: 'groupName', label: 'Folder inside the main menu (submenu, optional)' },
      { key: 'route', label: 'Link (submenu): a screen path or https:// address', options: 'screens', type: 'suggest' },
      { key: 'icon', label: 'Icon (main menu)', type: 'select', options: ['folder', 'box', 'truck', 'users', 'briefcase', 'book', 'chart', 'cash', 'building', 'shield', 'settings', 'globe', 'receipt', 'list'] },
      { key: 'sortOrder', label: 'Order', type: 'number', required: true, default: 10 }, active,
    ],
  },
  {
    key: 'products', formRoute: '/products', importProducts: true, code: 'PRD.PRODUCT', title: 'Products', subtitle: 'Goods and services you buy and sell. Leave the code empty to number automatically', url: '/api/products',
    create: true, edit: true, search: 'Search code, name, barcode, HS code', optionsUrl: PRODUCT, defaultSort: 'name,asc',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), col('productType', 'Type'), col('hsCode', 'HS code'), sorted('salesPrice', 'Sales price'), col('purchasePrice', 'Purchase price'), col('barcode', 'Barcode', { hidden: true }), activeColumn],
    filters: [choice('categoryId', 'Category', 'categories'), choice('productType', 'Type', ['GOODS', 'SERVICE']), activeFilter],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'code', label: 'Code' },
      { key: 'productType', label: 'Type', type: 'select', options: ['GOODS', 'SERVICE'], required: true, default: 'GOODS' },
      { key: 'categoryId', label: 'Category', type: 'select', options: 'categories' },
      { key: 'unitId', label: 'Unit', type: 'select', options: 'units' },
      { key: 'salesPrice', label: 'Sales price', type: 'number', required: true, default: 0 },
      { key: 'purchasePrice', label: 'Purchase price', type: 'number', required: true, default: 0 },
      { key: 'taxCodeId', label: 'Tax code', type: 'select', options: 'taxes' },
      { key: 'hsCode', label: 'HS code (4, 6 or 8 digits, for fiscalisation)' }, { key: 'barcode', label: 'Barcode' },
      { key: 'salesAccountId', label: 'Sales account (empty = default)', type: 'select', options: 'accounts' },
      { key: 'purchaseAccountId', label: 'Purchase account (empty = default)', type: 'select', options: 'accounts' },
      { key: 'description', label: 'Description' }, active,
    ],
  },
  {
    key: 'product-categories', code: 'PRD.CATEGORY', title: 'Product categories', subtitle: 'Manage your product categories and subcategories', url: '/api/product-categories',
    create: true, edit: true, search: 'Search categories by name or description', optionsUrl: PRODUCT, defaultSort: 'name,asc',
    columns: [sorted('name', 'Name'), col('description', 'Description'), activeColumn], filters: [activeFilter],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'description', label: 'Description' },
      { key: 'parentId', label: 'Under category', type: 'select', options: 'categories' }, active],
  },
  {
    key: 'loan-products', code: 'LON.PRODUCT', title: 'Loan products', subtitle: 'The kinds of loan you offer and their usual terms', url: '/api/lending/products',
    create: true, edit: true, search: 'Search product', optionsUrl: LEDGER,
    columns: [col('name', 'Product'), col('currencyCode', 'Currency'), col('interestRate', 'Interest %'), col('rateFrequency', 'Per'), col('method', 'Method'), col('repaymentFrequency', 'Repaid'), col('instalments', 'Instalments'), activeColumn],
    fields: [
      { key: 'name', label: 'Product name', required: true },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true },
      { key: 'minAmount', label: 'Smallest loan', type: 'number' }, { key: 'maxAmount', label: 'Largest loan', type: 'number' },
      { key: 'feeType', label: 'Processing fee type (FIXED amount or PERCENT)', type: 'select', options: ['FIXED','PERCENT'], required: true, default: 'PERCENT' },
      { key: 'feeValue', label: 'Processing fee', type: 'number', required: true, default: 0 },
      { key: 'interestRate', label: 'Interest rate %', type: 'number', required: true, default: 0 },
      { key: 'rateFrequency', label: 'Interest rate is', type: 'select', options: ['PER_ANNUM','PER_MONTH','PER_WEEK','PER_DAY'], required: true, default: 'PER_MONTH' },
      { key: 'method', label: 'Interest method', type: 'select', options: ['FLAT','REDUCING'], required: true, default: 'FLAT' },
      { key: 'repaymentFrequency', label: 'Repayments', type: 'select', options: ['DAILY','WEEKLY','FORTNIGHTLY','MONTHLY'], required: true, default: 'MONTHLY' },
      { key: 'instalments', label: 'Usual number of instalments', type: 'number', required: true, default: 6 },
      { key: 'penaltyType', label: 'Penalty type', type: 'select', options: ['PERCENT','FIXED'], required: true, default: 'PERCENT' },
      { key: 'penaltyRate', label: 'Penalty % or amount (0 = none)', type: 'number', required: true, default: 0 },
      { key: 'penaltyBase', label: 'Penalty worked on', type: 'select', options: ['OVERDUE_PRINCIPAL','OVERDUE_INSTALMENT','OUTSTANDING_LOAN'], required: true, default: 'OVERDUE_PRINCIPAL' },
      { key: 'penaltyFrequency', label: 'Penalty charged', type: 'select', options: ['ONCE','DAILY','WEEKLY','MONTHLY'], required: true, default: 'MONTHLY' },
      { key: 'graceDays', label: 'Grace (working days)', type: 'number', required: true, default: 0 },
      { key: 'insurancePercent', label: 'Credit insurance premium (% of the loan, kept at pay-out)', type: 'number', default: 0 },
      { key: 'minCoverPct', label: 'Security wanted, as % of what is to be repaid (0 = just 100%)', type: 'number', default: 0 },
      { key: 'advancePolicy', label: 'Money paid before it is due: APPLY to the loan at once, or HOLD until it falls due', type: 'select', options: ['APPLY', 'HOLD'], required: true, default: 'HOLD' },
      { key: 'earlyFeePct', label: 'Charge on a payment ahead of time beyond the next instalment (%)', type: 'number', default: 0 },
      { key: 'requireAgreement', label: 'The agreement must be signed before the money is paid out', type: 'checkbox', default: true },
      { key: 'requireCreditReview', label: 'A credit officer must review and recommend it before it can be approved', type: 'checkbox', default: true },
      { key: 'requireBureauCheck', label: 'A recent credit bureau check showing no other loans is needed before it goes to credit or is approved', type: 'checkbox', default: false },
      { key: 'maxOtherLoans', label: 'Loans a client may already have with other lenders (0 = none)', type: 'number', default: 0 },
      { key: 'reminderDays', label: 'Text the client this many days before an instalment is due (0 = no early reminder)', type: 'number', default: 3 },
      active,
    ],
  },
  {
    key: 'loan-collateral-types', code: 'LON.COLTYPE', title: 'Collateral types and discounts', subtitle: 'The kinds of security you accept and how much to take off their value for a forced sale', url: '/api/lending/collateral-types',
    create: true, edit: true, search: 'Search kind',
    columns: [col('name', 'Kind of security'), col('discountPct', 'Discount %'), col('notes', 'Notes'), activeColumn],
    fields: [{ key: 'name', label: 'Kind of security', required: true }, { key: 'discountPct', label: 'Usual discount % (what is taken off the market value)', type: 'number', required: true, default: 30 }, { key: 'notes', label: 'Notes' }, active],
  },
  {
    key: 'loan-scorecard', code: 'LON.SCORE', title: 'Credit scorecard', subtitle: 'How much each of the five Cs counts towards the credit score', url: '/api/lending/scorecard', edit: true, search: 'Search',
    columns: [col('name', 'Criterion'), col('weight', 'Weight')],
    fields: [{ key: 'weight', label: 'Weight (the weights are shared out: they need not add up to 100)', type: 'number', required: true }],
  },
  {
    key: 'loan-grades', code: 'LON.GRADE', title: 'Credit grades', subtitle: 'The grade and risk a score earns, and whether such loans are considered', url: '/api/lending/grades', create: true, edit: true, search: 'Search',
    columns: [col('minScore', 'From score'), col('grade', 'Grade'), col('risk', 'Risk'), col('decision', 'Decision')],
    fields: [{ key: 'minScore', label: 'Lowest score for this grade', type: 'number', required: true }, { key: 'grade', label: 'Grade', required: true }, { key: 'risk', label: 'Risk', required: true },
      { key: 'decision', label: 'Decision', type: 'select', options: ['CONSIDER', 'DECLINE'], required: true, default: 'CONSIDER' }],
  },
  {
    key: 'loan-photo-types', code: 'LON.PHOTOCAT', title: 'Field photo types', subtitle: 'What a loan officer photographs on a visit', url: '/api/lending/lists/photo', create: true, edit: true, search: 'Search',
    columns: [col('name', 'Name'), col('sortOrder', 'Order'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number', default: 100 }, active],
  },
  {
    key: 'loan-document-checks', code: 'LON.DOCREQ', title: 'Documents credit checks', subtitle: 'The documents a credit officer ticks off before recommending a loan', url: '/api/lending/lists/document', create: true, edit: true, search: 'Search',
    columns: [col('name', 'Name'), col('sortOrder', 'Order'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number', default: 100 }, active],
  },
  {
    key: 'loan-activity-types', code: 'LON.ACTTYPE', title: 'Activity types', subtitle: 'What a loan officer records doing: calls, visits and the like', url: '/api/lending/lists/activity', create: true, edit: true, search: 'Search',
    columns: [col('name', 'Name'), col('sortOrder', 'Order'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number', default: 100 }, active],
  },
  {
    key: 'loan-bureaus', code: 'LON.BUREAU', title: 'Credit bureaus', subtitle: 'FCB, XDS, Ndasenda and any other. PORTAL: the officer looks the client up on the bureau\'s site and records the answer. WEB SERVICE: the system asks it by ID, using the address and key your agreement gives you.',
    url: '/api/lending/bureaus', create: true, edit: true, search: 'Search bureaus',
    columns: [col('name', 'Bureau'), col('kind', 'How it is checked'), col('url', 'Web service address'), activeColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'kind', label: 'How it is checked', type: 'select', options: ['MANUAL', 'HTTP'], required: true, default: 'MANUAL' },
      { key: 'url', label: 'Web service address (https://…; use {nationalId} in it for a GET)' }, { key: 'httpMethod', label: 'POST or GET', type: 'select', options: ['POST', 'GET'], default: 'POST' },
      { key: 'authHeader', label: 'Name of the key header (for example X-Api-Key or Authorization)' }, { key: 'authValue', label: 'The key (kept hidden; leave empty to keep the one saved)', type: 'password' },
      { key: 'bodyTemplate', label: 'What to send (use {{nationalId}} and {{fullName}})' },
      { key: 'mapJson', label: 'Where each answer is in the reply, e.g. {"activeLoans":"/result/loans","outstanding":"/result/owing","arrears":"/result/behind","worstStatus":"/result/status","reference":"/result/ref"}' }, active],
  },
  {
    key: 'loan-criteria', code: 'LON.CRITERIA', title: 'Appraisal criteria', subtitle: 'What each of the five Cs is rated on, 1 to 5. The weights inside a C should add up to 100. A rule rates the criterion from the figures; leave it empty for the officer to rate.',
    url: '/api/lending/criteria', create: true, edit: true, search: 'Search criteria',
    columns: [col('section', 'C'), col('code', 'No.'), col('question', 'Criterion'), col('weight', 'Weight %'), col('autoRule', 'Worked out by'), activeColumn],
    fields: [
      { key: 'section', label: 'Which C', type: 'select', options: ['CAPACITY', 'CHARACTER', 'CONDITIONS', 'CAPITAL', 'COLLATERAL'], required: true, default: 'CHARACTER' }, { key: 'code', label: 'Number (for example 1.11)', required: true },
      { key: 'heading', label: 'Group heading (shown above it, optional)' }, { key: 'question', label: 'What is being rated', required: true }, { key: 'weight', label: 'Weight in its C (%)', type: 'number', required: true, default: 0 },
      { key: 'strongText', label: 'Strong (4 or 5) looks like' }, { key: 'meetsText', label: 'Meets requirements (3) looks like' }, { key: 'weakText', label: 'Weak (1 or 2) looks like' },
      { key: 'autoRule', label: 'Rated from the figures by', type: 'select', options: ['', 'COVERAGE', 'RETURN', 'LOAN_TO_CAPITAL', 'SURPLUS_COVER', 'SECURITY'] }, active],
  },
  {
    key: 'pos-promotions', code: 'POS.PROMO', title: 'Promotions and coupons', subtitle: 'Offers the till applies by itself. PERCENT: value % off. AMOUNT: value off each. MULTIBUY: buy N for value. BUY_GET: buy N get M free. A coupon code makes it apply only when typed.', url: '/api/pos/promotions',
    create: true, edit: true, search: 'Search offers', optionsUrl: '/api/pos/promotions/options',
    columns: [col('name', 'Offer'), col('kind', 'Kind'), col('value', 'Value'), col('appliesTo', 'Applies to'), col('couponCode', 'Coupon'), col('startsOn', 'From'), col('endsOn', 'To'), activeColumn],
    fields: [
      { key: 'name', label: 'Name (shown on the slip)', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: ['PERCENT', 'AMOUNT', 'MULTIBUY', 'BUY_GET'], required: true },
      { key: 'value', label: 'Percent off, amount off each, or bundle price', type: 'number' }, { key: 'buyQty', label: 'How many to buy (bundles)', type: 'number' }, { key: 'getQty', label: 'How many free (BUY_GET)', type: 'number' },
      { key: 'productId', label: 'Only this product (empty = all)', type: 'select', options: 'products' }, { key: 'categoryId', label: 'Only this category (empty = all)', type: 'select', options: 'categories' },
      { key: 'couponCode', label: 'Coupon code (empty = automatic)' }, { key: 'startsOn', label: 'First day', type: 'date' }, { key: 'endsOn', label: 'Last day', type: 'date' },
      { key: 'fromTime', label: 'From time (HH:MM, happy hour)' }, { key: 'toTime', label: 'To time (HH:MM)' }, { key: 'weekdays', label: 'Days (1=Mon … 7=Sun, e.g. 67; empty = every day)' }, active],
  },
  {
    key: 'loyalty-members', code: 'POS.LOYALTY', title: 'Loyalty members', subtitle: 'Customers with a card, and their points', url: '/api/pos/loyalty',
    create: true, edit: false, search: 'Search name, card or phone', optionsUrl: '/api/pos/loyalty/options',
    columns: [col('name', 'Customer'), col('cardNo', 'Card'), col('phone', 'Phone'), col('points', 'Points'), col('joinedAt', 'Joined')],
    fields: [{ key: 'customerId', label: 'Existing customer (or leave empty and type a name)', type: 'select', options: 'customers' }, { key: 'name', label: 'New customer name' }, { key: 'phone', label: 'Phone' }, { key: 'cardNo', label: 'Card number', required: true }],
  },
  {
    key: 'gift-vouchers', code: 'POS.VOUCHER', title: 'Gift vouchers', subtitle: 'Sold at the till with Sell voucher; the balance is what the shop still owes', url: '/api/pos/vouchers',
    create: false, edit: false, search: 'Search number or seller',
    columns: [col('code', 'Voucher'), col('currency', 'Currency'), col('amount', 'Sold for'), col('balance', 'Left'), col('expiresOn', 'Valid to'), col('issuedBy', 'Sold by'), col('issuedAt', 'Sold')],
    fields: [],
  },
  {
    key: 'payment-methods', code: 'SET.PAYMETHOD', title: 'Payment methods', subtitle: 'Cash, transfer, EcoCash, swipe: and the account each normally goes through', url: '/api/payment-methods',
    create: true, edit: true, search: 'Search method', optionsUrl: LEDGER,
    columns: [col('name', 'Method'), col('account', 'Usual account'), col('posKind', 'At the till'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'accountId', label: 'Usual bank or cash account', type: 'select', options: 'accounts' },
      { key: 'posKind', label: 'Kind at the till (CARD = swipe machine)', type: 'select', options: ['CARD', 'MOBILE', 'BANK', 'OTHER'] },
      { key: 'needsReference', label: 'Cashier must type the slip or transaction reference', type: 'checkbox' },
      { key: 'givesChange', label: 'The till may give change this way (airtime, EcoCash, InnBucks…)', type: 'checkbox' }, active],
  },
  {
    key: 'bank-accounts', code: 'CSH.BANK', title: 'Bank accounts', subtitle: 'Your banks, cash boxes and mobile wallets, with what each holds', url: '/api/bank-accounts',
    create: true, edit: true, search: 'Search bank, account name, number or currency', optionsUrl: LEDGER,
    columns: [col('bankName', 'Bank'), col('accountType', 'Type'), col('accountName', 'Account name'), col('accountNumber', 'Number'), col('currencyCode', 'Currency'), col('balance', 'Balance'), col('baseBalance', 'Balance (base)'),
      col('ledgerAccount', 'Ledger account'), col('branch', 'Branch'), col('showOnInvoices', 'On invoices', { type: 'checkbox' }), activeColumn],
    fields: [
      { key: 'accountType', label: 'Type', type: 'select', options: ['BANK', 'CASH', 'MOBILE'], required: true, default: 'BANK' },
      { key: 'bankName', label: 'Bank or wallet name (e.g. CBZ, EcoCash, Petty cash)', required: true },
      { key: 'bankBranch', label: 'Bank branch' }, { key: 'accountName', label: 'Account name', required: true },
      { key: 'accountNumber', label: 'Account or wallet number' }, { key: 'swiftCode', label: 'SWIFT code' },
      { key: 'currencyCode', label: 'Currency (cannot be changed later)', type: 'select', options: 'currencies', required: true },
      { key: 'accountId', label: 'Ledger account (leave empty to create one)', type: 'select', options: 'accounts' },
      { key: 'branchId', label: 'Used by branch (empty = all)', type: 'select', options: 'branches' },
      { key: 'showOnInvoices', label: 'Print these details on invoices', type: 'checkbox', default: false }, active,
    ],
  },
  {
    key: 'cost-centres', code: 'FIN.COSTCENTRE', title: 'Cost centres', subtitle: 'Departments, projects or activities you want profit and loss for', url: '/api/cost-centres',
    create: true, edit: true, search: 'Search code or name',
    columns: [col('code', 'Code'), col('name', 'Name'), activeColumn],
    fields: [{ key: 'code', label: 'Code', required: true }, { key: 'name', label: 'Name', required: true }, active],
  },
  {
    key: 'units', code: 'PRD.UNIT', title: 'Units of measure', subtitle: 'How products are counted', url: '/api/units',
    create: true, edit: true, search: 'Search code or name', defaultSort: 'code,asc',
    columns: [sorted('code', 'Code'), sorted('name', 'Name'), activeColumn],
    fields: [{ key: 'code', label: 'Code', required: true }, { key: 'name', label: 'Name', required: true }, active],
  },
  {
    key: 'fiscal-devices', code: 'SET.FISCAL', title: 'Fiscal devices', subtitle: 'One FiscalHub device per branch. The token is stored encrypted and never shown again', url: '/api/fiscal-devices',
    create: true, edit: true, rowTest: true, search: 'Search', optionsUrl: LEDGER,
    columns: [col('branch', 'Branch'), col('deviceId', 'Device id'), col('autoFiscalise', 'Automatic', { type: 'checkbox' }), col('useOnPos', 'Point of sale', { type: 'checkbox' }), activeColumn],
    fields: [
      { key: 'branchId', label: 'Branch', type: 'select', options: 'branches', required: true },
      { key: 'deviceId', label: 'FiscalHub device id', required: true },
      { key: 'token', label: 'API token (fdms_…). Leave empty to keep the stored one', type: 'password' },
      { key: 'autoFiscalise', label: 'Fiscalise automatically when an invoice is posted', type: 'checkbox', default: false },
      { key: 'useOnPos', label: 'Fiscalise point of sale sales in this branch', type: 'checkbox', default: true }, active,
    ],
  },
  {
    key: 'rental-owners', code: 'REN.OWNER', title: 'Property owners', subtitle: 'The landlords whose properties you manage, with the fee you keep', url: '/api/rentals/owners',
    create: true, edit: true, search: 'Search name, phone, email',
    columns: [sorted('name', 'Owner'), col('phone', 'Phone'), col('email', 'Email'), col('feePercent', 'Fee %'), col('properties', 'Properties'), activeColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
      { key: 'feePercent', label: 'Management fee (% of rent collected)', type: 'number', required: true, default: 10 },
      { key: 'bankDetails', label: 'Bank or mobile money details for payouts' }, { key: 'notes', label: 'Notes' }, active,
    ],
  },
  {
    key: 'rental-maintenance', code: 'REN.MAINT', title: 'Maintenance requests', subtitle: 'Repairs from the moment a tenant reports them until they are done and paid for', url: '/api/rentals/maintenance',
    create: true, edit: true, search: 'Search title, property, contractor', optionsUrl: '/api/rentals/maintenance/options',
    columns: [sorted('reportedOn', 'Reported'), col('property', 'Property'), col('unit', 'Unit'), sorted('title', 'Issue'), col('priority', 'Priority'), col('status', 'Status'), col('assignedTo', 'Contractor'), col('cost', 'Cost'), col('chargeTo', 'Charged to'), col('daysOpen', 'Days open'), col('invoice', 'Invoice', { hidden: true })],
    filters: [choice('status', 'Status', ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED']), choice('priority', 'Priority', ['LOW', 'NORMAL', 'HIGH', 'URGENT'])],
    fields: [
      { key: 'propertyId', label: 'Property', type: 'select', options: 'properties', required: true },
      { key: 'unitId', label: 'Unit (leave empty for the whole property)', type: 'select', options: 'units' },
      { key: 'title', label: 'What is wrong', required: true }, { key: 'description', label: 'Details' },
      { key: 'priority', label: 'Priority', type: 'select', options: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], required: true, default: 'NORMAL' },
      { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED'], required: true, default: 'OPEN' },
      { key: 'reportedBy', label: 'Reported by' }, { key: 'reportedOn', label: 'Reported on', type: 'date' },
      { key: 'assignedTo', label: 'Contractor or handyman' }, { key: 'scheduledFor', label: 'Scheduled for', type: 'date' }, { key: 'completedOn', label: 'Completed on', type: 'date' },
      { key: 'cost', label: 'Cost', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'chargeTo', label: 'Who pays', type: 'select', options: ['OWNER', 'TENANT', 'COMPANY'], default: 'OWNER' },
      { key: 'chargeTenant', label: 'Raise a draft invoice to the tenant for the cost', type: 'checkbox', default: false },
      { key: 'resolution', label: 'What was done' },
    ],
  },
  {
    key: 'rental-meters', code: 'REN.METER', title: 'Utility meters', subtitle: 'Water, electricity and gas meters on your units, with the rate you charge tenants', url: '/api/rentals/meters',
    create: true, edit: true, search: 'Search unit or meter', optionsUrl: '/api/rentals/meters/options',
    columns: [col('unit', 'Unit'), col('kindName', 'Kind'), sorted('name', 'Meter'), col('measure', 'Measured in'), col('rate', 'Rate'), col('currencyCode', 'Currency'), col('lastReading', 'Last reading'), activeColumn],
    fields: [
      { key: 'unitId', label: 'Unit', type: 'select', options: 'units', required: true },
      { key: 'kind', label: 'Kind (add more under Rental Lists)', type: 'select', options: 'kinds', required: true },
      { key: 'name', label: 'Meter name', required: true }, { key: 'measure', label: 'Measured in (m3, kWh)' },
      { key: 'rate', label: 'Rate per unit', type: 'number', required: true }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'openingReading', label: 'Opening reading', type: 'number', createOnly: true }, active,
    ],
  },
  {
    key: 'rental-readings', code: 'REN.READING', title: 'Meter readings', subtitle: 'Enter the readings, then bill them to tenants in one click', url: '/api/rentals/readings',
    create: true, remove: 'Delete reading', search: 'Search unit or meter', optionsUrl: '/api/rentals/meters/options',
    action: { label: 'Bill unbilled readings', url: '/api/rentals/readings/bill' },
    columns: [sorted('readOn', 'Date'), col('unit', 'Unit'), col('meter', 'Meter'), col('previous', 'Previous'), col('reading', 'Reading'), col('quantity', 'Used'), col('amount', 'Amount'), col('currencyCode', 'Currency'), col('tenantName', 'Tenant'), col('invoice', 'Invoice')],
    fields: [
      { key: 'meterId', label: 'Meter', type: 'select', options: 'meters', required: true },
      { key: 'readOn', label: 'Reading date', type: 'date', required: true }, { key: 'reading', label: 'Meter reading', type: 'number', required: true },
    ],
  },
  {
    key: 'fleet-vehicles', code: 'FLT.VEHICLE', title: 'Vehicles', subtitle: 'Trucks, vans and cars, each with a cost centre of its own so its costs and income can be read from the books', url: '/api/fleet/vehicles',
    create: true, edit: true, search: 'Search code, registration, make, driver', optionsUrl: '/api/fleet/options',
    columns: [sorted('code', 'Code'), sorted('regNumber', 'Registration'), col('make', 'Make'), col('model', 'Model'), col('vehicleTypeName', 'Type'), col('fuelTypeName', 'Fuel'), col('ownershipName', 'Ownership'), col('odometer', 'Odometer (km)'), col('driver', 'Driver'), col('status', 'Status'), activeColumn],
    filters: [choice('status', 'Status', ['ACTIVE', 'IN_SERVICE', 'OUT_OF_SERVICE', 'SOLD']), choice('vehicleType', 'Type', 'vehicleTypes')],
    fields: [
      { key: 'code', label: 'Fleet code', required: true, createOnly: true }, { key: 'regNumber', label: 'Registration number', required: true },
      { key: 'make', label: 'Make' }, { key: 'model', label: 'Model' }, { key: 'yearMade', label: 'Year', type: 'number' }, { key: 'vin', label: 'VIN or chassis number' }, { key: 'engineNumber', label: 'Engine number' },
      { key: 'colour', label: 'Colour' },
      { key: 'vehicleType', label: 'Type (add more under Fleet Lists)', type: 'select', options: 'vehicleTypes', required: true },
      { key: 'fuelType', label: 'Fuel', type: 'select', options: 'fuelTypes', required: true },
      { key: 'ownership', label: 'Ownership', type: 'select', options: 'ownerships' },
      { key: 'tankLitres', label: 'Tank size (litres)', type: 'number' }, { key: 'capacityKg', label: 'Load capacity (kg)', type: 'number' }, { key: 'tyreCount', label: 'Number of tyres', type: 'number' },
      { key: 'odometer', label: 'Odometer now (km)', type: 'number', default: 0 }, { key: 'gpsDevice', label: 'GPS tracker id' },
      { key: 'status', label: 'Status', type: 'select', options: ['ACTIVE', 'IN_SERVICE', 'OUT_OF_SERVICE', 'SOLD'], default: 'ACTIVE' },
      { key: 'driverId', label: 'Usual driver', type: 'select', options: 'drivers' },
      { key: 'purchaseDate', label: 'Bought on', type: 'date' }, { key: 'purchaseCost', label: 'Purchase cost', type: 'number' }, { key: 'notes', label: 'Notes' }, active,
    ],
  },
  {
    key: 'fleet-drivers', code: 'FLT.DRIVER', title: 'Drivers', subtitle: 'Who drives, and when their licence expires', url: '/api/fleet/drivers',
    create: true, edit: true, search: 'Search name, phone, licence', optionsUrl: '/api/fleet/options',
    columns: [sorted('name', 'Name'), col('phone', 'Phone'), col('licenceNumber', 'Licence number'), col('licenceClassName', 'Class'), col('licenceExpiry', 'Licence expires'), col('vehicle', 'Vehicle'), activeColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }, { key: 'licenceNumber', label: 'Licence number' }, { key: 'licenceClass', label: 'Licence class', type: 'select', options: 'licenceClasses' },
      { key: 'licenceExpiry', label: 'Licence expires', type: 'date' }, { key: 'notes', label: 'Notes' }, active,
    ],
  },
  {
    key: 'fleet-fuel', code: 'FLT.FUEL', title: 'Fuel', subtitle: 'Every fill-up, with how far the vehicle went on it. Choose where the money came from to post it to the books', url: '/api/fleet/fuel',
    create: true, remove: 'Delete fill-up', search: 'Search vehicle, driver, station', optionsUrl: '/api/fleet/options',
    columns: [sorted('fillDate', 'Date'), col('vehicle', 'Vehicle'), col('driver', 'Driver'), col('litres', 'Litres'), col('amount', 'Amount'), col('currencyCode', 'Currency'), col('odometer', 'Odometer'), col('distance', 'Km since last'), col('litresPer100', 'L/100 km'), col('station', 'Station'), col('posted', 'Posted', { type: 'checkbox' })],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'driverId', label: 'Driver', type: 'select', options: 'drivers' },
      { key: 'fillDate', label: 'Date', type: 'date', required: true }, { key: 'litres', label: 'Litres', type: 'number', required: true }, { key: 'amount', label: 'Total paid', type: 'number', required: true },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' }, { key: 'odometer', label: 'Odometer (km)', type: 'number', required: true },
      { key: 'fullTank', label: 'Tank filled up', type: 'checkbox', default: true }, { key: 'station', label: 'Station' }, { key: 'reference', label: 'Receipt number' },
      { key: 'paidFromAccountId', label: 'Paid from an account', type: 'select', options: 'accounts' }, { key: 'supplierId', label: 'Or on a supplier\'s bill (a draft bill is made)', type: 'select', options: 'suppliers' },
    ],
  },
  {
    key: 'fleet-service', code: 'FLT.SERVICE', title: 'Services & repairs', subtitle: 'What was done to each vehicle, with labour and parts, and what it cost. A service restarts its line in the maintenance plan', url: '/api/fleet/services',
    create: true, remove: 'Delete record', search: 'Search vehicle, work, garage, work order', optionsUrl: '/api/fleet/options',
    columns: [sorted('serviceDate', 'Date'), col('vehicle', 'Vehicle'), col('kindName', 'Kind'), col('description', 'Work done'), col('supplier', 'Garage'), col('workOrder', 'Work order'), col('labourCost', 'Labour'), col('partsCost', 'Parts'), col('cost', 'Total'), col('currencyCode', 'Currency'), col('odometer', 'Odometer'), col('nextDueKm', 'Next at km'), col('posted', 'Posted', { type: 'checkbox' })],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'serviceDate', label: 'Date', type: 'date', required: true },
      { key: 'kind', label: 'Kind of work (add more under Fleet Lists)', type: 'select', options: 'serviceKinds', required: true },
      { key: 'description', label: 'Work done', required: true }, { key: 'supplier', label: 'Garage or supplier' }, { key: 'workOrder', label: 'Work order or job card number' },
      { key: 'labourCost', label: 'Labour cost', type: 'number' }, { key: 'partsCost', label: 'Parts cost', type: 'number' }, { key: 'cost', label: 'Total cost (if labour and parts are not split)', type: 'number' },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' },
      { key: 'odometer', label: 'Odometer (km)', type: 'number', required: true }, { key: 'nextDueKm', label: 'Next service at (km)', type: 'number' }, { key: 'nextDueDate', label: 'Or next service by', type: 'date' },
      { key: 'paidFromAccountId', label: 'Paid from an account', type: 'select', options: 'accounts' }, { key: 'supplierId', label: 'Or on a supplier\'s bill (a draft bill is made)', type: 'select', options: 'suppliers' },
    ],
  },
  {
    key: 'fleet-schedules', code: 'FLT.SCHEDULE', title: 'Maintenance plan', subtitle: 'What each vehicle must have done and how often. The system works out what is due and warns you before it is late', url: '/api/fleet/schedules',
    create: true, edit: true, remove: 'Delete plan line', search: 'Search vehicle or work', optionsUrl: '/api/fleet/options', defaultSort: 'vehicle,asc',
    columns: [col('vehicle', 'Vehicle'), col('kindName', 'Work'), col('everyKm', 'Every km'), col('everyDays', 'Every days'), col('lastKm', 'Last done at km'), col('lastOn', 'Last done on'), col('nextKm', 'Next at km'), col('kmLeft', 'Km left'), col('nextOn', 'Next on'), col('daysLeft', 'Days left'), col('state', 'State')],
    filters: [choice('state', 'State', ['OVERDUE', 'DUE_SOON', 'OK', 'NO_HISTORY'])],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'kind', label: 'Kind of work', type: 'select', options: 'serviceKinds', required: true },
      { key: 'description', label: 'Details (for example 15W40 oil and filters)' }, { key: 'everyKm', label: 'Every (km)', type: 'number' }, { key: 'everyDays', label: 'Or every (days)', type: 'number' },
      { key: 'lastKm', label: 'Last done at (km)', type: 'number' }, { key: 'lastOn', label: 'Last done on', type: 'date' }, active,
    ],
  },
  {
    key: 'fleet-tyres', code: 'FLT.TYRE', title: 'Tyres', subtitle: 'Every tyre by serial number: where it is fitted, how far it has run and when it came off', url: '/api/fleet/tyres',
    create: true, edit: true, search: 'Search vehicle, serial, brand', optionsUrl: '/api/fleet/options',
    columns: [col('vehicle', 'Vehicle'), col('positionName', 'Position'), col('serial', 'Serial'), col('brand', 'Brand'), col('size', 'Size'), col('fittedOn', 'Fitted'), col('fittedKm', 'At km'), col('kmRun', 'Km run'), col('status', 'Status'), col('removedOn', 'Removed'), col('removalReason', 'Why')],
    filters: [choice('status', 'Status', ['FITTED', 'REMOVED'])],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'position', label: 'Position', type: 'select', options: 'tyrePositions' },
      { key: 'serial', label: 'Serial number' }, { key: 'brand', label: 'Brand' }, { key: 'size', label: 'Size (for example 295/80R22.5)' },
      { key: 'cost', label: 'Cost', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'fittedOn', label: 'Fitted on', type: 'date', required: true }, { key: 'fittedKm', label: 'Odometer when fitted (km)', type: 'number' },
      { key: 'status', label: 'Status', type: 'select', options: ['FITTED', 'REMOVED'], default: 'FITTED' },
      { key: 'removedOn', label: 'Removed on', type: 'date' }, { key: 'removedKm', label: 'Odometer when removed (km)', type: 'number' }, { key: 'removalReason', label: 'Why it came off (worn, burst, rotated)' },
    ],
  },
  {
    key: 'fleet-documents', code: 'FLT.DOCUMENT', title: 'Insurance & licences', subtitle: 'Insurance, vehicle licence, roadworthy, permits and operator papers, with the date each one runs out', url: '/api/fleet/documents',
    create: true, edit: true, remove: 'Delete paper', search: 'Search vehicle, kind, reference', optionsUrl: '/api/fleet/options', defaultSort: 'expiresOn,asc',
    columns: [col('vehicle', 'Vehicle'), col('kindName', 'Kind'), col('reference', 'Reference'), col('issuedOn', 'Issued'), sorted('expiresOn', 'Expires'), col('daysLeft', 'Days left'), col('cost', 'Cost')],
    filters: [choice('kind', 'Kind', 'documentKinds')],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true },
      { key: 'kind', label: 'Kind (add more under Fleet Lists)', type: 'select', options: 'documentKinds', required: true },
      { key: 'reference', label: 'Policy or certificate number' }, { key: 'issuedOn', label: 'Issued on', type: 'date' }, { key: 'expiresOn', label: 'Expires on', type: 'date', required: true },
      { key: 'cost', label: 'Cost', type: 'number' }, { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'fleet-incidents', code: 'FLT.INCIDENT', title: 'Incidents', subtitle: 'Accidents, breakdowns, fines and thefts', url: '/api/fleet/incidents',
    create: true, edit: true, search: 'Search vehicle, driver, what happened', optionsUrl: '/api/fleet/options',
    columns: [sorted('incidentDate', 'Date'), col('vehicle', 'Vehicle'), col('driver', 'Driver'), col('kindName', 'Kind'), col('description', 'What happened'), col('cost', 'Cost'), col('currencyCode', 'Currency'), col('status', 'Status')],
    filters: [choice('status', 'Status', ['OPEN', 'CLOSED']), choice('kind', 'Kind', 'incidentKinds')],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'driverId', label: 'Driver', type: 'select', options: 'drivers' },
      { key: 'incidentDate', label: 'Date', type: 'date', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: 'incidentKinds', required: true },
      { key: 'description', label: 'What happened', required: true }, { key: 'cost', label: 'Cost', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'CLOSED'], default: 'OPEN' }, { key: 'resolution', label: 'How it was settled' },
    ],
  },
  {
    key: 'fleet-lists', code: 'FLT.LIST', title: 'Fleet lists', subtitle: 'The choices in the drop-down boxes of Fleet: vehicle types, fuels, kinds of service and paper, licence classes, tyre positions, inspection checks. Add your own', url: '/api/fleet/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/fleet/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },
  {
    key: 'logistics-lists', code: 'TRN.LIST', title: 'Logistics lists', subtitle: 'The choices in the drop-down boxes of Logistics: cargo types, service levels, package types, extra charges, trip expenses, failure reasons, claim kinds, border posts. Add your own', url: '/api/logistics/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/logistics/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },
  {
    key: 'rental-lists', code: 'REN.LIST', title: 'Rental lists', subtitle: 'The choices in the drop-down boxes of Rentals: kinds of unit and kinds of meter. Add your own', url: '/api/rentals/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/rentals/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },
  {
    key: 'logistics-rates', code: 'TRN.RATE', title: 'Rate cards', subtitle: 'What you charge for a route or a kind of load: per trip, per kilometre, per tonne or per kilogram, with a minimum. Used to quote a job', url: '/api/logistics/rates',
    create: true, edit: true, search: 'Search name, origin, destination', optionsUrl: '/api/logistics/options',
    columns: [sorted('name', 'Rate card'), col('origin', 'From'), col('destination', 'To'), col('cargoTypeName', 'Cargo'), col('basis', 'Per'), col('rate', 'Rate'), col('minCharge', 'Minimum'), col('currencyCode', 'Currency'), col('distanceKm', 'Km'), activeColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'origin', label: 'From' }, { key: 'destination', label: 'To' }, { key: 'cargoType', label: 'Cargo type (empty = any)', type: 'select', options: 'cargoTypes' },
      { key: 'basis', label: 'Charged per', type: 'select', options: ['TRIP', 'KM', 'TONNE', 'KG'], required: true, default: 'TRIP' }, { key: 'rate', label: 'Rate', type: 'number', required: true },
      { key: 'minCharge', label: 'Minimum charge', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' },
      { key: 'distanceKm', label: 'Usual distance (km)', type: 'number' }, { key: 'taxCodeId', label: 'VAT on this freight', type: 'select', options: 'taxes' }, { key: 'notes', label: 'Notes' }, active,
    ],
  },
  {
    key: 'logistics-expenses', code: 'TRN.EXPENSE', title: 'Trip expenses', subtitle: 'Tolls, border fees, allowances and other costs of the road. Choose where the money came from to post them against the vehicle', url: '/api/logistics/expenses',
    create: true, remove: 'Delete expense', search: 'Search trip, job, vehicle, kind', optionsUrl: '/api/logistics/options',
    columns: [sorted('spentOn', 'Date'), col('trip', 'Trip'), col('job', 'Job'), col('vehicle', 'Vehicle'), col('expenseTypeName', 'Kind'), col('amount', 'Amount'), col('currencyCode', 'Currency'), col('note', 'Note'), col('posted', 'Posted', { type: 'checkbox' })],
    fields: [
      { key: 'tripId', label: 'Trip', type: 'select', options: 'trips' }, { key: 'jobId', label: 'Or job', type: 'select', options: 'jobs' }, { key: 'vehicleId', label: 'Or vehicle', type: 'select', options: 'allVehicles' },
      { key: 'expenseType', label: 'Kind (add more under Logistics Lists)', type: 'select', options: 'expenseTypes', required: true }, { key: 'amount', label: 'Amount', type: 'number', required: true },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' }, { key: 'spentOn', label: 'Date', type: 'date', required: true }, { key: 'note', label: 'Note' },
      { key: 'paidFromAccountId', label: 'Paid from an account', type: 'select', options: 'accounts' }, { key: 'supplierId', label: 'Or on a supplier\'s bill (a draft bill is made)', type: 'select', options: 'suppliers' },
    ],
  },
  {
    key: 'logistics-claims', code: 'TRN.CLAIM', title: 'Claims', subtitle: 'Goods that arrived damaged, short or late, and how the claim was settled', url: '/api/logistics/claims',
    create: true, edit: true, search: 'Search job, customer, kind', optionsUrl: '/api/logistics/options',
    columns: [sorted('claimedOn', 'Date'), col('job', 'Job'), col('customer', 'Customer'), col('claimKindName', 'Kind'), col('amount', 'Amount'), col('currencyCode', 'Currency'), col('status', 'Status'), col('creditNote', 'Credit note'), col('note', 'What happened'), col('resolution', 'Settled by')],
    filters: [choice('status', 'Status', ['OPEN', 'SETTLED', 'REJECTED'])],
    fields: [
      { key: 'jobId', label: 'Job', type: 'select', options: 'jobs', required: true }, { key: 'claimKind', label: 'Kind', type: 'select', options: 'claimKinds', required: true }, { key: 'claimedOn', label: 'Date', type: 'date' },
      { key: 'amount', label: 'Amount claimed', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'SETTLED', 'REJECTED'], default: 'OPEN' }, { key: 'note', label: 'What happened' }, { key: 'resolution', label: 'How it was settled' },
    ],
  },
  {
    key: 'school-terms', code: 'SCH.TERM', title: 'Terms', subtitle: 'Each term of the school year, and the date its fees fall due', url: '/api/school/terms',
    create: true, edit: true, search: 'Search terms',
    columns: [sorted('name', 'Term'), col('termYear', 'Year'), col('startDate', 'Starts'), col('endDate', 'Ends'), col('dueDate', 'Fees due'), col('status', 'Status'), col('billed', 'Students billed')],
    fields: [
      { key: 'name', label: 'Name (for example Term 1 2027)', required: true }, { key: 'termYear', label: 'Year', type: 'number', required: true }, { key: 'startDate', label: 'Starts', type: 'date', required: true },
      { key: 'endDate', label: 'Ends', type: 'date', required: true }, { key: 'dueDate', label: 'Fees are due on', type: 'date', required: true }, { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'CLOSED'], default: 'OPEN' },
    ],
  },
  {
    key: 'school-classes', code: 'SCH.CLASS', title: 'Classes', subtitle: 'The classes of the school, with the grade each belongs to and the class teacher', url: '/api/school/classes',
    create: true, edit: true, search: 'Search class, grade, teacher', optionsUrl: '/api/school/options',
    columns: [sorted('name', 'Class'), col('gradeName', 'Grade'), col('teacher', 'Class teacher'), col('students', 'Students'), activeColumn],
    fields: [{ key: 'name', label: 'Class name (for example Form 1 Blue)', required: true }, { key: 'grade', label: 'Grade (add more under School Lists)', type: 'select', options: 'grades', required: true }, { key: 'teacher', label: 'Class teacher' }, active],
  },
  {
    key: 'school-students', code: 'SCH.STUDENT', title: 'Students', subtitle: 'Everyone enrolled, with their class, their parent or guardian and what is still owed for them', url: '/api/school/students',
    create: true, edit: true, search: 'Search name, admission number, class, parent, phone', optionsUrl: '/api/school/options',
    columns: [sorted('admissionNumber', 'Admission no'), sorted('fullName', 'Student'), col('className', 'Class'), col('gradeName', 'Grade'), col('boardingName', 'Day or boarding'), col('hostel', 'Hostel'), col('guardian', 'Parent or guardian'), col('guardianPhone', 'Phone'), col('status', 'Status'), col('owing', 'Owing')],
    filters: [choice('status', 'Status', ['ACTIVE', 'SUSPENDED', 'LEFT', 'GRADUATED']), choice('classId', 'Class', 'classes')],
    fields: [
      { key: 'firstName', label: 'First name', required: true }, { key: 'lastName', label: 'Surname', required: true }, { key: 'gender', label: 'Gender', type: 'select', options: ['M', 'F'] },
      { key: 'dateOfBirth', label: 'Date of birth', type: 'date' }, { key: 'classId', label: 'Class', type: 'select', options: 'classes' },
      { key: 'guardianId', label: 'Parent or guardian (a customer: add them under Customers first)', type: 'select', options: 'guardians', required: true },
      { key: 'boarding', label: 'Day, boarding or flexi', type: 'select', options: 'boardings' }, { key: 'admittedOn', label: 'Admitted on', type: 'date', createOnly: true },
      { key: 'status', label: 'Status', type: 'select', options: ['ACTIVE', 'SUSPENDED', 'LEFT', 'GRADUATED'], default: 'ACTIVE' },
      { key: 'idNumber', label: 'Birth certificate or ID number' }, { key: 'previousSchool', label: 'Previous school' }, { key: 'emergencyContact', label: 'Emergency contact (name)' }, { key: 'emergencyPhone', label: 'Emergency phone' },
      { key: 'medicalNotes', label: 'Medical notes (allergies, conditions)' },
      { key: 'leftOn', label: 'Left on', type: 'date' }, { key: 'exitReason', label: 'Why they left', type: 'select', options: 'exitReasons' }, { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'school-fees', code: 'SCH.FEE', title: 'Fee structure', subtitle: 'What each student is charged each term: by grade, by day or boarding, for one term or every term', url: '/api/school/fees',
    create: true, edit: true, search: 'Search fee, kind, grade', optionsUrl: '/api/school/options',
    columns: [sorted('name', 'Fee'), col('feeTypeName', 'Kind'), col('gradeName', 'Grade'), col('boardingName', 'Day or boarding'), col('term', 'Term'), col('amount', 'Amount'), col('currencyCode', 'Currency'), activeColumn],
    filters: [choice('feeType', 'Kind', 'feeTypes'), choice('grade', 'Grade', 'grades')],
    fields: [
      { key: 'name', label: 'Name (for example Tuition Form 1)', required: true }, { key: 'feeType', label: 'Kind (add more under School Lists)', type: 'select', options: 'feeTypes', required: true },
      { key: 'grade', label: 'Only for this grade (empty = every grade)', type: 'select', options: 'grades' }, { key: 'boarding', label: 'Only for this group (empty = everyone)', type: 'select', options: 'boardings' },
      { key: 'termId', label: 'Only for this term (empty = every term)', type: 'select', options: 'terms' }, { key: 'amount', label: 'Amount for each term', type: 'number', required: true },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' }, active,
    ],
  },
  {
    key: 'school-concessions', code: 'SCH.CONCESSION', title: 'Discounts & bursaries', subtitle: 'A percentage off a student\'s fees: sibling discount, staff child, bursary or scholarship. A full bursary is 100 percent', url: '/api/school/concessions',
    create: true, edit: true, search: 'Search student or kind', optionsUrl: '/api/school/options',
    columns: [sorted('student', 'Student'), col('kindName', 'Kind'), col('percent', '% off'), col('term', 'Term'), col('note', 'Note'), activeColumn],
    fields: [
      { key: 'studentId', label: 'Student', type: 'select', options: 'students', required: true }, { key: 'kind', label: 'Kind (add more under School Lists)', type: 'select', options: 'concessionKinds', required: true },
      { key: 'percent', label: 'Percent off the fees', type: 'number', required: true }, { key: 'termId', label: 'Only for this term (empty = every term)', type: 'select', options: 'terms' }, { key: 'note', label: 'Note' }, active,
    ],
  },
  {
    key: 'school-lists', code: 'SCH.LIST', title: 'School lists', subtitle: 'The choices in the drop-down boxes of School Fees: grades, kinds of fee, day or boarding, kinds of discount, reasons for leaving. Add your own', url: '/api/school/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/school/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },
  {
    key: 'document-lists', code: 'DMS.LIST', title: 'Document lists', subtitle: 'The kinds of document offered when uploading', url: '/api/documents/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/documents/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },  {
    key: 'car-lists', code: 'CAR.LIST', title: 'Car rental lists', subtitle: 'Car categories and the extras offered with a hire', url: '/api/car-hire/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/car-hire/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },  {
    key: 'insurance-lists', code: 'INS.LIST', title: 'Insurance lists', subtitle: 'The classes of insurance you sell', url: '/api/insurance/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/insurance/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },  {
    key: 'car-rates', code: 'CAR.RATE', title: 'Cars and rates', subtitle: 'Which vehicles are hired out and at what price. Add the car itself under Vehicles first.', url: '/api/car-hire/rates',
    create: true, edit: true, search: 'Search registration or category', optionsUrl: '/api/car-hire/rates/options',
    columns: [col('regNumber', 'Registration'), col('car', 'Car'), col('category', 'Category'), col('daily', 'Per day'), col('weekly', 'Per week'), col('deposit', 'Deposit'), col('position', 'Now')],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true, createOnly: true }, { key: 'category', label: 'Category', type: 'select', options: 'categories' },
      { key: 'daily', label: 'Price per day', type: 'number', required: true }, { key: 'weekly', label: 'Price per week (optional)', type: 'number' },
      { key: 'freeKm', label: 'Free kilometres per day (0 = unlimited)', type: 'number' }, { key: 'extraKm', label: 'Price per extra kilometre', type: 'number' },
      { key: 'fuelEighth', label: 'Charge per missing eighth of a tank', type: 'number' }, { key: 'deposit', label: 'Deposit to hold', type: 'number' },
      { key: 'forHire', label: 'Offered for hire', type: 'checkbox', default: true }],
  },
  {
    key: 'car-price-rules', code: 'CAR.PRICE', title: 'Season and company rates', subtitle: 'A price for a season, a category, one car or one customer. A customer\'s own price wins, then a season, then the car\'s usual price.', url: '/api/car-hire/price-rules',
    create: true, edit: true, search: 'Search name, customer or car', optionsUrl: '/api/car-hire/price-rules/options',
    columns: [col('name', 'Rate'), col('customer', 'For'), col('appliesTo', 'Applies to'), col('startsOn', 'From'), col('endsOn', 'To'), col('daily', 'Per day'), col('weekly', 'Per week'), activeColumn],
    fields: [{ key: 'name', label: 'Name (shown on the agreement)', required: true }, { key: 'customerId', label: 'Only this customer (empty = everyone)', type: 'select', options: 'customers' },
      { key: 'category', label: 'Only this category', type: 'select', options: 'categories' }, { key: 'vehicleId', label: 'Only this car', type: 'select', options: 'vehicles' },
      { key: 'startsOn', label: 'First day of the season', type: 'date' }, { key: 'endsOn', label: 'Last day', type: 'date' }, { key: 'daily', label: 'Price per day', type: 'number', required: true }, { key: 'weekly', label: 'Price per week', type: 'number' }, active],
  },
  {
    key: 'document-lists', code: 'DMS.LIST', title: 'Document lists', subtitle: 'Project types and trades', url: '/api/documents/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/documents/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },  {
    key: 'construction-lists', code: 'CON.LIST', title: 'Construction lists', subtitle: 'Your types of project and the trades of your site workers', url: '/api/construction/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/construction/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  },  {
    key: 'farm-lists', code: 'AGR.LIST', title: 'Farm lists', subtitle: 'Your crops, activities, grades, units, kinds of livestock and land tenure', url: '/api/farm/lists',
    create: true, edit: true, search: 'Search lists', optionsUrl: '/api/farm/lists/options', defaultSort: 'list,asc',
    columns: [col('list', 'List'), sorted('name', 'Choice'), col('code', 'Code'), col('sortOrder', 'Order'), activeColumn], filters: [choice('listKey', 'List', 'keys')],
    fields: [{ key: 'listKey', label: 'List', type: 'select', options: 'keys', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'sortOrder', label: 'Order in the list', type: 'number' }, active],
  }, {
    key: 'agr-fields', code: 'AGR.FIELD', title: 'Fields', subtitle: 'Your land: area, where it is and how you hold it', url: '/api/farm/fields',
    create: true, edit: true, search: 'Search field, place or tenure', optionsUrl: '/api/farm/fields/options',
    columns: [col('name', 'Field'), col('areaHa', 'Hectares'), col('location', 'Where'), col('tenure', 'Tenure'), col('soil', 'Soil'), col('crops', 'Crops now'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'areaHa', label: 'Area (hectares)', type: 'number', required: true }, { key: 'location', label: 'Where it is' },
      { key: 'tenureCode', label: 'Tenure (add more under Farm Lists)', type: 'select', options: 'tenures' }, { key: 'soil', label: 'Soil' }, { key: 'notes', label: 'Notes' }, active],
  }, {
    key: 'bill-services', code: 'BIL.SERVICE', title: 'Bill services and fees', subtitle: 'What you sell, the fee you charge and the commission your provider gives you', url: '/api/bills/services',
    create: true, edit: true, search: 'Search service',
    columns: [col('code', 'Code'), col('name', 'Name'), col('merchant', 'Provider merchant'), col('commissionPct', 'Commission %'), col('feeFixed', 'Fee'), col('feePct', 'Fee %'), activeColumn],
    fields: [{ key: 'code', label: 'Code', required: true, createOnly: true }, { key: 'name', label: 'Name', required: true }, { key: 'merchant', label: 'Merchant name at the provider', required: true }, { key: 'product', label: 'Product name at the provider', required: true },
      { key: 'accountLabel', label: 'What the customer gives (meter number, smartcard)' }, { key: 'needsValidation', label: 'Check the account before selling', type: 'checkbox', default: true }, { key: 'isAirtime', label: 'Airtime: the number is a phone number', type: 'checkbox' },
      { key: 'needsProduct', label: 'Needs the provider\'s product name at the till', type: 'checkbox' }, { key: 'vendorNumber', label: 'Vendor number for this service (empty = the one in Provider Settings)' },
      { key: 'commissionPct', label: 'Commission your provider gives (%)', type: 'number' }, { key: 'feeFixed', label: 'Fee you charge the customer', type: 'number' }, { key: 'feePct', label: 'Fee as % of the amount', type: 'number' },
      { key: 'minAmount', label: 'Smallest amount (0 = none)', type: 'number' }, { key: 'maxAmount', label: 'Largest amount (0 = none)', type: 'number' }, active],
  }, {
    key: 'agr-workers', code: 'AGR.WORKER', title: 'Farm workers', subtitle: 'Casual workers and their day or piece rates', url: '/api/farm/labour/workers',
    create: true, edit: true, search: 'Search name, phone or ID',
    columns: [col('name', 'Name'), col('phone', 'Phone'), col('idNumber', 'ID number'), col('dayRate', 'Per day'), col('pieceUnit', 'Piece work in'), col('pieceRate', 'Per piece'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }, { key: 'idNumber', label: 'ID number' }, { key: 'dayRate', label: 'Pay per day', type: 'number' },
      { key: 'pieceUnit', label: 'Piece work counted in (kg, bale, crate)' }, { key: 'pieceRate', label: 'Pay per piece', type: 'number' },
      { key: 'deductStatutory', label: 'Employee: deduct PAYE and NSSA from wages', type: 'checkbox', default: true }, { key: 'nssaNumber', label: 'NSSA number' }, active],
  }, {
    key: 'agr-rain', code: 'AGR.RAIN', title: 'Rainfall', subtitle: 'Daily rain in millimetres, for the farm or one field', url: '/api/farm/rain',
    create: true, edit: true, search: 'Search date or field', optionsUrl: '/api/farm/rain/options',
    columns: [col('rainDate', 'Date'), col('mm', 'Millimetres'), col('field', 'Where'), col('notes', 'Notes')],
    fields: [{ key: 'rainDate', label: 'Date', type: 'date', required: true }, { key: 'mm', label: 'Rain (mm)', type: 'number', required: true }, { key: 'fieldId', label: 'Field (empty = whole farm)', type: 'select', options: 'fields' }, { key: 'notes', label: 'Notes' }],
  }, {
    key: 'con-workers', code: 'CON.WORKER', title: 'Site workers', subtitle: 'Who works on your sites, their trade and rates', url: '/api/construction/workers',
    create: true, edit: true, search: 'Search name or trade', optionsUrl: '/api/construction/workers/options',
    columns: [col('name', 'Name'), col('trade', 'Trade'), col('phone', 'Phone'), col('hourRate', 'Per hour'), col('overtimeRate', 'Overtime'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'tradeCode', label: 'Trade', type: 'select', options: 'trades' }, { key: 'phone', label: 'Phone' }, { key: 'idNumber', label: 'ID number' },
      { key: 'hourRate', label: 'Pay per hour', type: 'number', required: true }, { key: 'overtimeRate', label: 'Overtime per hour (empty = 1.5 times)', type: 'number' },
      { key: 'deductStatutory', label: 'Employee: deduct PAYE and NSSA from wages', type: 'checkbox', default: true }, { key: 'nssaNumber', label: 'NSSA number' }, active],
  },
  {
    key: 'insurers', code: 'INS.INSURER', title: 'Insurers', subtitle: 'The companies whose policies you sell, and the usual commission', url: '/api/insurance/insurers',
    create: true, edit: true, search: 'Search insurer',
    columns: [col('name', 'Insurer'), col('commissionPct', 'Commission %'), col('contact', 'Contact'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'commissionPct', label: 'Usual commission %', type: 'number', required: true }, { key: 'contact', label: 'Contact person, phone, email' }, active],
  },
  {
    key: 'insurance-agents', code: 'INS.AGENT', title: 'Agents', subtitle: 'People who bring business, and their share of your commission', url: '/api/insurance/agents',
    create: true, edit: true, search: 'Search agent',
    columns: [col('name', 'Agent'), col('phone', 'Phone'), col('sharePct', 'Share of commission %'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }, { key: 'sharePct', label: 'Share of your commission %', type: 'number', required: true }, active],
  },

  {
    key: 'school-exam-sessions', code: 'SCH.EXAMSESSION', title: 'Examinations', subtitle: 'ZIMSEC, Cambridge and other sittings: the fee for each subject (or one fee), the late fee and the entry deadline. Enter the candidates under Exam Entries', url: '/api/school/exams/sessions',
    create: true, edit: true, search: 'Search session or board', optionsUrl: '/api/school/options',
    columns: [sorted('name', 'Session'), col('boardName', 'Board'), col('levelName', 'Level'), col('examYear', 'Year'), col('feePerSubject', 'Per subject'), col('flatFee', 'Flat fee'), col('lateFee', 'Late fee'), col('currencyCode', 'Currency'), col('entryDeadline', 'Entries close'), col('entries', 'Candidates'), col('status', 'Status')],
    fields: [
      { key: 'name', label: 'Name (for example November 2027 O-Level)', required: true }, { key: 'board', label: 'Examining board (add more under School Lists)', type: 'select', options: 'examBoards', required: true },
      { key: 'examLevel', label: 'Level', type: 'select', options: 'examLevels', required: true }, { key: 'examYear', label: 'Year', type: 'number', required: true },
      { key: 'feePerSubject', label: 'Fee for each subject', type: 'number' }, { key: 'flatFee', label: 'Or one fee for the whole entry', type: 'number' }, { key: 'lateFee', label: 'Late fee (after the deadline)', type: 'number', default: 0 },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' }, { key: 'entryDeadline', label: 'Entries close on', type: 'date' }, { key: 'centreNumber', label: 'The school\'s centre number' },
      { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'CLOSED'], default: 'OPEN' }, { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'school-trips', code: 'SCH.TRIP', title: 'Trips', subtitle: 'Educational tours, sports tournaments and camps, with the cost for each student and the places. Each trip has its own account of income and costs. Book students under Trip Bookings', url: '/api/school/trips',
    create: true, edit: true, search: 'Search trip, place, teacher', optionsUrl: '/api/school/options',
    columns: [sorted('name', 'Trip'), col('kindName', 'Kind'), col('destination', 'Where'), sorted('tripDate', 'Date'), col('costPerStudent', 'Cost each'), col('currencyCode', 'Currency'), col('capacity', 'Places'), col('booked', 'Booked'), col('consented', 'With consent'), col('teacherInCharge', 'Teacher'), col('status', 'Status')],
    filters: [choice('status', 'Status', ['OPEN', 'CLOSED', 'DONE'])],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'kind', label: 'Kind (add more under School Lists)', type: 'select', options: 'tripKinds' }, { key: 'destination', label: 'Where it goes' },
      { key: 'tripDate', label: 'Leaves on', type: 'date', required: true }, { key: 'returnDate', label: 'Returns on', type: 'date' }, { key: 'costPerStudent', label: 'Cost for each student', type: 'number', required: true },
      { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' }, { key: 'capacity', label: 'Places', type: 'number' }, { key: 'consentDeadline', label: 'Consent and payment by', type: 'date' },
      { key: 'teacherInCharge', label: 'Teacher in charge' }, { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'CLOSED', 'DONE'], default: 'OPEN' }, { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'school-hostels', code: 'SCH.HOSTEL', title: 'Hostels', subtitle: 'The boarding houses: how many beds, whether for boys or girls, and the warden', url: '/api/school/hostels',
    create: true, edit: true, search: 'Search hostel or warden',
    columns: [sorted('name', 'Hostel'), col('gender', 'For (M or F)'), col('capacity', 'Beds'), col('occupied', 'In use'), col('free', 'Free'), col('warden', 'Warden'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'gender', label: 'Boys or girls (empty = mixed)', type: 'select', options: ['M', 'F'] }, { key: 'capacity', label: 'Number of beds', type: 'number', required: true }, { key: 'warden', label: 'Warden' }, active],
  },
  {
    key: 'school-accommodation', code: 'SCH.ACCOM', title: 'Accommodation', subtitle: 'Which boarder sleeps in which hostel, room and bed. A full hostel, the wrong sex or a bed already taken is refused', url: '/api/school/accommodation',
    create: true, edit: true, search: 'Search student, hostel, room', optionsUrl: '/api/school/options',
    columns: [sorted('student', 'Student'), col('admissionNumber', 'Admission no'), col('hostel', 'Hostel'), col('room', 'Room'), col('bed', 'Bed'), col('fromDate', 'From'), col('toDate', 'Until'), col('current', 'Here now', { type: 'checkbox' })],
    fields: [
      { key: 'studentId', label: 'Student (a boarder)', type: 'select', options: 'boarders', required: true }, { key: 'hostelId', label: 'Hostel', type: 'select', options: 'hostels', required: true },
      { key: 'room', label: 'Room' }, { key: 'bed', label: 'Bed' }, { key: 'fromDate', label: 'From', type: 'date' }, { key: 'toDate', label: 'Last day (when they leave the hostel)', type: 'date' },
    ],
  },
  {
    key: 'school-fee-accounts', code: 'SCH.FEEACC', title: 'Fee accounts', subtitle: 'The account each kind of fee is posted to. Boarding, trips and examination fees have their own: examination fees are collected for the board, so they sit in a liability until you pay them over', url: '/api/school/fee-accounts',
    edit: true, search: 'Search kind of fee', optionsUrl: '/api/school/options',
    columns: [col('feeTypeName', 'Kind of fee'), col('account', 'Account'), col('usual', 'The usual account', { type: 'checkbox' })],
    fields: [{ key: 'accountId', label: 'Account (income or liability)', type: 'select', options: 'accounts', required: true }],
  },
];
