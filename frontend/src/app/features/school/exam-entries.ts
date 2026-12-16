import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Choice { id: number | string; name: string }
interface Entry { id: number; studentId: number; admissionNumber: string; student: string; className: string | null; idNumber: string | null; guardian: string | null; candidateNumber: string | null; fee: number; late: boolean; status: string; invoice: string | null; owing: number | null; subjects: { code: string; name: string }[]; subjectCount: number }
interface Data { session: { id: number; name: string; boardName: string; levelName: string; currencyCode: string; entryDeadline: string | null; status: string; centreNumber: string | null }; entries: Entry[]; totals: { entries: number; subjects: number; fees: number; billed: number; unbilled: number; collected: number; owing: number } }
interface Pupil { id: number; admissionNumber: string; fullName: string; className: string | null; status: string }

/** Examination entries (ZIMSEC and others): who is sitting, which subjects, the board's candidate number and the fee, billed to the parents and held for the board. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="book" title="Examination entries" subtitle="Enter candidates for ZIMSEC and other boards, record their subjects and candidate numbers, and bill the fees" />
      <section class="section">
        <div class="flex flex-wrap items-end gap-3 print:hidden">
          <label><span class="label">Examination session</span><select class="input" name="session" [(ngModel)]="sessionId" (ngModelChange)="load()"><option [ngValue]="null">Choose a session</option>@for (s of sessions(); track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }</select></label>
          @if (d() && canCreate && d()!.session.status === 'OPEN') { <button class="btn" (click)="openEnter()"><app-icon name="plus" /> Enter students</button> }
          @if (d() && canBill && d()!.totals.unbilled > 0) {
            <label class="flex items-center gap-2"><input type="checkbox" name="post" [(ngModel)]="post" /> Post the invoices</label><button class="btn" (click)="bill()">Bill {{ d()!.totals.unbilled | number: '1.2-2' }}</button>
          }
          @if (d()) { <button class="btn-light ml-auto" (click)="print()"><app-icon name="print" /> Print the candidate list</button><button class="btn-light" (click)="csv()"><app-icon name="download" /> CSV</button> }
        </div>
        @if (d(); as v) {
          <p class="mt-3 text-sm text-slate-600 dark:text-slate-300">{{ v.session.boardName }} · {{ v.session.levelName }}@if (v.session.centreNumber) { · centre {{ v.session.centreNumber }} }@if (v.session.entryDeadline) { · entries close {{ v.session.entryDeadline }} } · {{ v.session.status.toLowerCase() }}</p>
          <div class="my-3 grid grid-cols-2 gap-3 md:grid-cols-6">
            <div class="card"><div class="text-xl font-bold">{{ v.totals.entries }}</div><div class="text-slate-500">Candidates</div></div>
            <div class="card"><div class="text-xl font-bold">{{ v.totals.subjects }}</div><div class="text-slate-500">Subject entries</div></div>
            <div class="card"><div class="text-xl font-bold">{{ v.totals.fees | number: '1.2-2' }}</div><div class="text-slate-500">Fees ({{ v.session.currencyCode }})</div></div>
            <div class="card"><div class="text-xl font-bold" [class.text-amber-600]="v.totals.unbilled > 0">{{ v.totals.unbilled | number: '1.2-2' }}</div><div class="text-slate-500">Not yet billed</div></div>
            <div class="card"><div class="text-xl font-bold text-emerald-600">{{ v.totals.collected | number: '1.2-2' }}</div><div class="text-slate-500">Collected: to pay over to the board</div></div>
            <div class="card"><div class="text-xl font-bold" [class.text-red-600]="v.totals.owing > 0">{{ v.totals.owing | number: '1.2-2' }}</div><div class="text-slate-500">Parents still owe</div></div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Admission</th><th class="p-2">Candidate</th><th class="p-2">Class</th><th class="p-2">ID number</th><th class="p-2">Candidate number</th><th class="p-2">Subjects</th><th class="p-2 text-right">Fee</th><th class="p-2">Invoice</th><th class="p-2 print:hidden"></th></tr></thead>
              <tbody>
                @for (e of v.entries; track e.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800" [class.opacity-50]="e.status === 'WITHDRAWN'">
                    <td class="p-2">{{ e.admissionNumber }}</td><td class="p-2 font-medium">{{ e.student }}@if (e.status === 'WITHDRAWN') { <span class="badge ml-1">withdrawn</span> }</td><td class="p-2">{{ e.className }}</td><td class="p-2">{{ e.idNumber }}</td>
                    <td class="p-2"><input class="input !w-36 print:border-0" [name]="'cn' + e.id" [attr.name]="'cn' + e.id" [(ngModel)]="e.candidateNumber" (change)="saveNumber(e)" [disabled]="!canEdit" maxlength="30" /></td>
                    <td class="p-2 text-xs">{{ names(e) }}</td><td class="p-2 text-right">{{ e.fee | number: '1.2-2' }}@if (e.late) { <span class="block text-xs text-amber-600">late</span> }</td>
                    <td class="p-2 text-xs">{{ e.invoice ?? 'not billed' }}@if (e.owing) { <span class="block text-red-600">owing {{ e.owing | number: '1.2-2' }}</span> }</td>
                    <td class="p-2 text-right print:hidden">@if (canEdit && !e.invoice && e.status === 'ENTERED') { <button class="btn-light" (click)="editSubjects(e)">Subjects</button> <button class="btn-light" (click)="withdraw(e)">Withdraw</button> }</td>
                  </tr>
                } @empty { <tr><td colspan="9" class="p-3 text-slate-500">Nobody has been entered yet.</td></tr> }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>

    @if (entering()) {
      <div class="modal-backdrop">
        <form class="modal max-w-4xl" (ngSubmit)="enter()" role="dialog" aria-modal="true">
          <div class="modal-head"><span class="modal-icon"><app-icon name="book" /></span><div class="mr-auto"><h2 class="text-lg font-bold">{{ editingEntry ? 'Subjects of ' + editingEntry.student : 'Enter students' }}</h2></div>
            <button type="button" class="modal-close" (click)="entering.set(false)" aria-label="Close"><app-icon name="x" /></button></div>
          <div class="grid gap-4 overflow-y-auto p-6 md:grid-cols-2">
            @if (!editingEntry) {
              <div>
                <label><span class="label">Class</span><select class="input" name="classId" [(ngModel)]="classId" (ngModelChange)="loadPupils()"><option [ngValue]="null">Choose a class</option>@for (c of classes(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
                <div class="mt-2 max-h-72 overflow-y-auto">
                  @if (pupils().length) { <label class="flex items-center gap-2 border-b border-slate-200 py-1 font-medium"><input type="checkbox" name="all" [checked]="chosen.size === pupils().length" (change)="all($any($event.target).checked)" /> Everyone in the class</label> }
                  @for (p of pupils(); track p.id) { <label class="flex items-center gap-2 py-0.5"><input type="checkbox" [name]="'p' + p.id" [attr.name]="'p' + p.id" [checked]="chosen.has(p.id)" (change)="toggle(p.id)" /> {{ p.admissionNumber }} {{ p.fullName }}</label> }
                </div>
              </div>
            }
            <div [class.md:col-span-2]="!!editingEntry">
              <span class="label">Subjects (they are the same for everyone chosen; change one candidate afterwards)</span>
              <div class="grid grid-cols-2 gap-x-3">
                @for (s of subjectList(); track s.id) { <label class="flex items-center gap-2 py-0.5"><input type="checkbox" [name]="'s' + s.id" [attr.name]="'s' + s.id" [checked]="subjects.has('' + s.id)" (change)="toggleSubject(s.id)" /> {{ s.name }}</label> }
              </div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="entering.set(false)">Cancel</button><button class="btn" [disabled]="!subjects.size || (!editingEntry && !chosen.size)">{{ editingEntry ? 'Save the subjects' : 'Enter ' + chosen.size + ' students' }}</button></div>
        </form>
      </div>
    }
  `,
})
export class ExamEntries implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canCreate = this.session.can('SCH.EXAMENTRY.CREATE');
  readonly canEdit = this.session.can('SCH.EXAMENTRY.EDIT');
  readonly canBill = this.session.can('SCH.BILLING.CREATE');
  readonly sessions = signal<Choice[]>([]);
  readonly classes = signal<Choice[]>([]);
  readonly subjectList = signal<Choice[]>([]);
  readonly pupils = signal<Pupil[]>([]);
  readonly d = signal<Data | null>(null);
  readonly entering = signal(false);
  sessionId: number | string | null = null;
  classId: number | string | null = null;
  chosen = new Set<number>();
  subjects = new Set<string>();
  editingEntry: Entry | null = null;
  post = true;

  async ngOnInit(): Promise<void> {
    try {
      const o = await firstValueFrom(this.http.get<{ examSessions: Choice[]; classes: Choice[]; subjects: Choice[] }>('/api/school/options'));
      this.sessions.set(o.examSessions);
      this.classes.set(o.classes);
      this.subjectList.set(o.subjects);
      if (o.examSessions.length) {
        this.sessionId = o.examSessions[0].id;
        await this.load();
      }
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  names(e: Entry): string {
    return e.subjects.map(s => s.name).join(', ');
  }

  async load(): Promise<void> {
    this.d.set(null);
    if (!this.sessionId) return;
    try {
      this.d.set(await firstValueFrom(this.http.get<Data>(`/api/school/exams/sessions/${this.sessionId}/entries`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  openEnter(): void {
    this.editingEntry = null;
    this.chosen = new Set();
    this.subjects = new Set();
    this.pupils.set([]);
    this.classId = null;
    this.entering.set(true);
  }

  editSubjects(e: Entry): void {
    this.editingEntry = e;
    this.subjects = new Set(e.subjects.map(s => s.code));
    this.entering.set(true);
  }

  async loadPupils(): Promise<void> {
    this.chosen = new Set();
    this.pupils.set([]);
    if (!this.classId) return;
    try {
      this.pupils.set((await firstValueFrom(this.http.get<{ items: Pupil[] }>('/api/school/students', { params: { f_classId: String(this.classId), f_status: 'ACTIVE', size: '200' } }))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  toggle(id: number): void {
    if (this.chosen.has(id)) this.chosen.delete(id); else this.chosen.add(id);
  }

  all(on: boolean): void {
    this.chosen = on ? new Set(this.pupils().map(p => p.id)) : new Set();
  }

  toggleSubject(code: number | string): void {
    const c = String(code);
    if (this.subjects.has(c)) this.subjects.delete(c); else this.subjects.add(c);
  }

  private async act(work: () => Promise<unknown>, ok: string): Promise<void> {
    try {
      await work();
      this.toast.success(ok);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async enter(): Promise<void> {
    const subjects = [...this.subjects];
    await this.act(async () => {
      if (this.editingEntry) await firstValueFrom(this.http.put(`/api/school/exams/entries/${this.editingEntry.id}`, { subjects }));
      else {
        const r = await firstValueFrom(this.http.post<{ entered: number; alreadyEntered: number; late: boolean }>(`/api/school/exams/sessions/${this.sessionId}/entries`, { studentIds: [...this.chosen], subjects }));
        if (r.late) this.toast.error('The entry deadline has passed: the late fee was added');
      }
      this.entering.set(false);
    }, 'Saved');
  }

  saveNumber(e: Entry): Promise<void> {
    return this.act(() => firstValueFrom(this.http.put(`/api/school/exams/entries/${e.id}`, { candidateNumber: e.candidateNumber ?? '' })), 'Candidate number saved');
  }

  withdraw(e: Entry): Promise<void> | void {
    if (!confirm(`Withdraw ${e.student} from this session?`)) return;
    return this.act(() => firstValueFrom(this.http.put(`/api/school/exams/entries/${e.id}`, { status: 'WITHDRAWN' })), 'Withdrawn');
  }

  bill(): Promise<void> {
    return this.act(async () => {
      const r = await firstValueFrom(this.http.post<{ invoices: number; amount: number; currency: string }>(`/api/school/exams/sessions/${this.sessionId}/bill`, { post: this.post }));
      this.toast.success(`${r.invoices} invoices: ${r.currency} ${r.amount}. The money is held for the board until you pay it over`);
    }, 'Billed');
  }

  print(): void {
    window.print();
  }

  csv(): void {
    const v = this.d();
    if (!v) return;
    const cell = (x: unknown) => `"${String(x ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Admission', 'Candidate', 'Class', 'ID number', 'Candidate number', 'Subjects', 'Fee', 'Status'], ...v.entries.map(e => [e.admissionNumber, e.student, e.className, e.idNumber, e.candidateNumber, this.names(e), e.fee, e.status])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `exam-entries-${v.session.name}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
}
