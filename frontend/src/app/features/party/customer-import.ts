import { HttpClient } from '@angular/common/http';
import { Component, inject, input, output } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { csvRecords, downloadCsv } from '../../shared/csv';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

const CUSTOMER_HEADINGS = ['CustomerName', 'CustomerType', 'PrimaryContactPhone', 'PrimaryContactEmail', 'TradingAs', 'PrimaryContactName',
  'PrimaryContactTitle', 'StreetAddress', 'City', 'State', 'PostalCode', 'Country', 'TaxIdentificationNumber',
  'BusinessRegistrationNumber', 'Website', 'Industry', 'VatNumber', 'BpNumber'];
const BALANCE_HEADINGS = ['CustomerCode', 'CustomerName', 'Balance', 'CurrencyCode', 'ExchangeRate'];
const SUPPLIER_HEADINGS = ['SupplierCode', 'SupplierName', 'Balance', 'CurrencyCode', 'ExchangeRate'];

/** Import buttons for the customer list, using the company's CSV layouts. */
@Component({
  selector: 'app-customer-import',
  template: `
    @if (kind() === 'customers' && session.can('AR.CUSTOMER.CREATE')) {
      <label class="btn-light">Import customers<input type="file" accept=".csv" class="sr-only" aria-label="Import customers file" (change)="customers($event)" /></label>
    }
    @if (kind() === 'customers' && session.can('AR.INVOICE.POST') && session.me()?.branchId) {
      <label class="btn-light">Import opening balances<input type="file" accept=".csv" class="sr-only" aria-label="Import opening balances file" (change)="balances($event)" /></label>
    }
    @if (kind() === 'suppliers' && session.can('AP.BILL.POST') && session.me()?.branchId) {
      <label class="btn-light">Import opening balances<input type="file" accept=".csv" class="sr-only" aria-label="Import supplier opening balances file" (change)="supplierBalances($event)" /></label>
    }
    <button type="button" class="btn-light" (click)="templates()">Templates</button>
  `,
  host: { class: 'flex flex-wrap gap-2' },
})
export class CustomerImport {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly done = output<void>();
  readonly kind = input<string>('customers');

  templates(): void {
    if (this.kind() === 'suppliers') {
      downloadCsv('supplier_opening_balance_template.csv', [SUPPLIER_HEADINGS]);
      return;
    }
    downloadCsv('customers_import_template.csv', [CUSTOMER_HEADINGS]);
    downloadCsv('customer_opening_balance_template.csv', [BALANCE_HEADINGS]);
  }

  async customers(event: Event): Promise<void> {
    await this.read(event, async records => {
      const rows = records.map(v => ({
        name: v('CustomerName'), customerType: /^individual$/i.test(v('CustomerType') ?? '') ? 'Individual' : 'Business',
        phone: v('PrimaryContactPhone'), email: v('PrimaryContactEmail'), tradingAs: v('TradingAs'), contactName: v('PrimaryContactName'),
        contactTitle: v('PrimaryContactTitle'), address: v('StreetAddress'), city: v('City'), state: v('State'), postalCode: v('PostalCode'),
        country: v('Country'), tin: v('TaxIdentificationNumber'), registrationNumber: v('BusinessRegistrationNumber'), website: v('Website'),
        industry: v('Industry'), vatNumber: v('VatNumber'), bpNumber: v('BpNumber'), paymentTermsDays: 30, active: true,
      }));
      const result = await firstValueFrom(this.http.post<{ created: number }>('/api/customers/import', rows));
      this.toast.success(`${result.created} customers imported`);
    });
  }

  async balances(event: Event): Promise<void> {
    await this.read(event, async records => {
      const date = prompt('Date of the opening balances (yyyy-mm-dd)', today());
      if (!date) return;
      const rows = records.map(v => ({
        customerCode: v('CustomerCode'), customerName: v('CustomerName'), balance: Number((v('Balance') ?? '0').replace(/,/g, '')),
        currencyCode: v('CurrencyCode'), exchangeRate: v('ExchangeRate') ? Number(v('ExchangeRate')) : null,
      }));
      const bad = rows.findIndex(r => Number.isNaN(r.balance) || Number.isNaN(r.exchangeRate));
      if (bad >= 0) throw new Error(`Row ${bad + 2}: the balance or rate is not a number`);
      const result = await firstValueFrom(this.http.post<{ posted: number }>('/api/customers/opening-balances', { date, rows }));
      this.toast.success(`${result.posted} opening balances posted`);
    });
  }

  async supplierBalances(event: Event): Promise<void> {
    await this.read(event, async records => {
      const date = prompt('Date of the opening balances (yyyy-mm-dd)', today());
      if (!date) return;
      const rows = records.map(v => ({
        supplierCode: v('SupplierCode'), supplierName: v('SupplierName'), balance: Number((v('Balance') ?? '0').replace(/,/g, '')),
        currencyCode: v('CurrencyCode'), exchangeRate: v('ExchangeRate') ? Number(v('ExchangeRate')) : null,
      }));
      const bad = rows.findIndex(r => Number.isNaN(r.balance) || Number.isNaN(r.exchangeRate));
      if (bad >= 0) throw new Error(`Row ${bad + 2}: the balance or rate is not a number`);
      const result = await firstValueFrom(this.http.post<{ posted: number }>('/api/suppliers/opening-balances', { date, rows }));
      this.toast.success(`${result.posted} opening balances posted`);
    });
  }

  private async read(event: Event, work: (records: ReturnType<typeof csvRecords>) => Promise<void>): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const records = csvRecords(await file.text());
      if (!records.length) throw new Error('The file has headings but no rows');
      await work(records);
      this.done.emit();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
