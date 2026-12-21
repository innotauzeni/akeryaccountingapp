import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { CROP_STATUS, FarmOptions } from './crops';

const today = () => new Date().toLocaleDateString('en-CA');
type Tab = 'overview' | 'plan' | 'work' | 'harvest';
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** One crop in one field for one season: what has been done, what it cost against the budget, and what came off the land. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    @if (data(); as d) {
      <div class="page-head"><div class="mr-auto"><a routerLink="/farm" class="text-sm text-slate-500">← All crops</a><h1 class="text-2xl font-bold">{{ d.crop.code }} · {{ d.crop.crop }}</h1>
        <p class="text-slate-500">{{ d.crop.season }} · {{ d.crop.areaHa | number: '1.0-2' }} ha@if (d.crop.field) { · {{ d.crop.field }} }@if (d.crop.variety) { · {{ d.crop.variety }} }</p></div>
        <span class="badge" [class.badge-green]="d.crop.status === 'GROWING'">{{ labels[d.crop.status] }}</span>
        @if (can('AGR.CROP.EDIT')) { <select class="input !w-40" name="stage" aria-label="Change stage" [ngModel]="d.crop.status" (ngModelChange)="stage($event)">@for (s of statusKeys; track s) { <option [value]="s">{{ labels[s] }}</option> }</select> }</div>
      @if (d.crop.waitUntil) { <p class="error mb-3">A chemical on this crop has a waiting period until {{ d.crop.waitUntil }}. Do not harvest or sell before then.</p> }
      <div class="mb-3 flex flex-wrap gap-2" role="tablist">@for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }</div>

      @if (tab() === 'overview') {
        <div class="mb-3 grid gap-3 sm:grid-cols-4">
          <div class="card"><div class="text-slate-500">Spent (from the books)</div><div class="text-2xl font-bold" [class.text-red-600]="d.crop.health === 'OVER'">{{ d.crop.spent | number: '1.0-0' }}</div><div class="text-xs text-slate-500">of {{ d.crop.budget | number: '1.0-0' }} budgeted</div></div>
          <div class="card"><div class="text-slate-500">Cost per hectare</div><div class="text-2xl font-bold">{{ d.crop.costPerHa | number: '1.0-0' }}</div></div>
          <div class="card"><div class="text-slate-500">Harvested</div><div class="text-2xl font-bold">{{ d.crop.harvested | number: '1.0-1' }} <span class="text-base">{{ d.crop.unit }}</span></div><div class="text-xs text-slate-500">{{ d.crop.yieldPerHa | number: '1.0-2' }} per hectare, expected {{ d.crop.expectedYield | number: '1.0-2' }}</div></div>
          <div class="card"><div class="text-slate-500">Sold from this crop</div><div class="text-2xl font-bold">{{ d.crop.sold | number: '1.0-0' }}</div></div>
          <div class="card"><div class="text-slate-500">Margin so far</div><div class="text-2xl font-bold" [class.text-red-600]="d.crop.margin < 0">{{ d.crop.margin | number: '1.0-0' }}</div><div class="text-xs text-slate-500">harvest value less costs</div></div>
        </div>
        <div class="card"><h2 class="mb-2 font-bold">Budget against actual cost</h2>
          @for (c of costs(d.crop); track c[0]) {
            <div class="mb-2"><div class="flex justify-between text-sm"><span>{{ c[0] }}</span><span class="tabular-nums" [class.text-red-600]="c[1] > c[2] && c[2] > 0">{{ c[1] | number: '1.0-0' }} of {{ c[2] | number: '1.0-0' }}</span></div>
              <div class="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-2.5 rounded-full" [style.width.%]="c[2] > 0 ? min(100, c[1] * 100 / c[2]) : (c[1] > 0 ? 100 : 0)" [style.background]="c[1] > c[2] && c[2] > 0 ? '#ef4444' : '#16a34a'"></div></div></div>
          }
          <p class="mt-2 text-sm">Expected at the planned yield and price: <strong>{{ d.crop.expectedRevenue | number: '1.0-0' }}</strong>, a margin of <strong>{{ d.crop.forecastMargin | number: '1.0-0' }}</strong> on the budget.@if (d.crop.costPerUnit) { Cost so far per {{ d.crop.unit }} harvested: <strong>{{ d.crop.costPerUnit | number: '1.2-2' }}</strong>. }</p>
        </div>
      }

      @if (tab() === 'plan') {
        @if (can('AGR.CROP.EDIT')) {
          <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="addTask()">
            <label><span class="label">Due</span><input type="date" class="input" name="pdue" [(ngModel)]="plan.dueOn" required /></label>
            <label><span class="label">Work to do</span><select class="input !w-52" name="pkind" [(ngModel)]="plan.kindCode">@for (a of options()?.activities ?? []; track a.id) { <option [value]="a.id">{{ a.name }}</option> }</select></label>
            <label class="flex-1"><span class="label">Note (product, rate per hectare)</span><input class="input" name="pnote" [(ngModel)]="plan.note" /></label><button class="btn">Plan it</button></form>
        }
        <div class="card">@for (t of d.tasks; track t.id) { <div class="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1.5 text-sm dark:border-slate-800"><span class="w-28" [class.text-red-600]="!t.doneOn && t.dueOn < todayText">{{ t.dueOn }}</span><span class="mr-auto" [class.line-through]="t.doneOn" [class.text-slate-400]="t.doneOn">{{ t.kind }} {{ t.note }}</span>
            @if (t.doneOn) { <span class="text-slate-500">done {{ t.doneOn }}</span> } @else if (can('AGR.CROP.EDIT')) { <button class="btn-light !py-1" (click)="finish(t.id)">Mark done</button><button class="btn-icon !text-red-600" aria-label="Remove" (click)="dropTask(t.id)">×</button> }</div> }
          @empty { <p class="text-slate-400">Nothing planned. Plan the top dressing, spraying and harvest so nothing is forgotten, or start the next crop from this one to copy its plan.</p> }</div>
      }

      @if (tab() === 'work') {
        @if (can('AGR.CROP.EDIT')) {
          <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="addWork()">
            <label><span class="label">Date</span><input type="date" class="input" name="wdate" [(ngModel)]="work.date" required /></label>
            <label><span class="label">What was done</span><select class="input !w-52" name="wkind" [(ngModel)]="work.kindCode">@for (a of options()?.activities ?? []; track a.id) { <option [value]="a.id">{{ a.name }}</option> }</select></label>
            <label><span class="label">Cost is</span><select class="input !w-60" name="wcat" [(ngModel)]="work.category"><option value="INPUT">Seed, fertiliser or chemical from stock</option><option value="LABOUR">Labour paid</option><option value="OTHER">Other cost paid (fuel, hire)</option><option value="NOTE">Just a note, no cost</option></select></label>
            @if (work.category === 'INPUT') { <label><span class="label">Product</span><select class="input !w-52" name="wproduct" [(ngModel)]="work.productId">@for (p of options()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
              <label><span class="label">Quantity</span><input type="number" step="any" min="0" class="input !w-28" name="wqty" [(ngModel)]="work.quantity" /></label>
              <label><span class="label">Waiting days before harvest</span><input type="number" min="0" class="input !w-28" name="wwait" [(ngModel)]="work.waitDays" /></label> }
            @if (work.category === 'LABOUR' || work.category === 'OTHER') { <label><span class="label">Amount</span><input type="number" step="any" min="0" class="input !w-32" name="wamount" [(ngModel)]="work.amount" /></label>
              <label><span class="label">Paid from</span><select class="input !w-52" name="waccount" [(ngModel)]="work.accountId">@for (a of options()?.accounts ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label> }
            <label class="flex-1"><span class="label">Note</span><input class="input" name="wdesc" [(ngModel)]="work.description" /></label>
            <button class="btn">Add</button></form>
        }
        <div class="mb-2"><button class="btn-light" (click)="printSprays()">Print spray and chemical record</button></div>
        <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Date</th><th class="px-3">What</th><th class="px-3">Detail</th><th class="px-3 text-right">Cost</th></tr></thead>
          <tbody>@for (a of d.activities; track a.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ a.activityDate }}</td><td class="px-3">{{ a.kind }}</td>
            <td class="px-3">{{ a.product ? a.product + ' × ' + (a.quantity | number: '1.0-2') : '' }} {{ a.description }}@if (a.waitDays) { <span class="badge badge-amber">wait {{ a.waitDays }} days</span> }</td><td class="px-3 text-right tabular-nums">{{ a.amount ? (a.amount | number: '1.2-2') : '' }}</td></tr> }
            @empty { <tr><td colspan="4" class="px-3 py-8 text-center text-slate-400">Nothing recorded yet</td></tr> }</tbody></table></div>
      }

      @if (tab() === 'harvest') {
        @if (can('AGR.CROP.EDIT')) {
          <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="addHarvest()">
            <label><span class="label">Date</span><input type="date" class="input" name="hdate" [(ngModel)]="harvest.date" required /></label>
            <label><span class="label">Quantity ({{ d.crop.unit }})</span><input type="number" step="any" min="0" class="input !w-32" name="hqty" [(ngModel)]="harvest.quantity" required /></label>
            <label><span class="label">Grade</span><select class="input !w-36" name="hgrade" [(ngModel)]="harvest.gradeCode"><option [ngValue]="null">Not graded</option>@for (g of options()?.grades ?? []; track g.id) { <option [value]="g.id">{{ g.name }}</option> }</select></label>
            <label><span class="label">Value per {{ d.crop.unit }}</span><input type="number" step="any" min="0" class="input !w-32" name="hvalue" [(ngModel)]="harvest.unitValue" [placeholder]="'' + d.crop.expectedPrice" /></label>
            <label><span class="label">Into stock as</span><select class="input !w-52" name="hproduct" [(ngModel)]="harvest.productId"><option [ngValue]="null">Do not put in stock</option>@for (p of options()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
            <label class="flex-1"><span class="label">Note</span><input class="input" name="hnote" [(ngModel)]="harvest.notes" /></label>
            <button class="btn">Record harvest</button></form>
          <p class="mb-2 text-sm text-slate-500">A harvest put into stock is valued at the price you give (the market price on the day) and counted as the value of the crop. When you sell it from stock on an invoice, its cost is taken from stock in the usual way.</p>
        }
        @if (can('AGR.CROP.EDIT')) {
          <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="sell()"><strong class="mr-2 self-center">Sell from stock</strong>
            <label><span class="label">Date</span><input type="date" class="input !w-40" name="sdate" [(ngModel)]="sale.date" required /></label>
            <label><span class="label">Customer</span><select class="input !w-48" name="scust" [(ngModel)]="sale.customerId">@for (c of options()?.customers ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Product</span><select class="input !w-48" name="sprod" [(ngModel)]="sale.productId">@for (p of options()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
            <label><span class="label">Quantity</span><input type="number" step="any" min="0" class="input !w-28" name="sqty" [(ngModel)]="sale.quantity" required /></label>
            <label><span class="label">Price each</span><input type="number" step="any" min="0" class="input !w-28" name="sprice" [(ngModel)]="sale.price" required /></label>
            <button class="btn-light">Make the invoice</button></form>
        }
        <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Date</th><th class="px-3 text-right">Quantity</th><th class="px-3">Grade</th><th class="px-3 text-right">Value</th><th class="px-3">Stock</th></tr></thead>
          <tbody>@for (h of d.harvests; track h.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ h.harvestDate }}</td><td class="px-3 text-right tabular-nums">{{ h.quantity | number: '1.0-2' }}</td><td class="px-3">{{ h.grade }}</td><td class="px-3 text-right tabular-nums">{{ h.value | number: '1.2-2' }}</td><td class="px-3">{{ h.product }}</td></tr> }
            @empty { <tr><td colspan="5" class="px-3 py-8 text-center text-slate-400">Nothing harvested yet</td></tr> }</tbody></table></div>
      }
    }
  `,
})
export class CropPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  readonly data = signal<any>(null);
  readonly options = signal<FarmOptions | null>(null);
  readonly tab = signal<Tab>('overview');
  readonly tabs: [Tab, string][] = [['overview', 'Overview'], ['plan', 'Planned work'], ['work', 'Work and costs'], ['harvest', 'Harvests']];
  readonly labels = CROP_STATUS;
  readonly statusKeys = Object.keys(CROP_STATUS);
  readonly min = Math.min;
  private id = 0;
  work: any = this.blankWork();
  plan: any = { dueOn: today(), kindCode: 'TOP_DRESSING', note: '' };
  sale: any = { date: today(), customerId: null, productId: null, quantity: null, price: null };
  readonly todayText = today();
  harvest: any = this.blankHarvest();

  ngOnInit(): void {
    this.id = +this.route.snapshot.paramMap.get('id')!;
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<FarmOptions>('/api/farm/options')));
      const o = this.options()!;
      this.sale.customerId = o.customers[0]?.id ?? null;
      this.sale.productId = o.products.find(p => /grain|maize|soya|produce/i.test(p.name))?.id ?? o.products[0]?.id ?? null;
      this.work.productId = o.products[0]?.id ?? null;
      this.work.accountId = o.accounts[0]?.id ?? null;
      await this.load();
    });
  }

  can(permission: string): boolean {
    return this.session.can(permission);
  }

  costs(c: any): [string, number, number][] {
    return [['Seed, fertiliser and chemicals', c.spentInputs, c.budgetInputs], ['Labour', c.spentLabour, c.budgetLabour], ['Other', c.spentOther, c.budgetOther]];
  }

  private blankWork() {
    return { date: today(), kindCode: 'SPRAYING', category: 'INPUT', productId: null, quantity: null, amount: null, accountId: null, waitDays: 0, description: '' };
  }

  private blankHarvest() {
    return { date: today(), quantity: null, gradeCode: null, unitValue: null, productId: null, notes: '' };
  }

  private async load(): Promise<void> {
    this.data.set(await firstValueFrom(this.http.get<any>(`/api/farm/${this.id}`)));
  }

  private async change(work: () => Promise<unknown>, done = 'Saved'): Promise<boolean> {
    let ok = false;
    await this.run(async () => {
      await work();
      this.toast.success(done);
      await this.load();
      ok = true;
    });
    return ok;
  }

  stage(status: string): void {
    const c = this.data().crop;
    void this.change(() => firstValueFrom(this.http.put(`/api/farm/${this.id}`, { code: c.code, cropCode: c.cropCode, variety: c.variety, season: c.season, fieldId: c.fieldId, areaHa: c.areaHa, plantedOn: c.plantedOn,
      expectedHarvest: c.expectedHarvest, expectedYield: c.expectedYield, expectedPrice: c.expectedPrice, unit: c.unit, status, budgetInputs: c.budgetInputs, budgetLabour: c.budgetLabour, budgetOther: c.budgetOther, notes: c.notes })));
  }

  addTask(): void {
    void this.change(() => firstValueFrom(this.http.post(`/api/farm/${this.id}/tasks`, this.plan)), 'Planned').then(ok => { if (ok) this.plan = { ...this.plan, note: '' }; });
  }

  finish(id: number): void {
    void this.change(() => firstValueFrom(this.http.post(`/api/farm/tasks/${id}/done`, {})), 'Done');
  }

  dropTask(id: number): void {
    void this.change(() => firstValueFrom(this.http.delete(`/api/farm/tasks/${id}`)), 'Removed');
  }

  sell(): void {
    void this.change(() => firstValueFrom(this.http.post(`/api/farm/${this.id}/sell`, this.sale)), 'Draft invoice made: check and post it under Sales');
  }

  /** The chemical record an inspector or a buyer asks for: what was applied, when, how much, and the waiting period. */
  printSprays(): void {
    const d = this.data(), rows = d.activities.filter((a: any) => a.waitDays > 0 || a.kindCode === 'SPRAYING' || a.category === 'INPUT').reverse();
    const w = window.open('', '_blank');
    if (!w) { this.toast.error('Allow pop-ups for this site to print'); return; }
    const company = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '';
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Chemical record ${esc(d.crop.code)}</title><style>
      body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:24px;max-width:820px} h1{font-size:19px;margin:0 0 4px} table{width:100%;border-collapse:collapse;margin-top:12px}
      td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left} th{background:#eef7ee} @media print{body{margin:0} button{display:none}}</style></head><body>
      <button onclick="print()" style="float:right;padding:8px 14px">Print or save as PDF</button><h1>${esc(company)}</h1><h1>Chemical and input record</h1>
      <div>${esc(d.crop.code)} · ${esc(d.crop.crop)} ${esc(d.crop.variety ?? '')} · ${esc(d.crop.season)} · ${esc(d.crop.areaHa)} ha${d.crop.field ? ' · ' + esc(d.crop.field) : ''}</div>
      <table><tr><th>Date</th><th>Work</th><th>Product</th><th>Quantity</th><th>Waiting days</th><th>Safe to harvest from</th><th>Note</th></tr>
      ${rows.map((a: any) => `<tr><td>${esc(a.activityDate)}</td><td>${esc(a.kind)}</td><td>${esc(a.product ?? '')}</td><td>${a.product ? esc(Number(a.quantity).toFixed(2)) : ''}</td><td>${a.waitDays || ''}</td>
        <td>${a.waitDays ? esc(new Date(Date.parse(a.activityDate) + a.waitDays * 86400000).toLocaleDateString('en-CA')) : ''}</td><td>${esc(a.description ?? '')}</td></tr>`).join('')}</table>
      <p style="margin-top:36px">Recorded by: ______________________ &nbsp; Date: ______________</p></body></html>`);
    w.document.close();
  }

  addWork(): void {
    void this.change(() => firstValueFrom(this.http.post(`/api/farm/${this.id}/activities`, this.work)), 'Recorded').then(ok => { if (ok) this.work = { ...this.blankWork(), kindCode: this.work.kindCode, category: this.work.category, productId: this.work.productId, accountId: this.work.accountId }; });
  }

  addHarvest(): void {
    const send = (override: boolean) => firstValueFrom(this.http.post(`/api/farm/${this.id}/harvests`, { ...this.harvest, overrideWait: override }));
    void this.change(async () => {
      try {
        await send(false);
      } catch (e) {
        if (!message(e).includes('waiting period') || !confirm(message(e))) throw e;
        await send(true);
      }
    }, 'Harvest recorded').then(ok => { if (ok) this.harvest = this.blankHarvest(); });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
