export interface TradeKind {
  title: string;
  one: string;
  permission: string;
  party: 'customers' | 'suppliers';
}

export const TRADE: Record<string, TradeKind> = {
  invoices: { title: 'Invoices', one: 'invoice', permission: 'AR.INVOICE', party: 'customers' },
  'credit-notes': { title: 'Credit notes', one: 'credit note', permission: 'AR.CREDIT', party: 'customers' },
  'customer-debit-notes': { title: 'Customer debit notes', one: 'debit note', permission: 'AR.DEBIT', party: 'customers' },
  bills: { title: 'Purchase invoices', one: 'purchase invoice', permission: 'AP.BILL', party: 'suppliers' },
  'debit-notes': { title: 'Debit notes', one: 'debit note', permission: 'AP.DEBIT', party: 'suppliers' },
};

export interface TradeOptions {
  baseCurrency: string;
  invoiceBanks: import('../../shared/print-letterhead').InvoiceBank[];
  costCentres: { id: number; name: string }[];
  currencies: { id: string; name: string }[];
  accounts: { id: number; name: string }[];
  moneyAccounts: { id: number; name: string }[];
  taxes: { id: number; name: string; rate: number }[];
  customers: { id: number; name: string; currencyCode: string | null; paymentTermsDays: number }[];
  suppliers: { id: number; name: string; currencyCode: string | null; paymentTermsDays: number }[];
  products: { id: number; name: string; description: string; salesPrice: number; purchasePrice: number; taxCodeId: number | null; salesAccountId: number | null; purchaseAccountId: number | null }[];
}
