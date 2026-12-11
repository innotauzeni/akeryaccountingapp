import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Asset { id: number; code: string; name: string; cost: number; accumulated: number; bookValue: number; active: boolean }
interface Choice { id: number; name: string }
interface Options { assetAccounts: Choice[]; expenseAccounts: Choice[]; incomeAccounts: Choice[] }
interface Disposed { id: number; code: string; name: string; disposedOn: string; cost: number; accumulated: number; bookValue: number; proceeds: number; gainOrLoss: number }

/** Selling, scrapping or writing off a fixed asset. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Asset disposal</h1>
        <p class="text-slate-500">Take an asset out of the books when it is sold, scrapped or written off. Run depreciation up to last month first.</p></div></div>
      @if (canPost) {
        <section class="section">
          <div class="grid gap-4 md:grid-cols-3">
            <label class="md:col-span-2"><span class="label">Asset *</span>
              <select class="input" name="asset" [(ngModel)]="assetId">@for (a of assets(); track a.id) { <option [ngValue]="a.id">{{ a.code }} {{ a.name }} · book value {{ a.bookValue | number: '1.2-2' }}</option> }</select></label>
            <label><span class="label">Date *</span><input type="date" class="input" name="date" [(ngModel)]="date" /></label>
            <label><span class="label">Money received</span><input type="number" step="any" min="0" class="input" name="proceeds" [(ngModel)]="proceeds" /></label>
            <label><span class="label">Paid into (if money was received)</span>
              <select class="input" name="money" [(ngModel)]="moneyAccountId"><option [ngValue]="null">None</option>@for (a of options()?.assetAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
            <label><span class="label">The asset's cost account *</span>
              <select class="input" name="cost" [(ngModel)]="costAccountId">@for (a of options()?.assetAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
            <label class="md:col-span-3"><span class="label">Gain or loss goes to *</span>
              <select class="input" name="result" [(ngModel)]="resultAccountId">
                @for (a of options()?.incomeAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                @for (a of options()?.expenseAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
              </select></label>
          </div>
          @if (chosen(); as c) {
            <p class="mt-3">Book value {{ c.bookValue | number: '1.2-2' }}; money received {{ proceeds || 0 | number: '1.2-2' }}:
              <b [class.text-red-600]="(proceeds || 0) < c.bookValue" [class.text-emerald-600]="(proceeds || 0) > c.bookValue">
                {{ (proceeds || 0) - c.bookValue >= 0 ? 'a gain of ' : 'a loss of ' }}{{ abs((proceeds || 0) - c.bookValue) | number: '1.2-2' }}</b></p>
          }
          <button class="btn mt-3" [disabled]="busy() || !assetId || !costAccountId || !resultAccountId" (click)="dispose()">Dispose of the asset</button>
          <p class="hint mt-2">The money received, the depreciation charged so far and the cost come out of the books, and the difference is the gain or loss. Choose a branch first.</p>
        </section>
      }
      @if (canPost) {
        <section class="section">
          <h2>Move an asset to another branch</h2>
          <div class="grid gap-4 md:grid-cols-4">
            <label class="md:col-span-2"><span class="label">Asset *</span>
              <select class="input" name="masset" [(ngModel)]="moveId">@for (a of assets(); track a.id) { <option [ngValue]="a.id">{{ a.code }} {{ a.name }}</option> }</select></label>
            <label><span class="label">To branch *</span>
              <select class="input" name="mbranch" [(ngModel)]="moveBranch">@for (b of otherBranches(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }</select></label>
            <label><span class="label">Date</span><input type="date" class="input" name="mdate" [(ngModel)]="date" /></label>
            <label class="md:col-span-2"><span class="label">The asset's cost account *</span>
              <select class="input" name="mcost" [(ngModel)]="costAccountId">@for (a of options()?.assetAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
          </div>
          <button class="btn mt-3" [disabled]="busy() || !moveId || !moveBranch || !costAccountId" (click)="move()">Move the asset</button>
          <p class="hint mt-2">Its cost and the depreciation so far leave this branch and enter the other, settled through the inter-branch clearing account. Depreciation carries on in the new branch.</p>
        </section>
      }
      <section class="section overflow-x-auto">
        <h2>Disposed of</h2>
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head"><tr><th class="p-2">Asset</th><th class="p-2">Date</th><th class="p-2 text-right">Cost</th><th class="p-2 text-right">Depreciation</th><th class="p-2 text-right">Book value</th><th class="p-2 text-right">Received</th><th class="p-2 text-right">Gain or loss</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (d of disposed(); track d.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ d.code }} {{ d.name }}</td><td class="p-2">{{ d.disposedOn }}</td>
                <td class="p-2 text-right">{{ d.cost | number: '1.2-2' }}</td><td class="p-2 text-right">{{ d.accumulated | number: '1.2-2' }}</td><td class="p-2 text-right">{{ d.bookValue | number: '1.2-2' }}</td>
                <td class="p-2 text-right">{{ d.proceeds | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="d.gainOrLoss < 0">{{ d.gainOrLoss | number: '1.2-2' }}</td>
                <td class="p-2">@if (canPost) { <button class="btn-light" (click)="undo(d)">Undo</button> }</td></tr>
            } @empty { <tr><td colspan="8" class="p-4 text-center text-slate-500">Nothing disposed of.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class AssetDisposal implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canPost = inject(Session).can('FAS.DISPOSE.POST');
  readonly assets = signal<Asset[]>([]);
  readonly options = signal<Options | null>(null);
  readonly disposed = signal<Disposed[]>([]);
  readonly busy = signal(false);
  assetId: number | null = null;
  date = today();
  proceeds: number | null = null;
  moneyAccountId: number | null = null;
  costAccountId: number | null = null;
  resultAccountId: number | null = null;

  abs = Math.abs;
  moveId: number | null = null;
  moveBranch: number | null = null;
  private readonly session = inject(Session);

  otherBranches(): { id: number; name: string }[] {
    const me = this.session.me();
    return me?.companies.find(c => c.id === me.companyId)?.branches.filter(b => b.id !== me.branchId) ?? [];
  }

  async move(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/assets/${this.moveId}/move`, { date: this.date, branchId: this.moveBranch, costAccountId: this.costAccountId }));
      this.moveId = null;
      this.toast.success('Asset moved');
    });
  }

  chosen(): Asset | undefined {
    return this.assets().find(a => a.id === this.assetId);
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/asset-options')));
      this.assets.set((await firstValueFrom(this.http.get<{ items: Asset[] }>('/api/assets', { params: { size: 200, f_active: 'true' } }))).items.filter(a => a.active));
      this.disposed.set(await firstValueFrom(this.http.get<Disposed[]>('/api/asset-disposals')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async dispose(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/assets/${this.assetId}/dispose`, { date: this.date, proceeds: this.proceeds ?? 0, costAccountId: this.costAccountId, moneyAccountId: this.moneyAccountId, resultAccountId: this.resultAccountId }));
      this.assetId = null;
      this.proceeds = null;
      this.toast.success('Asset disposed of');
    });
  }

  async undo(d: Disposed): Promise<void> {
    if (!confirm(`Put ${d.name} back as an asset?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/assets/${d.id}/undo-disposal`, {}));
      this.toast.success('Disposal undone');
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
