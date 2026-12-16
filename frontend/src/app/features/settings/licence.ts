import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Licence {
  plan: string | null; status: string; trialEndsOn: string | null; limited: boolean; blockedReason: string | null; users: { used: number; cap: number | '' }; branches: { used: number; cap: number | '' };
  modules: { code: string; name: string; how: string; addonPrice: number | null }[]; owed: { owed: number; overdue: number };
  plans: { id: number; name: string; monthlyPrice: number; includedUsers: number; includedBranches: number; description: string | null; allModules: boolean }[]; contact: string | null;
  requests: { id: number; kind: string; moduleCode: string | null; quantity: number | null; note: string | null; status: string; requestedAt: string; decisionNote: string | null }[];
}

/** What the organisation is licensed to use, how much of it is in use, and a way to ask the provider for more. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="key" title="My licence" subtitle="Your plan, the modules you can use, how many users and branches you have left, and how to ask for more" />
      @if (l(); as v) {
        @if (v.blockedReason) { <div class="error">{{ v.blockedReason }}</div> }
        @if (v.status === 'TRIAL' && v.trialEndsOn && !v.blockedReason) { <div class="rounded-lg bg-amber-50 p-3 text-amber-800">You are on a free trial that ends on <b>{{ v.trialEndsOn }}</b>. To carry on, ask the provider to activate your subscription.@if (v.contact) { <br />{{ v.contact }} }</div> }
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="card"><div class="text-xl font-bold">{{ v.plan ?? 'No limits' }}</div><div class="text-slate-500">Your plan @if (v.status) { · {{ v.status.toLowerCase() }} }</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="full(v.users)">{{ v.users.used }} <span class="text-base font-normal text-slate-500">of {{ v.users.cap === '' ? 'any number' : v.users.cap }}</span></div><div class="text-slate-500">Users</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="full(v.branches)">{{ v.branches.used }} <span class="text-base font-normal text-slate-500">of {{ v.branches.cap === '' ? 'any number' : v.branches.cap }}</span></div><div class="text-slate-500">Branches</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="v.owed.overdue > 0">{{ v.owed.owed | number: '1.2-2' }}</div><div class="text-slate-500">Owed to the provider @if (v.owed.overdue > 0) { · {{ v.owed.overdue | number: '1.2-2' }} overdue }</div></div>
        </div>
        <section class="section">
          <h2>Modules</h2>
          <p class="mb-2 text-sm text-slate-500">Accounting, sales, purchases, stock, customers, reports and settings are in every plan.</p>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Module</th><th class="p-2">Licence</th><th class="p-2 text-right">Add-on price</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (m of v.modules; track m.code) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2 font-medium">{{ m.name }}</td>
                  <td class="p-2"><span class="badge" [class.badge-green]="m.how !== 'NOT_LICENSED'" [class.badge-amber]="m.how === 'NOT_LICENSED'">{{ how(m.how) }}</span></td>
                  <td class="p-2 text-right">{{ m.addonPrice === null ? '' : (m.addonPrice | number: '1.2-2') + ' a month' }}</td>
                  <td class="p-2 text-right">@if (m.how === 'NOT_LICENSED' && canAsk) { <button class="btn-light" (click)="ask('MODULE', m.code)">Ask for it</button> }</td>
                </tr>
              }
            </tbody>
          </table>
        </section>
        @if (canAsk) {
          <section class="section">
            <h2>Ask for more</h2>
            <form class="flex flex-wrap items-end gap-3" (ngSubmit)="ask(kind, null)">
              <label><span class="label">I need</span><select class="input" name="kind" [(ngModel)]="kind"><option value="USERS">More users</option><option value="BRANCHES">More branches</option><option value="PLAN">A different plan</option><option value="OTHER">Something else</option></select></label>
              @if (kind === 'USERS' || kind === 'BRANCHES') { <label><span class="label">How many</span><input type="number" min="1" class="input !w-24" name="quantity" [(ngModel)]="quantity" required /></label> }
              @if (kind === 'PLAN') { <label><span class="label">Plan</span><select class="input" name="planId" [(ngModel)]="planId" required>@for (p of v.plans; track p.id) { <option [ngValue]="p.id">{{ p.name }}: {{ p.monthlyPrice | number: '1.2-2' }} a month, {{ p.includedUsers }} users</option> }</select></label> }
              <label class="grow"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="note" maxlength="300" /></label>
              <button class="btn">Send the request</button>
            </form>
            <p class="mt-2 text-sm text-slate-500">The provider sees your request, agrees a price with you, and switches it on. Prices follow your next invoice.</p>
          </section>
        }
        @if (v.requests.length) {
          <section class="section">
            <h2>Your requests</h2>
            @for (r of v.requests; track r.id) {
              <div class="flex gap-3 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800"><span class="w-28">{{ r.requestedAt.slice(0, 10) }}</span><span class="w-48 font-medium">{{ r.kind.toLowerCase() }} {{ r.moduleCode ?? '' }} {{ r.quantity ?? '' }}</span><span class="mr-auto text-slate-500">{{ r.note }} {{ r.decisionNote }}</span><span class="badge" [class.badge-green]="r.status === 'DONE'" [class.badge-amber]="r.status === 'OPEN'" [class.badge-red]="r.status === 'DECLINED'">{{ r.status === 'DONE' ? 'done' : r.status.toLowerCase() }}</span></div>
            }
          </section>
        }
      }
    </div>
  `,
})
export class MyLicence implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canAsk = inject(Session).can('SET.LICENCE.CREATE');
  readonly l = signal<Licence | null>(null);
  kind = 'USERS';
  quantity: number | null = 1;
  planId: number | null = null;
  note = '';

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.l.set(await firstValueFrom(this.http.get<Licence>('/api/licence')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  full(u: { used: number; cap: number | '' }): boolean {
    return u.cap !== '' && u.used >= u.cap;
  }

  how(h: string): string {
    return h === 'INCLUDED' ? 'All modules included' : h === 'PLAN' ? 'In your plan' : h === 'ADDON' ? 'Bought as an add-on' : 'Not in your licence';
  }

  async ask(kind: string, moduleCode: string | null): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/licence/requests', { kind, moduleCode, quantity: kind === 'USERS' || kind === 'BRANCHES' ? this.quantity : null, planId: kind === 'PLAN' ? this.planId : null, note: this.note || null }));
      this.toast.success('Request sent: the provider will answer you');
      this.note = '';
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
