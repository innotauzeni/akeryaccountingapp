import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { message } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Screen } from '../operations/base';
import { RESULTS, UatCase, uatPdf, UatSession } from './uat-pdf';

interface Summary { id: number; name: string; version: string; status: string; createdOn: string; passed: number; failed: number; untested: number; total: number }

@Component({
  imports: [FormsModule, Icon],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">User acceptance testing</h1>
        <p class="text-slate-500">Test the system with the client, record each result and print the report they sign</p>
      </div>
      @if (open()) { <button class="btn-light" (click)="open.set(null)">All sessions</button> }
      @if (open()) { <button class="btn" (click)="pdf()"><app-icon name="download" /> PDF report</button> }
      @else if (can('SET.UAT.CREATE')) { <button class="btn" (click)="starting.set(!starting())"><app-icon name="plus" /> New session</button> }
    </div>

    @if (open(); as o) {
      <div class="card mb-3 flex flex-wrap items-center gap-x-6 gap-y-1">
        <p class="mr-auto font-semibold">{{ o.session.name }} {{ o.session.version }} @if (o.session.status === 'SIGNED') { <span class="text-emerald-600">· signed off {{ o.session.signedOn }}</span> }</p>
        <span class="text-emerald-600">{{ count('PASS') }} passed</span><span class="text-red-600">{{ count('FAIL') }} failed</span>
        <span class="text-slate-500">{{ count('NA') }} not applicable</span><span class="text-amber-600">{{ count('UNTESTED') }} not tested</span>
      </div>
      @for (group of groups(); track group.module) {
        <div class="card mb-3 !p-0">
          <h2 class="border-b border-slate-200 px-4 py-2 font-bold dark:border-slate-800">{{ group.module }}</h2>
          @for (c of group.cases; track c.id) {
            <div class="flex flex-wrap items-start gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div class="min-w-64 flex-1">
                <p class="font-medium">{{ c.code }} · {{ c.title }}</p>
                <p class="text-sm text-slate-500">{{ c.steps }}</p>
                <p class="text-sm">Expected: {{ c.expected }}</p>
              </div>
              <select class="input !w-40" [attr.aria-label]="'Result of ' + c.code" [disabled]="locked()" [(ngModel)]="c.result" (ngModelChange)="record(c)">
                @for (r of results; track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }
              </select>
              <input class="input !w-72" [attr.aria-label]="'Comment on ' + c.code" [placeholder]="c.result === 'FAIL' ? 'What went wrong?' : 'Comment'"
                [disabled]="locked()" [(ngModel)]="c.comment" (change)="record(c)" />
            </div>
          }
        </div>
      }
      @if (!locked()) {
        <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="addCase()">
          <h2 class="w-full font-bold">Add your own test</h2>
          <label><span class="label">Area</span><input class="input" name="module" [(ngModel)]="extra.module" required /></label>
          <label class="flex-1"><span class="label">What to test</span><input class="input" name="title" [(ngModel)]="extra.title" required /></label>
          <label class="flex-1"><span class="label">Expected result</span><input class="input" name="expected" [(ngModel)]="extra.expected" required /></label>
          <button class="btn-light">Add</button>
        </form>
        <form class="card flex flex-wrap items-end gap-2" (ngSubmit)="sign()">
          <h2 class="w-full font-bold">Sign off</h2>
          <label><span class="label">Client's name</span><input class="input" name="client" [(ngModel)]="signing.clientSignatory" required /></label>
          <label><span class="label">Your name</span><input class="input" name="supplier" [(ngModel)]="signing.supplierSignatory" required /></label>
          <label class="flex-1"><span class="label">Remarks</span><input class="input" name="remarks" [(ngModel)]="signing.remarks" /></label>
          <button class="btn" [disabled]="busy()">Sign off</button>
          <p class="w-full text-sm text-slate-500">Signing locks the results. Print the PDF afterwards and have both people sign it.</p>
        </form>
      }
    } @else {
      @if (starting()) {
        <form class="card mb-3 flex flex-wrap items-end gap-3" (ngSubmit)="create()">
          <label class="flex-1"><span class="label">Name</span><input class="input" name="name" [(ngModel)]="draft.name" required /></label>
          <label><span class="label">Version</span><input class="input !w-28" name="version" [(ngModel)]="draft.version" /></label>
          <label><span class="label">Prepared by</span><input class="input" name="by" [(ngModel)]="draft.preparedBy" /></label>
          <fieldset class="flex w-full flex-wrap gap-4">
            <legend class="label">Areas the client will use</legend>
            @for (m of modules(); track m) { <label class="flex items-center gap-1"><input type="checkbox" [checked]="chosen.has(m)" (change)="choose(m)" /> {{ m }}</label> }
          </fieldset>
          <button class="btn" [disabled]="busy()">Start testing</button>
        </form>
      }
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Session</th><th class="px-4 py-3">Started</th><th class="px-4 py-3">Passed</th><th class="px-4 py-3">Failed</th><th class="px-4 py-3">Not tested</th><th class="px-4 py-3">Status</th></tr></thead>
          <tbody>
            @for (s of sessions(); track s.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-4 py-2"><button class="cursor-pointer font-medium text-blue-600 hover:underline" (click)="show(s.id)">{{ s.name }} {{ s.version }}</button></td>
                <td class="px-4 py-2">{{ s.createdOn }}</td><td class="px-4 py-2">{{ s.passed }} of {{ s.total }}</td><td class="px-4 py-2">{{ s.failed }}</td>
                <td class="px-4 py-2">{{ s.untested }}</td><td class="px-4 py-2">{{ s.status === 'SIGNED' ? 'Signed off' : 'Open' }}</td>
              </tr>
            } @empty { <tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">No testing sessions yet</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Uat extends Screen implements OnInit {
  readonly results = Object.entries(RESULTS);
  readonly sessions = signal<Summary[]>([]);
  readonly modules = signal<string[]>([]);
  readonly open = signal<{ session: UatSession; cases: UatCase[] } | null>(null);
  readonly starting = signal(false);
  readonly groups = computed(() => {
    const cases = this.open()?.cases ?? [];
    return [...new Set(cases.map(c => c.module))].map(module => ({ module, cases: cases.filter(c => c.module === module) }));
  });
  readonly chosen = new Set<string>();
  draft = { name: 'Go-live acceptance', version: '1.0', preparedBy: '' };
  extra = { module: '', title: '', expected: '' };
  signing = { clientSignatory: '', supplierSignatory: '', remarks: '' };

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    const r = await this.get<{ modules: string[]; sessions: Summary[] }>('/api/uat');
    if (!this.modules().length) r.modules.forEach(m => this.chosen.add(m));
    this.modules.set(r.modules);
    this.sessions.set(r.sessions);
    const id = this.open()?.session.id;
    if (id) await this.show(id);
  }

  async show(id: number): Promise<void> {
    await this.run(async () => this.open.set(await this.get(`/api/uat/${id}`)));
  }

  locked(): boolean {
    return this.open()?.session.status === 'SIGNED' || !this.can('SET.UAT.EDIT');
  }

  count(result: UatCase['result']): number {
    return this.open()?.cases.filter(c => c.result === result).length ?? 0;
  }

  choose(module: string): void {
    if (!this.chosen.delete(module)) this.chosen.add(module);
  }

  async create(): Promise<void> {
    if (await this.send('post', '/api/uat', { ...this.draft, modules: [...this.chosen] }, 'Session started')) {
      this.starting.set(false);
      await this.show(this.sessions()[0].id);
    }
  }

  async record(c: UatCase): Promise<void> {
    // A failure is saved once its comment says what happened.
    if (c.result === 'FAIL' && !c.comment?.trim()) {
      this.refresh();
      return;
    }
    try {
      const url = `/api/uat/${this.open()!.session.id}/cases/${c.id}`;
      await new Promise<void>((done, failed) => this.http.put(url, { result: c.result, comment: c.comment }).subscribe({ next: () => done(), error: failed }));
      this.refresh();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async addCase(): Promise<void> {
    if (await this.send('post', `/api/uat/${this.open()!.session.id}/cases`, this.extra, 'Test added')) this.extra = { module: '', title: '', expected: '' };
  }

  async sign(): Promise<void> {
    if (confirm('Sign off this session? The results cannot be changed afterwards.')) {
      await this.send('post', `/api/uat/${this.open()!.session.id}/sign-off`, this.signing, 'Signed off');
    }
  }

  async pdf(): Promise<void> {
    const me = this.session.me()!;
    const client = me.companies.find(c => c.id === me.companyId)?.name ?? '';
    await this.run(() => uatPdf(this.open()!.session, this.open()!.cases, client, me.settings['brand.logo']));
  }

  private refresh(): void {
    this.open.update(o => o && { ...o });
  }
}
