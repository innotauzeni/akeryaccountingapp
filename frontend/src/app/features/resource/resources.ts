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
      active,
    ],
  },
  {
    key: 'payment-methods', code: 'SET.PAYMETHOD', title: 'Payment methods', subtitle: 'Cash, transfer, EcoCash, swipe: and the account each normally goes through', url: '/api/payment-methods',
    create: true, edit: true, search: 'Search method', optionsUrl: LEDGER,
    columns: [col('name', 'Method'), col('account', 'Usual account'), activeColumn],
    fields: [{ key: 'name', label: 'Name', required: true }, { key: 'accountId', label: 'Usual bank or cash account', type: 'select', options: 'accounts' }, active],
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
    columns: [col('unit', 'Unit'), col('kind', 'Kind'), sorted('name', 'Meter'), col('measure', 'Measured in'), col('rate', 'Rate'), col('currencyCode', 'Currency'), col('lastReading', 'Last reading'), activeColumn],
    fields: [
      { key: 'unitId', label: 'Unit', type: 'select', options: 'units', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: ['WATER', 'ELECTRICITY', 'GAS', 'OTHER'], required: true, default: 'WATER' },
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
    columns: [sorted('code', 'Code'), sorted('regNumber', 'Registration'), col('make', 'Make'), col('model', 'Model'), col('vehicleType', 'Type'), col('fuelType', 'Fuel'), col('odometer', 'Odometer (km)'), col('driver', 'Driver'), col('status', 'Status'), activeColumn],
    filters: [choice('status', 'Status', ['ACTIVE', 'IN_SERVICE', 'OUT_OF_SERVICE', 'SOLD']), choice('vehicleType', 'Type', ['TRUCK', 'VAN', 'CAR', 'BUS', 'BIKE', 'TRAILER', 'OTHER'])],
    fields: [
      { key: 'code', label: 'Fleet code', required: true, createOnly: true }, { key: 'regNumber', label: 'Registration number', required: true },
      { key: 'make', label: 'Make' }, { key: 'model', label: 'Model' }, { key: 'yearMade', label: 'Year', type: 'number' }, { key: 'vin', label: 'VIN or chassis number' },
      { key: 'vehicleType', label: 'Type', type: 'select', options: ['TRUCK', 'VAN', 'CAR', 'BUS', 'BIKE', 'TRAILER', 'OTHER'], required: true, default: 'TRUCK' },
      { key: 'fuelType', label: 'Fuel', type: 'select', options: ['DIESEL', 'PETROL', 'ELECTRIC', 'HYBRID', 'NONE'], required: true, default: 'DIESEL' },
      { key: 'tankLitres', label: 'Tank size (litres)', type: 'number' }, { key: 'capacityKg', label: 'Load capacity (kg)', type: 'number' },
      { key: 'odometer', label: 'Odometer now (km)', type: 'number', default: 0 },
      { key: 'status', label: 'Status', type: 'select', options: ['ACTIVE', 'IN_SERVICE', 'OUT_OF_SERVICE', 'SOLD'], default: 'ACTIVE' },
      { key: 'driverId', label: 'Usual driver', type: 'select', options: 'drivers' },
      { key: 'purchaseDate', label: 'Bought on', type: 'date' }, { key: 'purchaseCost', label: 'Purchase cost', type: 'number' }, { key: 'notes', label: 'Notes' }, active,
    ],
  },
  {
    key: 'fleet-drivers', code: 'FLT.DRIVER', title: 'Drivers', subtitle: 'Who drives, and when their licence expires', url: '/api/fleet/drivers',
    create: true, edit: true, search: 'Search name, phone, licence', optionsUrl: '/api/fleet/options',
    columns: [sorted('name', 'Name'), col('phone', 'Phone'), col('licenceNumber', 'Licence number'), col('licenceClass', 'Class'), col('licenceExpiry', 'Licence expires'), col('vehicle', 'Vehicle'), activeColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }, { key: 'licenceNumber', label: 'Licence number' }, { key: 'licenceClass', label: 'Licence class' },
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
      { key: 'paidFromAccountId', label: 'Paid from (leave empty to only record it)', type: 'select', options: 'accounts' },
    ],
  },
  {
    key: 'fleet-service', code: 'FLT.SERVICE', title: 'Services & repairs', subtitle: 'What was done to each vehicle, what it cost and when the next service falls due', url: '/api/fleet/services',
    create: true, remove: 'Delete record', search: 'Search vehicle, work, garage', optionsUrl: '/api/fleet/options',
    columns: [sorted('serviceDate', 'Date'), col('vehicle', 'Vehicle'), col('kind', 'Kind'), col('description', 'Work done'), col('supplier', 'Garage'), col('cost', 'Cost'), col('currencyCode', 'Currency'), col('odometer', 'Odometer'), col('nextDueKm', 'Next at km'), col('nextDueDate', 'Next on'), col('posted', 'Posted', { type: 'checkbox' })],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'serviceDate', label: 'Date', type: 'date', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: ['SERVICE', 'REPAIR', 'TYRES', 'INSPECTION', 'OTHER'], required: true, default: 'SERVICE' },
      { key: 'description', label: 'Work done', required: true }, { key: 'supplier', label: 'Garage or supplier' },
      { key: 'cost', label: 'Cost', type: 'number', required: true, default: 0 }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies', required: true, default: 'USD' },
      { key: 'odometer', label: 'Odometer (km)', type: 'number', required: true }, { key: 'nextDueKm', label: 'Next service at (km)', type: 'number' }, { key: 'nextDueDate', label: 'Or next service by', type: 'date' },
      { key: 'paidFromAccountId', label: 'Paid from (leave empty to only record it)', type: 'select', options: 'accounts' },
    ],
  },
  {
    key: 'fleet-documents', code: 'FLT.DOCUMENT', title: 'Insurance & licences', subtitle: 'Insurance, vehicle licence, roadworthy and permits, with the date each one runs out', url: '/api/fleet/documents',
    create: true, edit: true, remove: 'Delete paper', search: 'Search vehicle, kind, reference', optionsUrl: '/api/fleet/options', defaultSort: 'expiresOn,asc',
    columns: [col('vehicle', 'Vehicle'), col('kind', 'Kind'), col('reference', 'Reference'), col('issuedOn', 'Issued'), sorted('expiresOn', 'Expires'), col('daysLeft', 'Days left'), col('cost', 'Cost')],
    filters: [choice('kind', 'Kind', ['INSURANCE', 'LICENCE', 'ROADWORTHY', 'PERMIT', 'TAX', 'OTHER'])],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: ['INSURANCE', 'LICENCE', 'ROADWORTHY', 'PERMIT', 'TAX', 'OTHER'], required: true, default: 'INSURANCE' },
      { key: 'reference', label: 'Policy or certificate number' }, { key: 'issuedOn', label: 'Issued on', type: 'date' }, { key: 'expiresOn', label: 'Expires on', type: 'date', required: true },
      { key: 'cost', label: 'Cost', type: 'number' }, { key: 'notes', label: 'Notes' },
    ],
  },
  {
    key: 'fleet-incidents', code: 'FLT.INCIDENT', title: 'Incidents', subtitle: 'Accidents, breakdowns, fines and thefts', url: '/api/fleet/incidents',
    create: true, edit: true, search: 'Search vehicle, driver, what happened', optionsUrl: '/api/fleet/options',
    columns: [sorted('incidentDate', 'Date'), col('vehicle', 'Vehicle'), col('driver', 'Driver'), col('kind', 'Kind'), col('description', 'What happened'), col('cost', 'Cost'), col('currencyCode', 'Currency'), col('status', 'Status')],
    filters: [choice('status', 'Status', ['OPEN', 'CLOSED']), choice('kind', 'Kind', ['ACCIDENT', 'BREAKDOWN', 'THEFT', 'FINE', 'DAMAGE', 'OTHER'])],
    fields: [
      { key: 'vehicleId', label: 'Vehicle', type: 'select', options: 'vehicles', required: true }, { key: 'driverId', label: 'Driver', type: 'select', options: 'drivers' },
      { key: 'incidentDate', label: 'Date', type: 'date', required: true },
      { key: 'kind', label: 'Kind', type: 'select', options: ['ACCIDENT', 'BREAKDOWN', 'THEFT', 'FINE', 'DAMAGE', 'OTHER'], required: true, default: 'BREAKDOWN' },
      { key: 'description', label: 'What happened', required: true }, { key: 'cost', label: 'Cost', type: 'number' }, { key: 'currencyCode', label: 'Currency', type: 'select', options: 'currencies' },
      { key: 'status', label: 'Status', type: 'select', options: ['OPEN', 'CLOSED'], default: 'OPEN' }, { key: 'resolution', label: 'How it was settled' },
    ],
  },
];
