import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { Options, STATUS } from './portfolio';
import { printQuote } from './print';
import { downloadExcel } from '../../shared/export';
import { readXlsx } from '../../shared/xlsx-read';

const today = () => new Date().toLocaleDateString('en-CA');

/** The items in a spreadsheet: columns found by their headings; a line with words but no quantity or price is a section heading. */
function boqRows(sheet: string[][]): unknown[] {
  const head = sheet.findIndex(r => r.some(c => /description/i.test(c)));
  if (head < 0) throw new Error('The first sheet needs a heading row with a Description column');
  const column = (pattern: RegExp) => sheet[head].findIndex(c => pattern.test(c ?? ''));
  const at = { section: column(/section/i), description: column(/description/i), unit: column(/^unit$/i), quantity: column(/quantity|qty/i), rate: column(/price|^rate/i), cost: column(/^(?!.*(kind|type|category)).*cost/i), kind: column(/kind|type|category/i) };
  if (at.quantity < 0 || at.rate < 0) throw new Error('The sheet needs Quantity and Your price columns');
  const number = (v: string | undefined, line: number) => {
    const n = Number((v ?? '').replace(/[,\s$]/g, '') || 0);
    if (!Number.isFinite(n) || n < 0) throw new Error(`Row ${line}: "${v}" is not a number`);
    return Math.round(n * 10000) / 10000;
  };
  const kinds: [RegExp, string][] = [[/^lab/i, 'LABOUR'], [/^(plant|equip)/i, 'PLANT'], [/^sub/i, 'SUBCONTRACT'], [/^oth/i, 'OTHER']];
  let section = '';
  const out: unknown[] = [];
  sheet.slice(head + 1).forEach((r, i) => {
    const description = (r[at.description] ?? '').trim();
    if (!description) return;
    if (!r[at.quantity] && !r[at.rate]) {
      section = description;
      return;
    }
    const line = head + i + 2;
    out.push({ section: (at.section >= 0 && r[at.section]) || section, description, unit: at.unit >= 0 ? r[at.unit] ?? '' : '', quantity: number(r[at.quantity], line), rate: number(r[at.rate], line),
      costRate: at.cost >= 0 ? number(r[at.cost], line) : 0, category: kinds.find(k => k[0].test(at.kind >= 0 ? r[at.kind] ?? '' : ''))?.[1] ?? 'MATERIAL' });
  });
  if (!out.length) throw new Error('No items found in the sheet');
  return out;
}
type Tab = 'overview' | 'boq' | 'programme' | 'materials' | 'subs' | 'claims' | 'diary' | 'files';

