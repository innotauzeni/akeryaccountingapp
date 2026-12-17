import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { printQuotation, printRenewal, printSchedule } from './print';

/** One policy: its papers, premiums, changes, documents, claims and history. */
@Component({
  selector: 'app-policy-detail',
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (detail(); as d) {
      <div class="modal-backdrop"><div class="modal max-w-3xl" role="dialog" aria-modal="true" aria-label="Policy">
        <div class="modal-head"><div class="mr-auto"><h2 class="text-xl font-bold">{{ d.policy.number }} · {{ d.policy.insured }}</h2>
          <p class="text-slate-500">{{ d.policy.client }} · {{ d.policy.insurer }} · {{ d.policy.status.toLowerCase() }} · {{ d.policy.startOn }} to {{ d.policy.endOn }}</p></div>
          <button class="modal-close" aria-label="Close" (click)="closed.emit()">×</button></div>
        <div class="space-y-4 overflow-y-auto px-6 py-5">
          <div class="flex flex-wrap gap-2">
            @if (d.policy.status === 'QUOTE') { <button class="btn" (click)="print('quote')">Print quotation{{ d.quotes.length > 1 ? ' comparison' : '' }}</button> @if (canEdit) { <button class="btn-light" (click)="post('accept', {}, 'Accepted: it is now a policy')">Client accepts this one</button> } }
            @else { <button class="btn" (click)="print('schedule')">Policy schedule</button> <button class="btn-light" (click)="print('renewal')">Renewal notice</button> }
            @if (canEdit && d.policy.status === 'LAPSED') { <button class="btn-light" (click)="post('reinstate', {}, 'Reinstated')">Reinstate</button> }
          </div>
          <div class="card">
            <p>Premium <strong>{{ d.policy.premium | number: '1.2-2' }}</strong> {{ d.policy.frequency.toLowerCase() }}@if (d.levies > 0) {, plus {{ d.levies | number: '1.2-2' }} stamp duty and levies } · sum insured {{ d.policy.sumInsured | number: '1.2-2' }}</p>
            @if (d.policy.excess) { <p class="text-sm">Excess: {{ d.policy.excess }}</p> } @if (d.policy.details) { <p class="text-sm">{{ d.policy.details }}</p> }
            @if (d.policy.agent) { <p class="text-sm text-slate-500">Agent: {{ d.policy.agent }}</p> } @if (d.policy.cancelReason) { <p class="text-sm text-red-600">Cancelled {{ d.policy.cancelledOn }}: {{ d.policy.cancelReason }}</p> }
          </div>

          @if (canEdit && d.policy.status === 'ACTIVE') {
            <div class="card space-y-2"><h3 class="font-bold">Change the cover (endorsement)</h3>
              <div class="flex flex-wrap items-end gap-2"><label><span class="label">From</span><input type="date" class="input" name="efrom" [(ngModel)]="endorse.effective" /></label>
                <label><span class="label">New premium</span><input type="number" step="any" min="0" class="input !w-32" name="epremium" [(ngModel)]="endorse.premium" /></label>
                <label><span class="label">New sum insured</span><input type="number" step="any" min="0" class="input !w-32" name="esum" [(ngModel)]="endorse.sumInsured" /></label>
                <label class="flex-1"><span class="label">What changed</span><input class="input" name="echange" [(ngModel)]="endorse.change" maxlength="300" /></label>
                <button class="btn-light" [disabled]="!endorse.premium || !endorse.change.trim()" (click)="doEndorse()">Endorse</button></div>
              <p class="text-xs text-slate-500">The difference for the rest of the billed period is charged, or refunded on a credit note.</p>
            </div>
            <div class="card space-y-2"><h3 class="font-bold">Cancel the policy</h3>
              <div class="flex flex-wrap items-end gap-2"><label><span class="label">From</span><input type="date" class="input" name="cfrom" [(ngModel)]="cancellation.effective" /></label>
                <label class="flex-1"><span class="label">Why</span><input class="input" name="creason" [(ngModel)]="cancellation.reason" maxlength="300" /></label>
                <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="crefund" [(ngModel)]="cancellation.refund" /> Refund the unused premium</label>
                <button class="btn-light !text-red-600" [disabled]="!cancellation.reason.trim()" (click)="doCancel()">Cancel policy</button></div>
            </div>
          }

          @if (d.premiums.length) {
            <div class="card"><h3 class="mb-1 font-bold">Premiums and refunds</h3>
              @for (m of d.premiums; track m.id) { <div class="flex flex-wrap gap-2 border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-24">{{ m.periodFrom }}</span><span class="w-28">{{ m.kind.toLowerCase() }}</span><span class="mr-auto">{{ m.number }}</span>
                <span class="tabular-nums">{{ m.total | number: '1.2-2' }}</span><span class="w-28 text-right" [class.text-red-600]="m.owing > 0">{{ m.owing > 0 ? 'owes ' + (m.owing | number: '1.2-2') : m.remitted ? 'paid over' : 'settled' }}</span></div> }
            </div>
          }

          <div class="card space-y-2"><h3 class="font-bold">Documents</h3>
            @for (f of d.files; track f.id) { <div class="flex items-center gap-2 border-t border-slate-100 py-1 dark:border-slate-800"><span class="mr-auto">{{ f.fileName }} <span class="text-slate-500">{{ f.note }}</span></span><button class="btn-light !py-1" (click)="download(f)">Open</button></div> }
            @empty { <p class="text-slate-400">No proposal form, ID or photos yet.</p> }
            @if (canEdit) { <div class="flex flex-wrap items-end gap-2"><label class="flex-1"><span class="label">What is it?</span><input class="input" name="fnote" [(ngModel)]="note" maxlength="200" placeholder="Proposal form, ID, valuation, photo" /></label>
              <label class="btn-light cursor-pointer">Add file<input type="file" class="sr-only" accept="image/*,.pdf,.doc,.docx" aria-label="Add file" (change)="upload($event)" /></label></div> }
          </div>
          @if (d.claims.length) { <div class="card"><h3 class="mb-1 font-bold">Claims</h3>@for (k of d.claims; track k.id) { <p class="text-sm">{{ k.number }} · {{ k.incidentOn }} · {{ k.description }} · {{ k.status.toLowerCase() }}</p> }</div> }
          <div class="card"><h3 class="mb-1 font-bold">History</h3>@for (e of d.events; track $index) { <div class="border-t border-slate-100 py-1 text-xs dark:border-slate-800">{{ e.at.slice(0, 16) }} · <strong>{{ e.kind.toLowerCase() }}</strong> · {{ e.actor }}@if (e.detail) { · {{ e.detail }} }</div> }</div>
        </div>
      </div></div>
    }
  `,
})
export class PolicyDetail implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly policyId = input.required<number>();
  readonly closed = output<void>();
  readonly detail = signal<any>(null);
  readonly canEdit = inject(Session).can('INS.POLICY.EDIT');
  endorse = { effective: new Date().toLocaleDateString('en-CA'), premium: null as number | null, sumInsured: null as number | null, change: '' };
  cancellation = { effective: new Date().toLocaleDateString('en-CA'), reason: '', refund: true };
  note = '';

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  private async load(): Promise<void> {
    this.detail.set(await firstValueFrom(this.http.get<any>(`/api/insurance/policies/${this.policyId()}/detail`)));
  }

  print(what: 'quote' | 'schedule' | 'renewal'): void {
    void this.run(async () => (what === 'quote' ? printQuotation : what === 'schedule' ? printSchedule : printRenewal)(this.detail()));
  }

  async post(action: string, body: unknown, done: string): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/insurance/policies/${this.policyId()}/${action}`, body));
      this.toast.success(done);
      await this.load();
    });
  }

  doEndorse(): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ adjustment: number }>(`/api/insurance/policies/${this.policyId()}/endorse`, this.endorse));
      this.toast.success(out.adjustment > 0 ? `Charged ${out.adjustment.toFixed(2)} for the rest of the period` : out.adjustment < 0 ? `Credited ${(-out.adjustment).toFixed(2)}` : 'Changed');
      this.endorse.change = '';
      this.endorse.premium = null;
      await this.load();
    });
  }

  doCancel(): void {
    if (!confirm('Cancel this policy?')) return;
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ refund: number }>(`/api/insurance/policies/${this.policyId()}/cancel`, this.cancellation));
      this.toast.success(out.refund ? `Cancelled, ${out.refund.toFixed(2)} credited to the client` : 'Cancelled');
      await this.load();
    });
  }

  upload(e: Event): void {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const data = new FormData();
    data.set('file', file);
    data.set('note', this.note);
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/insurance/policies/${this.policyId()}/files`, data));
      this.note = '';
      await this.load();
    });
  }

  download(f: { id: number; fileName: string }): void {
    void this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/insurance/files/${f.id}/download`, { responseType: 'blob' }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = f.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
