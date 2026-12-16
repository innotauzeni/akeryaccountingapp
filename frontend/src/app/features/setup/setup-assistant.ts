import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Status { accounts: number; periods: number; taxCodes: number; ai: boolean; owner: boolean; geminiModel?: string }
interface Advice {
  source: 'AI' | 'RULES'; summary: string; vatRegistered: boolean;
  modules: { code: string; name: string; why: string }[];
  accounts: { code: string; name: string; type: string }[];
  firstSteps: string[];
}

/** Setting up a new client: describe the business, check what is suggested, and have it created. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Setup assistant</h1>
      <p class="text-slate-500">Tell it about the business, check the suggestions, and it sets up your accounting.</p></div>
      <a class="btn-light" routerLink="/module-accounts">Module accounts</a></div>

    <ol class="mb-5 flex flex-wrap gap-2" aria-label="Steps">
      @for (s of steps; track s; let i = $index) {
        <li class="rounded-full px-3 py-1 text-sm font-medium" [class]="step() === i ? 'bg-[var(--primary)] text-white' : step() > i ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600 dark:bg-slate-800'">{{ i + 1 }}. {{ s }}</li>
      }
    </ol>

    @if (step() === 0) {
      <form class="card max-w-3xl space-y-3" (ngSubmit)="advise()">
        <label class="block"><span class="label">What does the business do? Say it in your own words.</span>
          <textarea class="input !h-32" name="description" [(ngModel)]="description" maxlength="2000" required placeholder="For example: we are a private school in Harare with 300 pupils, two buses, and a tuck shop. We pay 25 staff."></textarea></label>
        <p class="text-xs text-slate-500">{{ status()?.ai ? 'This text is sent to Google Gemini to make the suggestions, so leave out names, ID numbers and bank details.' : 'The suggestions are made from the words you type. Nothing is sent outside this system.' }}</p>
        <div class="flex justify-end"><button class="btn" [disabled]="description.trim().length < 10 || busy()">{{ busy() ? 'Thinking…' : 'Suggest my setup' }}</button></div>
      </form>
      @if (status()?.accounts) { <p class="mt-3 text-slate-500">You already have {{ status()!.accounts }} accounts. The assistant only adds what is missing.</p> }
      @if (status()?.owner) {
        <form class="card mt-4 max-w-3xl space-y-2" (ngSubmit)="saveKey()">
          <h2 class="font-bold">Gemini key (system owner)</h2>
          <p class="text-sm text-slate-500">{{ status()!.ai ? 'A key is saved. Leave the box empty to keep it.' : 'Without a key, simple rules make the suggestions.' }} The key is stored encrypted and never shown again.</p>
          <div class="flex flex-wrap items-end gap-2">
            <label class="flex-1"><span class="label">API key</span><input class="input" type="password" name="geminikey" [(ngModel)]="geminiKey" autocomplete="off" /></label>
            <label><span class="label">Model</span><input class="input !w-56" name="geminimodel" [(ngModel)]="geminiModel" /></label>
            <button class="btn-light">Save</button>
          </div>
        </form>
      }
    }

    @if (step() === 1 && advice(); as a) {
      <div class="max-w-3xl space-y-4">
        <div class="card"><span class="badge" [class.badge-green]="a.source === 'AI'">{{ a.source === 'AI' ? 'Suggested by AI: check it' : 'Suggested by simple rules' }}</span>
          <p class="mt-2">{{ a.summary }}</p></div>
        <div class="card"><h2 class="mb-2 font-bold">Parts of the system to set up accounts for</h2>
          @for (m of a.modules; track m.code) {
            <label class="flex items-start gap-2 py-1.5"><input type="checkbox" class="mt-1" [name]="'mod' + m.code" [attr.name]="'mod' + m.code" [(ngModel)]="chosenModules[m.code]" />
              <span><strong>{{ m.name }}</strong><span class="block text-sm text-slate-500">{{ m.why }}</span></span></label>
          }
        </div>
        @if (a.accounts.length) {
          <div class="card"><h2 class="mb-2 font-bold">Extra accounts for your kind of business</h2>
            @for (x of a.accounts; track x.code) {
              <label class="flex items-center gap-2 py-1"><input type="checkbox" [name]="'acc' + x.code" [attr.name]="'acc' + x.code" [(ngModel)]="chosenAccounts[x.code]" />
                <span class="font-mono">{{ x.code }}</span><span class="mr-auto">{{ x.name }}</span><span class="text-xs text-slate-500">{{ x.type.toLowerCase() }}</span></label>
            }
          </div>
        }
        <div class="card space-y-3"><h2 class="font-bold">Year and tax</h2>
          <label class="block"><span class="label">Financial year starts on</span><input type="date" class="input !w-56" name="yearstart" [(ngModel)]="yearStart" [disabled]="!!status()?.periods" /></label>
          @if (status()?.periods) { <p class="text-sm text-slate-500">A financial period already exists, so it is left alone.</p> }
          <label class="flex items-center gap-2"><input type="checkbox" name="vat" [(ngModel)]="vat" [disabled]="!!status()?.taxCodes" /> We are registered for VAT</label>
          @if (vat && !status()?.taxCodes) { <label class="block"><span class="label">VAT rate (%) — check the current ZIMRA rate</span><input type="number" step="any" min="0" max="100" class="input !w-32" name="vatrate" [(ngModel)]="vatRate" /></label> }
        </div>
        <div class="flex justify-between"><button class="btn-light" (click)="step.set(0)">Back</button><button class="btn" (click)="apply()" [disabled]="busy()">{{ busy() ? 'Setting up…' : 'Set it up' }}</button></div>
      </div>
    }

    @if (step() === 2) {
      <div class="max-w-3xl space-y-4">
        <div class="card"><h2 class="mb-2 text-lg font-bold">Done</h2>
          @for (d of done(); track d) { <div class="py-0.5">✓ {{ d }}</div> }
          @for (p of problems(); track p) { <div class="py-0.5 text-red-700">✗ {{ p }}</div> }
        </div>
        <div class="card"><h2 class="mb-2 font-bold">What to do next</h2>
          <ol class="list-decimal space-y-1 pl-5">@for (s of advice()?.firstSteps ?? []; track s) { <li>{{ s }}</li> }</ol></div>
        <div class="flex flex-wrap gap-2">
          <a class="btn" routerLink="/m/accounts">See the chart of accounts</a>
          <a class="btn-light" routerLink="/module-accounts">Module accounts</a>
          <a class="btn-light" routerLink="/dashboard">Go to the dashboard</a>
        </div>
      </div>
    }
  `,
})
export class SetupAssistant implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly steps = ['Your business', 'Check the suggestions', 'Done'];
  readonly step = signal(0);
  readonly status = signal<Status | null>(null);
  readonly advice = signal<Advice | null>(null);
  readonly busy = signal(false);
  readonly done = signal<string[]>([]);
  readonly problems = signal<string[]>([]);
  description = '';
  geminiKey = '';
  geminiModel = '';
  chosenModules: Record<string, boolean> = {};
  chosenAccounts: Record<string, boolean> = {};
  yearStart = `${new Date().getFullYear()}-01-01`;
  vat = false;
  vatRate: number | null = 15;

  ngOnInit(): void {
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.get<Status>('/api/setup/status'));
      this.status.set(s);
      this.geminiModel = s.geminiModel ?? '';
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async saveKey(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/setup/gemini', { apiKey: this.geminiKey, model: this.geminiModel.trim() || null }));
      this.geminiKey = '';
      this.toast.success('Saved');
      await this.refresh();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async advise(): Promise<void> {
    this.busy.set(true);
    try {
      const a = await firstValueFrom(this.http.post<Advice>('/api/setup/advise', { description: this.description.trim() }));
      this.chosenModules = Object.fromEntries(a.modules.map(m => [m.code, true]));
      this.chosenAccounts = Object.fromEntries(a.accounts.map(x => [x.code, true]));
      this.vat = a.vatRegistered || !!this.status()?.taxCodes;
      this.advice.set(a);
      this.step.set(1);
    } catch (e) {
      this.toast.error(message(e));
    }
    this.busy.set(false);
  }

  /** Each part is tried on its own, so one problem does not hide the rest. */
  async apply(): Promise<void> {
    this.busy.set(true);
    const done: string[] = [], problems: string[] = [];
    const attempt = async (what: string, work: () => Promise<unknown>) => {
      try {
        await work();
        done.push(what);
      } catch (e) {
        problems.push(`${what}: ${message(e)}`);
      }
    };
    const post = <T>(url: string, body: unknown) => firstValueFrom(this.http.post<T>(url, body));
    const s = this.status()!;
    if (!s.accounts) await attempt('Standard chart of accounts loaded', () => post('/api/accounts/standard', {}));
    for (const m of this.advice()!.modules.filter(m => this.chosenModules[m.code])) {
      await attempt(`${m.name}: accounts ready`, () => post(`/api/setup/accounts/${m.code}/load`, {}));
    }
    const chart = await firstValueFrom(this.http.get<{ accounts: { id: number; code: string; accountType: string; postable: boolean }[] }>('/api/accounts/all')).catch(() => ({ accounts: [] }));
    for (const x of this.advice()!.accounts.filter(x => this.chosenAccounts[x.code])) {
      if (chart.accounts.some(a => a.code === x.code)) continue;
      const parentCode = ({ INCOME: '4000', EXPENSE: '6000', ASSET: '1000', LIABILITY: '2000' } as Record<string, string>)[x.type];
      const parent = chart.accounts.find(a => a.code === parentCode && !a.postable && a.accountType === x.type);
      await attempt(`Account ${x.code} ${x.name} added`, () => post('/api/accounts', { code: x.code, name: x.name, accountType: x.type, parentId: parent?.id ?? null, postable: true, active: true }));
    }
    if (!s.periods && this.yearStart) {
      await attempt('Financial year opened', () => post('/api/periods', { name: `FY${this.yearStart.slice(0, 4)}`, startDate: this.yearStart }));
    }
    if (!s.taxCodes && this.vat && this.vatRate != null) {
      await attempt(`VAT at ${this.vatRate}% added`, () => post('/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: this.vatRate, active: true }));
    }
    this.done.set(done);
    this.problems.set(problems);
    this.step.set(2);
    await this.refresh();
    this.busy.set(false);
  }
}