/** One construction job, from the tender to the last retention. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    @if (data(); as d) {
      <div class="page-head"><div class="mr-auto"><a routerLink="/construction" class="text-sm text-slate-500">← All projects</a><h1 class="text-2xl font-bold">{{ d.job.code }} · {{ d.job.name }}</h1>
        <p class="text-slate-500">{{ d.job.client }} · {{ d.job.type }}@if (d.job.site) { · {{ d.job.site }} }@if (d.job.manager) { · {{ d.job.manager }} }</p></div>
        <span class="badge" [class.badge-green]="d.job.status === 'ACTIVE'">{{ labels[d.job.status] }}</span>
        @if (can('CON.PROJECT.EDIT')) { <select class="input !w-44" name="stage" aria-label="Move to stage" [ngModel]="d.job.status" (ngModelChange)="stage($event)">@for (s of statusKeys; track s) { <option [value]="s">{{ labels[s] }}</option> }</select> }
      </div>
      <div class="mb-3 flex flex-wrap gap-2" role="tablist">@for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }</div>

      @if (tab() === 'overview') {
        <div class="mb-3 grid gap-3 sm:grid-cols-4">
          <div class="card"><div class="text-slate-500">Contract with variations</div><div class="text-2xl font-bold">{{ d.job.revisedContract | number: '1.0-0' }}</div></div>
          <div class="card"><div class="text-slate-500">Work done</div><div class="text-2xl font-bold">{{ d.job.progress }}%</div></div>
          <div class="card"><div class="text-slate-500">Spent (from the books)</div><div class="text-2xl font-bold" [class.text-red-600]="d.job.spent > d.job.budget && d.job.budget > 0">{{ d.job.spent | number: '1.0-0' }}</div></div>
          <div class="card"><div class="text-slate-500">Retention owed to you</div><div class="text-2xl font-bold">{{ d.job.retentionHeld | number: '1.0-0' }}</div></div>
        </div>
        <div class="card"><h2 class="mb-2 font-bold">Budget against actual cost</h2>
          @for (c of d.costs; track c.category) {
            <div class="mb-2"><div class="flex justify-between text-sm"><span>{{ c.category.charAt(0) + c.category.slice(1).toLowerCase() }}</span><span class="tabular-nums" [class.text-red-600]="c.actual > c.budget">{{ c.actual | number: '1.0-0' }} of {{ c.budget | number: '1.0-0' }}</span></div>
              <div class="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-2.5 rounded-full" [style.width.%]="bar(c)" [style.background]="c.actual > c.budget ? '#ef4444' : '#2563eb'"></div></div></div>
          }
          <p class="mt-2 text-sm">Expected margin at tender prices: <strong>{{ d.job.expectedMargin | number: '1.2-2' }}</strong>. Certified to date: <strong>{{ d.job.certified | number: '1.2-2' }}</strong>.</p>
        </div>
      }

      @if (tab() === 'boq') {
        <div class="mb-2 flex flex-wrap gap-2"><button class="btn-light" (click)="quote()">Print quotation</button>
          @if (can('CON.PROJECT.EDIT')) { <button class="btn-light" (click)="template()">Excel template</button>
            <label class="btn-light cursor-pointer">Import from Excel<input type="file" class="sr-only" accept=".xlsx" aria-label="Import from Excel" (change)="importBoq($event)" /></label> }</div>
        <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-2 py-2">Item</th><th class="px-2">Unit</th><th class="px-2 text-right">Qty</th><th class="px-2 text-right">Rate</th><th class="px-2 text-right">Amount</th><th class="px-2 text-right">Cost rate</th><th class="px-2">% done</th><th></th></tr></thead>
          <tbody>@for (b of d.boq; track b.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-2 py-1">{{ b.description }}<div class="text-xs text-slate-500">{{ b.section }} · {{ b.category.toLowerCase() }}</div></td><td class="px-2">{{ b.unit }}</td><td class="px-2 text-right">{{ b.quantity | number: '1.0-2' }}</td><td class="px-2 text-right">{{ b.rate | number: '1.2-2' }}</td><td class="px-2 text-right tabular-nums">{{ b.quantity * b.rate | number: '1.2-2' }}</td><td class="px-2 text-right">{{ b.costRate | number: '1.2-2' }}</td>
            <td class="px-2"><input type="number" min="0" max="100" class="input !w-20 !py-1" [attr.aria-label]="'Percent done: ' + b.description" [ngModel]="b.percentDone" (change)="progress(b.id, $any($event.target).value)" [disabled]="!can('CON.PROJECT.EDIT')" /></td>
            <td class="px-2">@if (can('CON.PROJECT.EDIT') && !d.claims.length) { <button class="btn-icon !text-red-600" aria-label="Remove item" (click)="removeItem(b.id)">×</button> }</td></tr> }</tbody></table></div>
        @if (can('CON.PROJECT.EDIT')) {
          <form class="card mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="addItem()">
            <label><span class="label">Section</span><input class="input !w-36" name="section" [(ngModel)]="item.section" placeholder="Foundations" /></label>
            <label class="flex-1"><span class="label">Description</span><input class="input" name="idesc" [(ngModel)]="item.description" required /></label>
            <label><span class="label">Unit</span><input class="input !w-20" name="unit" [(ngModel)]="item.unit" placeholder="m³" /></label>
            <label><span class="label">Quantity</span><input type="number" step="any" min="0" class="input !w-24" name="qty" [(ngModel)]="item.quantity" required /></label>
            <label><span class="label">Your price</span><input type="number" step="any" min="0" class="input !w-28" name="rate" [(ngModel)]="item.rate" required /></label>
            <label><span class="label">Your cost</span><input type="number" step="any" min="0" class="input !w-28" name="cost" [(ngModel)]="item.costRate" /></label>
            <label><span class="label">Kind of cost</span><select class="input !w-36" name="category" [(ngModel)]="item.category"><option value="MATERIAL">Materials</option><option value="LABOUR">Labour</option><option value="PLANT">Plant</option><option value="SUBCONTRACT">Subcontract</option><option value="OTHER">Other</option></select></label>
            <button class="btn">Add item</button></form>
        }
      }

      @if (tab() === 'programme') {
        <div class="card overflow-x-auto"><div class="min-w-[720px]">
          @for (t of d.tasks; track t.id) {
            <div class="flex items-center gap-2 border-b border-slate-100 py-1.5 dark:border-slate-800"><div class="w-60"><div class="font-medium">{{ t.name }} @if (t.critical && t.progress < 100) { <span class="badge badge-red" title="A day's delay here delays the whole job">critical</span> }</div><div class="text-xs text-slate-500">{{ t.startOn }} to {{ t.endOn }} {{ t.responsible }}</div>
                @if (t.after.length) { <div class="text-xs text-slate-400">after {{ names(t.after) }}</div> }</div>
              <div class="relative h-6 flex-1 rounded bg-slate-50 dark:bg-slate-800/40"><div class="absolute h-6 overflow-hidden rounded" [style.left.%]="left(t)" [style.width.%]="width(t)" [style.background]="late(t) ? '#fecaca' : '#c7d2fe'"><div class="h-6" [style.width.%]="t.progress" [style.background]="late(t) ? '#ef4444' : '#4f46e5'"></div></div>
                <div class="absolute top-0 h-6 w-px bg-amber-500" [style.left.%]="todayAt()" title="Today"></div></div>
              <input type="number" min="0" max="100" class="input !w-20 !py-1" [attr.aria-label]="'Progress: ' + t.name" [ngModel]="t.progress" (change)="taskProgress(t, $any($event.target).value)" [disabled]="!can('CON.PROJECT.EDIT')" />
              @if (can('CON.PROJECT.EDIT')) { <button class="btn-light !py-1" [attr.aria-label]="'Change ' + t.name" (click)="editTask(t)">Change</button> }</div>
          } @empty { <p class="py-6 text-center text-slate-400">No activities yet. Add the stages of the work.</p> }
        </div></div>
        @if (can('CON.PROJECT.EDIT')) {
          <form class="card mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="addTask()"><label class="flex-1"><span class="label">Activity</span><input class="input" name="tname" [(ngModel)]="task.name" required placeholder="Roofing" /></label>
            <label><span class="label">From</span><input type="date" class="input" name="tfrom" [(ngModel)]="task.startOn" required /></label><label><span class="label">To</span><input type="date" class="input" name="tto" [(ngModel)]="task.endOn" required /></label>
            <label><span class="label">Who</span><input class="input !w-40" name="twho" [(ngModel)]="task.responsible" /></label><button class="btn">{{ task.id ? 'Save activity' : 'Add activity' }}</button>
            @if (task.id) { <button type="button" class="btn-light" (click)="clearTask()">Cancel</button> }
            @if (d.tasks.length) { <fieldset class="w-full"><legend class="label">Starts after these are finished (dates move by themselves)</legend><div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              @for (o of d.tasks; track o.id) { @if (o.id !== task.id) { <label class="flex items-center gap-1.5"><input type="checkbox" [checked]="task.after.includes(o.id)" (change)="follow(o.id, $any($event.target).checked)" /> {{ o.name }}</label> } }</div></fieldset> }</form>
        }
      }

      @if (tab() === 'materials') {
        @if (can('CON.SITE.CREATE')) {
          <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="issue()">
            <label><span class="label">Sending</span><select class="input !w-36" name="ikind" [(ngModel)]="send.kind"><option value="MATERIAL">Materials</option><option value="PLANT">Plant or vehicle</option></select></label>
            @if (send.kind === 'MATERIAL') { <label><span class="label">From stock</span><select class="input !w-56" name="product" [(ngModel)]="send.productId">@for (p of options()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label> }
            <label class="flex-1"><span class="label">{{ send.kind === 'PLANT' ? 'What (excavator, mixer)' : 'Note' }}</span><input class="input" name="idescr" [(ngModel)]="send.description" /></label>
            <label><span class="label">{{ send.kind === 'PLANT' ? 'Hours or days' : 'Quantity' }}</span><input type="number" step="any" min="0" class="input !w-24" name="iqty" [(ngModel)]="send.quantity" required /></label>
            @if (send.kind === 'PLANT') { <label><span class="label">Rate</span><input type="number" step="any" min="0" class="input !w-28" name="irate" [(ngModel)]="send.rate" /></label> }
            <label><span class="label">Date</span><input type="date" class="input" name="idate" [(ngModel)]="send.date" required /></label>
            <button class="btn">Charge to the job</button></form>
          <p class="mb-2 text-sm text-slate-500">Materials bought straight for this site go on the supplier's bill: choose <b>{{ d.job.code }}</b> as the cost centre on the line.</p>
        }
        <div class="card">@for (i of d.issues; track i.id) { <div class="flex flex-wrap gap-2 border-t border-slate-100 py-1.5 text-sm dark:border-slate-800"><span class="w-24">{{ i.issuedOn }}</span><span class="w-20">{{ i.kind.toLowerCase() }}</span><span class="mr-auto">{{ i.description }} × {{ i.quantity | number: '1.0-2' }}</span><span class="tabular-nums">{{ i.amount | number: '1.2-2' }}</span></div> } @empty { <p class="text-slate-400">Nothing sent to site yet.</p> }</div>
      }

      @if (tab() === 'subs') {
        @for (s of d.subs; track s.id) {
          <div class="card mb-2"><div class="flex flex-wrap gap-2"><div class="mr-auto"><strong>{{ s.supplier }}</strong> · {{ s.scope }}<div class="text-sm text-slate-500">Agreed {{ s.amount | number: '1.2-2' }} · certified {{ s.claimed | number: '1.2-2' }} · retention held {{ s.retentionHeld | number: '1.2-2' }}</div></div>
            @if (can('CON.CLAIM.CREATE')) { <input type="number" step="any" min="0" class="input !w-28" [attr.aria-label]="'Amount for ' + s.supplier" [name]="'amt' + s.id" [attr.name]="'amt' + s.id" [(ngModel)]="amount[s.id]" />
              <button class="btn-light" [disabled]="!amount[s.id]" (click)="certify(s.id, 'certify')">Certify work</button> <button class="btn-light" [disabled]="!amount[s.id] || !s.retentionHeld" (click)="certify(s.id, 'release')">Release retention</button> }</div></div>
        } @empty { <p class="card mb-2 text-slate-400">No subcontractors on this job.</p> }
        @if (can('CON.PROJECT.EDIT')) {
          <form class="card flex flex-wrap items-end gap-2" (ngSubmit)="addSub()"><label><span class="label">Subcontractor (from suppliers)</span><select class="input !w-56" name="subwho" [(ngModel)]="sub.supplierId">@for (x of options()?.suppliers ?? []; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
            <label class="flex-1"><span class="label">What they will do</span><input class="input" name="scope" [(ngModel)]="sub.scope" required /></label><label><span class="label">Agreed price</span><input type="number" step="any" min="0" class="input !w-32" name="subamount" [(ngModel)]="sub.amount" required /></label>
            <label><span class="label">Retention %</span><input type="number" step="any" min="0" max="50" class="input !w-24" name="subret" [(ngModel)]="sub.retentionPct" /></label><button class="btn">Add</button></form>
        }
      }

      @if (tab() === 'claims') {
        <div class="card mb-3"><h2 class="mb-1 font-bold">Variations</h2>
          @for (v of d.variations; track v.id) { <div class="flex flex-wrap gap-2 border-t border-slate-100 py-1.5 dark:border-slate-800"><span class="w-10">V{{ v.number }}</span><span class="mr-auto">{{ v.description }}@if (v.days) { <span class="text-slate-500"> (+{{ v.days }} days)</span> }</span><span class="tabular-nums">{{ v.amount | number: '1.2-2' }}</span>
            @if (v.status === 'PROPOSED' && can('CON.CLAIM.CREATE')) { <button class="btn-light !py-1" (click)="decide(v.id, 'approve')">Approve</button><button class="btn-light !py-1 !text-red-600" (click)="decide(v.id, 'reject')">Reject</button> } @else { <span class="badge" [class.badge-green]="v.status === 'APPROVED'">{{ v.status.toLowerCase() }}</span> }</div> }
          @if (can('CON.PROJECT.EDIT')) { <form class="mt-2 flex flex-wrap items-end gap-2" (ngSubmit)="addVariation()"><label class="flex-1"><span class="label">Extra or changed work</span><input class="input" name="vdesc" [(ngModel)]="variation.description" required /></label>
            <label><span class="label">Price</span><input type="number" step="any" class="input !w-28" name="vamt" [(ngModel)]="variation.amount" required /></label><label><span class="label">Cost</span><input type="number" step="any" min="0" class="input !w-28" name="vcost" [(ngModel)]="variation.cost" /></label>
            <label><span class="label">Extra days</span><input type="number" class="input !w-24" name="vdays" [(ngModel)]="variation.days" /></label><button class="btn-light">Add variation</button></form> }
        </div>
        <div class="card"><h2 class="mb-1 font-bold">Progress claims and retention</h2>
          @for (k of d.claims; track k.id) { <div class="flex flex-wrap gap-2 border-t border-slate-100 py-1.5 dark:border-slate-800"><span class="w-24">{{ k.claimDate }}</span><span class="mr-auto">{{ k.kind === 'RETENTION' ? 'Retention release' : 'Progress claim ' + k.number }} · {{ k.invoiceId ? (k.invoice ?? 'draft invoice') : 'brought forward' }}</span><span class="tabular-nums">{{ k.thisClaim | number: '1.2-2' }}</span>@if (k.retention) { <span class="text-slate-500">retention {{ k.retention | number: '1.2-2' }}</span> }</div> }
          @if (can('CON.CLAIM.CREATE') && !d.claims.length) {
            <details class="mt-2"><summary class="cursor-pointer text-sm underline">This job was already running: enter what was claimed before</summary>
              <div class="mt-2 flex flex-wrap items-end gap-2"><label><span class="label">Claimed before</span><input type="number" step="any" min="0" class="input !w-32" name="bfamount" [(ngModel)]="forward.amount" /></label>
                <label><span class="label">Retention still held</span><input type="number" step="any" min="0" class="input !w-32" name="bfret" [(ngModel)]="forward.retention" /></label><button class="btn-light" [disabled]="!forward.amount" (click)="bringForward()">Save</button></div>
              <p class="text-xs text-slate-500">Nothing is posted. The amounts owed to you belong in your opening balances.</p></details>
          }
          @if (can('CON.CLAIM.CREATE')) {
            <div class="mt-2 flex flex-wrap items-end gap-2"><label><span class="label">Date</span><input type="date" class="input" name="cdate" [(ngModel)]="claimDate" /></label>
              <label><span class="label">VAT</span><select class="input !w-40" name="ctax" [(ngModel)]="claimTax"><option [ngValue]="null">No tax</option>@for (t of options()?.taxes ?? []; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
              <button class="btn" (click)="makeClaim()">Claim for work done</button>
              @if (d.job.retentionHeld > 0) { <label><span class="label">Retention to release</span><input type="number" step="any" min="0" class="input !w-32" name="release" [(ngModel)]="releaseAmount" /></label><button class="btn-light" [disabled]="!releaseAmount" (click)="release()">Release retention</button> }</div>
            <p class="text-xs text-slate-500">The claim is the work done on the bill of quantities plus approved variations, less what was claimed before. It makes a draft invoice for you to check and post.</p>
          }
        </div>
      }

      @if (tab() === 'diary') {
        @if (can('CON.SITE.CREATE')) {
          <form class="card mb-3 grid gap-2 sm:grid-cols-4" (ngSubmit)="addDiary()"><label><span class="label">Date</span><input type="date" class="input" name="ddate" [(ngModel)]="diary.entryDate" required /></label>
            <label><span class="label">Weather</span><input class="input" name="weather" [(ngModel)]="diary.weather" /></label><label><span class="label">People on site</span><input type="number" min="0" class="input" name="people" [(ngModel)]="diary.workers" /></label><label><span class="label">Visitors</span><input class="input" name="visitors" [(ngModel)]="diary.visitors" /></label>
            <label class="sm:col-span-4"><span class="label">Work done</span><input class="input" name="done" [(ngModel)]="diary.workDone" required /></label>
            <label class="sm:col-span-2"><span class="label">Delays or problems</span><input class="input" name="delays" [(ngModel)]="diary.delays" /></label><label class="sm:col-span-2"><span class="label">Safety: incidents or checks</span><input class="input" name="safety" [(ngModel)]="diary.safety" /></label>
            <button class="btn sm:col-span-4">Add to the diary</button></form>
        }
        @for (e of d.diary; track e.id) { <div class="card mb-2"><div class="flex flex-wrap gap-2"><strong class="mr-auto">{{ e.entryDate }}</strong><span class="text-slate-500">{{ e.weather }} @if (e.workers !== null) { · {{ e.workers }} on site } · {{ e.writtenBy }}</span></div><p>{{ e.workDone }}</p>
          @if (e.delays) { <p class="text-sm text-amber-700">Delay: {{ e.delays }}</p> } @if (e.safety) { <p class="text-sm text-red-700">Safety: {{ e.safety }}</p> } @if (e.visitors) { <p class="text-sm text-slate-500">Visitors: {{ e.visitors }}</p> }</div> }
      }

      @if (tab() === 'files') {
        <div class="card space-y-2">@for (f of d.files; track f.id) { <div class="flex items-center gap-2 border-t border-slate-100 py-1 dark:border-slate-800"><span class="w-24">{{ f.kind.toLowerCase() }}</span><span class="mr-auto">{{ f.fileName }} <span class="text-slate-500">{{ f.note }}</span></span><button class="btn-light !py-1" (click)="download(f)">Open</button></div> } @empty { <p class="text-slate-400">No drawings, contracts or photos yet.</p> }
          @if (can('CON.SITE.CREATE')) { <div class="flex flex-wrap items-end gap-2"><label><span class="label">What is it?</span><select class="input !w-40" name="fkind" [(ngModel)]="fileKind"><option value="DRAWING">Drawing</option><option value="CONTRACT">Contract</option><option value="PERMIT">Permit</option><option value="PHOTO">Photo</option><option value="OTHER">Other</option></select></label>
            <label class="flex-1"><span class="label">Note</span><input class="input" name="fnote" [(ngModel)]="fileNote" /></label><label class="btn-light cursor-pointer">Add file or photo<input type="file" class="sr-only" accept="image/*,.pdf,.doc,.docx,.xlsx" aria-label="Add file or photo" (change)="upload($event)" /></label></div> }
        </div>
      }
    }
  `,
})
export class ProjectPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(Session);
  readonly data = signal<any>(null);
  readonly options = signal<Options | null>(null);
  readonly tab = signal<Tab>('overview');
  readonly tabs: [Tab, string][] = [['overview', 'Overview'], ['boq', 'Bill of quantities'], ['programme', 'Programme'], ['materials', 'Materials and plant'], ['subs', 'Subcontractors'], ['claims', 'Variations and claims'], ['diary', 'Site diary'], ['files', 'Drawings and files']];
  readonly labels = STATUS;
  readonly statusKeys = Object.keys(STATUS);
  private id = 0;
  item: any = this.blankItem();
  task: any = { name: '', startOn: today(), endOn: today(), responsible: '', after: [] };
  send: any = { kind: 'MATERIAL', date: today(), productId: null, description: '', quantity: null, rate: null };
  sub: any = { supplierId: null, scope: '', amount: null, retentionPct: 5 };
  variation: any = { description: '', amount: null, cost: null, days: 0 };
  diary: any = this.blankDiary();
  amount: Record<number, number | null> = {};
  claimDate = today();
  claimTax: number | null = null;
  releaseAmount: number | null = null;
  forward: { amount: number | null; retention: number | null } = { amount: null, retention: null };
  fileKind = 'DRAWING';
  fileNote = '';

  ngOnInit(): void {
    this.id = +this.route.snapshot.paramMap.get('id')!;
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/construction/options')));
      await this.load();
    });
  }

  can(permission: string): boolean {
    return this.session.can(permission);
  }

  private blankItem() {
    return { section: '', description: '', unit: '', quantity: null, rate: null, costRate: null, category: 'MATERIAL' };
  }

  private blankDiary() {
    return { entryDate: today(), weather: '', workers: null, workDone: '', delays: '', safety: '', visitors: '' };
  }

  private async load(): Promise<void> {
    this.data.set(await firstValueFrom(this.http.get<any>(`/api/construction/${this.id}`)));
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

  private post(path: string, body: unknown = {}) {
    return firstValueFrom(this.http.post<any>(`/api/construction/${this.id}${path}`, body));
  }

  stage(status: string): void {
    const j = this.data().job;
    void this.change(() => firstValueFrom(this.http.put(`/api/construction/${this.id}`, { code: j.code, name: j.name, clientId: j.clientId, typeCode: j.typeCode, site: j.site, manager: j.manager, status, startDate: j.startDate, endDate: j.endDate, contractValue: j.contractValue, retentionPct: j.retentionPct })));
  }

  bar(c: { budget: number; actual: number }): number {
    return c.budget > 0 ? Math.min(100, (c.actual * 100) / c.budget) : c.actual > 0 ? 100 : 0;
  }

  quote(): void {
    const company = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '';
    void this.run(async () => printQuote(this.data(), company));
  }

  template(): void {
    downloadExcel('bill-of-quantities', [{ style: 'head', cells: ['Section', 'Description', 'Unit', 'Quantity', 'Your price', 'Your cost', 'Kind of cost'] },
      { cells: ['Foundations', 'Excavate and pour footings', 'm3', 90, 160, 105, 'Plant'] }, { cells: ['Superstructure', 'Brickwork to walls', 'm2', 1100, 24, 15, 'Materials'] }], [18, 40, 8, 10, 12, 12, 14]);
  }

  importBoq(e: Event): void {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    let count = 0;
    void this.change(async () => {
      const rows = boqRows(await readXlsx(file));
      count = rows.length;
      await this.post('/boq/import', { rows });
    }, 'Imported').then(ok => { if (ok) this.toast.success(`${count} items added`); });
  }

  addItem(): void {
    void this.change(() => this.post('/boq', this.item), 'Added').then(ok => { if (ok) this.item = { ...this.blankItem(), section: this.item.section, category: this.item.category }; });
  }

  removeItem(id: number): void {
    void this.change(() => firstValueFrom(this.http.delete(`/api/construction/${this.id}/boq/${id}`)), 'Removed');
  }

  progress(item: number, percent: string): void {
    void this.change(() => firstValueFrom(this.http.post(`/api/construction/${this.id}/boq/${item}/progress`, {}, { params: { percent } })), 'Progress saved');
  }

  private span(): [number, number] {
    const tasks = this.data().tasks as { startOn: string; endOn: string }[];
    const from = Math.min(...tasks.map(t => Date.parse(t.startOn)), Date.now()), to = Math.max(...tasks.map(t => Date.parse(t.endOn) + 86400000), Date.now());
    return [from, Math.max(to - from, 86400000)];
  }

  left(t: { startOn: string }): number {
    const [from, len] = this.span();
    return ((Date.parse(t.startOn) - from) * 100) / len;
  }

  width(t: { startOn: string; endOn: string }): number {
    const [, len] = this.span();
    return ((Date.parse(t.endOn) + 86400000 - Date.parse(t.startOn)) * 100) / len;
  }

  todayAt(): number {
    const [from, len] = this.span();
    return ((Date.now() - from) * 100) / len;
  }

  late(t: { endOn: string; progress: number }): boolean {
    return t.progress < 100 && Date.parse(t.endOn) + 86400000 < Date.now();
  }

  addTask(): void {
    const t = this.task;
    void this.change(() => (t.id ? firstValueFrom(this.http.put(`/api/construction/${this.id}/tasks/${t.id}`, t)) : this.post('/tasks', t)), t.id ? 'Saved' : 'Added')
      .then(ok => { if (ok) this.clearTask(t.endOn); });
  }

  editTask(t: any): void {
    this.task = { ...t, after: [...t.after] };
  }

  clearTask(from = today()): void {
    this.task = { name: '', startOn: from, endOn: from, responsible: '', after: [] };
  }

  follow(id: number, on: boolean): void {
    this.task.after = on ? [...this.task.after, id] : this.task.after.filter((x: number) => x !== id);
  }

  names(ids: number[]): string {
    return this.data().tasks.filter((t: any) => ids.includes(t.id)).map((t: any) => t.name).join(', ');
  }

  taskProgress(t: any, progress: string): void {
    void this.change(() => firstValueFrom(this.http.put(`/api/construction/${this.id}/tasks/${t.id}`, { ...t, progress: +progress })), 'Progress saved');
  }

  issue(): void {
    void this.change(() => this.post('/issues', this.send), 'Charged to the job').then(ok => { if (ok) this.send = { ...this.send, productId: null, description: '', quantity: null, rate: null }; });
  }

  addSub(): void {
    void this.change(() => this.post('/subcontracts', this.sub), 'Added').then(ok => { if (ok) this.sub = { supplierId: null, scope: '', amount: null, retentionPct: 5 }; });
  }

  certify(id: number, what: 'certify' | 'release'): void {
    void this.change(() => this.post(`/subcontracts/${id}/${what}`, { amount: this.amount[id], date: today() }), 'Draft supplier bill made: check and post it').then(ok => { if (ok) this.amount[id] = null; });
  }

  addVariation(): void {
    void this.change(() => this.post('/variations', this.variation), 'Added').then(ok => { if (ok) this.variation = { description: '', amount: null, cost: null, days: 0 }; });
  }

  decide(id: number, what: 'approve' | 'reject'): void {
    void this.change(() => this.post(`/variations/${id}/${what}`), what === 'approve' ? 'Approved' : 'Rejected');
  }

  makeClaim(): void {
    void this.change(() => this.post('/claims', { date: this.claimDate, taxCodeId: this.claimTax }), 'Draft invoice made: check and post it under Sales');
  }

  bringForward(): void {
    void this.change(() => this.post('/claims/opening', { ...this.forward, date: today() }), 'Saved');
  }

  release(): void {
    void this.change(() => this.post('/retention/release', { amount: this.releaseAmount, date: today() }), 'Draft invoice made').then(ok => { if (ok) this.releaseAmount = null; });
  }

  addDiary(): void {
    void this.change(() => this.post('/diary', this.diary), 'Added').then(ok => { if (ok) this.diary = this.blankDiary(); });
  }

  upload(e: Event): void {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const data = new FormData();
    data.set('file', file);
    data.set('kind', this.fileKind);
    data.set('note', this.fileNote);
    void this.change(() => this.post('/files', data), 'Saved').then(ok => { if (ok) this.fileNote = ''; });
  }

  download(f: { id: number; fileName: string }): void {
    void this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/construction/files/${f.id}/download`, { responseType: 'blob' }));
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
