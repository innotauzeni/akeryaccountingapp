import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Account { id: number; kind: string; name: string; bankName: string | null; accountName: string | null; accountNumber: string; branch: string | null; currency: string; instructions: string | null }
interface Topup { id: number; method: string; amount: number; currency: string; paidOn: string | null; reference: string; statementReference: string | null; status: string; credited: number | null; decisionNote: string | null; createdAt: string; accountName: string | null; proofId: number | null }
interface Txn { id: number; kind: string; amount: number; balanceAfter: number; description: string; at: string }
interface Overview {
  balance: number; currency: string; accounts: Account[]; methods: Record<string, string>; topups: Topup[]; transactions: Txn[];
  credits: { sms: number; email: number; smsOn: number; emailOn: number }; prices: { sms: number | null; email: number | null };
}

export const METHOD_LABEL: Record<string, string> = {
  BANK_TRANSFER: 'Bank transfer (RTGS, ZIPIT, USD transfer)', ECOCASH: 'EcoCash', ONEMONEY: 'OneMoney', INNBUCKS: 'InnBucks', TELECASH: 'Telecash', OMARI: "O'mari", OTHER_WALLET: 'Another mobile wallet', CASH: 'Cash',
};

/** An organisation's wallet: pay the provider, send the proof, and spend the balance on SMS and email credits. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="cash" title="Wallet" subtitle="Money you have paid to your provider, kept here to buy SMS and email credits" />
      @if (o(); as o) {
        <section class="section grid gap-3 sm:grid-cols-3">
          <div class="card"><div class="text-xs text-slate-500">Wallet balance</div><div class="mt-1 text-3xl font-bold tabular-nums">{{ o.balance | number: '1.2-2' }} <span class="text-base font-semibold text-slate-500">USD</span></div></div>
          <div class="card"><div class="text-xs text-slate-500">SMS credits</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ o.credits.sms | number }}</div><div class="text-xs text-slate-500">{{ o.credits.smsOn ? (o.prices.sms ? o.prices.sms + ' USD each' : 'No price set yet') : 'SMS is not switched on for you' }}</div></div>
          <div class="card"><div class="text-xs text-slate-500">Email credits</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ o.credits.email | number }}</div><div class="text-xs text-slate-500">{{ o.credits.emailOn ? (o.prices.email ? o.prices.email + ' USD each' : 'No price set yet') : 'Bulk email is not switched on for you' }}</div></div>
        </section>

        @if (canCreate) {
          <section class="section">
            <h2>Top up your wallet</h2>
            <p class="mb-3 text-xs text-slate-500">Pay your provider, then send the proof here. Your provider checks it and loads the amount. <b>Paying cash?</b> Hand it to your provider, who loads it for you; nothing to send here.</p>
            <form (ngSubmit)="submit()" class="grid gap-3 md:grid-cols-2">
              <label><span class="label">How did you pay?</span>
                <select class="input" name="method" [(ngModel)]="f.method" (ngModelChange)="f.paymentAccountId = null">
                  <option value="">Choose</option>
                  @for (m of methods(); track m) { <option [value]="m">{{ label(m) }}</option> }
                </select></label>
              <label><span class="label">Which account did you pay into?</span>
                <select class="input" name="acc" [(ngModel)]="f.paymentAccountId" (ngModelChange)="pickAccount($event)">
                  <option [ngValue]="null">Choose</option>
                  @for (a of accountsFor(); track a.id) { <option [ngValue]="a.id">{{ a.name }} · {{ a.accountNumber }} · {{ a.currency }}</option> }
                </select></label>
              @if (account(); as a) {
                <div class="rounded-lg border border-slate-200 p-3 text-sm md:col-span-2 dark:border-slate-700">
                  <b>Pay to:</b> {{ a.accountName || a.name }}<br />
                  @if (a.bankName) { Bank: {{ a.bankName }}@if (a.branch) { , branch {{ a.branch }} }<br /> }
                  Number: <b class="tabular-nums">{{ a.accountNumber }}</b> ({{ a.currency }})
                  @if (a.instructions) { <br /><span class="text-slate-500">{{ a.instructions }}</span> }
                </div>
              }
              <label><span class="label">Amount you paid ({{ account()?.currency ?? 'USD' }})</span><input type="number" step="0.01" min="0.01" class="input" name="amount" [(ngModel)]="f.amount" /></label>
              <label><span class="label">Date you paid</span><input type="date" class="input" name="paidOn" [(ngModel)]="f.paidOn" /></label>
              <label><span class="label">Reference from the bank or the phone message</span><input class="input" name="reference" [(ngModel)]="f.reference" maxlength="80" placeholder="Each payment has its own reference" /></label>
              @if (f.method === 'BANK_TRANSFER') { <label><span class="label">Statement reference (optional)</span><input class="input" name="stmt" [(ngModel)]="f.statementReference" maxlength="80" /></label> }
              <label><span class="label">Name of the person who paid</span><input class="input" name="payer" [(ngModel)]="f.payerName" maxlength="120" /></label>
              <label><span class="label">{{ f.method === 'BANK_TRANSFER' ? 'Account you paid from' : 'Phone number you paid from' }}</span><input class="input" name="from" [(ngModel)]="f.payerAccount" maxlength="60" /></label>
              <label class="md:col-span-2"><span class="label">Proof of payment: a picture of the slip, or a screenshot of the message (PNG, JPG or PDF)</span>
                <input type="file" accept="image/*,.pdf" class="input" name="proof" (change)="file = $any($event.target).files?.[0] ?? null" /></label>
              <label class="md:col-span-2"><span class="label">Note (optional)</span><input class="input" name="note" [(ngModel)]="f.note" maxlength="300" /></label>
              <div class="md:col-span-2"><button class="btn" [disabled]="busy()">Send for checking</button></div>
            </form>
          </section>
        }

        <section class="section overflow-x-auto">
          <h2>Your payments</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Sent</th><th class="p-2">How</th><th class="p-2">Reference</th><th class="p-2 text-right">Paid</th><th class="p-2 text-right">Loaded</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (t of o.topups; track t.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2">{{ t.createdAt.slice(0, 10) }}</td><td class="p-2">{{ label(t.method) }}</td><td class="p-2 font-mono text-xs">{{ t.reference }}</td>
                  <td class="p-2 text-right tabular-nums">{{ t.amount | number: '1.2-2' }} {{ t.currency }}</td><td class="p-2 text-right tabular-nums">{{ t.credited === null ? '' : (t.credited | number: '1.2-2') }}</td>
                  <td class="p-2"><span class="badge" [class.badge-green]="t.status === 'APPROVED'">{{ t.status === 'PENDING' ? 'Waiting to be checked' : t.status === 'APPROVED' ? 'Loaded' : t.status === 'REJECTED' ? 'Not accepted' : 'Withdrawn' }}</span>
                    @if (t.decisionNote) { <div class="text-xs text-slate-500">{{ t.decisionNote }}</div> }</td>
                  <td class="p-2 text-right whitespace-nowrap">
                    @if (t.proofId) { <button class="btn-light" (click)="proof(t.id)">Proof</button> }
                    @if (t.status === 'PENDING' && canCreate) { <button class="btn-light" (click)="cancel(t)">Withdraw</button> }
                  </td>
                </tr>
              } @empty { <tr><td class="p-2 text-slate-500" colspan="7">Nothing sent yet.</td></tr> }
            </tbody>
          </table>
        </section>

        @if (canCreate) {
          <section class="section">
            <h2>Buy credits with your wallet</h2>
            <div class="flex flex-wrap items-end gap-3">
              <label><span class="label">Credits for</span><select class="input !w-40" name="kind" [(ngModel)]="buyKind"><option value="SMS">SMS</option><option value="EMAIL">Email</option></select></label>
              <label><span class="label">How many</span><input type="number" min="1" class="input !w-36" name="credits" [(ngModel)]="buyCredits" /></label>
              <div class="pb-2">Cost: <b class="tabular-nums">{{ cost() === null ? 'no price set' : (cost()! | number: '1.2-2') + ' USD' }}</b></div>
              <button class="btn" [disabled]="busy() || cost() === null || !buyCredits" (click)="buy()">Buy</button>
            </div>
          </section>
        }

        <section class="section overflow-x-auto">
          <h2>Wallet history</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">When</th><th class="p-2">What</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Balance</th></tr></thead>
            <tbody>
              @for (x of o.transactions; track x.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ x.at.slice(0, 16) }}</td><td class="p-2">{{ x.description }}</td>
                  <td class="p-2 text-right tabular-nums" [class.text-emerald-600]="x.amount > 0" [class.text-rose-600]="x.amount < 0">{{ x.amount | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ x.balanceAfter | number: '1.2-2' }}</td></tr>
              } @empty { <tr><td class="p-2 text-slate-500" colspan="4">No movements yet.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
  `,
})
export class Wallet implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canCreate = inject(Session).can('COM.WALLET.CREATE');
  readonly o = signal<Overview | null>(null);
  readonly busy = signal(false);
  f: { method: string; paymentAccountId: number | null; amount: number | null; paidOn: string; reference: string; statementReference: string; payerName: string; payerAccount: string; note: string } = this.blank();
  file: File | null = null;
  buyKind: 'SMS' | 'EMAIL' = 'SMS';
  buyCredits = 100;
  readonly methods = computed(() => Object.keys(this.o()?.methods ?? {}));
  readonly label = (m: string): string => METHOD_LABEL[m] ?? m;

  private blank() {
    return { method: '', paymentAccountId: null as number | null, amount: null as number | null, paidOn: new Date().toISOString().slice(0, 10), reference: '', statementReference: '', payerName: '', payerAccount: '', note: '' };
  }

  accountsFor(): Account[] {
    const kind = this.o()?.methods[this.f.method];
    return (this.o()?.accounts ?? []).filter(a => a.kind === kind);
  }

  account(): Account | undefined {
    return this.o()?.accounts.find(a => a.id === this.f.paymentAccountId);
  }

  pickAccount(_id: number | null): void { /* the details show from account() */ }

  cost(): number | null {
    const price = this.buyKind === 'SMS' ? this.o()?.prices.sms : this.o()?.prices.email;
    return price ? Math.round(price * (this.buyCredits || 0) * 100) / 100 : null;
  }

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      this.o.set(await firstValueFrom(this.http.get<Overview>('/api/wallet')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async submit(): Promise<void> {
    const f = this.f;
    if (!f.method || !f.paymentAccountId || !f.amount || !f.reference.trim()) { this.toast.error('Choose how and where you paid, and enter the amount and the reference'); return; }
    if (!this.file) { this.toast.error('Attach the proof of payment'); return; }
    const body = new FormData();
    body.append('method', f.method); body.append('paymentAccountId', String(f.paymentAccountId)); body.append('amount', String(f.amount));
    body.append('currency', this.account()?.currency ?? 'USD'); body.append('reference', f.reference.trim());
    if (f.statementReference.trim()) body.append('statementReference', f.statementReference.trim());
    if (f.payerName.trim()) body.append('payerName', f.payerName.trim());
    if (f.payerAccount.trim()) body.append('payerAccount', f.payerAccount.trim());
    if (f.paidOn) body.append('paidOn', f.paidOn);
    if (f.note.trim()) body.append('note', f.note.trim());
    body.append('proof', this.file);
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.post('/api/wallet/topups', body));
      this.toast.success('Sent. Your provider will check it and load the amount');
      this.f = this.blank();
      this.file = null;
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async cancel(t: Topup): Promise<void> {
    if (!confirm('Withdraw the payment with reference ' + t.reference + '?')) return;
    try {
      await firstValueFrom(this.http.post(`/api/wallet/topups/${t.id}/cancel`, {}));
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async proof(id: number): Promise<void> {
    try {
      const blob = await firstValueFrom(this.http.get(`/api/wallet/topups/${id}/proof`, { responseType: 'blob' }));
      window.open(URL.createObjectURL(blob), '_blank');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async buy(): Promise<void> {
    if (!confirm(`Buy ${this.buyCredits} ${this.buyKind === 'SMS' ? 'SMS' : 'email'} credits for ${this.cost()} USD?`)) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.post('/api/wallet/buy-credits', { kind: this.buyKind, credits: this.buyCredits }));
      this.toast.success('Credits added');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
