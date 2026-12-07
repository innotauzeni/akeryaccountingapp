import { Routes } from '@angular/router';
import { permitted, signedIn } from './core/access';
import { RESOURCES } from './features/resource/resources';
import { TRADE } from './features/trade/kinds';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login').then(m => m.Login) },
  {
    path: '',
    canActivate: [signedIn],
    loadComponent: () => import('./features/shell/shell').then(m => m.Shell),
    children: [
      { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard').then(m => m.Dashboard) },
      ...RESOURCES.map(resource => ({
        path: `m/${resource.key}`,
        canActivate: [permitted],
        data: { permission: `${resource.code}.VIEW`, resource },
        loadComponent: () => import('./features/resource/resource-page').then(m => m.ResourcePage),
      })),
      {
        path: 'roles',
        canActivate: [permitted],
        data: { permission: 'SEC.ROLE.VIEW' },
        loadComponent: () => import('./features/roles/roles').then(m => m.Roles),
      },
      {
        path: 'settings',
        canActivate: [permitted],
        data: { permission: 'SET.GENERAL.VIEW' },
        loadComponent: () => import('./features/settings/settings').then(m => m.Settings),
      },
      {
        path: 'journals',
        canActivate: [permitted],
        data: { permission: 'FIN.JOURNAL.VIEW' },
        loadComponent: () => import('./features/ledger/journals').then(m => m.Journals),
      },
      {
        path: 'approvals',
        canActivate: [permitted],
        data: { permission: 'APR.INBOX.VIEW' },
        loadComponent: () => import('./features/ledger/approvals').then(m => m.Approvals),
      },
      {
        path: 'reports/trial-balance',
        canActivate: [permitted],
        data: { permission: 'RPT.TRIAL.VIEW', report: 'trial' },
        loadComponent: () => import('./features/ledger/reports').then(m => m.Reports),
      },
      {
        path: 'reports/ledger',
        canActivate: [permitted],
        data: { permission: 'RPT.LEDGER.VIEW', report: 'ledger' },
        loadComponent: () => import('./features/ledger/reports').then(m => m.Reports),
      },
      ...['invoices', 'credit-notes', 'bills', 'debit-notes'].map(kind => ({
        path: `trade/${kind}`,
        canActivate: [permitted],
        data: { permission: TRADE[kind].permission + '.VIEW', kind },
        loadComponent: () => import('./features/trade/documents').then(m => m.Documents),
      })),
      ...['receipts', 'payments'].map(kind => ({
        path: `payments/${kind}`,
        canActivate: [permitted],
        data: { permission: kind === 'receipts' ? 'AR.RECEIPT.VIEW' : 'AP.PAYMENT.VIEW', kind },
        loadComponent: () => import('./features/trade/payments').then(m => m.Payments),
      })),
      ...([['profit-and-loss', 'RPT.PL'], ['balance-sheet', 'RPT.BS'], ['customer-ageing', 'AR.AGEING'], ['supplier-ageing', 'AP.AGEING']] as const).map(
        ([report, code]) => ({
          path: `reports/${report}`,
          canActivate: [permitted],
          data: { permission: code + '.VIEW', code, report },
          loadComponent: () => import('./features/trade/statements').then(m => m.Statements),
        })),
      ...['spend', 'receive', 'transfer'].map(kind => ({
        path: `cash/${kind}`,
        canActivate: [permitted],
        data: { permission: `CSH.${kind.toUpperCase()}.VIEW`, kind },
        loadComponent: () => import('./features/cash/cash').then(m => m.Cash),
      })),
      ...([
        ['products', 'PRD.PRODUCT', () => import('./features/product/product-form').then(m => m.ProductForm)],
        ['approval-rules', 'APR.RULE', () => import('./features/approval/rule-form').then(m => m.RuleForm)],
      ] as const).flatMap(([path, code, loadComponent]) => [
        { path: `${path}/new`, canActivate: [permitted], data: { permission: `${code}.CREATE` }, loadComponent },
        { path: `${path}/:id`, canActivate: [permitted], data: { permission: `${code}.VIEW` }, loadComponent },
      ]),
      {
        path: 'email-settings',
        canActivate: [permitted],
        data: { permission: 'SET.EMAIL.VIEW' },
        loadComponent: () => import('./features/settings/email-settings').then(m => m.EmailSettings),
      },
      {
        path: 'm/accounts',
        canActivate: [permitted],
        data: { permission: 'FIN.ACCOUNT.VIEW' },
        loadComponent: () => import('./features/ledger/chart-of-accounts').then(m => m.ChartOfAccounts),
      },
      ...([['customers', 'AR.CUSTOMER'], ['suppliers', 'AP.SUPPLIER']] as const).flatMap(([kind, code]) => {
        const form = () => import('./features/party/party-form').then(m => m.PartyForm);
        return [
          { path: `${kind}/new`, canActivate: [permitted], data: { permission: `${code}.CREATE`, kind }, loadComponent: form },
          { path: `${kind}/:id/edit`, canActivate: [permitted], data: { permission: `${code}.EDIT`, kind }, loadComponent: form },
          { path: `${kind}/:id`, canActivate: [permitted], data: { permission: `${code}.VIEW`, kind },
            loadComponent: () => import('./features/party/party-view').then(m => m.PartyView) },
        ];
      }),
      {
        path: 'cash/reconciliation',
        canActivate: [permitted],
        data: { permission: 'CSH.RECON.VIEW' },
        loadComponent: () => import('./features/banking/reconciliation').then(m => m.Reconciliation),
      },
      {
        path: 'assets/depreciation',
        canActivate: [permitted],
        data: { permission: 'FAS.DEPRECIATION.VIEW' },
        loadComponent: () => import('./features/assets/depreciation').then(m => m.Depreciation),
      },
      {
        path: 'm/audit',
        canActivate: [permitted],
        data: { permission: 'LOG.AUDIT.VIEW' },
        loadComponent: () => import('./features/logs/audit-trail').then(m => m.AuditTrail),
      },
      {
        path: 'm/logins',
        canActivate: [permitted],
        data: { permission: 'LOG.LOGIN.VIEW' },
        loadComponent: () => import('./features/logs/sign-ins').then(m => m.SignIns),
      },
      {
        path: 'platform/email',
        canActivate: [permitted],
        data: { permission: 'PLT.EMAIL.VIEW' },
        loadComponent: () => import('./features/email/email-providers').then(m => m.EmailProviders),
      },
      {
        path: 'platform/email-credits',
        canActivate: [permitted],
        data: { permission: 'PLT.RESELL.VIEW' },
        loadComponent: () => import('./features/email/email-credits').then(m => m.EmailCredits),
      },
      {
        path: 'bulk-email',
        canActivate: [permitted],
        data: { permission: 'COM.BULK.VIEW' },
        loadComponent: () => import('./features/email/bulk-email').then(m => m.BulkEmail),
      },
      {
        path: 'inventory/stock',
        canActivate: [permitted],
        data: { permission: 'INV.STOCK.VIEW' },
        loadComponent: () => import('./features/inventory/stock').then(m => m.Stock),
      },
      {
        path: 'inventory/adjustments',
        canActivate: [permitted],
        data: { permission: 'INV.ADJUST.VIEW' },
        loadComponent: () => import('./features/inventory/stock-documents').then(m => m.StockDocuments),
      },
      {
        path: 'inventory/transfers',
        canActivate: [permitted],
        data: { permission: 'INV.TRANSFER.VIEW', type: 'stock' },
        loadComponent: () => import('./features/inventory/transfers').then(m => m.Transfers),
      },
      {
        path: 'cash/branch-transfers',
        canActivate: [permitted],
        data: { permission: 'CSH.BRANCH.VIEW', type: 'money' },
        loadComponent: () => import('./features/inventory/transfers').then(m => m.Transfers),
      },
      {
        path: 'reports/transfers',
        canActivate: [permitted],
        data: { permission: 'RPT.TRANSFER.VIEW' },
        loadComponent: () => import('./features/inventory/transfer-report').then(m => m.TransferReport),
      },
      {
        path: 'purchasing/orders',
        canActivate: [permitted],
        data: { permission: 'AP.ORDER.VIEW', screen: 'purchase' },
        loadComponent: () => import('./features/inventory/order-screen').then(m => m.OrderScreen),
      },
      {
        path: 'sales/quotations',
        canActivate: [permitted],
        data: { permission: 'AR.QUOTE.VIEW', screen: 'quotation' },
        loadComponent: () => import('./features/inventory/order-screen').then(m => m.OrderScreen),
      },
      {
        path: 'sales/orders',
        canActivate: [permitted],
        data: { permission: 'AR.ORDER.VIEW', screen: 'sales' },
        loadComponent: () => import('./features/inventory/order-screen').then(m => m.OrderScreen),
      },
      {
        path: 'purchasing/receipts',
        canActivate: [permitted],
        data: { permission: 'AP.GRN.VIEW', screen: 'receipts' },
        loadComponent: () => import('./features/inventory/notes-screen').then(m => m.NotesScreen),
      },
      {
        path: 'sales/deliveries',
        canActivate: [permitted],
        data: { permission: 'AR.DELIVERY.VIEW', screen: 'deliveries' },
        loadComponent: () => import('./features/inventory/notes-screen').then(m => m.NotesScreen),
      },
      {
        path: 'reports/cost-centres',
        canActivate: [permitted],
        data: { permission: 'RPT.COSTCENTRE.VIEW' },
        loadComponent: () => import('./features/ledger/cost-centre-report').then(m => m.CostCentreReport),
      },
      { path: 'profile', loadComponent: () => import('./features/profile/profile').then(m => m.Profile) },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', redirectTo: '' },
];
