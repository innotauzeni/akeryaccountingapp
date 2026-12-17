import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Client {
  tenantId: number; organisation: string; enabled: boolean; planId: number | null; plan: string | null; status: string; trialEndsOn: string | null; trialDaysLeft: number | null; grandfathered: boolean; owed: number;
  users: number; userCap: number | null; branches: number; branchCap: number | null; enforced: boolean; modules: string[] | null; atLimit: boolean; openRequests: number;
}
interface Plan { id: number; code: string; name: string; monthlyPrice: number; includedUsers: number; includedBranches: number; allModules: boolean; active: boolean; modules: string[] }
interface Addon { id: number; code: string; name: string; monthlyPrice: number; moduleCode: string | null; active: boolean }
interface Request { id: number; tenantId: number; organisation: string; kind: string; moduleCode: string | null; quantity: number | null; plan: string | null; note: string | null; requestedAt: string; requestedBy: string | null }
interface Overview { modules: { code: string; name: string }[]; plans: Plan[]; addons: Addon[]; defaults: { defaultPlanId: number | null; trialDays: number; contactText: string | null }; clients: Client[]; requests: Request[] }

const L = '/api/platform/licensing';

/** The owner's licensing console: who is licensed for what and how much they use, the requests for more, the modules in each plan, and what new sign-ups get. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Licensing</h1>
        <p class="text-slate-500">Which modules each plan includes, how many users and branches each organisation may have, trials, and the requests organisations send for more.</p></div></div>
      <div class="flex flex-wrap gap-2">@for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}@if (t[0] === 'requests' && o()?.requests?.length) { ({{ o()!.requests.length }}) }</button> }</div>

      @if (choosing(); as ch) {
        <div class="modal-backdrop"><div class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Menu modules">
          <div class="modal-head"><h2 class="mr-auto text-xl font-bold">What {{ ch.client.organisation }} sees</h2><button class="modal-close" aria-label="Close" (click)="choosing.set(null)">×</button></div>
          <div class="space-y-3 overflow-y-auto px-6 py-5">
            <label class="flex items-center gap-2"><input type="checkbox" name="everything" [(ngModel)]="everything" /> <strong>Everything the plan allows</strong></label>
            @if (!everything) {
              <div class="grid gap-1.5 sm:grid-cols-2">
                @for (m of ch.available; track m.code) {
                  <label class="flex items-start gap-2"><input type="checkbox" class="mt-0.5" [name]="'ch' + m.code" [attr.name]="'ch' + m.code" [(ngModel)]="picked[m.code]" /><span>{{ m.name }}<span class="block text-xs text-slate-500">{{ m.about }}</span></span></label>
                }
              </div>
            }
            <p class="hint">Their books are kept whether or not Accounting is ticked. The change shows at their next page load.</p>
            <div class="flex justify-end"><button class="btn" (click)="saveChoices()">Save</button></div>
          </div>
        </div></div>
      }
      @if (o(); as v) {
        @if (tab() === 'clients') {
          <section class="section overflow-x-auto">
            <table class="w-full text-left tabular-nums">
              <thead class="grid-head"><tr><th class="p-2">Organisation</th><th class="p-2">Plan</th><th class="p-2">Status</th><th class="p-2 text-right">Users</th><th class="p-2 text-right">Branches</th><th class="p-2">Modules</th><th class="p-2 text-right">Owes</th><th class="p-2">Limits</th></tr></thead>
              <tbody>
                @for (c of v.clients; track c.tenantId) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2 font-medium">{{ c.organisation }}@if (c.openRequests) { <span class="badge badge-amber ml-1">{{ c.openRequests }} request</span> }</td>
                    <td class="p-2">{{ c.plan ?? 'none' }}</td>
                    <td class="p-2" [class.text-red-600]="c.status === 'SUSPENDED' || c.status === 'PAST_DUE' || c.status === 'CANCELLED'">{{ c.status.toLowerCase().replace('_', ' ') }}@if (c.status === 'TRIAL' && c.trialDaysLeft !== null) { <span class="block text-xs" [class.text-red-600]="c.trialDaysLeft < 4">{{ c.trialDaysLeft < 0 ? 'ended ' + (-c.trialDaysLeft) + ' days ago' : c.trialDaysLeft + ' days left' }}</span> }</td>
                    <td class="p-2 text-right" [class.text-red-600]="c.userCap !== null && c.users >= c.userCap">{{ c.users }}{{ c.userCap === null ? '' : ' / ' + c.userCap }}</td>
                    <td class="p-2 text-right" [class.text-red-600]="c.branchCap !== null && c.branches >= c.branchCap">{{ c.branches }}{{ c.branchCap === null ? '' : ' / ' + c.branchCap }}</td>
                    <td class="p-2 text-xs">{{ c.modules === null ? 'all' : c.modules.join(', ') || 'essentials' }}
                      <button class="btn-light !py-0.5 text-xs" (click)="openChoices(c)">Menu modules</button></td>
                    <td class="p-2 text-right">{{ c.owed | number: '1.2-2' }}</td>
                    <td class="p-2">@if (c.planId) { <label class="flex items-center gap-1 text-xs"><input type="checkbox" [name]="'e' + c.tenantId" [attr.name]="'e' + c.tenantId" [checked]="c.enforced" (change)="enforce(c, $any($event.target).checked)" /> enforced</label> } @else { <span class="text-xs text-slate-400">no plan: unlimited</span> }</td>
                  </tr>
                }
              </tbody>
            </table>
            <p class="hint mt-2">Organisations that were subscribed before licensing arrived are <b>not enforced</b> until you tick them, so nothing is switched off under them. Give a client a plan under Subscriptions and revenue, then tick <b>enforced</b>.</p>
          </section>
        }
        @if (tab() === 'requests') {
          <section class="section">
            @for (r of v.requests; track r.id) {
              <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
                <b class="w-56">{{ r.organisation }}</b><span class="badge">{{ r.kind.toLowerCase() }}</span>
                <span>@if (r.moduleCode) { module {{ r.moduleCode }} }@if (r.quantity) { {{ r.quantity }} more }@if (r.plan) { move to {{ r.plan }} }</span>
                <span class="mr-auto text-slate-500">{{ r.note }} · {{ r.requestedAt.slice(0, 10) }} · {{ r.requestedBy }}</span>
                <button class="btn" (click)="decide(r, true)">Approve</button><button class="btn-light" (click)="decide(r, false)">Decline</button>
              </div>
            } @empty { <p class="text-slate-500">No requests waiting.</p> }
            <p class="hint mt-2">Approving adds the users, branches or module to the organisation's subscription and switches it on at once. Agree the price with them first: it follows the add-on's price on the next invoice.</p>
          </section>
        }
        @if (tab() === 'plans') {
          <section class="section overflow-x-auto">
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Plan</th><th class="p-2 text-right">Per month</th><th class="p-2 text-right">Users</th><th class="p-2 text-right">Branches</th><th class="p-2">Every module</th>@for (m of v.modules; track m.code) { <th class="p-2 text-center text-xs" [title]="m.name">{{ m.code }}</th> }<th class="p-2"></th></tr></thead>
              <tbody>
                @for (p of v.plans; track p.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2 font-medium">{{ p.name }}</td><td class="p-2 text-right">{{ p.monthlyPrice | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.includedUsers }}</td><td class="p-2 text-right">{{ p.includedBranches }}</td>
                    <td class="p-2 text-center"><input type="checkbox" [name]="'a' + p.id" [attr.name]="'a' + p.id" [(ngModel)]="p.allModules" /></td>
                    @for (m of v.modules; track m.code) { <td class="p-2 text-center"><input type="checkbox" [name]="'m' + p.id + m.code" [attr.name]="'m' + p.id + m.code" [disabled]="p.allModules" [checked]="p.allModules || p.modules.includes(m.code)" (change)="toggle(p, m.code, $any($event.target).checked)" /></td> }
                    <td class="p-2"><button class="btn-light" (click)="savePlan(p)">Save</button></td>
                  </tr>
                }
              </tbody>
            </table>
            <p class="hint mt-2">Accounting, sales, purchases, stock, customers, reports and settings are in every plan. Prices, users and branches are edited under Subscriptions and revenue.</p>
          </section>
          <section class="section">
            <h2>Each module as an add-on</h2>
            <p class="mb-2 text-sm text-slate-500">Link an add-on to a module so that giving a client the add-on switches the module on.</p>
            @for (a of v.addons; track a.id) {
              <div class="flex items-center gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800"><b class="w-64">{{ a.name }}</b><span class="w-24 text-right">{{ a.monthlyPrice | number: '1.2-2' }}</span>
                <select class="input !w-56" [name]="'ad' + a.id" [attr.name]="'ad' + a.id" [(ngModel)]="a.moduleCode" (ngModelChange)="saveAddon(a)"><option [ngValue]="null">Not a module</option>@for (m of v.modules; track m.code) { <option [ngValue]="m.code">{{ m.name }}</option> }</select></div>
            }
          </section>
        }
        @if (tab() === 'signups') {
          <section class="section max-w-xl space-y-3">
            <h2>New sign-ups</h2>
            <p class="text-sm text-slate-500">When someone signs up themselves, they can start a free trial on a plan. With no plan chosen, a new organisation is not limited, which is how it works now.</p>
            <label><span class="label">Free trial plan</span><select class="input" name="plan" [(ngModel)]="v.defaults.defaultPlanId"><option [ngValue]="null">No trial: not limited</option>@for (p of v.plans; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
            <label><span class="label">Trial length (days)</span><input type="number" min="0" class="input !w-32" name="days" [(ngModel)]="v.defaults.trialDays" /></label>
            <label><span class="label">What to tell them to do to carry on (shown on their licence screen)</span><input class="input" name="contact" [(ngModel)]="v.defaults.contactText" maxlength="300" placeholder="Call 0777 000 000 or pay by EcoCash to …" /></label>
            <button class="btn" (click)="saveDefaults()">Save</button>
          </section>
        }
      }
    </div>
  `,
})
export class PlatformLicensing implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly tabs: [string, string][] = [['clients', 'Organisations'], ['requests', 'Requests'], ['plans', 'Plans and modules'], ['signups', 'New sign-ups']];
  readonly tab = signal('clients');
  readonly choosing = signal<{ client: Client; available: { code: string; name: string; about: string }[] } | null>(null);
  everything = true;
  picked: Record<string, boolean> = {};

  async openChoices(c: Client): Promise<void> {
    try {
      const out = await firstValueFrom(this.http.get<{ available: { code: string; name: string; about: string }[]; chosen: string[] }>(`${L}/clients/${c.tenantId}/choices`));
      this.everything = !out.chosen.length;
      this.picked = Object.fromEntries(out.chosen.map(x => [x, true]));
      this.choosing.set({ client: c, available: out.available });
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  saveChoices(): Promise<void> {
    const c = this.choosing()!.client;
    return this.act(async () => {
      await firstValueFrom(this.http.put(`${L}/clients/${c.tenantId}/choices`, { everything: this.everything, chosen: Object.keys(this.picked).filter(k => this.picked[k]) }));
      this.choosing.set(null);
    }, 'Saved for ' + c.organisation);
  }
  readonly o = signal<Overview | null>(null);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.o.set(await firstValueFrom(this.http.get<Overview>(`${L}/overview`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  toggle(p: Plan, code: string, on: boolean): void {
    p.modules = on ? [...new Set([...p.modules, code])] : p.modules.filter(m => m !== code);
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

  savePlan(p: Plan): Promise<void> {
    return this.act(() => firstValueFrom(this.http.put(`${L}/plans/${p.id}/modules`, { allModules: p.allModules, modules: p.modules })), 'Saved');
  }

  saveAddon(a: Addon): Promise<void> {
    return this.act(() => firstValueFrom(this.http.put(`${L}/addons/${a.id}/module`, { moduleCode: a.moduleCode })), 'Saved');
  }

  enforce(c: Client, on: boolean): Promise<void> {
    return this.act(() => firstValueFrom(this.http.put(`${L}/clients/${c.tenantId}/enforcement`, { enforce: on })), on ? 'Limits are on for ' + c.organisation : 'Limits are off for ' + c.organisation);
  }

  decide(r: Request, approve: boolean): Promise<void> {
    const note = approve ? null : prompt('Tell them why (optional)', '');
    return this.act(() => firstValueFrom(this.http.post(`${L}/requests/${r.id}/${approve ? 'approve' : 'decline'}`, { note })), approve ? 'Approved and switched on' : 'Declined');
  }

  saveDefaults(): Promise<void> {
    const d = this.o()!.defaults;
    return this.act(() => firstValueFrom(this.http.put(`${L}/defaults`, { defaultPlanId: d.defaultPlanId, trialDays: d.trialDays, contactText: d.contactText || null })), 'Saved');
  }
}
