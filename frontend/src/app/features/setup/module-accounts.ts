import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Row { key: string; purpose: string; type: string; usualCode: string; usualName: string; accountId: number | null; account: string | null; own: boolean }
interface Module { module: string; name: string; missing: number; rows: Row[] }
interface Account { id: number; code: string; name: string; accountType: string; postable: boolean; active: boolean }

/** Which account each module posts to: load the system's, or choose or create your own. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Module accounts</h1>
      <p class="text-slate-500">Where Fleet, Logistics, School fees, Rentals and the rest post to. Load the system's accounts, or use your own.</p></div>
      <a class="btn-light" routerLink="/m/accounts">Chart of accounts</a></div>
    @if (!accounts().length && loaded()) {
      <div class="card mb-4 border-amber-300 bg-amber-50 text-amber-900">You have no chart of accounts yet. <a class="font-semibold underline" routerLink="/setup">Use the Setup Assistant</a> to load it first.</div>
    }
    <div class="grid items-start gap-4 xl:grid-cols-2">
      @for (m of modules(); track m.module) {
        <section class="card">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h2 class="mr-auto text-lg font-bold">{{ m.name }}</h2>
            @if (m.missing) { <span class="badge badge-red">{{ m.missing }} missing</span> } @else { <span class="badge badge-green">Ready</span> }
            @if (canEdit) { <button class="btn-light" (click)="load(m)" [disabled]="busy()">Load system accounts</button> }
          </div>
          @for (r of m.rows; track r.key) {
            <div class="border-t border-slate-100 py-2 dark:border-slate-800">
              <div class="flex flex-wrap items-center gap-2">
                <div class="min-w-40 flex-1"><div class="font-medium">{{ r.purpose }}</div>
                  <div class="text-xs text-slate-500">usually {{ r.usualCode }} {{ r.usualName }}{{ r.own ? ' · your choice' : '' }}</div></div>
                @if (canEdit) {
                  <select class="input !w-64" [attr.aria-label]="'Account for ' + r.purpose" [ngModel]="r.accountId" (ngModelChange)="choose(r, $event)">
                    <option [ngValue]="null" disabled>Not set up</option>
                    @for (a of choices(r); track a.id) { <option [ngValue]="a.id">{{ a.code }} {{ a.name }}</option> }
                  </select>
                  <button class="btn-light" (click)="startOwn(r)">+ Own</button>
                } @else { <span>{{ r.account ?? 'Not set up' }}</span> }
              </div>
              @if (adding() === r.key) {
                <form class="mt-2 flex flex-wrap items-end gap-2" (ngSubmit)="saveOwn(r)">
                  <label><span class="label">Code</span><input class="input !w-24" name="code" [(ngModel)]="code" required maxlength="20" /></label>
                  <label class="flex-1"><span class="label">Name</span><input class="input" name="name" [(ngModel)]="name" required maxlength="150" /></label>
                  <button class="btn" [disabled]="!code.trim() || !name.trim()">Create and use</button>
                  <button type="button" class="btn-light" (click)="adding.set('')">Cancel</button>
                </form>
              }
            </div>
          }
        </section>
      }
    </div>
  `,
})
export class ModuleAccounts implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly canEdit = this.session.can('FIN.MODACC.EDIT');
  readonly modules = signal<Module[]>([]);
  readonly accounts = signal<Account[]>([]);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly adding = signal('');
  code = '';
  name = '';

  ngOnInit(): void {
    void this.refresh();
  }

  choices(r: Row): Account[] {
    return this.accounts().filter(a => a.accountType === r.type && (a.postable && a.active || a.id === r.accountId));
  }

  private async refresh(): Promise<void> {
    await this.run(async () => {
      this.modules.set(await firstValueFrom(this.http.get<Module[]>('/api/setup/accounts')));
      if (this.session.can('FIN.ACCOUNT.VIEW'))
        this.accounts.set((await firstValueFrom(this.http.get<{ accounts: Account[] }>('/api/accounts/all'))).accounts);
      this.loaded.set(true);
    });
  }

  async load(m: Module): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ created: number }>(`/api/setup/accounts/${m.module}/load`, {}));
      this.toast.success(out.created ? `${out.created} account(s) created` : 'Everything was already there');
      await this.refresh();
    });
    this.busy.set(false);
  }

  choose(r: Row, accountId: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.put(`/api/setup/accounts/keys/${r.key}`, { accountId }));
      this.toast.success(`${r.purpose}: saved`);
      await this.refresh();
    });
  }

  startOwn(r: Row): void {
    this.code = '';
    this.name = r.usualName ?? '';
    this.adding.set(r.key);
  }

  saveOwn(r: Row): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/setup/accounts/keys/${r.key}/account`, { code: this.code.trim(), name: this.name.trim() }));
      this.adding.set('');
      this.toast.success('Created and in use');
      await this.refresh();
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
