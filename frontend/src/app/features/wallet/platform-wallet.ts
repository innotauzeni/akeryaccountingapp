import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { METHOD_LABEL } from './wallet';

interface Topup { id: number; tenantId: number; organisation: string; method: string; amount: number; currency: string; paidOn: string | null; reference: string; statementReference: string | null; payerName: string | null; payerAccount: string | null; note: string | null; status: string; credited: number | null; decisionNote: string | null; createdAt: string; accountName: string | null; accountNumber: string | null; bankName: string | null; proofId: number | null }
interface Wallet { tenantId: number; organisation: string; balance: number; loaded: number; spent: number; pending: number }
interface PayAccount { id: number; kind: string; name: string; bankName: string | null; accountName: string | null; accountNumber: string; branch: string | null; currency: string; instructions: string | null; active: boolean; sortOrder: number }
interface Summary { loaded: number; spent: number; held: number; pending: number; smsPrice: number | null; emailPrice: number | null }
type Tab = 'waiting' | 'all' | 'cash' | 'wallets' | 'accounts' | 'prices';

/** System owner: where organisations pay, the proofs waiting to be checked, cash received, and every organisation's wallet. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="Wallet top-ups" subtitle="Check the proof organisations send, load their wallets, and record cash" />
      @if (summary(); as s) {
        <section class="section grid gap-3 sm:grid-cols-4">
          <div class="card"><b class="text-xl">{{ s.pending | number }}</b><br /><span class="text-slate-500">payments waiting to be checked</span></div>
          <div class="card"><b class="text-xl">{{ s.loaded | number: '1.2-2' }}</b><br /><span class="text-slate-500">loaded to wallets (USD)</span></div>
          <div class="card"><b class="text-xl">{{ s.spent | number: '1.2-2' }}</b><br /><span class="text-slate-500">spent on credits</span></div>
          <div class="card"><b class="text-xl">{{ s.held | number: '1.2-2' }}</b><br /><span class="text-slate-500">held in wallets now</span></div>
        </section>
      }
      <div class="flex flex-wrap gap-2">
        @for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="go(t[0])">{{ t[1] }}</button> }
      </div>

      @if (tab() === 'waiting' || tab() === 'all') {
        <section class="section overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Sent</th><th class="p-2">Organisation</th><th class="p-2">How and where</th><th class="p-2">Reference</th><th class="p-2 text-right">Paid</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (t of topups(); track t.id) {
                <tr class="border-b border-slate-100 align-top dark:border-slate-800">
                  <td class="p-2">{{ t.createdAt.slice(0, 10) }}<div class="text-xs text-slate-500">paid {{ t.paidOn }}</div></td>
                  <td class="p-2 font-medium">{{ t.organisation }}</td>
                  <td class="p-2">{{ label(t.method) }}<div class="text-xs text-slate-500">{{ t.accountName }} {{ t.accountNumber }}</div><div class="text-xs text-slate-500">{{ t.payerName }} {{ t.payerAccount }}</div></td>
                  <td class="p-2 font-mono text-xs">{{ t.reference }}@if (t.statementReference) { <div>statement {{ t.statementReference }}</div> }</td>
                  <td class="p-2 text-right tabular-nums">{{ t.amount | number: '1.2-2' }} {{ t.currency }}</td>
                  <td class="p-2"><span class="badge" [class.badge-green]="t.status === 'APPROVED'">{{ t.status }}</span>@if (t.credited !== null) { <div class="text-xs">loaded {{ t.credited | number: '1.2-2' }}</div> }@if (t.decisionNote) { <div class="text-xs text-slate-500">{{ t.decisionNote }}</div> }</td>
                  <td class="p-2 text-right whitespace-nowrap">
                    @if (t.proofId) { <button class="btn-light" (click)="proof(t.proofId)">Proof</button> }
                    @if (t.status === 'PENDING' && canEdit) { <button class="btn" (click)="startApprove(t)">Load</button> <button class="btn-light" (click)="reject(t)">Refuse</button> }
                  </td>
                </tr>
                @if (approving()?.id === t.id) {
                  <tr class="bg-slate-50 dark:bg-slate-900"><td class="p-3" colspan="7">
                    <div class="flex flex-wrap items-end gap-3">
                      <label><span class="label">US dollars to load to the wallet</span><input type="number" step="0.01" min="0.01" class="input !w-40" name="credited" [(ngModel)]="credited" /></label>
                      <label class="grow"><span class="label">Note (optional)</span><input class="input" name="anote" [(ngModel)]="note" maxlength="300" /></label>
                      <button class="btn" (click)="approve(t)">Load it</button> <button class="btn-light" (click)="approving.set(null)">Cancel</button>
                    </div>
                    @if (t.currency !== 'USD') { <p class="mt-2 text-xs text-slate-500">This was paid in {{ t.currency }}. Work out the US dollars at your rate and enter them.</p> }
                  </td></tr>
                }
              } @empty { <tr><td class="p-2 text-slate-500" colspan="7">Nothing here.</td></tr> }
            </tbody>
          </table>
        </section>
      }

      @if (tab() === 'cash' && canEdit) {
        <section class="section">
          <h2>Cash received</h2>
          <p class="mb-3 text-xs text-slate-500">Cash is handed to you. Choose the organisation and the amount, and it is loaded to their wallet at once. Give them a receipt number, so the payment has a reference of its own.</p>
          <div class="flex flex-wrap items-end gap-3">
            <label><span class="label">Organisation</span><select class="input !w-64" name="ct" [(ngModel)]="cash.tenantId"><option [ngValue]="null">Choose</option>@for (w of wallets(); track w.tenantId) { <option [ngValue]="w.tenantId">{{ w.organisation }}</option> }</select></label>
            <label><span class="label">Amount (USD)</span><input type="number" step="0.01" min="0.01" class="input !w-36" name="ca" [(ngModel)]="cash.amount" /></label>
            <label><span class="label">Receipt number (optional)</span><input class="input !w-44" name="cr" [(ngModel)]="cash.receipt" maxlength="80" /></label>
            <label class="grow"><span class="label">Note</span><input class="input" name="cn" [(ngModel)]="cash.note" maxlength="300" /></label>
            <button class="btn" [disabled]="!cash.tenantId || !cash.amount" (click)="saveCash()">Load to wallet</button>
          </div>
        </section>
      }

      @if (tab() === 'wallets') {
        <section class="section overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Organisation</th><th class="p-2 text-right">Balance</th><th class="p-2 text-right">Loaded</th><th class="p-2 text-right">Spent</th><th class="p-2 text-right">Waiting</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (w of wallets(); track w.tenantId) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ w.organisation }}</td>
                  <td class="p-2 text-right tabular-nums">{{ w.balance | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ w.loaded | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ w.spent | number: '1.2-2' }}</td><td class="p-2 text-right">{{ w.pending }}</td>
                  <td class="p-2 text-right whitespace-nowrap"><button class="btn-light" (click)="history(w)">History</button>@if (canEdit) { <button class="btn-light" (click)="adjust(w)">Correct</button> }</td></tr>
              } @empty { <tr><td class="p-2 text-slate-500" colspan="6">No organisations.</td></tr> }
            </tbody>
          </table>
          @if (txns().length) {
            <h3 class="mt-4 font-bold">{{ historyOf() }}</h3>
            <table class="mt-1 w-full text-left"><thead class="grid-head"><tr><th class="p-2">When</th><th class="p-2">What</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Balance</th><th class="p-2">By</th></tr></thead>
              <tbody>@for (x of txns(); track x['id']) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ x['at'].slice(0, 16) }}</td><td class="p-2">{{ x['description'] }}</td><td class="p-2 text-right tabular-nums">{{ x['amount'] | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ x['balanceAfter'] | number: '1.2-2' }}</td><td class="p-2 text-xs">{{ x['by'] }}</td></tr> }</tbody></table>
          }
        </section>
      }

      @if (tab() === 'accounts') {
        <section class="section overflow-x-auto">
          <p class="mb-3 text-xs text-slate-500">These are the accounts organisations are shown when they pay you: your bank accounts and your mobile money numbers.</p>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Kind</th><th class="p-2">Name</th><th class="p-2">Number</th><th class="p-2">Currency</th><th class="p-2">In use</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (a of accounts(); track a.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ a.kind }}</td><td class="p-2 font-medium">{{ a.name }}<div class="text-xs text-slate-500">{{ a.bankName }} {{ a.accountName }}</div></td><td class="p-2 tabular-nums">{{ a.accountNumber }}</td><td class="p-2">{{ a.currency }}</td><td class="p-2">{{ a.active ? 'Yes' : 'No' }}</td>
                  <td class="p-2 text-right">@if (canEdit) { <button class="btn-light" (click)="editAccount(a)">Edit</button> }</td></tr>
              }
            </tbody>
          </table>
          @if (canEdit) {
            <h3 class="mt-4 font-bold">{{ af.id ? 'Change this account' : 'Add an account' }}</h3>
            <div class="mt-2 grid gap-3 md:grid-cols-3">
              <label><span class="label">Kind</span><select class="input" name="ak" [(ngModel)]="af.kind"><option value="BANK">Bank account</option><option value="ECOCASH">EcoCash</option><option value="ONEMONEY">OneMoney</option><option value="INNBUCKS">InnBucks</option><option value="TELECASH">Telecash</option><option value="OMARI">O'mari</option><option value="OTHER">Other wallet</option></select></label>
              <label><span class="label">Name shown to organisations</span><input class="input" name="an" [(ngModel)]="af.name" maxlength="120" /></label>
              <label><span class="label">{{ af.kind === 'BANK' ? 'Account number' : 'Wallet or merchant number' }}</span><input class="input" name="anu" [(ngModel)]="af.accountNumber" maxlength="60" /></label>
              <label><span class="label">Bank</span><input class="input" name="ab" [(ngModel)]="af.bankName" maxlength="120" /></label>
              <label><span class="label">Account holder</span><input class="input" name="ah" [(ngModel)]="af.accountName" maxlength="160" /></label>
              <label><span class="label">Branch</span><input class="input" name="abr" [(ngModel)]="af.branch" maxlength="80" /></label>
              <label><span class="label">Currency</span><select class="input" name="ac" [(ngModel)]="af.currency"><option value="USD">USD</option><option value="ZWG">ZWG</option></select></label>
              <label class="md:col-span-2"><span class="label">Instructions (optional)</span><input class="input" name="ai" [(ngModel)]="af.instructions" maxlength="500" /></label>
              <label class="flex items-center gap-2"><input type="checkbox" name="aa" [(ngModel)]="af.active" /> In use</label>
            </div>
            <div class="mt-3"><button class="btn" (click)="saveAccount()">Save</button> @if (af.id) { <button class="btn-light" (click)="resetAccount()">Cancel</button> }</div>
          }
        </section>
      }

      @if (tab() === 'prices' && canEdit) {
        <section class="section">
          <h2>What a credit costs organisations</h2>
          <p class="mb-3 text-xs text-slate-500">When an organisation buys credits with its wallet it pays this price in US dollars. An organisation with its own SMS price on the SMS reselling screen pays that for SMS.</p>
          <div class="flex flex-wrap items-end gap-3">
            <label><span class="label">One SMS credit (USD)</span><input type="number" step="any" min="0" class="input !w-36" name="ps" [(ngModel)]="prices.sms" /></label>
            <label><span class="label">One email credit (USD)</span><input type="number" step="any" min="0" class="input !w-36" name="pe" [(ngModel)]="prices.email" /></label>
            <button class="btn" (click)="savePrices()">Save</button>
          </div>
        </section>
      }
    </div>
  `,
})
export class PlatformWallet implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canEdit = inject(Session).can('PLT.WALLET.EDIT');
  readonly tabs: [Tab, string][] = [['waiting', 'Waiting to be checked'], ['all', 'All payments'], ['cash', 'Cash received'], ['wallets', 'Organisations'], ['accounts', 'Where they pay'], ['prices', 'Prices']];
  readonly tab = signal<Tab>('waiting');
  readonly summary = signal<Summary | null>(null);
  readonly topups = signal<Topup[]>([]);
  readonly wallets = signal<Wallet[]>([]);
  readonly accounts = signal<PayAccount[]>([]);
  readonly txns = signal<Record<string, any>[]>([]);
  readonly historyOf = signal('');
  readonly approving = signal<Topup | null>(null);
  readonly label = (m: string): string => METHOD_LABEL[m] ?? m;
  credited: number | null = null;
  note = '';
  cash: { tenantId: number | null; amount: number | null; receipt: string; note: string } = { tenantId: null, amount: null, receipt: '', note: '' };
  prices: { sms: number | null; email: number | null } = { sms: null, email: null };
  af: Partial<PayAccount> & { kind: string; currency: string; active: boolean } = this.blankAccount();

  private blankAccount() {
    return { kind: 'BANK', name: '', bankName: '', accountName: '', accountNumber: '', branch: '', currency: 'USD', instructions: '', active: true, sortOrder: 0 } as Partial<PayAccount> & { kind: string; currency: string; active: boolean };
  }

  ngOnInit(): void {
    this.go('waiting');
  }

  async go(t: Tab): Promise<void> {
    this.tab.set(t);
    this.approving.set(null);
    try {
      this.summary.set(await firstValueFrom(this.http.get<Summary>('/api/platform/wallet/summary')));
      if (t === 'waiting' || t === 'all') this.topups.set(await firstValueFrom(this.http.get<Topup[]>('/api/platform/wallet/topups', { params: { status: t === 'waiting' ? 'PENDING' : 'ALL' } })));
      if (t === 'wallets' || t === 'cash') this.wallets.set(await firstValueFrom(this.http.get<Wallet[]>('/api/platform/wallet/wallets')));
      if (t === 'accounts') this.accounts.set(await firstValueFrom(this.http.get<PayAccount[]>('/api/platform/wallet/accounts')));
      if (t === 'prices') { const s = this.summary(); this.prices = { sms: s?.smsPrice ?? null, email: s?.emailPrice ?? null }; }
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  startApprove(t: Topup): void {
    this.approving.set(t);
    this.credited = t.currency === 'USD' ? t.amount : null;
    this.note = '';
  }

  async approve(t: Topup): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`/api/platform/wallet/topups/${t.id}/approve`, { credited: this.credited, note: this.note }));
      this.toast.success('Loaded to the wallet');
      await this.go(this.tab());
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async reject(t: Topup): Promise<void> {
    const why = prompt('Why is this payment not accepted? The organisation will see it.');
    if (!why?.trim()) return;
    try {
      await firstValueFrom(this.http.post(`/api/platform/wallet/topups/${t.id}/reject`, { note: why.trim() }));
      await this.go(this.tab());
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async proof(fileId: number): Promise<void> {
    try {
      const blob = await firstValueFrom(this.http.get(`/api/platform/wallet/proofs/${fileId}`, { responseType: 'blob' }));
      window.open(URL.createObjectURL(blob), '_blank');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async saveCash(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/platform/wallet/cash', this.cash));
      this.toast.success('Loaded to the wallet');
      this.cash = { tenantId: null, amount: null, receipt: '', note: '' };
      await this.go('cash');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async history(w: Wallet): Promise<void> {
    this.historyOf.set(w.organisation);
    this.txns.set(await firstValueFrom(this.http.get<Record<string, any>[]>(`/api/platform/wallet/wallets/${w.tenantId}/transactions`)));
  }

  async adjust(w: Wallet): Promise<void> {
    const amount = Number(prompt(`Correct the wallet of ${w.organisation}. Enter an amount to add, or a negative amount to take away (USD).`));
    if (!amount) return;
    const note = prompt('The reason for the correction:');
    if (!note?.trim()) return;
    try {
      await firstValueFrom(this.http.post('/api/platform/wallet/adjust', { tenantId: w.tenantId, amount, note: note.trim() }));
      await this.go('wallets');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  editAccount(a: PayAccount): void {
    this.af = { ...a };
  }

  resetAccount(): void {
    this.af = this.blankAccount();
  }

  async saveAccount(): Promise<void> {
    try {
      const body = { ...this.af, sortOrder: this.af.sortOrder ?? 0 };
      if (this.af.id) await firstValueFrom(this.http.put(`/api/platform/wallet/accounts/${this.af.id}`, body));
      else await firstValueFrom(this.http.post('/api/platform/wallet/accounts', body));
      this.resetAccount();
      await this.go('accounts');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async savePrices(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/platform/wallet/prices', this.prices));
      this.toast.success('Saved');
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
