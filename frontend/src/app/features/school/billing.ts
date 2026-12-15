import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Bill { studentId: number; admissionNumber: string; student: string; className: string | null; guardian: string; currency: string; gross: number; discountPercent: number; net: number; lines: { name: string; amount: number }[] }
interface Preview { bills: Bill[]; totals: { currency: string; amount: number }[]; noFees: { studentId: number; student: string; className: string }[]; families: number }
interface Choice { id: number | string; name: string }

/** Bill a term: see exactly who will be billed and how much, with discounts, then raise one invoice for each family. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="receipt" title="Bill a term" subtitle="One sales invoice for each family, with a line for every fee of every child. A student is billed once for a term" />
      @if (!session.me()?.branchId) { <div class="error">Select a branch at the top to bill.</div> }
      <section class="section">
        <div class="mb-3 flex flex-wrap items-end gap-3">
          <label><span class="label">Term</span><select class="input" name="termId" [(ngModel)]="termId" (ngModelChange)="load()"><option [ngValue]="null">Choose a term</option>@for (t of terms(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
          <label><span class="label">Class (empty = the whole school)</span><select class="input" name="classId" [(ngModel)]="classId" (ngModelChange)="load()"><option [ngValue]="null">Whole school</option>@for (c of classes(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
          <label class="mr-auto flex items-center gap-2"><input type="checkbox" name="post" [(ngModel)]="post" /> Post the invoices now</label>
          @if (canBill) { <button class="btn" [disabled]="busy() || !p()?.bills?.length || !session.me()?.branchId" (click)="bill()">Bill {{ p()?.bills?.length ?? 0 }} students</button> }
        </div>
        @if (p(); as v) {
          @if (v.totals.length) { <p class="mb-2">This will bill <b>{{ v.families }}</b> families: @for (t of v.totals; track t.currency) { <b class="mr-3">{{ t.currency }} {{ t.amount | number: '1.2-2' }}</b> }</p> }
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Admission</th><th class="p-2">Student</th><th class="p-2">Class</th><th class="p-2">Parent or guardian</th><th class="p-2">Fees</th><th class="p-2 text-right">Fees</th><th class="p-2 text-right">Discount</th><th class="p-2 text-right">To pay</th></tr></thead>
              <tbody>
                @for (b of v.bills; track $index) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ b.admissionNumber }}</td><td class="p-2 font-medium">{{ b.student }}</td><td class="p-2">{{ b.className }}</td><td class="p-2">{{ b.guardian }}</td>
                    <td class="p-2 text-xs text-slate-500">@for (l of b.lines; track $index) { {{ l.name }} {{ l.amount | number: '1.0-2' }}; }</td>
                    <td class="p-2 text-right">{{ b.currency }} {{ b.gross | number: '1.2-2' }}</td><td class="p-2 text-right">{{ b.discountPercent ? b.discountPercent + '%' : '' }}</td><td class="p-2 text-right font-semibold">{{ b.net | number: '1.2-2' }}</td></tr>
                } @empty { <tr><td colspan="8" class="p-3 text-slate-500">Nobody is left to bill for this term.</td></tr> }
              </tbody>
            </table>
          </div>
          @if (v.noFees.length) {
            <div class="mt-3 rounded-lg bg-amber-50 p-3 text-amber-800">No fee applies to {{ v.noFees.length }} student(s), so they are not billed: @for (n of v.noFees; track n.studentId) { <b class="mr-2">{{ n.student }} ({{ n.className }})</b> }. Check the Fee Structure: a fee may be missing for their grade.</div>
          }
        }
      </section>
    </div>
  `,
})
export class SchoolBilling implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly canBill = this.session.can('SCH.BILLING.CREATE');
  readonly terms = signal<Choice[]>([]);
  readonly classes = signal<Choice[]>([]);
  readonly p = signal<Preview | null>(null);
  readonly busy = signal(false);
  termId: number | string | null = null;
  classId: number | string | null = null;
  post = true;

  async ngOnInit(): Promise<void> {
    try {
      const o = await firstValueFrom(this.http.get<{ terms: Choice[]; classes: Choice[] }>('/api/school/options'));
      this.terms.set(o.terms);
      this.classes.set(o.classes);
      if (o.terms.length) {
        this.termId = o.terms[0].id;
        await this.load();
      }
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    this.p.set(null);
    if (!this.termId) return;
    try {
      const params: Record<string, string> = { termId: String(this.termId) };
      if (this.classId) params['classId'] = String(this.classId);
      this.p.set(await firstValueFrom(this.http.get<Preview>('/api/school/billing/preview', { params })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async bill(): Promise<void> {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ students: number; invoices: number; posted: number }>('/api/school/billing', { termId: this.termId, classId: this.classId, post: this.post }));
      this.toast.success(`${r.students} students billed on ${r.invoices} invoices, ${r.posted} posted`);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
