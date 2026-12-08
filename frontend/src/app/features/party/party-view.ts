import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface Entry { id: number; type: string; number: string | null; date: string; currency: string; amount: number; outstanding: number; status: string }
interface Profile { party: Record<string, any>; baseCurrency: string; summary: { outstanding: number; overdue: number; invoiced: number; received: number }; documents: Entry[]; payments: Entry[] }

const DOCUMENTS: Record<string, [string, string]> = {
  SALES_INVOICE: ['Invoice', 'invoices'], SALES_CREDIT: ['Credit note', 'credit-notes'], SALES_DEBIT: ['Debit note', 'customer-debit-notes'],
  PURCHASE_BILL: ['Bill', 'bills'], PURCHASE_DEBIT: ['Debit note', 'debit-notes'],
};

@Component({
  imports: [RouterLink, DecimalPipe, DatePipe, Icon, Pager],
  template: `
    @if (profile(); as p) {
      <div class="page-head">
        <app-icon name="users" class="!h-8 !w-8 text-indigo-500" />
        <div class="mr-auto">
          <h1 class="text-2xl font-bold">{{ p.party['name'] }}</h1>
          <p class="text-slate-500">{{ p.party['code'] }} · {{ p.party['customerType'] }}{{ p.party['tradingAs'] ? ' · trading as ' + p.party['tradingAs'] : '' }}
            <span class="badge ml-1" [class.badge-green]="p.party['active']" [class.badge-red]="!p.party['active']">{{ p.party['active'] ? 'Active' : 'Inactive' }}</span></p>
        </div>
        <a [routerLink]="'/m/' + kind" class="btn-light">← Back</a>
        @if (session.can(permission + '.EDIT')) { <a [routerLink]="['/' + kind, p.party['id'], 'edit']" class="btn"><app-icon name="pencil" /> Edit</a> }
      </div>

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        @for (t of tiles(); track t[0]) {
          <div class="card"><div class="text-slate-500">{{ t[0] }}</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ t[1] | number: '1.2-2' }}</div><div class="text-xs text-slate-400">{{ p.baseCurrency }}</div></div>
        }
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        @for (group of groups(); track group.title) {
          <div class="section">
            <h2>{{ group.title }}</h2>
            <dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              @for (f of group.fields; track f[0]) { <div class="min-w-0"><dt class="label">{{ f[0] }}</dt><dd class="font-medium break-words">{{ f[1] ?? '—' }}</dd></div> }
            </dl>
          </div>
        }
      </div>

      <div class="card mt-4 !p-0">
        <div class="flex gap-1 border-b border-slate-200 p-2 dark:border-slate-800">
          <button [class]="tab() === 'documents' ? 'btn' : 'btn-light'" (click)="tab.set('documents'); page.set(0)">{{ kind === 'customers' ? 'Invoices & notes' : 'Bills & debit notes' }} ({{ p.documents.length }})</button>
          <button [class]="tab() === 'payments' ? 'btn' : 'btn-light'" (click)="tab.set('payments'); page.set(0)">{{ kind === 'customers' ? 'Receipts' : 'Payments' }} ({{ p.payments.length }})</button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Number</th><th class="px-4 py-3">Type</th><th class="px-4 py-3">Date</th><th class="px-4 py-3 text-right">Amount</th><th class="px-4 py-3 text-right">Open</th><th class="px-4 py-3">Status</th></tr></thead>
            <tbody>
              @for (e of rows(); track e.id) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-4 py-2.5 font-medium">
                    @if (link(e); as l) { <a class="hover:underline" [routerLink]="l" [queryParams]="{ id: e.id }">{{ e.number ?? 'Draft ' + e.id }}</a> }
                    @else { {{ e.number }} }
                  </td>
                  <td class="px-4 py-2.5">{{ typeName(e) }}</td><td class="px-4 py-2.5">{{ e.date | date: 'dd MMM yyyy' }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ e.amount | number: '1.2-2' }} {{ e.currency }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ tab() === 'documents' ? (e.outstanding | number: '1.2-2') : '' }}</td>
                  <td class="px-4 py-2.5"><span class="badge" [class.badge-green]="e.status === 'POSTED'">{{ e.status }}</span></td>
                </tr>
              } @empty { <tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">Nothing yet</td></tr> }
            </tbody>
          </table>
        </div>
        <app-pager class="block border-t border-slate-200 p-3 dark:border-slate-800" [total]="all().length" [(page)]="page" [(size)]="size" />
      </div>
    }
  `,
})
export class PartyView implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);
  readonly kind: 'customers' | 'suppliers' = this.route.snapshot.data['kind'];
  readonly permission = this.kind === 'customers' ? 'AR.CUSTOMER' : 'AP.SUPPLIER';
  readonly profile = signal<Profile | null>(null);
  readonly tab = signal<'documents' | 'payments'>('documents');
  readonly page = signal(0);
  readonly size = signal(10);
  readonly all = computed(() => this.profile()?.[this.tab()] ?? []);
  readonly rows = computed(() => this.all().slice(this.page() * this.size(), (this.page() + 1) * this.size()));
  readonly tiles = computed(() => {
    const s = this.profile()!.summary;
    const sales = this.kind === 'customers';
    return [[sales ? 'Owes us' : 'We owe', s.outstanding], ['Overdue', s.overdue], [sales ? 'Invoiced' : 'Billed', s.invoiced], [sales ? 'Received' : 'Paid', s.received]] as [string, number][];
  });
  readonly groups = computed(() => {
    const p = this.profile()!.party;
    return [
      { title: 'Contact', fields: [['Contact name', p['contactName']], ['Title', p['contactTitle']], ['Phone', p['phone']], ['Email', p['email']], ['Website', p['website']], ['Industry', p['industry']]] },
      { title: 'Address', fields: [['Street', p['address']], ['City', p['city']], ['State / province', p['state']], ['Postal code', p['postalCode']], ['Country', p['country']]] },
      { title: 'Tax & registration', fields: [['TIN', p['tin']], ['VAT number', p['vatNumber']], ['BP number', p['bpNumber']], ['Registration no.', p['registrationNumber']]] },
      { title: 'Trading terms', fields: [['Payment terms', `${p['paymentTermsDays']} days`], ['Credit limit', p['creditLimit']], ['Usual currency', p['currencyCode'] ?? this.profile()!.baseCurrency]] },
    ];
  });

  async ngOnInit(): Promise<void> {
    try {
      this.profile.set(await firstValueFrom(this.http.get<Profile>(`/api/${this.kind}/${this.route.snapshot.paramMap.get('id')}/profile`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  typeName(e: Entry): string {
    return DOCUMENTS[e.type]?.[0] ?? (e.type === 'RECEIPT' ? 'Receipt' : 'Payment');
  }

  link(e: Entry): string | null {
    return DOCUMENTS[e.type] ? `/trade/${DOCUMENTS[e.type][1]}` : null;
  }
}
